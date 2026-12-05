import { isSlug, slugFromName, validateTabSpec, type TabSpec, type ValidationContext } from "../custom-tabs/schema.ts";
import { CustomTabStore, type TabListing } from "../custom-tabs/store.ts";

export type ModelCall = (prompt: string) => Promise<string>;
export interface BuildRequest { name: string; description: string; slug?: string }
export type BuildListing = Omit<TabListing, "status"> & { status: TabListing["status"] | "building" | "error" };
const string = (maxLength: number, minLength = 0) => ({ type: "string", maxLength, minLength });
const field = { id: { type: "string", pattern: "^[a-z][a-z0-9_-]{0,39}$" }, label: string(40, 1), help: string(120) };
const object = (properties: object, required: string[]) => ({ type: "object", additionalProperties: false, properties, required });
/** Prompt representation only. validateTabSpec is the authoritative capability boundary. */
export const TAB_JSON_SCHEMA = {
 oneOf: ["settings", "preferences"].map(kind => object({
  version: { const: 1 }, name: string(32, 1), slug: { type: "string", maxLength: 32, pattern: "^[a-z0-9]+(?:-[a-z0-9]+)*$" }, description: string(500, 1), kind: { const: kind },
  fields: { type: "array", maxItems: 20, items: kind === "settings"
   ? object({ ...field, type: { enum: ["toggle", "select", "text", "number"] }, target: { type: "string" } }, ["id", "label", "type", "target"])
   : { oneOf: ["text", "select"].map(type => object({ ...field, type: { const: type }, skill: { type: "string" }, default: string(500), ...(type === "select" ? { options: { type: "array", minItems: 1, uniqueItems: true, items: string(500, 1) } } : {}) }, ["id", "label", "type", ...(type === "select" ? ["options"] : [])])) } },
 }, ["version", "name", "slug", "description", "kind", "fields"])),
};
/** Strip only one complete surrounding fence; all content is still strictly validated. */
const modelJson = (raw: string): unknown => JSON.parse(raw.trim().replace(/^```(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n```$/, "$1"));
interface Job { request: BuildRequest; status: "building" | "error"; error?: string }
/** Jobs are memory-only; the store is the only writer. Invalid output never reserves a disk slug. */
export class TabBuilder {
 private store: CustomTabStore;
 private context: ValidationContext;
 private call: ModelCall;
 private notify: (message: string) => void;
 private jobs = new Map<string, Job>();
 private listeners = new Set<() => void>();
 constructor(store: CustomTabStore, context: ValidationContext, call: ModelCall, notify: (message: string) => void) {
  this.store = store; this.context = context; this.call = call; this.notify = notify;
 }
 setModelCall(call: ModelCall) { this.call = call; }
 subscribe(listener: () => void) { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; }
 private changed() { for (const listener of this.listeners) listener(); }
 listTabs(): BuildListing[] {
  const tabs: BuildListing[] = this.store.listTabs();
  for (const [slug, job] of this.jobs) {
   const index = tabs.findIndex(tab => tab.slug === slug);
   const listing = { slug, name: job.request.name, status: job.status, error: job.error };
   if (index < 0) tabs.push(listing); else tabs[index] = listing;
  }
  return tabs.sort((a, b) => (a.name ?? a.slug).localeCompare(b.name ?? b.slug));
 }
 nameError(name: string, ownSlug?: string): string | undefined {
  const slug = slugFromName(name);
  if (!name.trim() || [...name].length > 32) return "Name: must be a non-empty string of at most 32 characters";
  if (!isSlug(slug)) return "Name: must produce a kebab-case slug of at most 32 characters";
  if (slug !== ownSlug && this.listTabs().some(tab => tab.slug === slug)) return "Name: slug already exists";
 }
 async suggest(description: string): Promise<string[]> {
  const raw = await this.call(`Suggest exactly 3 short tab names derived from this description. Return only a JSON array of 3 distinct strings, each at most 32 characters.\nDescription: ${JSON.stringify(description)}`);
  const names: unknown = modelJson(raw);
  if (!Array.isArray(names) || names.length !== 3 || names.some(name => typeof name !== "string" || this.nameError(name)) || new Set(names.map(name => slugFromName(name))).size !== 3) throw new Error("Names: expected 3 valid, unique names");
  return names as string[];
 }
 async retry(slug: string) { const job = this.jobs.get(slug); if (job?.status === "error") await this.build(job.request); }
 async build(request: BuildRequest): Promise<void> {
  const slug = request.slug ?? slugFromName(request.name), call = this.call;
  if (this.jobs.get(slug)?.status === "building") return;
  this.jobs.set(slug, { request: { ...request }, status: "building" }); this.changed();
  try {
   const nameError = this.nameError(request.name, slug); if (nameError) throw new Error(nameError);
   const before = request.slug ? this.store.readTab(slug) : undefined;
   if (before && before.ok === false) throw new Error(before.errors.join("; "));
   const base = before?.ok ? before.value : undefined;
   if (base?.draft) throw new Error("draft: save or discard before requesting a change");
   let prompt = [
    "Build a declarative /qs:settings tab. Never produce code, commands or file operations; return only JSON.",
    `Name and slug MUST remain exactly ${JSON.stringify(request.name)} and ${JSON.stringify(slug)}.`,
    `Description / change request: ${JSON.stringify(request.description)}`,
    ...(base ? [`Current spec: ${JSON.stringify(base.spec)}`] : []),
    `JSON schema: ${JSON.stringify(TAB_JSON_SCHEMA)}`,
    "Additional validation: slug must equal slugFromName(name); unique field ids; non-blank labels/descriptions/options. Settings types must match their allowed registry target; preference defaults must match their options and skill must be installed.",
    `Allowed registry entries for kind settings: ${JSON.stringify(this.context.registry.map(entry => { const { id, type, options, label, description } = entry as typeof entry & { label?: string; description?: string }; return { id, label, type, options, description }; }))}`,
    `Installed skill names for kind preferences: ${JSON.stringify(this.context.installedSkills)}`,
   ].join("\n");
   let spec: TabSpec | undefined;
   for (let round = 0; round < 2; round++) {
    const raw = await call(prompt);
    let errors: string[];
    try {
     const checked = validateTabSpec(modelJson(raw), this.context);
     errors = checked.ok === true ? [] : checked.errors;
     if (checked.ok) {
      if (checked.value.slug !== slug || checked.value.name !== request.name) errors.push("name/slug: must match the confirmed tab identity");
      else spec = checked.value;
     }
    } catch (error) { errors = [`JSON: ${error instanceof Error ? error.message : String(error)}`]; }
    if (spec) break;
    if (round === 1) throw new Error(errors.join("; "));
    prompt += `\nInvalid response: ${JSON.stringify(raw)}\nRepair once; return only JSON. Validation errors:\n${errors.join("\n")}`;
   }
   if (base) {
    const latest = this.store.readTab(slug);
    if (latest.ok === false || latest.value.current !== base.current || latest.value.draft) throw new Error("Tab changed during build; retry from the current version.");
   }
   const result = base ? this.store.changeOnTop(slug, spec, request.description) : this.store.createDraft(spec, request.description);
   if (result.ok === false) throw new Error(result.errors.join("; "));
   this.jobs.delete(slug);
   this.notify(`Tab ${request.name} is ready to review in /qs:settings`);
  } catch (error) {
   this.jobs.set(slug, { request: { ...request }, status: "error", error: error instanceof Error ? error.message : String(error) });
  }
  this.changed();
 }
}

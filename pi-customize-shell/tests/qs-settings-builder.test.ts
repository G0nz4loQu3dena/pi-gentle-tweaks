import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { TabBuilder } from "../lib/qs-settings/builder/builder.ts";
import { CustomTabStore } from "../lib/qs-settings/custom-tabs/store.ts";
import { SETTINGS_REGISTRY } from "../lib/qs-settings/custom-tabs/registry.ts";
const spec = { version: 1, name: "Work", slug: "work", description: "Working preferences", kind: "preferences", fields: [{ id: "commits", label: "Commits", type: "text", skill: "qscommit" }] };
function setup(t: any, call: (prompt: string) => Promise<string>) {
 const home = mkdtempSync(join(tmpdir(), "qs-builder-")); t.after(() => rmSync(home, { recursive: true, force: true }));
 const context = { registry: SETTINGS_REGISTRY, installedSkills: ["qscommit"] };
 const store = new CustomTabStore(home, context), messages: string[] = [];
 const builder = new TabBuilder(store, context, call, s => messages.push(s));
 return { home, store, builder, messages };
}
function ok(r: any): any { assert.equal(r.ok, true, JSON.stringify(r)); return r.value; }
test("background build exposes Building immediately, then Draft and exact notification", async t => {
 let finish!: (s: string) => void;
 const s = setup(t, () => new Promise(resolve => { finish = resolve; }));
 const task = s.builder.build({ name: "Work", description: "Working preferences" });
 assert.equal(s.builder.listTabs()[0].status, "building"); assert.deepEqual(s.store.listTabs(), []);
 finish(JSON.stringify(spec)); await task;
 assert.equal(s.builder.listTabs()[0].status, "draft"); assert.equal(ok(s.store.readTab("work")).draft.parent, null);
 assert.deepEqual(s.messages, ["Tab Work is ready to review in /qs:settings"]);
});
test("invalid JSON gets exactly one repair containing precise errors and prompt capabilities", async t => {
 const prompts: string[] = [];
 const s = setup(t, async p => { prompts.push(p); return prompts.length === 1 ? JSON.stringify({ ...spec, fields: [{ id: "bad", label: "Bad", type: "toggle", target: "outside" }], kind: "settings" }) : JSON.stringify(spec); });
 await s.builder.build({ name: "Work", description: "Working preferences" });
 assert.equal(prompts.length, 2); assert.match(prompts[1], /fields\[0\].target: unknown setting/);
 assert.match(prompts[0], /return only JSON/); assert.match(prompts[0], /"type":"object"/); assert.match(prompts[0], /qscommit/);
 for (const entry of SETTINGS_REGISTRY) for (const value of [entry.id, entry.label, entry.type, entry.description]) assert.ok(prompts[0].includes(value));
 assert.equal(s.builder.listTabs()[0].status, "draft");
});
test("still invalid leaves disk, versions and values untouched; failed marker can retry", async t => {
 let calls = 0, valid = false;
 const s = setup(t, async () => { calls++; return valid ? JSON.stringify(spec) : "not JSON"; });
 await s.builder.build({ name: "Work", description: "Working preferences" });
 assert.equal(calls, 2); assert.equal(s.builder.listTabs()[0].status, "error"); assert.match(s.builder.listTabs()[0].error!, /JSON/);
 assert.deepEqual(s.store.listTabs(), []); assert.deepEqual(readdirSync(s.home), []);
 valid = true; await s.builder.retry("work"); assert.equal(calls, 3); assert.equal(s.builder.listTabs()[0].status, "draft");
});
test("changes include current spec and request, preserve parent and branch history", async t => {
 const prompts: string[] = []; const s = setup(t, async p => { prompts.push(p); return JSON.stringify(spec); });
 ok(s.store.createDraft(spec, "initial")); ok(s.store.saveDraft("work"));
 await s.builder.build({ name: "Work", description: "More detail", slug: "work" });
 assert.match(prompts[0], /Current spec:/); assert.match(prompts[0], /More detail/);
 assert.equal(ok(s.store.readTab("work")).draft.parent, 1); ok(s.store.saveDraft("work"));
 ok(s.store.undo("work")); assert.equal(ok(s.store.readTab("work")).current, 1);
 await s.builder.build({ name: "Work", description: "Branch", slug: "work" }); ok(s.store.saveDraft("work"));
 assert.deepEqual(ok(s.store.history("work")).map((v: any) => v.parent), [null, 1, 1]);
 ok(s.store.jumpTo("work", 2)); assert.equal(ok(s.store.readTab("work")).current, 2);
});
test("suggestions use a separate small JSON call derived from description", async t => {
 const prompts: string[] = []; const s = setup(t, async p => { prompts.push(p); return '["Work","Workflow","Preferences"]'; });
 assert.deepEqual(await s.builder.suggest("My working preferences"), ["Work", "Workflow", "Preferences"]);
 assert.equal(prompts.length, 1); assert.match(prompts[0], /My working preferences/); assert.deepEqual(s.store.listTabs(), []);
});
test("invalid change preserves the saved spec, values, current pointer and version counters", async t => {
 const s = setup(t, async () => "{broken JSON");
 ok(s.store.createDraft(spec, "initial")); ok(s.store.saveDraft("work")); ok(s.store.writeValues("work", { commits: "conventional" }));
 const before = ok(s.store.readTab("work"));
 await s.builder.build({ name: "Work", slug: "work", description: "Change commits" });
 assert.deepEqual(ok(s.store.readTab("work")), before); assert.equal(s.builder.listTabs()[0].status, "error"); assert.deepEqual(s.messages, []);
});
test("malformed JSON is repaired once before any store write", async t => {
 let calls = 0; const s = setup(t, async p => {
  assert.deepEqual(s.store.listTabs(), []); calls++;
  if (calls === 1) return "{broken JSON";
  assert.match(p, /Validation errors:\nJSON:/); return JSON.stringify(spec);
 });
 await s.builder.build({ name: "Work", description: "Working preferences" });
 assert.equal(calls, 2); assert.equal(s.store.listTabs()[0].status, "draft");
});
test("wrong identity is repaired, never written to another tab", async t => {
 const s = setup(t, async () => JSON.stringify({ ...spec, name: "Other", slug: "other" }));
 await s.builder.build({ name: "Work", description: "Working preferences" });
 assert.deepEqual(s.store.listTabs(), []); assert.match(s.builder.listTabs()[0].error!, /name|slug/);
});

test("deleted slug is available to the store and builder again", async t => {
 const s = setup(t, async () => JSON.stringify(spec));
 ok(s.store.createDraft(spec, "initial")); ok(s.store.saveDraft("work")); ok(s.store.deleteTab("work"));
 assert.equal(s.builder.nameError("Work"), undefined);
 ok(s.store.createDraft(spec, "again")); ok(s.store.saveDraft("work")); ok(s.store.deleteTab("work"));
 await s.builder.build({ name: "Work", description: "Working preferences" });
 assert.equal(s.builder.listTabs()[0].status, "draft");
 assert.equal(ok(s.store.readTab("work")).current, null);
 assert.deepEqual(ok(s.store.history("work")), []);
});
for (const fence of ["json", ""]) test(`accepts a single ${fence || "plain"} JSON fence`, async t => {
 let calls = 0;
 const s = setup(t, async () => { calls++; return "\x60\x60\x60" + fence + "\n" + JSON.stringify(spec) + "\n\x60\x60\x60"; });
 await s.builder.build({ name: "Work", description: "Working preferences" });
 assert.equal(calls, 1); assert.equal(s.builder.listTabs()[0].status, "draft");
});
for (const output of [
 "{bad", JSON.stringify({ ...spec, command: "run" }),
 JSON.stringify({ ...spec, fields: [{ id: "x", label: "X", type: "toggle", target: "outside" }], kind: "settings" }),
 JSON.stringify({ ...spec, fields: [{ id: "x", label: "X", type: "text", skill: "missing" }] }),
 JSON.stringify({ ...spec, name: "Other", slug: "other" }),
 "\x60\x60\x60json\n{}\n\x60\x60\x60\nextra",
]) test(`invalid model output is rejected twice without writes: ${output}`, async t => {
 let calls = 0; const s = setup(t, async () => { calls++; return output; });
 await s.builder.build({ name: "Work", description: "Working preferences" });
 assert.equal(calls, 2); assert.deepEqual(readdirSync(s.home), []);
 assert.deepEqual(s.store.listTabs(), []); assert.equal(s.builder.listTabs()[0].status, "error");
 assert.deepEqual(s.messages, []);
});

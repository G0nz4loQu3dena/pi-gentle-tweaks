import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { KeybindingsManager, TUI_KEYBINDINGS, visibleWidth } from "@earendil-works/pi-tui";
import settings from "../extensions/qs-settings.ts";
import { CustomTabStore } from "../lib/qs-settings/custom-tabs/store.ts";
import { SETTINGS_REGISTRY } from "../lib/qs-settings/custom-tabs/registry.ts";
const TAB = "\t", ENTER = "\r", ESC = "\x1b", DOWN = "\x1b[B", DEL = "\x1b[3~";
const spec = { version: 1, name: "Work", slug: "work", description: "Working preferences", kind: "preferences", fields: [{ id: "detail", label: "Detail", type: "text" }] };
const flush = () => new Promise<void>(resolve => setImmediate(resolve));
function ok(r: any): any { assert.equal(r.ok, true, JSON.stringify(r)); return r.value; }
async function setup(t: any, call: (prompt: string) => Promise<string> = async () => JSON.stringify(spec), width = 120) {
 const home = mkdtempSync(join(tmpdir(), "qs-wizard-")); t.after(() => rmSync(home, { recursive: true, force: true }));
 const store = new CustomTabStore(home, { registry: SETTINGS_REGISTRY, installedSkills: [] });
 const messages: any[] = [], prompts: string[] = [], frames: string[] = []; let command: any, component: any, closed = false;
 const pi: any = { registerCommand(_n: string, c: any) { command = c; }, registerShortcut() {}, getCommands: () => [{ name: "qs:settings" }], getThinkingLevel: () => "medium" };
 settings(pi, { PI_CODING_AGENT_DIR: home, GENTLE_PI_CONFIG_HOME: home });
 const ctx: any = { mode: "tui", hasUI: true, model: { provider: "fake", id: "session-model" }, thinkingLevel: "medium", modelRegistry: { streamSimple: (model: any, context: any, options: any) => {
  assert.equal(model, ctx.model); assert.equal(options.reasoning, ctx.thinkingLevel);
  const prompt = context.messages[0].content[0].text; prompts.push(prompt);
  return { result: async () => ({ stopReason: "stop", content: [{ type: "text", text: await call(prompt) }] }) };
 } }, ui: { notify: (...args: any[]) => messages.push(args), custom: async (factory: any) => {
  component = factory({ terminal: { rows: 24 }, requestRender() {} }, { fg: (_r: string, s: string) => s }, new KeybindingsManager(TUI_KEYBINDINGS), () => { closed = true; });
 } } };
 await command.handler("", ctx);
 const frame = () => { const lines = component.render(width); assert.equal(lines.length, 24); assert.ok(lines.every((s: string) => visibleWidth(s) <= width)); const text = lines.join("\n"); frames.push(text); return text; };
 const key = (data: string) => { assert.equal(closed, false); component.handleInput(data); return frame(); };
 return { home, store, messages, prompts, frames, key, frame, ctx, closed: () => closed, reopen: async () => { closed = false; await command.handler("", ctx); } };
}
test("description before name; three suggestions; exact inherited model and scope; background Draft", async t => {
 let finish!: (s: string) => void;
 const s = await setup(t, async p => p.startsWith("Suggest") ? '["Work","Workflow","Preferences"]' : new Promise(resolve => { finish = resolve; }));
 assert.match(s.key(TAB), /What should this tab do\?/);
 assert.doesNotMatch(s.frame(), /Model: inherit/);
 s.key("My working preferences"); s.key("\x1b[13;2u"); s.key("Commits");
 t.diagnostic(`Description at 120 cols:\n${s.frame()}`);
 assert.match(s.key(ENTER), /Name/); t.diagnostic(`Name at 120 cols:\n${s.frame()}`);
 assert.match(s.frame(), /ctrl\+r 3 suggestions/);
 s.key("\x12"); await flush(); const suggestions = s.frame(); for (const name of ["Work", "Workflow", "Preferences"]) assert.match(suggestions, new RegExp(name));
 s.key(DOWN); assert.match(s.key(ENTER), /Model: inherit → fake\/session-model · medium \(session model\)/);
 assert.match(s.frame(), /Scope: only qs-settings\/tabs\/workflow · nothing outside \/qs:settings/);
 t.diagnostic(`Confirmation at 120 cols:\n${s.frame()}`);
 // Pick Work instead, so the fake output agrees with the confirmed identity.
 s.key(ESC); s.key("\x01"); s.key("\x0b"); s.key("Work"); s.key(ENTER);
 assert.match(s.key(ENTER), /Work · Building…/); assert.deepEqual(s.store.listTabs(), []);
 finish(JSON.stringify(spec)); await flush(); assert.match(s.frame(), /Work · Draft/);
 assert.deepEqual(s.messages, [["Tab Work is ready to review in /qs:settings", "info"]]);
 t.diagnostic(`Draft at 120 cols:\n${s.frame()}`);
 assert.equal(s.prompts.length, 2); assert.match(s.prompts[0], /My working preferences/);
 assert.match(s.frame(), /\[ e · Change \].*\[ u · Undo \].*\[ h · History \]/);
 assert.match(s.frame(), /\[ s · Save \].*\[ x · Discard \]/);
});
test("name limits and slug collisions reject without model calls or writes", async t => {
 const s = await setup(t); ok(s.store.createDraft(spec, "initial")); ok(s.store.saveDraft("work")); await s.reopen();
 s.key(TAB); s.key(TAB); s.key("Appearance"); s.key(ENTER); s.key("Work"); assert.match(s.key(ENTER), /slug already exists/);
 s.key("\x01"); s.key("\x0b"); s.key("x".repeat(33)); assert.match(s.key(ENTER), /at most 32/);
 assert.equal(s.prompts.length, 0); assert.equal(ok(s.store.readTab("work")).current, 1); assert.equal(ok(s.store.history("work")).length, 1);
});
for (const step of [0, 1, 2]) test(`escape at wizard step ${step + 1} leaves disk untouched`, async t => {
 const s = await setup(t); s.key(TAB); if (step > 0) { s.key("Appearance"); s.key(ENTER); } if (step > 1) { s.key("Work"); s.key(ENTER); }
 for (let n = 0; n <= step; n++) s.key(ESC);
 assert.deepEqual(s.store.listTabs(), []); assert.deepEqual(readdirSync(s.home), []); assert.equal(s.prompts.length, 0);
 s.key(ESC); assert.equal(s.closed(), true);
});
test("custom actions: save, change on top, history jump and branch, undo, discard, confirmed delete", async t => {
 const s = await setup(t); ok(s.store.createDraft(spec, "initial")); ok(s.store.saveDraft("work")); await s.reopen(); s.key(TAB);
 assert.match(s.key("e"), /What should change\?/); s.key("More detail"); s.key(ENTER);
 assert.match(s.frame(), /Model: inherit/); s.key(ENTER); await flush();
 assert.equal(ok(s.store.readTab("work")).draft.parent, 1); s.key("s"); assert.equal(ok(s.store.readTab("work")).current, 2);
 assert.match(s.key("h"), /initial/); assert.match(s.frame(), /More detail/); s.key(ENTER); assert.equal(ok(s.store.readTab("work")).current, 1);
 s.key("e"); s.key("Branch request"); s.key(ENTER); s.key(ENTER); await flush(); s.key("s");
 assert.deepEqual(ok(s.store.history("work")).map((v: any) => v.parent), [null, 1, 1]);
 s.key("u"); assert.equal(ok(s.store.readTab("work")).current, 1);
 s.key("e"); s.key("Discard this"); s.key(ENTER); s.key(ENTER); await flush(); s.key("x");
 assert.equal(ok(s.store.readTab("work")).draft, null); assert.equal(ok(s.store.history("work")).length, 3);
 assert.match(s.key(DEL), /Delete Work\?/); s.key(ESC); assert.equal(s.store.listTabs().length, 1);
 s.key(DEL); s.key(ENTER); assert.deepEqual(s.store.listTabs(), []);
});
test("failed build shows error and retry; jobs survive closing and reopening the overlay", async t => {
 let valid = false; const s = await setup(t, async () => valid ? JSON.stringify(spec) : "bad JSON");
 s.key(TAB); s.key("Working preferences"); s.key(ENTER); s.key("Work"); s.key(ENTER); s.key(ENTER); await flush();
 assert.match(s.frame(), /JSON/); assert.deepEqual(s.store.listTabs(), []); assert.equal(s.prompts.length, 2);
 valid = true; s.key("r"); s.key(ESC); await flush(); await s.reopen(); s.key(TAB); assert.match(s.frame(), /Draft/);
 assert.equal(s.prompts.length, 3); s.key("x"); assert.deepEqual(s.store.listTabs(), []);
});
test("inherit resolves the current session model at confirmation, not the overlay's opening model", async t => {
 const s = await setup(t); s.key(TAB); s.key("Working preferences"); s.key(ENTER); s.key("Work");
 s.ctx.model = { provider: "new-provider", id: "new-session-model" }; s.ctx.thinkingLevel = "high";
 assert.match(s.key(ENTER), /Model: inherit → new-provider\/new-session-model · high \(session model\)/);
 s.key(ENTER); await flush(); assert.match(s.frame(), /Work · Draft/); assert.equal(s.prompts.length, 1);
});
test("back retains the description; invalid long description stays editable", async t => {
 const s = await setup(t); s.key(TAB); s.key("Appearance"); s.key(ENTER); s.key(ESC);
 assert.match(s.frame(), /Appearance/); s.key(ENTER); assert.match(s.frame(), /Name/);
 s.key(ESC); s.key("\x01"); s.key("\x0b"); s.key("x".repeat(501)); assert.match(s.key(ENTER), /at most 500/);
 s.key("\x7f"); assert.match(s.key(ENTER), /Name/); assert.deepEqual(s.store.listTabs(), []);
});
for (const width of [20, 45, 70]) test(`wizard fits ${width} columns`, async t => {
 const s = await setup(t, undefined, width); s.key(TAB); s.key("Appearance"); s.key(ENTER); s.key("Work"); s.key(ENTER); s.key(ESC); s.key(ESC); s.key(ESC);
});

test("typing a name beginning with r never requests suggestions", async t => {
 const s = await setup(t); s.key(TAB); s.key("Working preferences"); s.key(ENTER);
 s.key("r"); s.key("outines");
 assert.match(s.key(ENTER), /Scope: only qs-settings\/tabs\/routines/);
 assert.equal(s.prompts.length, 0); assert.deepEqual(s.store.listTabs(), []);
});

import { syncBuiltinESMExports } from "node:module";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import fs from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { stripVTControlCharacters } from "node:util";
import { KeybindingsManager, TUI_KEYBINDINGS, visibleWidth } from "@earendil-works/pi-tui";
import settings from "../extensions/qs-settings.ts";
import { CustomTabStore } from "../lib/qs-settings/custom-tabs/store.ts";
import { SETTINGS_REGISTRY } from "../lib/qs-settings/custom-tabs/registry.ts";
const TAB = "\t", BACK = "\x1b[Z", ENTER = "\r", ESC = "\x1b", DOWN = "\x1b[B", RIGHT = "\x1b[C", LEFT = "\x1b[D";
const shell = { version: 1, name: "Shell", slug: "shell", kind: "settings", description: "Appearance", fields: [
 { id: "mark", label: "Banner mark", type: "toggle", target: "banner.showRose", help: "Show the startup mark" },
 { id: "theme", label: "Theme", type: "select", target: "pi.theme" },
] };
const prefs = { version: 1, name: "Commits", slug: "commits", kind: "preferences", description: "Personal workflow", fields: [
 { id: "message", label: "Commit message", type: "text", default: "", skill: "qscommit", help: "How to write commits" },
 { id: "style", label: "Style", type: "select", options: ["short", "long"], default: "short" },
] };
function ok(r: any): any { assert.equal(r.ok, true, JSON.stringify(r)); return r.value; }
function setup(t: any) {
 const home = mkdtempSync(join(tmpdir(), "qs-tabs-view-"));
 t.after(() => rmSync(home, { recursive: true, force: true }));
 const store = new CustomTabStore(home, { registry: SETTINGS_REGISTRY, installedSkills: ["qscommit"] });
 function add(spec: any, draft = false) { ok(store.createDraft(spec, "initial")); if (!draft) ok(store.saveDraft(spec.slug)); }
 async function run(keys: string[], width = 120, rows = 24) {
  const frames: string[] = [], messages: any[] = []; let command: any;
  const pi: any = { registerCommand(_n: string, c: any) { command = c; }, registerShortcut() {}, getCommands: () => [{ name: "qs:settings" }, { name: "skill:qscommit", source: "skill" }] };
  settings(pi, { PI_CODING_AGENT_DIR: home, GENTLE_PI_CONFIG_HOME: home });
  await command.handler("", { mode: "tui", hasUI: true, ui: { notify: (...a: any[]) => messages.push(a), custom: async (factory: any) => {
   let closed = false;
   const component = await factory({ terminal: { rows }, requestRender() {} }, { fg: (_r: string, s: string) => s }, new KeybindingsManager(TUI_KEYBINDINGS), () => { closed = true; });
   const frame = () => { const lines = component.render(width); assert.equal(lines.length, rows); assert.ok(lines.every((s: string) => visibleWidth(s) <= width)); frames.push(lines.join("\n")); };
   frame(); for (const key of keys) { assert.equal(closed, false); component.handleInput(key); frame(); } assert.equal(closed, true);
  } } });
  return { frames, messages };
 }
 return { home, store, add, run };
}
test("visual + is never a tab stop; n alone opens the wizard", async t => {
 const s = setup(t);
 let r = await s.run([TAB, BACK, "n", ESC, ESC]);
 assert.match(r.frames[0], /Shortcuts.*\+/);
 assert.doesNotMatch(r.frames[0].split("\n")[1], /\+ n/);
 for (const frame of r.frames.slice(0, 3)) { assert.match(frame, /\[ Shortcuts \]/); assert.doesNotMatch(frame, /What should this tab do\?/); }
 assert.match(r.frames[3], /What should this tab do\?/);
 s.add(shell); s.add(prefs, true);
 writeFileSync(join(s.home, "qs-settings/tabs/shell/current"), "broken");
 r = await s.run([TAB, RIGHT, RIGHT, BACK, LEFT, TAB, TAB, TAB, TAB, "n", ESC, ESC]);
 assert.match(r.frames[0], /Shortcuts.*Commits.*Draft.*shell.*!.*\+/);
 for (const index of [1, 5, 8]) assert.match(r.frames[index], /Commit message.*qscommit/);
 for (const index of [2, 4, 6, 9]) assert.match(r.frames[index], /current/);
 for (const index of [3, 7]) assert.match(r.frames[index], /\[ Shortcuts \]/);
 for (const frame of r.frames.slice(0, 10)) assert.doesNotMatch(frame, /What should this tab do\?/);
 assert.match(r.frames[10], /What should this tab do\?/);
});

function stripRows(frame: string) { return frame.split("\n").slice(1, 3).map(row => stripVTControlCharacters(row).slice(2, -2)); }
function expectedStrip(strip: string, start: number, length: number, width = 120) {
 const inner = width - 4;
 return [strip.padEnd(inner), "─".repeat(start) + "━".repeat(length) + "─".repeat(inner - start - length)];
}
test("Shortcuts strip shows only + and underlines the complete bracketed label", async t => {
 const s = setup(t), r = await s.run([ESC]);
 assert.deepEqual(stripRows(r.frames[0]), expectedStrip("  [ Shortcuts ]    +  ", 2, 13));
 assert.match(r.frames[0], /n new tab/);
 assert.deepEqual(r.messages, []);
});
test("first, middle and last real tabs underline exactly their own rendered label", async t => {
 const s = setup(t); s.add(shell); s.add(prefs);
 const r = await s.run([TAB, TAB, TAB, ESC]);
 const expected = [
  expectedStrip("  [ Shortcuts ]    Commits    Shell    +  ", 2, 13),
  expectedStrip("  Shortcuts    [ Commits ]    Shell    +  ", 15, 11),
  expectedStrip("  Shortcuts    Commits    [ Shell ]    +  ", 26, 9),
 ];
 for (let i = 0; i < 3; i++) assert.deepEqual(stripRows(r.frames[i]), expected[i]);
 assert.deepEqual(stripRows(r.frames[3]), expected[0]);
 assert.deepEqual(r.messages, []);
});
for (const width of [20, 12, 8]) test(`narrow strip scrolls and clips underline with the active label at ${width}`, async t => {
 const s = setup(t); s.add(shell); s.add(prefs);
 const r = await s.run([TAB, TAB, ESC], width);
 const labels = ["[ Shortcuts ]", "[ Commits ]", "[ Shell ]"];
 for (let i = 0; i < 3; i++) {
  const inner = width - 4, label = labels[i];
  const strip = `  ${label}`.padEnd(inner).slice(0, inner - 1) + "…";
  assert.deepEqual(stripRows(r.frames[i]), expectedStrip(strip, 2, Math.min(label.length, inner - 2), width));
 }
 assert.deepEqual(r.messages, []);
});

test("n belongs to inline text editing, not new-tab navigation", async t => {
 const s = setup(t); s.add(prefs);
 const r = await s.run([TAB, ENTER, "n", ENTER, "s", ESC]);
 assert.deepEqual(ok(s.store.readValues("commits")), { message: "n", style: "short" });
 assert.ok(r.frames.every(frame => !frame.includes("What should this tab do?")));
 assert.equal((r.frames[1].match(/n new tab/g) ?? []).length, 1);
});
test("settings toggle and select save registry targets and both Pi files", async t => {
 const s = setup(t); s.add(shell);
 writeFileSync(join(s.home, "gentle-tweaks.json"), JSON.stringify({ settings: { values: { theme: "dark" } }, sibling: true }));
 const r = await s.run([TAB, " ", DOWN, ENTER, DOWN, ENTER, "s", ESC]);
 assert.match(r.frames[1], /Banner mark/); assert.match(r.frames[2], /Unsaved/);
 assert.equal(JSON.parse(readFileSync(join(s.home, "banner.json"), "utf8")).showRose, false);
 const disk = JSON.parse(readFileSync(join(s.home, "settings.json"), "utf8"));
 const enforcing = JSON.parse(readFileSync(join(s.home, "gentle-tweaks.json"), "utf8"));
 assert.equal(disk.theme, enforcing.settings.values.theme); assert.notEqual(disk.theme, "dark"); assert.equal(enforcing.sibling, true);
 assert.match(r.frames.at(-1)!, /Run \/reload to apply/); assert.doesNotMatch(r.frames.at(-1)!, /Unsaved/);
 t.diagnostic(`Settings 120 columns:\n${r.frames.at(-1)}`);
});
test("preferences inline edit, cancel, select, reset and save only values", async t => {
 const s = setup(t); s.add(prefs);
 const r = await s.run([TAB, ENTER, "Use conventional commits", ENTER, DOWN, ENTER, DOWN, ENTER, "s", ENTER, ESC, ESC]);
 assert.deepEqual(ok(s.store.readValues("commits")), { message: "Use conventional commits", style: "long" });
 assert.equal(existsSync(join(s.home, "settings.json")), false);
 assert.match(r.frames.at(-1)!, /qscommit/); assert.match(r.frames.at(-1)!, /Saved/);
 t.diagnostic(`Preferences 120 columns:\n${r.frames.at(-1)}`);
 await s.run([TAB, ENTER, "discard", ENTER, "r", "s", ESC]);
 assert.deepEqual(ok(s.store.readValues("commits")), { message: "Use conventional commits", style: "long" });
});
test("failed apply reports rollback, remains Unsaved, and preserves files and counters", async t => {
 const s = setup(t); s.add(shell);
 const history = ok(s.store.history("shell"));
 const owner = { settings: { values: { theme: "dark" } } };
 writeFileSync(join(s.home, "gentle-tweaks.json"), JSON.stringify(owner));
 writeFileSync(join(s.home, "settings.json"), JSON.stringify({ theme: "dark" }));
 const rename = fs.renameSync; let failed = false;
 t.after(() => { t.mock.restoreAll(); syncBuiltinESMExports(); });
 t.mock.method(fs, "renameSync", (from: any, to: any) => {
  if (!failed && to === join(s.home, "settings.json")) { failed = true; throw new Error("injected"); }
  return rename(from, to);
 });
 syncBuiltinESMExports();
 const r = await s.run([TAB, "s", ESC]);
 assert.match(r.frames.at(-1)!, /Unsaved/); assert.match(r.frames.at(-1)!, /rolled back/);
 assert.equal(r.messages.at(-1)[1], "error");
 assert.deepEqual(JSON.parse(readFileSync(join(s.home, "gentle-tweaks.json"), "utf8")), owner);
 assert.deepEqual(JSON.parse(readFileSync(join(s.home, "settings.json"), "utf8")), { theme: "dark" });
 assert.equal(existsSync(join(s.home, "banner.json")), false);
 assert.deepEqual(ok(s.store.history("shell")), history);
});

test("tab switching preserves independent unsaved forms and editor owns tab/arrows", async t => {
 const s = setup(t); s.add(prefs); s.add(shell);
 const r = await s.run([TAB, ENTER, "pending", RIGHT, ESC, ENTER, "pending", ENTER, TAB, BACK, ESC]);
 assert.match(r.frames[4], /Commit message/);
 assert.match(r.frames.at(-1)!, /pending/); assert.match(r.frames.at(-1)!, /Unsaved/);
 assert.deepEqual(ok(s.store.readValues("commits")), {});
});

test("invalid inline value leaves stored values and history unchanged", async t => {
 const s = setup(t); s.add(prefs); const before = ok(s.store.readValues("commits")), history = ok(s.store.history("commits"));
 const r = await s.run([TAB, ENTER, "x".repeat(501), ENTER, ESC, ESC]);
 assert.match(r.frames.at(-3)!, /at most 500 characters/); assert.deepEqual(ok(s.store.readValues("commits")), before); assert.deepEqual(ok(s.store.history("commits")), history);
});
for (const width of [120, 70]) test(`Draft footer rows and spacing at ${width}`, async t => {
 const s = setup(t); s.add(prefs, true);
 const before = ok(s.store.readTab("commits"));
 const r = await s.run([TAB, ESC], width);
 const rows = r.frames[1].split("\n").slice(1, -1).map(row => row.slice(2, -2).trimEnd());
 const first = rows.findIndex(row => row.startsWith("[ s · Save ]"));
 t.diagnostic(`Draft ${width} bottom:\n${rows.slice(Math.max(0, first - 2)).join("\n")}`);
 const action = width === 120
  ? ["[ s · Save ]  [ x · Discard ]  [ e · Change ]  [ u · Undo ]  [ h · History ]  [ r · Reset ]".padEnd(width - 4 - "Draft · Unsaved".length) + "Draft · Unsaved"]
  : ["[ s · Save ]  [ x · Discard ]  [ e · Change ]  [ u · Undo ]", "[ h · History ]  [ r · Reset ]".padEnd(width - 4 - "Draft · Unsaved".length) + "Draft · Unsaved"];
 assert.deepEqual(rows.slice(first, first + action.length), action);
 assert.equal(rows[first - 1], "");
 const tail = rows.slice(first + action.length);
 assert.deepEqual(tail, width === 120 ? ["", "↑↓ field  enter edit  space toggle  s save  r reset  del delete  tab/←→ tabs  n new tab  esc close", "", "Draft: s saves the definition; x discards. Esc closes without discarding this draft."] : ["", "↑↓ field  enter edit  space toggle  s save  r reset  del delete", "tab/←→ tabs  n new tab  esc close", "", "Draft: s saves the definition; x discards. Esc closes without", "discarding this draft."]);
 assert.deepEqual(ok(s.store.readTab("commits")), before);
 assert.deepEqual(r.messages, []);
});

for (const width of [120, 70]) test(`saved form footer preserves status and reset at ${width}`, async t => {
 const s = setup(t); s.add(prefs);
 const r = await s.run([TAB, ENTER, "pending", ENTER, "r", ESC], width);
 const actionRows = (frame: string) => frame.split("\n").filter(row => /\[ s · Save \]|Saved|Unsaved/.test(row));
 assert.match(actionRows(r.frames[1]).at(-1)!, /Saved │$/);
 assert.match(actionRows(r.frames[4]).at(-1)!, /Unsaved │$/);
 assert.match(actionRows(r.frames[5]).at(-1)!, /Saved │$/);
 assert.match(r.frames[5], /Values reset\./);
 assert.deepEqual(ok(s.store.readValues("commits")), {});
});

test("custom footer gaps yield before hiding complete fields on short heights", async t => {
 const s = setup(t); s.add(prefs, true);
 const r = await s.run([TAB, ESC], 70, 16);
 const rows = r.frames[1].split("\n").slice(1, -1).map(row => row.slice(2, -2).trimEnd());
 const first = rows.findIndex(row => row.startsWith("[ s · Save ]"));
 assert.match(r.frames[1], /Commit message/);
 assert.match(r.frames[1], /Style/);
 assert.equal(rows[first + 2].startsWith("↑↓ field"), true);
 assert.equal(rows.at(-1), "discarding this draft.");
});

for (const width of [20, 45, 70]) test(`custom form has no overflow at ${width}`, async t => {
 const s = setup(t); s.add(prefs); const r = await s.run([TAB, ENTER, "some text", ENTER, DOWN, ENTER, ESC, ESC], width);
 assert.match(r.frames[1], /Saved/); assert.match(r.frames[4], /Unsaved/);
 assert.match(r.frames[1], /\[ s · Save \]/); assert.match(r.frames[1], /\[ r · Reset \]/);
});

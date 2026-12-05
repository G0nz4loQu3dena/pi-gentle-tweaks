import { syncBuiltinESMExports } from "node:module";
import { createHash } from "node:crypto";
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import fs from "node:fs";
import { join } from "node:path";
import { validateTabSpec, validateValues, slugFromName } from "../lib/qs-settings/custom-tabs/schema.ts";
import { SETTINGS_REGISTRY, readSetting, writeSetting } from "../lib/qs-settings/custom-tabs/registry.ts";
import * as registry from "../lib/qs-settings/custom-tabs/registry.ts";
import { CustomTabStore } from "../lib/qs-settings/custom-tabs/store.ts";

const context = { registry: SETTINGS_REGISTRY, installedSkills: ["qscommit"] };
const preferences = () => ({ version: 1, name: "My preferences", slug: "my-preferences", description: "Personal choices", kind: "preferences", fields: [{ type: "text", id: "commits", label: "Commits", skill: "qscommit", default: "Use my skill" }] });
const settings = () => ({ version: 1, name: "Shell", slug: "shell", description: "Shell options", kind: "settings", fields: [{ type: "select", id: "color", label: "Color", target: "banner.color" }] });
function scratch(t: any) { const dir = mkdtempSync(join(tmpdir(), "qs-custom-tabs-")); t.after(() => rmSync(dir, { recursive: true, force: true })); return dir; }
function ok(result: any) { assert.equal(result.ok, true, JSON.stringify(result)); return result.value; }
function error(spec: unknown, message: string) { assert.deepEqual(validateTabSpec(spec, context), { ok: false, errors: [message] }); }

test("batch validates all inputs and preflights every target before writing", t => {
 const dir = scratch(t), location = { agentDir: dir, configHome: dir };
 ok(writeSetting("banner.showRose", true, location));
 const before = readFileSync(join(dir, "banner.json"), "utf8");
 const batch = (registry as any).writeSettings;
 assert.equal(typeof batch, "function", "registry must expose validated batch writes");
 assert.deepEqual(batch({ "banner.showRose": false, "pi.theme": "invalid" }, location), { ok: false, errors: ["target.pi.theme: must be one of the options"] });
 assert.equal(readFileSync(join(dir, "banner.json"), "utf8"), before);
 writeFileSync(join(dir, "settings.json"), "{broken");
 assert.equal(batch({ "banner.showRose": false, "pi.theme": "dark" }, location).ok, false);
 assert.equal(readFileSync(join(dir, "banner.json"), "utf8"), before);
 assert.equal(readFileSync(join(dir, "settings.json"), "utf8"), "{broken");
 writeFileSync(join(dir, "settings.json"), "{}");
 ok(batch({ "banner.showRose": false, "pi.theme": "dark" }, location));
 assert.equal(ok(readSetting("banner.showRose", location)), false);
 assert.equal(ok(readSetting("pi.theme", location)), "dark");
});

test("batch rolls back partial Pi and prior field writes; rollback failures are explicit", t => {
 const dir = scratch(t), location = { agentDir: dir, configHome: dir };
 const owner = { settings: { values: { theme: "dark" } }, sibling: true };
 writeFileSync(join(dir, "gentle-tweaks.json"), JSON.stringify(owner));
 writeFileSync(join(dir, "settings.json"), JSON.stringify({ theme: "dark", sibling: true }));
 const rename = fs.renameSync;
 let failed = false, denyRollback = false;
 t.after(() => { t.mock.restoreAll(); syncBuiltinESMExports(); });
 t.mock.method(fs, "renameSync", (from: any, to: any) => {
  if (to === join(dir, "settings.json") && !failed) { failed = true; throw new Error("injected write failure"); }
  if (denyRollback && failed && to === join(dir, "gentle-tweaks.json")) throw new Error("injected rollback failure");
  return rename(from, to);
 });
 syncBuiltinESMExports();
 const batch = (registry as any).writeSettings;
 let result = batch({ "banner.showRose": false, "pi.theme": "light" }, location);
 assert.equal(result.ok, false); assert.match(result.errors.join("; "), /Changes rolled back; nothing saved/);
 assert.deepEqual(JSON.parse(readFileSync(join(dir, "gentle-tweaks.json"), "utf8")), owner);
 assert.deepEqual(JSON.parse(readFileSync(join(dir, "settings.json"), "utf8")), { theme: "dark", sibling: true });
 assert.equal(existsSync(join(dir, "banner.json")), false);
 failed = false; denyRollback = true;
 result = batch({ "pi.theme": "light" }, location);
 assert.equal(result.ok, false); assert.match(result.errors.join("; "), /Rollback failed for .*gentle-tweaks.json/);
 assert.doesNotMatch(result.errors.join("; "), /nothing saved/);
});

test("validator accepts both kinds and installed skill; registry owns settings options", () => {
	ok(validateTabSpec(preferences(), context)); ok(validateTabSpec(settings(), context));
	assert.equal(slugFromName("My preferences"), "my-preferences");
	error({ ...settings(), fields: [{ ...settings().fields[0], options: ["pink"] }] }, "fields[0].options: unknown key");
});
test("validator reports exact paths for target, type, skill, ids, count and keys", () => {
	error({ ...settings(), fields: [{ ...settings().fields[0], target: "arbitrary" }] }, "fields[0].target: unknown setting");
	error({ ...settings(), fields: [{ ...settings().fields[0], type: "toggle" }] }, "fields[0].type: must match target type select");
	error({ ...preferences(), fields: [{ ...preferences().fields[0], skill: "absent" }] }, "fields[0].skill: unknown installed skill");
	error({ ...preferences(), fields: [preferences().fields[0], preferences().fields[0]] }, "fields[1].id: duplicate id");
	error({ ...preferences(), fields: Array.from({ length: 21 }, (_, i) => ({ type: "text", id: `f${i}`, label: "Field" })) }, "fields: must contain at most 20 fields");
	error({ ...preferences(), command: "evil" }, "command: unknown key");
	error({ ...preferences(), slug: "../escape" }, "slug: must equal name-derived slug my-preferences");
});
test("validator enforces string boundaries and preference selects", () => {
	for (const [key, max] of [["name", 32], ["description", 500]] as const) error({ ...preferences(), [key]: "a".repeat(max + 1) }, `${key}: must be a non-empty string of at most ${max} characters`);
	for (const [key, max] of [["label", 40], ["help", 120], ["default", 500]] as const) error({ ...preferences(), fields: [{ ...preferences().fields[0], [key]: "a".repeat(max + 1) }] }, `fields[0].${key}: must be a ${key === "label" ? "non-empty " : ""}string of at most ${max} characters`);
	const spec = { ...preferences(), fields: [{ type: "select", id: "choice", label: "Choice", options: ["yes", "no"], default: "yes" }] };
	ok(validateTabSpec(spec, context));
	error({ ...spec, fields: [{ ...spec.fields[0], default: "other" }] }, "fields[0].default: must be one of the options");
	ok(validateValues(ok(validateTabSpec(spec, context)), { choice: "no" }, context.registry));
	assert.deepEqual(validateValues(ok(validateTabSpec(spec, context)), { choice: "other" }, context.registry), { ok: false, errors: ["values.choice: must be one of the options"] });
});
test("registry reads defaults and roundtrips every entry without losing siblings", t => {
	const dir = scratch(t), target = { agentDir: dir, configHome: dir };
	assert.ok(SETTINGS_REGISTRY.length > 0);
	for (const entry of SETTINGS_REGISTRY) {
		const before = ok(readSetting(entry.id, target));
		const next = entry.type === "toggle" ? !before : entry.options!.find(value => value !== before)!;
		const siblings = SETTINGS_REGISTRY.filter(other => other.file === entry.file && other.id !== entry.id).map(other => [other.id, ok(readSetting(other.id, target))] as const);
		ok(writeSetting(entry.id, next, target)); assert.equal(ok(readSetting(entry.id, target)), next);
		for (const [id, value] of siblings) assert.equal(ok(readSetting(id, target)), value, `${entry.id} must preserve ${id}`);
		const bytes = readFileSync(join(dir, entry.file), "utf8");
		assert.equal(writeSetting(entry.id, "invalid", target).ok, false);
		assert.equal(readFileSync(join(dir, entry.file), "utf8"), bytes);
	}
	writeFileSync(join(dir, "banner.json"), "{broken");
	assert.equal(readSetting("banner.color", target).ok, false);
	assert.equal(writeSetting("banner.color", "pink", target).ok, false);
	assert.equal(readFileSync(join(dir, "banner.json"), "utf8"), "{broken");
	const extended = JSON.stringify({ showRose: true, showTextLogo: true, color: "pink", future: true });
	writeFileSync(join(dir, "banner.json"), extended);
	assert.equal(writeSetting("banner.color", "cyan", target).ok, false);
	assert.equal(readFileSync(join(dir, "banner.json"), "utf8"), extended);
});
test("store drafts, branches, undo, jump and ordered immutable history", t => {
	const dir = scratch(t), store = new CustomTabStore(dir, context), slug = "my-preferences";
	ok(store.createDraft(preferences(), "first"));
	assert.equal(store.listTabs()[0].status, "draft"); assert.deepEqual(ok(store.history(slug)), []);
	ok(store.saveDraft(slug));
	ok(store.changeOnTop(slug, { ...preferences(), description: "second" }, "second"));
	assert.equal(ok(store.readTab(slug)).spec.description, "Personal choices");
	ok(store.saveDraft(slug)); ok(store.undo(slug));
	assert.equal(ok(store.readTab(slug)).current, 1);
	ok(store.changeOnTop(slug, { ...preferences(), description: "branch" }, "branch")); ok(store.saveDraft(slug));
	assert.deepEqual(ok(store.history(slug)).map((v: any) => [v.version, v.parent, v.request]), [[1, null, "first"], [2, 1, "second"], [3, 1, "branch"]]);
	ok(store.jumpTo(slug, 2)); assert.equal(ok(store.readTab(slug)).spec.description, "second");
	const history = ok(store.history(slug)); assert.ok(history.every((v: any) => !Number.isNaN(Date.parse(v.createdAt))));
	assert.equal(store.jumpTo(slug, 999).ok, false); assert.equal(ok(store.readTab(slug)).current, 2);
	assert.equal(existsSync(join(dir, "qs-settings/tabs", slug, "v3.json")), true);
});
test("discard and delete hide tabs without deleting version data", t => {
	const dir = scratch(t), store = new CustomTabStore(dir, context), slug = "my-preferences";
	ok(store.createDraft(preferences(), "initial")); ok(store.discardDraft(slug)); assert.deepEqual(store.listTabs(), []);
	ok(store.createDraft(preferences(), "initial")); ok(store.saveDraft(slug));
	ok(store.changeOnTop(slug, preferences(), "discard")); ok(store.discardDraft(slug));
	assert.equal(ok(store.history(slug)).length, 1);
	ok(store.deleteTab(slug)); assert.deepEqual(store.listTabs(), []);
	assert.equal(existsSync(join(dir, "qs-settings/tabs", slug, "v1.json")), true);
	assert.equal(store.readTab(slug).ok, false);
});
test("values validated against current spec, rejected writes leave values/history unchanged", t => {
	const dir = scratch(t), store = new CustomTabStore(dir, context), slug = "my-preferences";
	ok(store.createDraft(preferences(), "initial")); ok(store.saveDraft(slug));
	ok(store.writeValues(slug, { commits: "Custom" })); assert.deepEqual(ok(store.readValues(slug)), { commits: "Custom" });
	const history = ok(store.history(slug));
	for (const values of [{ commits: "x".repeat(501) }, { unknown: "x" }, { commits: false }]) assert.equal(store.writeValues(slug, values).ok, false);
	assert.deepEqual(ok(store.readValues(slug)), { commits: "Custom" }); assert.deepEqual(ok(store.history(slug)), history);
	assert.equal(store.createDraft({ ...preferences(), slug: "../escape" }, "bad").ok, false);
	ok(store.createDraft(settings(), "settings")); ok(store.saveDraft("shell")); ok(store.writeValues("shell", { color: "pink" }));
	assert.equal(store.writeValues("shell", { color: "bad" }).ok, false);
});
test("field boundaries, numeric settings and invalid shape are deterministic", () => {
	const registry = [{ id: "test.number", type: "number" }, { id: "test.toggle", type: "toggle" }, { id: "test.text", type: "text" }] as const;
	const spec = ok(validateTabSpec({ ...settings(), fields: registry.map((entry, i) => ({ id: `f${i}`, label: "a".repeat(40), help: "a".repeat(120), type: entry.type, target: entry.id })) }, { ...context, registry }));
	ok(validateValues(spec, { f0: 0, f1: false, f2: "a".repeat(500) }, registry));
	assert.deepEqual(validateValues(spec, { f0: Infinity, f1: "false", f2: "a".repeat(501) }, registry), { ok: false, errors: ["values.f0: must be a finite number", "values.f1: must be a boolean", "values.f2: must be a string of at most 500 characters"] });
	ok(validateTabSpec({ ...preferences(), name: "a".repeat(32), slug: "a".repeat(32), description: "a".repeat(500), fields: [{ type: "text", id: "text", label: "a".repeat(40), help: "a".repeat(120), default: "a".repeat(500) }] }, context));
	assert.equal(validateTabSpec(null, context).ok, false);
	assert.equal(validateTabSpec({ ...preferences(), fields: [{ type: "select", id: "f", label: "F", options: ["a", "a"] }] }, context).ok, false);
});
test("spec transitions retain compatible values and rejected drafts do not consume versions", t => {
	const dir = scratch(t), store = new CustomTabStore(dir, context), slug = "my-preferences";
	ok(store.createDraft(preferences(), "first")); ok(store.saveDraft(slug)); ok(store.writeValues(slug, { commits: "Kept" }));
	assert.equal(store.changeOnTop(slug, { ...preferences(), forbidden: true }, "invalid").ok, false);
	assert.equal(ok(store.readTab(slug)).draft, null); assert.equal(ok(store.history(slug)).length, 1);
	ok(store.changeOnTop(slug, { ...preferences(), fields: [...preferences().fields, { type: "text", id: "new", label: "New" }] }, "extend"));
	assert.equal(store.undo(slug).ok, false); ok(store.saveDraft(slug));
	assert.deepEqual(ok(store.readValues(slug)), { commits: "Kept" });
	ok(store.changeOnTop(slug, { ...preferences(), fields: [] }, "remove")); ok(store.saveDraft(slug));
	assert.deepEqual(ok(store.readValues(slug)), {});
	assert.deepEqual(ok(store.history(slug)).map((entry: any) => entry.version), [1, 2, 3]);
});
test("corrupt persisted files surface broken status without throwing", t => {
	for (const file of ["current", "history.json", "v1.json", "draft.json", "values.json"]) {
		const dir = scratch(t), store = new CustomTabStore(dir, context);
		ok(store.createDraft(preferences(), "initial")); ok(store.saveDraft("my-preferences"));
		writeFileSync(join(dir, "qs-settings/tabs/my-preferences", file), "{broken");
		assert.equal(store.listTabs()[0].status, "broken", file);
		assert.match(store.listTabs()[0].error!, new RegExp(file.replace(".", "\\.")));
		assert.equal(store.readTab("my-preferences").ok, false);
	}
});

test("read and delete refuse path escapes without writes", t => {
 const dir = scratch(t), store = new CustomTabStore(dir, context);
 for (const slug of ["../x", "/abs", "a/b", ".."]) {
  assert.deepEqual(store.readTab(slug), { ok: false, errors: ["slug: must be kebab-case"] });
  assert.deepEqual(store.deleteTab(slug), { ok: false, errors: ["slug: must be kebab-case"] });
 }
 assert.deepEqual(fs.readdirSync(dir), []);
});
test("symlinked tabs root is refused without touching its target", t => {
 const dir = scratch(t), target = scratch(t);
 fs.mkdirSync(join(dir, "qs-settings")); fs.symlinkSync(target, join(dir, "qs-settings/tabs"));
 const store = new CustomTabStore(dir, context);
 assert.equal(store.createDraft(preferences(), "initial").ok, false);
 assert.equal(store.readTab("my-preferences").ok, false);
 assert.equal(store.deleteTab("my-preferences").ok, false);
 assert.match(store.listTabs()[0].error!, /symlinks are not supported/);
 assert.deepEqual(fs.readdirSync(target), []);
});
test("config writes are two-space JSON with a trailing newline and preserve siblings", t => {
 const dir = scratch(t), location = { agentDir: dir, configHome: dir };
 writeFileSync(join(dir, "settings.json"), '{"sibling":{"keep":true}}');
 writeFileSync(join(dir, "gentle-tweaks.json"), '{"settings":{"values":{}},"sibling":true}');
 for (const id of ["pi.theme", "banner.color", "visual.density"]) {
  ok(writeSetting(id, id === "pi.theme" ? "dark" : id === "banner.color" ? "pink" : "compact", location));
 }
 for (const file of ["settings.json", "gentle-tweaks.json", "banner.json", "visual-customization.json"]) {
  const raw = readFileSync(join(dir, file), "utf8");
  assert.equal(raw, JSON.stringify(JSON.parse(raw), null, 2) + "\n", file);
 }
 assert.deepEqual(JSON.parse(readFileSync(join(dir, "settings.json"), "utf8")).sibling, { keep: true });
 assert.equal(JSON.parse(readFileSync(join(dir, "gentle-tweaks.json"), "utf8")).sibling, true);
});
test("rollback restores exact bytes and never attempts untouched files", t => {
 const dir = scratch(t), location = { agentDir: dir, configHome: dir };
 const originals = { "gentle-tweaks.json": '{ "settings": { "values": {} }, "sibling": 1 }\n', "settings.json": '{  "theme": "dark" }\n', "banner.json": '{ "color": "pink", "showRose": true, "showTextLogo": true }\n' };
 for (const [file, raw] of Object.entries(originals)) writeFileSync(join(dir, file), raw);
 const rename = fs.renameSync; const attempts: string[] = [];
 t.after(() => { t.mock.restoreAll(); syncBuiltinESMExports(); });
 t.mock.method(fs, "renameSync", (from: fs.PathLike, to: fs.PathLike) => {
  attempts.push(String(to));
  if (to === join(dir, "settings.json")) throw new Error("settings write denied");
  return rename(from, to);
 });
 syncBuiltinESMExports();
 const result = registry.writeSettings({ "banner.showRose": false, "pi.theme": "light" }, location);
 assert.equal(result.ok, false);
 if (result.ok === false) { assert.match(result.errors.join("; "), /Changes rolled back/); assert.doesNotMatch(result.errors.join("; "), /Rollback failed/); }
 assert.equal(attempts.filter(path => path === join(dir, "settings.json")).length, 1);
 for (const [file, raw] of Object.entries(originals)) assert.equal(readFileSync(join(dir, file), "utf8"), raw, file);
});
test("invalid batches preserve config hashes and symlinked settings targets", t => {
 const dir = scratch(t), location = { agentDir: dir, configHome: dir };
 const files = ["settings.json", "gentle-tweaks.json", "banner.json"];
 writeFileSync(join(dir, files[0]), '{"theme":"dark"}');
 writeFileSync(join(dir, files[1]), '{"settings":{"values":{}}}');
 writeFileSync(join(dir, files[2]), '{"color":"pink","showRose":true,"showTextLogo":true}');
 const hashes = () => files.map(file => createHash("sha256").update(readFileSync(join(dir, file))).digest("hex"));
 const before = hashes();
 for (const batch of [{ "pi.theme": "invalid", "banner.showRose": false }, { "outside": true }, { "banner.color": 1 }]) {
  assert.equal(registry.writeSettings(batch, location).ok, false); assert.deepEqual(hashes(), before);
 }
 const linked = scratch(t), target = join(dir, "settings.json");
 fs.symlinkSync(target, join(linked, "settings.json"));
 assert.equal(registry.writeSettings({ "pi.theme": "light" }, { agentDir: linked }).ok, false);
 assert.equal(writeSetting("pi.theme", "light", { agentDir: linked }).ok, false);
 assert.deepEqual(hashes(), before); assert.equal(fs.lstatSync(join(linked, "settings.json")).isSymbolicLink(), true);
});

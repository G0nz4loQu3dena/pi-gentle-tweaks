import test from "node:test";
import assert from "node:assert/strict";
import { chmodSync, statSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SETTINGS_REGISTRY, readSetting, writeSetting } from "../lib/qs-settings/custom-tabs/registry.ts";
import { validateTabSpec, validateValues } from "../lib/qs-settings/custom-tabs/schema.ts";

function sandbox(t: any) {
	const agentDir = mkdtempSync(join(tmpdir(), "qs-tabs-pi-"));
	t.after(() => rmSync(agentDir, { recursive: true, force: true }));
	return { agentDir, configHome: agentDir };
}
const json = (dir: string, file: string) => JSON.parse(readFileSync(join(dir, file), "utf8"));
function ok(result: any) { assert.equal(result.ok, true, JSON.stringify(result)); return result.value; }
const cases = [
	{ id: "pi.theme", key: "theme", value: "Quedena-Dark", stored: "Quedena-Dark" },
	{ id: "pi.tuiMode", key: "tuiMode", value: "regular", stored: "regular" },
	{ id: "pi.quietStartup", key: "quietStartup", value: "header", stored: "header" },
];

test("Pi registry derives packaged themes and exposes Pi's startup options", () => {
	const theme = SETTINGS_REGISTRY.find(entry => entry.id === "pi.theme");
	assert.ok(theme); assert.equal(theme.type, "select");
	const dir = new URL("../themes/", import.meta.url);
	const packaged = readdirSync(dir).filter(file => file.endsWith(".json")).map(file => JSON.parse(readFileSync(new URL(file, dir), "utf8")).name);
	assert.deepEqual([...theme.options!].sort(), [...new Set([...packaged, "system", "dark", "light"])].sort());
	assert.deepEqual(SETTINGS_REGISTRY.find(entry => entry.id === "pi.tuiMode")?.options, ["fullscreen", "regular"]);
	assert.deepEqual(SETTINGS_REGISTRY.find(entry => entry.id === "pi.quietStartup")?.options, ["false", "header", "true"]);
	for (const { id } of cases) {
		const entry = SETTINGS_REGISTRY.find(entry => entry.id === id)!;
		assert.equal(entry.needsReload, true); assert.match(entry.description, /absent.*settings\.json only/i);
	}
});
test("Pi settings update both files, preserve every sibling, and read enforcing values first", t => {
	const location = sandbox(t);
	const config = { statusLine: false, projectWarnings: false, extra: { keep: [1] }, settings: { values: { theme: "dark", tuiMode: "fullscreen", quietStartup: true, unrelated: "keep" }, lists: { extensions: ["-x"] }, packageFilters: { "npm:x": { skills: [] } }, future: 42 } };
	const settings = { theme: "light", tuiMode: "fullscreen", quietStartup: false, packages: [{ source: "npm:x", extensions: [] }], unrelated: { keep: true } };
	writeFileSync(join(location.agentDir, "gentle-tweaks.json"), JSON.stringify(config));
	writeFileSync(join(location.agentDir, "settings.json"), JSON.stringify(settings));
	assert.equal(ok(readSetting("pi.theme", location)), "dark");
	for (const { id, key, value, stored } of cases) {
		ok(writeSetting(id, value, location));
		(config.settings.values as any)[key] = stored; (settings as any)[key] = stored;
		assert.deepEqual(json(location.agentDir, "gentle-tweaks.json"), config);
		assert.deepEqual(json(location.agentDir, "settings.json"), settings);
		assert.equal(ok(readSetting(id, location)), value);
	}
	assert.deepEqual(readdirSync(location.agentDir).sort(), ["gentle-tweaks.json", "settings.json"]);
});
test("quietStartup select strings serialize to Pi boolean/header values", t => {
	const location = sandbox(t);
	writeFileSync(join(location.agentDir, "gentle-tweaks.json"), '{"settings":{"values":{}}}');
	for (const [value, stored] of [["true", true], ["false", false], ["header", "header"]] as const) {
		ok(writeSetting("pi.quietStartup", value, location));
		assert.equal(json(location.agentDir, "settings.json").quietStartup, stored);
		assert.equal(json(location.agentDir, "gentle-tweaks.json").settings.values.quietStartup, stored);
		assert.equal(ok(readSetting("pi.quietStartup", location)), value);
	}
	const spec = ok(validateTabSpec({ version: 1, name: "Startup", slug: "startup", description: "Startup settings", kind: "settings", fields: [{ id: "quiet", type: "select", label: "Quiet startup", target: "pi.quietStartup" }] }, { registry: SETTINGS_REGISTRY, installedSkills: [] }));
	ok(validateValues(spec, { quiet: "false" }, SETTINGS_REGISTRY));
	assert.equal(validateValues(spec, { quiet: "invalid" }, SETTINGS_REGISTRY).ok, false);
});
test("invalid Pi values leave both files byte-for-byte unchanged", t => {
	const location = sandbox(t);
	writeFileSync(join(location.agentDir, "gentle-tweaks.json"), '{ "settings": { "values": {} }, "extra": 1 }\n');
	writeFileSync(join(location.agentDir, "settings.json"), '{ "theme": "dark", "extra": 2 }\n');
	const before = ["gentle-tweaks.json", "settings.json"].map(file => readFileSync(join(location.agentDir, file), "utf8"));
	for (const { id } of cases) for (const value of ["invalid", "../escape", "", null, true, 3]) assert.equal(writeSetting(id, value, location).ok, false, `${id}: ${value}`);
	assert.deepEqual(["gentle-tweaks.json", "settings.json"].map(file => readFileSync(join(location.agentDir, file), "utf8")), before);
});
test("absent gentle-tweaks writes settings only; missing values retain enforcing defaults", t => {
	const location = sandbox(t);
	for (const { id, key, value, stored } of cases) {
		ok(writeSetting(id, value, location)); assert.equal(json(location.agentDir, "settings.json")[key], stored);
		assert.equal(existsSync(join(location.agentDir, "gentle-tweaks.json")), false);
	}
	writeFileSync(join(location.agentDir, "gentle-tweaks.json"), '{"settings":{"lists":{}},"extra":1}');
	assert.equal(ok(readSetting("pi.tuiMode", location)), "regular");
	assert.equal(ok(readSetting("pi.quietStartup", location)), "header");
	ok(writeSetting("pi.theme", "dark", location));
	assert.deepEqual(json(location.agentDir, "gentle-tweaks.json"), { settings: { lists: {}, values: { tuiMode: "regular", quietStartup: "header", theme: "dark" } }, extra: 1 });
});
test("malformed storage fails before either file changes", t => {
	for (const [file, raw] of [["settings.json", "{broken"], ["settings.json", "[]"], ["gentle-tweaks.json", "{broken"], ["gentle-tweaks.json", '{"settings":{"values":[]}}']] as const) {
		const location = sandbox(t);
		writeFileSync(join(location.agentDir, "settings.json"), "{}");
		writeFileSync(join(location.agentDir, "gentle-tweaks.json"), "{}");
		writeFileSync(join(location.agentDir, file), raw);
		const before = ["gentle-tweaks.json", "settings.json"].map(file => readFileSync(join(location.agentDir, file), "utf8"));
		assert.equal(writeSetting("pi.theme", "dark", location).ok, false);
		assert.deepEqual(["gentle-tweaks.json", "settings.json"].map(file => readFileSync(join(location.agentDir, file), "utf8")), before);
	}
});

test("Pi settings writes keep each file's existing permissions", t => {
	const location = sandbox(t);
	const settingsPath = join(location.agentDir, "settings.json");
	const tweaksPath = join(location.agentDir, "gentle-tweaks.json");
	writeFileSync(settingsPath, `${JSON.stringify({ theme: "light" }, null, 2)}\n`);
	writeFileSync(tweaksPath, `${JSON.stringify({ settings: { values: { theme: "light" } } }, null, 2)}\n`);
	chmodSync(settingsPath, 0o644); chmodSync(tweaksPath, 0o640);
	ok(writeSetting("pi.theme", "dark", location));
	assert.equal(statSync(settingsPath).mode & 0o777, 0o644);
	assert.equal(statSync(tweaksPath).mode & 0o777, 0o640);
	assert.equal(json(location.agentDir, "settings.json").theme, "dark");
});

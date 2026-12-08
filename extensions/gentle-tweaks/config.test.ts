// Run from the repo root: node --experimental-strip-types --test extensions/gentle-tweaks/*.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CONFIG_FILE, defaultConfig, loadConfig, mergeConfig, resolveAgentDir } from "./config.ts";

const EXPECTED_DEFAULTS = {
	gentleShell: "off",
	statusLine: true,
	projectWarnings: true,
	footer: { margin: 2, rightStatuses: ["qs:odd"] },
	settings: {
		values: { tuiMode: "regular", quietStartup: "header" },
		lists: { extensions: ["-builtin:codemode"] },
		packageFilters: { "npm:gentle-pi": { extensions: ["-extensions/startup-banner.ts"] } },
	},
};

function sandbox(t: { after: (fn: () => void) => void }): string {
	const dir = mkdtempSync(join(tmpdir(), "gentle-tweaks-config-"));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	return dir;
}

test("defaultConfig matches the documented defaults and returns a fresh copy", () => {
	assert.deepEqual(defaultConfig(), EXPECTED_DEFAULTS);
	const a = defaultConfig();
	a.settings.lists.extensions.push("-x");
	assert.deepEqual(defaultConfig(), EXPECTED_DEFAULTS);
});

test("footer config overrides independently and rejects invalid values", () => {
 assert.deepEqual(mergeConfig({ footer: { margin: 4, rightStatuses: ["custom"] } }).footer, { margin: 4, rightStatuses: ["custom"] });
 assert.deepEqual(mergeConfig({ footer: { margin: 0, rightStatuses: [] } }).footer, { margin: 0, rightStatuses: [] });
 for (const margin of [-1, 1.5, "2", Infinity]) assert.equal(mergeConfig({ footer: { margin } }).footer.margin, 2);
 assert.deepEqual(mergeConfig({ footer: { rightStatuses: [3] } }).footer.rightStatuses, ["qs:odd"]);
});

test("resolveAgentDir prefers PI_CODING_AGENT_DIR, else <home>/.pi/agent", () => {
	assert.equal(resolveAgentDir({ PI_CODING_AGENT_DIR: "/sandbox/agent" }, "/h"), "/sandbox/agent");
	assert.equal(resolveAgentDir({}, "/h"), join("/h", ".pi", "agent"));
	assert.equal(resolveAgentDir({ PI_CODING_AGENT_DIR: "" }, "/h"), join("/h", ".pi", "agent"));
});

test("loadConfig: absent file yields defaults without a warning", (t) => {
	const dir = sandbox(t);
	assert.deepEqual(loadConfig(dir), { config: EXPECTED_DEFAULTS });
});

test("loadConfig: invalid JSON yields defaults and exactly one warning", (t) => {
	const dir = sandbox(t);
	writeFileSync(join(dir, CONFIG_FILE), "{ not json");
	const r = loadConfig(dir);
	assert.deepEqual(r.config, EXPECTED_DEFAULTS);
	assert.equal(typeof r.warning, "string");
	assert.match(r.warning!, /^gentle-tweaks: invalid .*gentle-tweaks\.json.*using defaults\.$/);
});

test("loadConfig: non-object JSON yields defaults and a warning", (t) => {
	const dir = sandbox(t);
	writeFileSync(join(dir, CONFIG_FILE), "[1, 2]");
	const r = loadConfig(dir);
	assert.deepEqual(r.config, EXPECTED_DEFAULTS);
	assert.match(r.warning ?? "", /using defaults/);
});

test("loadConfig: valid file is merged", (t) => {
	const dir = sandbox(t);
	writeFileSync(join(dir, CONFIG_FILE), JSON.stringify({ statusLine: false, settings: { values: { tuiMode: "fullscreen" } } }));
	const r = loadConfig(dir);
	assert.equal(r.warning, undefined);
	assert.equal(r.config.statusLine, false);
	assert.deepEqual(r.config.settings.values, { tuiMode: "fullscreen" });
	assert.deepEqual(r.config.settings.lists, EXPECTED_DEFAULTS.settings.lists);
});

test("mergeConfig: settings sub-keys replace their defaults independently", () => {
	const c = mergeConfig({
		settings: {
			lists: { extensions: ["-builtin:codemode"], skills: ["-skills/foo"] },
			packageFilters: {},
		},
	});
	assert.deepEqual(c.settings.values, EXPECTED_DEFAULTS.settings.values);
	assert.deepEqual(c.settings.lists, { extensions: ["-builtin:codemode"], skills: ["-skills/foo"] });
	assert.deepEqual(c.settings.packageFilters, {});
});

test("mergeConfig: top-level keys override; unknown keys are ignored", () => {
	const c = mergeConfig({ gentleShell: "keep", projectWarnings: false, surprise: 1, settings: { other: true } });
	assert.deepEqual(c, { ...EXPECTED_DEFAULTS, gentleShell: "keep", projectWarnings: false });
	assert.equal("surprise" in c, false);
});

test("mergeConfig: wrongly typed values fall back to their defaults", () => {
	const c = mergeConfig({
		gentleShell: "maybe",
		statusLine: "yes",
		projectWarnings: 0,
		settings: { values: [], lists: "x", packageFilters: null },
	});
	assert.deepEqual(c, EXPECTED_DEFAULTS);
});

test("mergeConfig: malformed inner list/filter entries are dropped", () => {
	const c = mergeConfig({
		settings: {
			lists: { extensions: ["-a", 3], skills: "-b", prompts: ["-p"] },
			packageFilters: { "npm:x": { extensions: ["-e"], skills: 5 }, "npm:y": "bad" },
		},
	});
	assert.deepEqual(c.settings.lists, { extensions: ["-a"], prompts: ["-p"] });
	assert.deepEqual(c.settings.packageFilters, { "npm:x": { extensions: ["-e"] } });
});

test("mergeConfig: non-object input yields defaults", () => {
	for (const v of [undefined, null, 3, "x", []]) assert.deepEqual(mergeConfig(v), EXPECTED_DEFAULTS);
});

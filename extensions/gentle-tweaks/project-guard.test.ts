// Run from the repo root: node --experimental-strip-types --test extensions/gentle-tweaks/*.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { defaultConfig } from "./config.ts";
import { buildTargets, newlyEnabled, packageName, scalarOverrides, type Resolved, type Target } from "./project-guard.ts";

const WANTED = { tuiMode: "regular", quietStartup: "header" };

test("scalarOverrides: differing values warn with the exact format", () => {
	assert.deepEqual(scalarOverrides({ tuiMode: "fullscreen", quietStartup: false }, WANTED), [
		'tuiMode="fullscreen" (yours: "regular")',
		'quietStartup=false (yours: "header")',
	]);
	assert.deepEqual(scalarOverrides({ quietStartup: null }, WANTED), ['quietStartup=null (yours: "header")']);
});

test("scalarOverrides: equal values or absent keys do not warn", () => {
	assert.deepEqual(scalarOverrides({ tuiMode: "regular", quietStartup: "header" }, WANTED), []);
	assert.deepEqual(scalarOverrides({}, WANTED), []);
	assert.deepEqual(scalarOverrides({ theme: "rose", defaultModel: "x" }, WANTED), []);
});

test("scalarOverrides: non-object input does not warn", () => {
	for (const p of [null, undefined, [], ["tuiMode"], "x", 3, true]) assert.deepEqual(scalarOverrides(p, WANTED), []);
});

const BANNER: Target = { kind: "extensions", pathSuffix: "gentle-pi/extensions/startup-banner.ts", label: "extensions/startup-banner.ts" };
const CODEMODE: Target = { kind: "extensions", pathSuffix: "builtin:codemode", label: "builtin:codemode" };
const SKILL: Target = { kind: "skills", pathSuffix: "/home/u/.agents/skills/example/SKILL.md", label: "~/.agents/skills/example/SKILL.md" };
const TARGETS = [BANNER, CODEMODE, SKILL];

const BANNER_PATH = "/x/npm/node_modules/gentle-pi/extensions/startup-banner.ts";
const res = (on: boolean, extra: Partial<Resolved> = {}): Resolved => ({
	extensions: [
		{ path: BANNER_PATH, enabled: on },
		{ path: "builtin:codemode", enabled: on },
		...(extra.extensions ?? []),
	],
	skills: [{ path: SKILL.pathSuffix, enabled: on }, ...(extra.skills ?? [])],
});

test("newlyEnabled: off→on warns with the exact message", () => {
	assert.deepEqual(newlyEnabled(res(false), res(true), TARGETS), [
		"extensions: re-enables extensions/startup-banner.ts",
		"extensions: re-enables builtin:codemode",
		"skills: re-enables ~/.agents/skills/example/SKILL.md",
	]);
});

test("newlyEnabled: on→on, off→off and on→off do not warn", () => {
	assert.deepEqual(newlyEnabled(res(true), res(true), TARGETS), []);
	assert.deepEqual(newlyEnabled(res(false), res(false), TARGETS), []);
	assert.deepEqual(newlyEnabled(res(true), res(false), TARGETS), []);
});

test("newlyEnabled: absent before and on after warns; absent after does not", () => {
	const empty: Resolved = { extensions: [], skills: [] };
	assert.deepEqual(newlyEnabled(empty, { extensions: [{ path: "builtin:codemode", enabled: true }], skills: [] }, [CODEMODE]), [
		"extensions: re-enables builtin:codemode",
	]);
	assert.deepEqual(newlyEnabled(res(false), empty, TARGETS), []);
});

test("newlyEnabled: matches '/'+suffix or the exact path, not a similar suffix", () => {
	const off: Resolved = { extensions: [], skills: [] };
	const similar: Resolved = {
		extensions: [
			{ path: "/x/node_modules/my-gentle-pi/extensions/startup-banner.ts", enabled: true }, // no "/" before the suffix
			{ path: "/x/node_modules/gentle-pi/extensions/startup-banner.tsx", enabled: true },
			{ path: "builtin:codemode2", enabled: true },
			{ path: "/x/builtin:codemode-extra", enabled: true },
		],
		skills: [{ path: "/home/u/.agents/skills/example/SKILL.md.bak", enabled: true }],
	};
	assert.deepEqual(newlyEnabled(off, similar, TARGETS), []);
	const exact: Resolved = { extensions: [{ path: "builtin:codemode", enabled: true }], skills: [] };
	assert.deepEqual(newlyEnabled(off, exact, TARGETS), ["extensions: re-enables builtin:codemode"]);
});

test("newlyEnabled: another enabled resource does not confuse a disabled target", () => {
	const after = res(false, { extensions: [{ path: "/x/node_modules/gentle-pi/extensions/gentle-shell.ts", enabled: true }] });
	assert.deepEqual(newlyEnabled(res(false), after, TARGETS), []);
});

test("packageName ignores the version, respects scopes and non-npm sources", () => {
	assert.equal(packageName("npm:gentle-pi@5.1.0"), "npm:gentle-pi");
	assert.equal(packageName("npm:gentle-pi"), "npm:gentle-pi");
	assert.equal(packageName("npm:@org/pkg@1.0.0"), "npm:@org/pkg");
	assert.equal(packageName("npm:@org/pkg"), "npm:@org/pkg");
	assert.equal(packageName("git:github.com/a/b"), "git:github.com/a/b");
	assert.equal(packageName("./local/pkg"), "./local/pkg");
	assert.equal(packageName(42), undefined);
	assert.equal(packageName(undefined), undefined);
	assert.equal(packageName({ source: "npm:gentle-pi" }), undefined);
});

test("buildTargets: derives targets from the default config", () => {
	assert.deepEqual(buildTargets(defaultConfig().settings, "/home/u"), [
		{ kind: "extensions", pathSuffix: "gentle-pi/extensions/startup-banner.ts", label: "extensions/startup-banner.ts" },
		{ kind: "extensions", pathSuffix: "builtin:codemode", label: "builtin:codemode" },
	]);
});

test("buildTargets: lists and filters from a user config, '~/' expanded, '+' entries and other kinds ignored", () => {
	const targets = buildTargets(
		{
			values: {},
			lists: { extensions: ["-builtin:codemode", "+keep.ts"], skills: ["-~/.agents/skills/example/SKILL.md", "-/abs/skill"], prompts: ["-p.md"] },
			packageFilters: {
				"npm:@org/pkg@1.0.0": { extensions: ["-ext/a.ts", "ext/b.ts", "!ext/c.ts"], skills: ["-skills/s"], themes: ["-t"] },
			},
		},
		"/home/u",
	);
	assert.deepEqual(targets, [
		{ kind: "extensions", pathSuffix: "@org/pkg/ext/a.ts", label: "ext/a.ts" },
		{ kind: "extensions", pathSuffix: "@org/pkg/ext/c.ts", label: "ext/c.ts" },
		{ kind: "skills", pathSuffix: "@org/pkg/skills/s", label: "skills/s" },
		{ kind: "extensions", pathSuffix: "builtin:codemode", label: "builtin:codemode" },
		{ kind: "skills", pathSuffix: join("/home/u", ".agents/skills/example/SKILL.md"), label: "~/.agents/skills/example/SKILL.md" },
		{ kind: "skills", pathSuffix: "/abs/skill", label: "/abs/skill" },
	]);
});

// Ejecutar: node --experimental-strip-types --test ~/.pi/agent/extensions/gentle-tweaks/project-guard.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { newlyEnabled, packageName, scalarOverrides, type Resolved, type Target } from "./project-guard.ts";

const WANTED = { tuiMode: "regular", quietStartup: "header" };

test("scalarOverrides: valores distintos avisan con formato exacto", () => {
	assert.deepEqual(scalarOverrides({ tuiMode: "fullscreen", quietStartup: false }, WANTED), [
		'tuiMode="fullscreen" (tuyo: "regular")',
		'quietStartup=false (tuyo: "header")',
	]);
	assert.deepEqual(scalarOverrides({ quietStartup: null }, WANTED), ['quietStartup=null (tuyo: "header")']);
});

test("scalarOverrides: valores iguales o claves ausentes no avisan", () => {
	assert.deepEqual(scalarOverrides({ tuiMode: "regular", quietStartup: "header" }, WANTED), []);
	assert.deepEqual(scalarOverrides({}, WANTED), []);
	assert.deepEqual(scalarOverrides({ theme: "rose", defaultModel: "x" }, WANTED), []);
});

test("scalarOverrides: entrada que no es objeto no avisa", () => {
	for (const p of [null, undefined, [], ["tuiMode"], "x", 3, true]) assert.deepEqual(scalarOverrides(p, WANTED), []);
});

const BANNER: Target = { kind: "extensions", pathSuffix: "gentle-pi/extensions/startup-banner.ts", label: "extensions/startup-banner.ts" };
const CODEMODE: Target = { kind: "extensions", pathSuffix: "builtin:codemode", label: "builtin:codemode" };
const SKILL: Target = { kind: "skills", pathSuffix: "/home/u/.agents/skills/_shared/provider-defect-report.md", label: "~/.agents/skills/_shared/provider-defect-report.md" };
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

test("newlyEnabled: apagado→encendido avisa con mensaje exacto", () => {
	assert.deepEqual(newlyEnabled(res(false), res(true), TARGETS), [
		"extensions: reactiva extensions/startup-banner.ts",
		"extensions: reactiva builtin:codemode",
		"skills: reactiva ~/.agents/skills/_shared/provider-defect-report.md",
	]);
});

test("newlyEnabled: encendido→encendido, apagado→apagado y encendido→apagado no avisan", () => {
	assert.deepEqual(newlyEnabled(res(true), res(true), TARGETS), []);
	assert.deepEqual(newlyEnabled(res(false), res(false), TARGETS), []);
	assert.deepEqual(newlyEnabled(res(true), res(false), TARGETS), []);
});

test("newlyEnabled: ausente antes y encendido después avisa; ausente después no", () => {
	const empty: Resolved = { extensions: [], skills: [] };
	assert.deepEqual(newlyEnabled(empty, { extensions: [{ path: "builtin:codemode", enabled: true }], skills: [] }, [CODEMODE]), [
		"extensions: reactiva builtin:codemode",
	]);
	assert.deepEqual(newlyEnabled(res(false), empty, TARGETS), []);
});

test("newlyEnabled: coincide por '/'+sufijo o ruta exacta, no por sufijo parecido", () => {
	const off: Resolved = { extensions: [], skills: [] };
	const similar: Resolved = {
		extensions: [
			{ path: "/x/node_modules/my-gentle-pi/extensions/startup-banner.ts", enabled: true }, // sin "/" antes del sufijo
			{ path: "/x/node_modules/gentle-pi/extensions/startup-banner.tsx", enabled: true },
			{ path: "builtin:codemode2", enabled: true },
			{ path: "/x/builtin:codemode-extra", enabled: true },
		],
		skills: [{ path: "/home/u/.agents/skills/_shared/provider-defect-report.md.bak", enabled: true }],
	};
	assert.deepEqual(newlyEnabled(off, similar, TARGETS), []);
	const exact: Resolved = { extensions: [{ path: "builtin:codemode", enabled: true }], skills: [] };
	assert.deepEqual(newlyEnabled(off, exact, TARGETS), ["extensions: reactiva builtin:codemode"]);
});

test("newlyEnabled: otro recurso encendido no confunde a un target apagado", () => {
	const after = res(false, { extensions: [{ path: "/x/node_modules/gentle-pi/extensions/gentle-shell.ts", enabled: true }] });
	assert.deepEqual(newlyEnabled(res(false), after, TARGETS), []);
});

test("packageName ignora la versión, respeta scopes y fuentes no npm", () => {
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

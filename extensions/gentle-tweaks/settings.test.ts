// Run from the repo root: node --experimental-strip-types --test extensions/gentle-tweaks/*.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, lstatSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defaultConfig } from "./config.ts";
import { applyPackageFilters, applySettingsConfig, BACKUP_SUFFIX, enforceSettingsFile, writeSettingsFile } from "./settings.ts";

const FILTERS = defaultConfig().settings.packageFilters;
const BANNER = "-extensions/startup-banner.ts";

function sandbox(t: { after: (fn: () => void) => void }): string {
	const dir = mkdtempSync(join(tmpdir(), "gentle-tweaks-settings-"));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	return dir;
}

// --- applyPackageFilters (S8a) ---

test("applyPackageFilters: does not add gentle-pi/gentle-engram when absent", () => {
	for (const s of [{}, { packages: [] }, { packages: ["npm:other"] }] as { packages?: unknown }[]) {
		const before = JSON.stringify(s);
		assert.equal(applyPackageFilters(s, FILTERS), false);
		assert.equal(JSON.stringify(s), before);
	}
	const s: { packages?: unknown } = { packages: ["npm:gentle-engram"] };
	assert.equal(applyPackageFilters(s, { ...FILTERS, "npm:gentle-engram": {} }), false);
	assert.deepEqual(s, { packages: ["npm:gentle-engram"] });
});

test("applyPackageFilters: string entry becomes object form keeping the pinned version", () => {
	const s: { packages?: unknown } = { packages: ["npm:gentle-pi@5.1.0", "npm:gentle-engram"] };
	assert.equal(applyPackageFilters(s, FILTERS), true);
	assert.deepEqual(s.packages, [{ source: "npm:gentle-pi@5.1.0", extensions: [BANNER] }, "npm:gentle-engram"]);
});

test("applyPackageFilters: object entry gets only the missing exclusions and keeps other keys", () => {
	const s: { packages?: unknown } = {
		packages: [{ source: "npm:gentle-pi", extensions: ["-extensions/other.ts"], skills: ["-s"] }],
	};
	assert.equal(applyPackageFilters(s, FILTERS), true);
	assert.deepEqual(s.packages, [{ source: "npm:gentle-pi", extensions: ["-extensions/other.ts", BANNER], skills: ["-s"] }]);
});

test("applyPackageFilters: object without a filter key receives the exclusions", () => {
	const s: { packages?: unknown } = { packages: [{ source: "npm:gentle-pi" }] };
	assert.equal(applyPackageFilters(s, FILTERS), true);
	assert.deepEqual(s.packages, [{ source: "npm:gentle-pi", extensions: [BANNER] }]);
});

test("applyPackageFilters: extensions: [] is respected as the user's choice", () => {
	const s: { packages?: unknown } = { packages: [{ source: "npm:gentle-pi", extensions: [] }] };
	assert.equal(applyPackageFilters(s, FILTERS), false);
	assert.deepEqual(s.packages, [{ source: "npm:gentle-pi", extensions: [] }]);
});

test("applyPackageFilters: unknown shapes are left untouched", () => {
	const cases: { packages?: unknown }[] = [
		{ packages: "npm:gentle-pi" },
		{ packages: { source: "npm:gentle-pi" } },
		{ packages: [{ source: "npm:gentle-pi", extensions: "all" }] },
		{ packages: [42, null, ["npm:gentle-pi"], { source: 7 }] },
	];
	for (const s of cases) {
		const before = JSON.stringify(s);
		assert.equal(applyPackageFilters(s, FILTERS), false);
		assert.equal(JSON.stringify(s), before);
	}
});

test("applyPackageFilters: matches by name ignoring @version and respecting scopes", () => {
	const filters = { "npm:@org/pkg": { extensions: ["-x.ts"] } };
	const s: { packages?: unknown } = { packages: ["npm:@org/pkg@1.2.3", "npm:pkg", "npm:@other/pkg"] };
	assert.equal(applyPackageFilters(s, filters), true);
	assert.deepEqual(s.packages, [{ source: "npm:@org/pkg@1.2.3", extensions: ["-x.ts"] }, "npm:pkg", "npm:@other/pkg"]);
});

test("applyPackageFilters: is idempotent", () => {
	const s: { packages?: unknown } = { packages: ["npm:gentle-pi"] };
	assert.equal(applyPackageFilters(s, FILTERS), true);
	const once = JSON.stringify(s);
	assert.equal(applyPackageFilters(s, FILTERS), false);
	assert.equal(JSON.stringify(s), once);
});

// --- applySettingsConfig (values + lists + packages) ---

test("applySettingsConfig: restores values, adds missing list entries, reports changed keys", () => {
	const s: Record<string, unknown> = { tuiMode: "fullscreen", extensions: ["+a"], packages: ["npm:gentle-pi"] };
	assert.deepEqual(applySettingsConfig(s, defaultConfig().settings), ["tuiMode", "quietStartup", "packages", "extensions"]);
	assert.deepEqual(s, {
		tuiMode: "regular",
		quietStartup: "header",
		extensions: ["+a", "-builtin:codemode"],
		packages: [{ source: "npm:gentle-pi", extensions: [BANNER] }],
	});
	assert.deepEqual(applySettingsConfig(s, defaultConfig().settings), []);
});

test("applySettingsConfig: lists never remove entries and leave non-array values untouched", () => {
	const s: Record<string, unknown> = { tuiMode: "regular", quietStartup: "header", extensions: "weird" };
	assert.deepEqual(applySettingsConfig(s, defaultConfig().settings), []);
	assert.equal(s.extensions, "weird");
});

// --- file handling (C3, S8d, S8h) ---

test("enforceSettingsFile: no write when nothing changed", (t) => {
	const dir = sandbox(t);
	const file = join(dir, "settings.json");
	const content = JSON.stringify({ tuiMode: "regular", quietStartup: "header", extensions: ["-builtin:codemode"] });
	writeFileSync(file, content);
	const mtime = statSync(file).mtimeMs;
	assert.deepEqual(enforceSettingsFile(dir, defaultConfig().settings), []);
	assert.equal(readFileSync(file, "utf8"), content);
	assert.equal(statSync(file).mtimeMs, mtime);
	assert.equal(existsSync(file + BACKUP_SUFFIX), false);
});

test("enforceSettingsFile: unreadable or invalid settings are not written", (t) => {
	const dir = sandbox(t);
	assert.deepEqual(enforceSettingsFile(dir, defaultConfig().settings), []);
	assert.equal(existsSync(join(dir, "settings.json")), false);
	writeFileSync(join(dir, "settings.json"), "{ broken");
	assert.deepEqual(enforceSettingsFile(dir, defaultConfig().settings), []);
	assert.equal(readFileSync(join(dir, "settings.json"), "utf8"), "{ broken");
	writeFileSync(join(dir, "settings.json"), "[]");
	assert.deepEqual(enforceSettingsFile(dir, defaultConfig().settings), []);
	assert.equal(readFileSync(join(dir, "settings.json"), "utf8"), "[]");
	assert.equal(existsSync(join(dir, "settings.json" + BACKUP_SUFFIX)), false);
});

test("enforceSettingsFile: backs up the original once, writes valid JSON, leaves no temp files", (t) => {
	const dir = sandbox(t);
	const file = join(dir, "settings.json");
	const original = JSON.stringify({ tuiMode: "fullscreen", packages: ["npm:gentle-pi"] });
	writeFileSync(file, original);
	assert.deepEqual(enforceSettingsFile(dir, defaultConfig().settings), ["tuiMode", "quietStartup", "packages", "extensions"]);
	assert.equal(readFileSync(file + BACKUP_SUFFIX, "utf8"), original);
	const written = readFileSync(file, "utf8");
	assert.ok(written.endsWith("\n"));
	assert.deepEqual(JSON.parse(written), {
		tuiMode: "regular",
		packages: [{ source: "npm:gentle-pi", extensions: [BANNER] }],
		quietStartup: "header",
		extensions: ["-builtin:codemode"],
	});
	assert.deepEqual(readdirSync(dir).sort(), ["settings.json", "settings.json" + BACKUP_SUFFIX]);

	// A later change must not overwrite the first backup.
	writeFileSync(file, JSON.stringify({ tuiMode: "fullscreen" }));
	assert.deepEqual(enforceSettingsFile(dir, defaultConfig().settings), ["tuiMode", "quietStartup", "extensions"]);
	assert.equal(readFileSync(file + BACKUP_SUFFIX, "utf8"), original);
});

test("enforceSettingsFile: writes through a symlinked settings.json", (t) => {
	const dir = sandbox(t);
	const file = join(dir, "settings.json");
	const real = join(dir, "real.json");
	const original = JSON.stringify({ tuiMode: "fullscreen" });
	writeFileSync(real, original);
	symlinkSync("real.json", file);
	assert.deepEqual(enforceSettingsFile(dir, defaultConfig().settings), ["tuiMode", "quietStartup", "extensions"]);
	assert.ok(lstatSync(file).isSymbolicLink(), "settings.json is still a symlink");
	assert.equal(JSON.parse(readFileSync(real, "utf8")).tuiMode, "regular");
	assert.equal(readFileSync(file + BACKUP_SUFFIX, "utf8"), original);
	assert.ok(!lstatSync(file + BACKUP_SUFFIX).isSymbolicLink());
	assert.deepEqual(readdirSync(dir).sort(), ["real.json", "settings.json", "settings.json" + BACKUP_SUFFIX]);
});

test("writeSettingsFile: keeps an existing backup and writes atomically", (t) => {
	const dir = sandbox(t);
	const file = join(dir, "settings.json");
	writeFileSync(file, "{}");
	writeFileSync(file + BACKUP_SUFFIX, "OLD");
	writeSettingsFile(file, { a: 1 });
	assert.equal(readFileSync(file + BACKUP_SUFFIX, "utf8"), "OLD");
	assert.equal(readFileSync(file, "utf8"), '{\n  "a": 1\n}\n');
	assert.deepEqual(readdirSync(dir).sort(), ["settings.json", "settings.json" + BACKUP_SUFFIX]);
});

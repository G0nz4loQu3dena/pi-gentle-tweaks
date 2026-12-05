import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { __testing } from "../extensions/gentle-ai.ts";
import { bootstrapProfilesFile, updateProfile, writeProfilesFileSync } from "../lib/agent-profiles.ts";
import { chainFor, fallbacksFilePath, readFallbacksFile } from "../lib/model-fallback-store.ts";
import { stripAnsi } from "../lib/terminal-theme.ts";
import { visibleWidth } from "@earendil-works/pi-tui";

const draft = { orchestrator: { model: "p/main", thinking: "high" as const }, worker: { model: "p/main" }, explore: {} };
const file = bootstrapProfilesFile(draft);
const name = Object.keys(file.profiles)[0]!;
const theme = { fg: (_color: string, text: string) => text } as never;
const fake = { chain: (_profile: string, key: string) => key === "worker" ? [{ model: "p/backup" }, { model: "p/last" }] : [], save: () => undefined };
function render(inputs: string[] = [], width = 100, options: object = {}) {
	return __testing.routingTablePanel(draft, ["p/main", "p/backup", "p/last"], ["worker", "explore"], width, theme, 30, inputs, [], [], { file, profileName: name, fallbacks: fake, ...options }).map(stripAnsi);
}

test("the table names Fallback, shows empty and populated chains on every row", () => {
	const lines = render();
	assert.match(lines.find((line) => /Agent\s+Model/.test(line))!, /Effort.*Fallback/);
	assert.match(lines.find((line) => /worker\s/.test(line))!, /p\/backup \+1/);
	assert.match(lines.find((line) => /explore\s/.test(line))!, /— f to add/);
	assert.match(lines.find((line) => /Orchestrator\s/.test(line))!, /— f to add/);
});

test("fallback hints survive at least as long as save, and narrow rows never overlap", () => {
	for (const width of [24, 32, 40, 53, 64, 80, 100]) {
		const lines = render([], width);
		assert.ok(lines.every((line) => visibleWidth(line) <= width), `width ${width}`);
		const hints = lines.find((line) => /f fallback model/.test(line));
		if (lines.some((line) => /s save/.test(line))) assert.ok(hints, `fallback hint at ${width}`);
		if (width >= 53) assert.match(lines.find((line) => /Agent\s/.test(line))!, /Fallback/);
	}
});

test("the empty card explains picking and the approval gate", () => {
	const screen = render(["f"]).join("\n");
	assert.match(screen, /No fallback model/);
	assert.match(screen, /Press f or enter/);
	assert.match(screen, /approve the switch/);
	assert.match(screen, /quota/);
});

test("fallback options exclude the primary and existing chain entries (preserved)", () => {
	const screen = render(["f", "f"]).join("\n");
	assert.match(screen, /▸ p\/backup/);
	assert.doesNotMatch(screen, /[▸ ] p\/main(?: ✓)?\s*│/);
	const existing = render(["j", "j", "f", "f", "\x1b"]).join("\n");
	assert.match(existing, /every model is already in its chain/);
});

test("an unsaved profile is saved with its draft before fallback add, reorder and remove", (t) => {
	const home = mkdtempSync(join(tmpdir(), "routing-fallbacks-"));
	t.after(() => rmSync(home, { recursive: true, force: true }));
	let saved = file;
	const fallbacks = __testing.fileRoutingFallbacks(home);
	const switchProfile = (_name: string, config: typeof draft) => {
		saved = updateProfile(saved, name, config);
		writeProfilesFileSync(join(home, "profiles.json"), saved);
		return { file: saved, notices: [], feedback: "Saved" };
	};
	const lines = render(["f", "f", "\r", "f", "\r", "\u001b[1;2A"], 100, { fallbacks, switchProfile });
	assert.doesNotMatch(lines.join("\n"), /Save the profile first/);
	const read = readFallbacksFile(fallbacksFilePath(home));
	assert.equal(read.status, "valid");
	if (read.status === "valid") assert.deepEqual(chainFor(read.file, name, "orchestrator"), [{ model: "p/last" }, { model: "p/backup" }]);
	render(["f", "x"], 100, { fallbacks, switchProfile });
	const removed = readFallbacksFile(fallbacksFilePath(home));
	assert.equal(removed.status, "valid");
	if (removed.status === "valid") assert.deepEqual(chainFor(removed.file, name, "orchestrator"), [{ model: "p/backup" }]);
});

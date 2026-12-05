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

test("grid headers align with cells, with generous gaps and quiet empty fallbacks", () => {
	for (const width of [80, 120, 160, 200]) {
		const lines = render([], width, { fastModels: ["p/main"] });
		const header = lines.find(line => /Agent\s+Model/.test(line))!;
		const worker = lines.find(line => /worker\s/.test(line))!;
		const columns = ["Agent", "Model", "Effort", "Tier", "Fallback"].map(label => header.indexOf(label));
		assert.ok(columns.every(x => x >= 0));
		for (const [i, value] of ["worker", "p/main", "inherit", "Standard", "↪"].entries()) assert.equal(worker.indexOf(value), columns[i]);
		for (let i = 0; i < 4; i++) assert.match(worker.slice(columns[i], columns[i + 1]), / {3}$/);
		assert.doesNotMatch(lines.find(line => /explore\s/.test(line))!, /f to add/);
		assert.equal(lines.find(line => line.includes("All Fast"))!.indexOf("All Fast"), columns[3]);
	}
});

test("fallback card has blank margins and never repeats global status", () => {
	const lines = render(["s", "f"]);
	const top = lines.findIndex((line, i) => i > 0 && line.includes("╭"));
	const bottom = lines.findIndex((line, i) => i > top && line.includes("╰"));
	assert.equal(lines[top - 1].replace(/[│ ]/g, ""), "");
	assert.equal(lines[bottom + 1].replace(/[│ ]/g, ""), "");
	assert.doesNotMatch(lines.slice(top, bottom + 1).join("\n"), /Nothing to save|pending edits/);
	assert.equal(lines.filter(line => line.includes("Nothing to save")).length, 1);
});

test("the table names Fallback, shows empty and populated chains on every row", () => {
	const lines = render();
	assert.match(lines.find((line) => /Agent\s+Model/.test(line))!, /Effort.*Fallback/);
	assert.match(lines.find((line) => /worker\s/.test(line))!, /p\/backup \+1/);
	assert.match(lines.find((line) => /explore\s/.test(line))!, /—\s+│$/);
	assert.match(lines.find((line) => /Orchestrator\s/.test(line))!, /—/);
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

test("owner roster fits short and tall terminals, with text snapshots at shipped widths", t => {
	const agents = ["review-refuter", "review-validator", "jd-judge-a", "jd-judge-b", "jd-fix-agent", "gentle-ai-explore", "gentle-ai-verify", "gentle-ai-worker", "review-readability", "review-reliability", "review-resilience", "review-risk"];
	const model = "openai/gpt-6.1-sol";
	const config = Object.fromEntries(["orchestrator", ...agents].map((agent, i) => [agent, { model: i % 3 ? model : "nan/deepseek-v4-flash", thinking: "high" as const }]));
	const ownFile = bootstrapProfilesFile(config);
	const fallbacks = { chain: (_profile: string, key: string) => key === "gentle-ai-worker" ? [{ model: "openai/gpt-5.5" }] : [], save: () => undefined };
	for (const width of [80, 120, 160, 200]) {
		for (const rows of [24, 40]) {
			const screen = __testing.routingTablePanel(config, [model], agents, width, theme, rows, [], [], [], { file: ownFile, fastModels: [model], fallbacks }).map(stripAnsi);
			assert.equal(screen.length, rows);
			assert.ok(screen.every(line => visibleWidth(line) === width));
			assert.match(screen.join("\n"), /s · Save/);
			const header = screen.find(line => /Agent\s+Model/.test(line))!;
			const refuter = screen.find(line => /review-refuter\s/.test(line))!;
			for (const [label, value] of [["Agent", "review-refuter"], ["Model", "openai/"], ["Effort", "high"], ["Tier", "Standard"], ["Fallback", "—"]]) assert.equal(visibleWidth(header.slice(0, header.indexOf(label))), visibleWidth(refuter.slice(0, refuter.indexOf(value))), `${width}: ${label}`);
			const modal = __testing.routingTablePanel(config, [model], agents, width, theme, rows, ["f"], [], [], { file: ownFile, fastModels: [model], fallbacks }).map(stripAnsi);
			assert.equal(modal.length, rows);
			assert.match(modal.join("\n"), /s · Save/);
			const top = modal.findIndex((line, i) => i > 0 && line.includes("╭"));
			const bottom = modal.findIndex((line, i) => i > top && line.includes("╰"));
			assert.equal(modal[top - 1].replace(/[│ ]/g, ""), "");
			assert.equal(modal[bottom + 1].replace(/[│ ]/g, ""), "");
			if (rows === 40) t.diagnostic(`SNAPSHOT ${width}x${rows}\n${screen.map(line => line.replace(/ +│$/, " │")).join("\n")}`);
		}
	}
	const card = __testing.routingTablePanel(config, [model], agents, 120, theme, 40, ["j", ...Array(8).fill("j"), "f"], [], [], { file: ownFile, fastModels: [model], fallbacks }).map(stripAnsi);
	const top = card.findIndex((line, i) => i > 0 && line.includes("╭"));
	const bottom = card.findIndex((line, i) => i > top && line.includes("╰"));
	assert.equal(card[top - 1].replace(/[│ ]/g, ""), "");
	assert.equal(card[bottom + 1].replace(/[│ ]/g, ""), "");
	assert.match(card.join("\n"), /1\. openai\/gpt-5.5/);
	t.diagnostic(`SNAPSHOT fallback card 120x40\n${card.map(line => line.replace(/ +│$/, " │")).join("\n")}`);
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

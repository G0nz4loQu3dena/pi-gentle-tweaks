import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { __testing } from "../extensions/gentle-ai.ts";
import { bootstrapProfilesFile, updateProfile, writeProfilesFileSync } from "../lib/agent-profiles.ts";
import { chainFor, fallbacksFilePath, readFallbacksFile } from "../lib/model-fallback-store.ts";
import { stripAnsi } from "../lib/terminal-theme.ts";
import { parseAgentsConfig, type AgentDefinition } from "../lib/agents-config.ts";
import { visibleWidth } from "@earendil-works/pi-tui";

const draft = { orchestrator: { model: "p/main", thinking: "high" as const }, worker: { model: "p/main" }, explore: {} };
const file = bootstrapProfilesFile(draft);
const name = Object.keys(file.profiles)[0]!;
const theme = { fg: (_color: string, text: string) => text } as never;
const fake = { chain: (_profile: string, key: string) => key === "worker" ? [{ model: "p/backup" }, { model: "p/last" }] : [], save: () => undefined };
function render(inputs: string[] = [], width = 100, options: object = {}) {
	return __testing.routingTablePanel(draft, ["p/main", "p/backup", "p/last"], ["worker", "explore"], width, theme, 30, inputs, [], [], { file, profileName: name, fallbacks: fake, ...options }).map(stripAnsi);
}

test("effective routing detail explains untouched, pinned and inherited models", t => {
	const sessionModel = "anthropic/claude-opus-5-5";
	const explanation = "The profile does not pin an orchestrator model; this session keeps the model selected in Pi (ctrl+l / model selector). Press enter to pin one.";
	const screen = (config = {}, inputs: string[] = [], width = 120, rows = 40) => __testing.routingTablePanel(
		config, [], ["worker", "review-refuter"], width, theme, rows, inputs, [], [],
		{ sessionModel, sessionThinking: "medium", agentModelContext: {
			agents: [{ name: "worker" } as AgentDefinition], config: parseAgentsConfig({}, {}),
		} },
	).map(stripAnsi);
	const untouched = screen();
	assert.match(untouched.join("\n"), /current session model: anthropic\/claude-opus-5-5/);
	assert.match(untouched.join("\n"), /Effort\s+medium/);
	assert.ok(untouched.map(line => line.split("│").at(-2)?.trim() ?? "").join(" ").replace(/\s+/g, " ").includes(explanation));
	t.diagnostic(`S2 Orchestrator 120 cols\n${untouched.join("\n")}`);
	const pinned = screen({ orchestrator: { model: "p/pinned", thinking: "high" } });
	assert.match(pinned.join("\n"), /Model\s+p\/pinned/);
	assert.doesNotMatch(pinned.join("\n"), /current session model|claude-opus|does not pin/);
	const inherited = screen({}, ["j", "j", "j"]);
	assert.match(inherited.join("\n"), /inherit → anthropic\/claude-opus-5-5/);
	t.diagnostic(`S2 inherit agent 120 cols\n${inherited.join("\n")}`);
	assert.match(screen({ orchestrator: { model: "p/pinned" } }, ["j", "j"]).join("\n"), /Pi default → p\/pinned/);
	for (const width of [24, 80, 120]) for (const rows of [8, 24, 40]) {
		const lines = screen({}, [], width, rows);
		assert.ok(lines.length <= rows);
		assert.ok(lines.every(line => visibleWidth(line) <= width));
		if (rows >= 24 && width >= 80) for (const label of ["Model", "Effort", "Fallbacks", "s · Save"]) assert.match(lines.join("\n"), new RegExp(label));
	}
});

test("inherited detail preserves definition and subagents default precedence without pinning the draft", () => {
	const config = { orchestrator: { model: "p/orchestrator" } };
	for (const definition of [undefined, { provider: "p", id: "definition" }]) {
		const agentModelContext = {
			agents: [{ name: "worker", model: definition } as AgentDefinition],
			config: parseAgentsConfig({ default_model: "p/default" }, {}),
		};
		const result: Parameters<typeof __testing.routingTablePanel>[8] = [];
		const lines = __testing.routingTablePanel(config, [], ["worker"], 120, theme, 40, ["j", "j", "s"], [], result, {
			sessionModel: "p/session", sessionThinking: "medium", agentModelContext,
		}).map(stripAnsi);
		assert.match(lines.join("\n"), new RegExp(`inherit → p/${definition ? "definition" : "default"}`));
		assert.deepEqual(config, { orchestrator: { model: "p/orchestrator" } });
		assert.equal(result.length, 0, "display adds no unsaved route to save");
	}
});

test("master-detail groups agents in order and stacks below 90 columns", t => {
	const agents = ["review-risk", "jd-judge-a", "gentle-ai-worker", "custom"];
	const config = Object.fromEntries(["orchestrator", ...agents].map(key => [key, { model: "p/main", thinking: "high" as const }]));
	const ownFile = bootstrapProfilesFile(config);
	for (const width of [80, 120, 160, 200]) {
		const screen = (inputs: string[] = [], rows = 40) => __testing.routingTablePanel(config, ["p/main", "p/backup"], agents, width, theme, rows, inputs, [], [], { file: ownFile, fastModels: ["p/main"], fallbacks: fake }).map(stripAnsi);
		const lines = screen();
		const text = lines.join("\n");
		let last = -1;
		for (const group of ["ORCHESTRATOR", "CORE", "REVIEW", "JUDGMENT DAY", "OTHER"]) {
			const at = lines.findIndex(line => line.includes(group));
			assert.ok(at > last, group); last = at;
		}
		for (const label of ["Model", "Effort", "Tier", "Fallbacks"]) assert.match(text, new RegExp(label));
		assert.match(text, /All Fast/);
		const selected = screen(["j", "j"]); // preserve the every-agent bulk action
		assert.match(selected.join("\n"), /gentle-ai-worker/);
		const detail = selected.findIndex(line => /Model\s+p\/main/.test(line));
		const list = selected.findIndex(line => line.includes("▸ gentle-ai-worker"));
		if (width === 80) assert.ok(detail > list, "detail stacks below list");
		else assert.ok(selected[list].includes("│"), "split pane");
		assert.match(screen(["j", "j", "j"]).join("\n"), /▸ review-risk/, "down skips group headers");
		assert.match(screen(["j", "j", "j", "\x1b[A"]).join("\n"), /▸ gentle-ai-worker/, "up skips group headers");
		for (const rows of [1, 2, 8, 16, 24, 40]) {
			for (const input of [[], ["f"], ["f", "f"]]) {
				const small = screen(input, rows);
				assert.ok(small.length <= rows, `height ${rows}`);
				assert.ok(small.every(line => visibleWidth(line) <= width));
				if (rows >= 24 && input.length === 0) {
					for (const label of ["Model", "Effort", "Tier", "Fallbacks", "s · Save"]) assert.match(small.join("\n"), new RegExp(label));
				}
			}
		}
		if (width === 80 || width === 120) t.diagnostic(`SNAPSHOT ${width}x40\n${selected.join("\n")}`);
	}
});

test("fallback view replaces the body and esc restores master-detail", t => {
	const lines = render(["j", "j", "f"], 120);
	const text = lines.join("\n");
	assert.match(text, /Fallbacks for worker/);
	assert.match(text, /1\. p\/backup · inherit/);
	assert.match(text, /2\. p\/last · inherit/);
	assert.doesNotMatch(text, /ORCHESTRATOR|CORE|OTHER|Every agent|All Fast/);
	assert.match(text, /f\/enter add.*e effort.*shift\+↑↓ move.*x remove.*esc back/);
	assert.match(render(["j", "j", "f", "\x1b"], 120).join("\n"), /ORCHESTRATOR/);
	t.diagnostic(`SNAPSHOT fallbacks 120x30\n${text}`);
});

test("fallback hint and bounded rendering survive narrow terminals", () => {
	for (const width of [24, 32, 40, 53, 64, 80, 100]) {
		const lines = render([], width);
		assert.ok(lines.every(line => visibleWidth(line) <= width), `width ${width}`);
		if (lines.some(line => /s save/.test(line))) assert.ok(lines.some(line => /f fallback model/.test(line)));
	}
});

test("full owner roster stays grouped and the selected detail survives a short viewport", t => {
	const agents = ["review-refuter", "review-validator", "jd-judge-a", "jd-judge-b", "jd-fix-agent", "gentle-ai-explore", "gentle-ai-verify", "gentle-ai-worker", "review-readability", "review-reliability", "review-resilience", "review-risk", "custom"];
	const model = "openai/gpt-6.1-sol";
	const config = Object.fromEntries(["orchestrator", ...agents].map(agent => [agent, { model, thinking: "high" as const }]));
	const ownFile = bootstrapProfilesFile(config);
	const fallbacks = { chain: (_profile: string, key: string) => key === "gentle-ai-worker" ? [{ model: "anthropic/claude-sonnet-5-5", thinking: "medium" as const }] : [], save: () => undefined };
	for (const width of [80, 120, 160, 200]) {
		const screen = (inputs: string[], rows: number) => __testing.routingTablePanel(config, [model], agents, width, theme, rows, inputs, [], [], { file: ownFile, fastModels: [model], fallbacks }).map(stripAnsi);
		const tall = screen(Array(4).fill("j"), 50);
		let last = -1;
		for (const group of ["ORCHESTRATOR", "CORE", "REVIEW", "JUDGMENT DAY", "OTHER"]) {
			const at = tall.findIndex(line => line.includes(group));
			assert.ok(at > last, `${width}: ${group}`); last = at;
		}
		assert.match(tall.join("\n"), /1\. anthropic\/claude-sonnet-5-5 · medium/);
		for (const inputs of [[], Array(4).fill("j"), Array(14).fill("j")]) {
			const short = screen(inputs, 24);
			assert.equal(short.length, 24);
			for (const label of ["Model", "Effort", "Tier", "Fallbacks", "s · Save", "All Fast"]) assert.match(short.join("\n"), new RegExp(label));
			assert.ok(short.every(line => visibleWidth(line) === width));
			assert.match(short.join("\n"), /▸ /, "focus is never scrolled away");
		}
		if (width === 160 || width === 200) t.diagnostic(`SNAPSHOT ${width}x50\n${tall.join("\n")}`);
	}
});

test("overflow indicators preserve focus while arrows traverse grouped agents in both directions", () => {
	const agents = ["custom", ...Array.from({ length: 10 }, (_, i) => `jd-judge-${i}`), ...Array.from({ length: 10 }, (_, i) => `review-role-${i}`), ...Array.from({ length: 10 }, (_, i) => `gentle-ai-worker-${i}`)];
	const ordered = ["Orchestrator", "Every agent", ...agents.filter(agent => agent.startsWith("gentle-ai-")), ...agents.filter(agent => agent.startsWith("review-")), ...agents.filter(agent => agent.startsWith("jd-")), "custom"];
	for (const width of [80, 120]) {
		for (const rows of [24, 40]) {
			const screen = (inputs: string[]) => __testing.routingTablePanel({}, [], agents, width, theme, rows, inputs).map(stripAnsi);
			const first = screen([]).join("\n");
			assert.match(first, /↓ [1-9]\d* more/);
			assert.doesNotMatch(first, /↑ \d+ more/);
			const down = Array(ordered.length - 1).fill("\x1b[B");
			for (const direction of ["down", "up"]) {
				for (let step = 0; step < ordered.length; step++) {
					const cursor = direction === "down" ? step : ordered.length - 1 - step;
					const inputs = direction === "down" ? down.slice(0, step) : [...down, ...Array(step).fill("\x1b[A")];
					const lines = screen(inputs);
					assert.equal(lines.length, rows);
					assert.ok(lines.every(line => visibleWidth(line) === width));
					assert.ok(lines.some(line => new RegExp(`▸ ${ordered[cursor]}(?:\\s|$)`).test(line)), `${width}x${rows}: ${direction} focus ${ordered[cursor]}`);
					if (cursor === Math.floor(ordered.length / 2)) {
						assert.match(lines.join("\n"), /↑ [1-9]\d* more/);
						assert.match(lines.join("\n"), /↓ [1-9]\d* more/);
					}
				}
			}
			const last = screen(down).join("\n");
			assert.match(last, /↑ [1-9]\d* more/);
			assert.doesNotMatch(last, /↓ \d+ more/);
		}
	}
});

test("the empty view explains picking and the approval gate", () => {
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

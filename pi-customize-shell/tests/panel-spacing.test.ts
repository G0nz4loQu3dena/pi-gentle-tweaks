import assert from "node:assert/strict";
import test from "node:test";
import { visibleWidth } from "@earendil-works/pi-tui";
import { __testing } from "../extensions/gentle-ai.ts";
import { AgentsView } from "../lib/agents-view.ts";
import { bootstrapProfilesFile } from "../lib/agent-profiles.ts";
import { TaskStore } from "../lib/agents-protocol.ts";
import { UsageView } from "../lib/shell-usage-view.ts";
import { UsageStore } from "../lib/shell-usage.ts";
import { VisualCustomizeView } from "../lib/visual-customize-view.ts";
import { stripAnsi } from "../lib/terminal-theme.ts";

import { renderPanelSheet } from "../lib/shell-panel.ts";

const theme = { fg: (_role: string, text: string) => text };
const plain = (lines: string[]) => lines.map(stripAnsi);
const blank = (line: string) => /^[│\s]*$/u.test(line);
function profiles(width: number, height: number, model = "anthropic/claude-opus-5-5") {
	return plain(__testing.routingTablePanel({}, [], ["gentle-ai-worker"], width, undefined, height, [], [], [], { sessionModel: model, sessionThinking: "medium" }));
}

for (const width of [120, 80]) {
	test(`profiles separates every footer group and clips details at ${width} columns`, t => {
		const lines = profiles(width, 40);
		for (const needle of ["a All Fast", "[ u ·", "↑↓ agent"]) {
			const at = lines.findIndex(line => line.includes(needle));
			assert.ok(at > 0 && blank(lines[at - 1]), `blank before ${needle}`);
		}
		assert.equal(lines.filter(line => /Model\s+/.test(line)).length, 1);
		assert.match(lines.join("\n"), /anthropic\/claude-opus-5-5 · session model/);
		assert.doesNotMatch(lines.join("\n"), /current session model:|leave untouched|ctrl\+l/);
		assert.equal(lines.filter(line => line.includes("Not pinned:")).length, 1);
		const long = profiles(width, 40, `provider/${"long-model-".repeat(20)}`);
		assert.match(long.find(line => /Model\s+/.test(line))!, /…/);
		assert.equal(long.filter(line => line.includes("long-model")).length, 1, "no continuation row");
		assert.ok(long.every(line => visibleWidth(line) <= width));
		t.diagnostic(`ANSI-stripped profiles ${width} cols:\n${lines.join("\n")}`);
	});
}

test("profiles drops gaps before hiding body content on short heights", () => {
	const tall = profiles(80, 40);
	const content = tall.slice(4, tall.findIndex(line => line.includes("a All Fast"))).filter(line => !blank(line)).map(line => line.trim());
	const tightHeight = tall.findIndex(line => line.includes("a All Fast")) + 5; // remove the body/footer gap; retain all five footer rows and the bottom border
	const tight = profiles(80, tightHeight);
	assert.deepEqual(tight.slice(4, tight.findIndex(line => line.includes("a All Fast"))).filter(line => !blank(line)).map(line => line.trim()), content);
	assert.ok(!blank(tight[tight.findIndex(line => line.includes("a All Fast")) - 1]));
	assert.equal(tight.length, tightHeight);
	for (let height = 16; height <= 45; height++) {
		const lines = profiles(80, height);
		const at = lines.findIndex(line => line.includes("a All Fast"));
		if (at > 0 && blank(lines[at - 1])) {
			assert.doesNotMatch(lines.join("\n"), /↓ \d+ more|↑ \d+ more/);
			assert.match(lines.join("\n"), /Not pinned: uses the model selected in Pi · enter to pin/);
			assert.match(lines.join("\n"), /gentle-ai-worker/);
		}
	}
});

test("subscriptions footer gains a gap only when height permits; keys remain usable", t => {
	let rows = 20;
	const events: string[] = [];
	const view = new UsageView(new UsageStore(), { theme, rows: () => rows, now: () => 0, active: () => undefined, onRefresh: async () => {}, onClose: () => events.push("close"), requestRender() {} });
	const wide = plain(view.render(80));
	const at = wide.findIndex(line => line.includes("r refresh"));
	assert.ok(blank(wide[at - 1]));
	rows = wide.length - 1;
	const short = plain(view.render(80));
	assert.match(short.join("\n"), /No subscription usage yet/);
	assert.equal(short.length, rows);
	assert.ok(!blank(short[short.findIndex(line => line.includes("r refresh")) - 1]));
	view.handleInput("q");
	assert.deepEqual(events, ["close"]);
	t.diagnostic(`ANSI-stripped subscriptions 80 cols:\n${wide.join("\n")}`);
});

test("agents separates buttons and hints using spare body rows, not content", t => {
	const view = new AgentsView({ theme, rows: 24, store: new TaskStore(), now: () => 0, onCancel() {}, onOpen() {}, onClose() {}, requestRender() {} });
	try {
		const lines = plain(view.render(120));
		const actions = lines.findIndex(line => line.includes("[ Follow ]"));
		assert.ok(blank(lines[actions - 1]));
		assert.ok(blank(lines[actions + 1]));
		assert.ok(lines[actions + 2].includes("j/k"));
		assert.doesNotMatch(lines[actions], /j\/k/);
		assert.equal(lines.length, 24);
		t.diagnostic(`ANSI-stripped agents 120 cols:\n${lines.join("\n")}`);
	} finally { view.dispose(); }
});

test("customize drops its footer gap before cutting another setting on short heights", () => {
	for (const height of [10, 24]) {
		const view = new VisualCustomizeView({ rows: Array.from({ length: 4 }, (_, i) => ({ category: "Settings", label: `setting-${i}`, action() {} })), theme, rowsAvailable: () => height, requestRender() {}, onClose() {} });
		const lines = plain(view.render(80));
		for (let i = 0; i < 4; i++) assert.match(lines.join("\n"), new RegExp(`setting-${i}`));
		const at = lines.findIndex(line => line.includes("Click ·"));
		assert.equal(blank(lines[at - 1]), height === 24);
		assert.ok(lines.length <= height);
	}
});

test("visual profiles keeps its body and separates the footer when there is room", () => {
	const view = new VisualCustomizeView({ rows: [], theme, rowsAvailable: () => 12, requestRender() {}, onClose() {}, profiles: { list: () => [], save() {}, apply() {}, delete() {}, reset() {} } });
	view.handleInput("p");
	const lines = plain(view.render(100));
	const at = lines.findIndex(line => line.includes("s save current"));
	assert.ok(blank(lines[at - 1]));
	assert.match(lines.join("\n"), /No saved profiles/);
});

test("short agents keeps body and controls instead of adding footer spacing", () => {
	const view = new AgentsView({ theme, rows: 4, store: new TaskStore(), now: () => 0, onCancel() {}, onOpen() {}, onClose() {}, requestRender() {} });
	try {
		const lines = plain(view.render(120));
		assert.equal(lines.length, 4);
		assert.match(lines[1], /no tasks yet/);
		assert.match(lines[2], /\[ Follow \].*j\/k/);
	} finally { view.dispose(); }
});

test("profile switch confirmation separates its buttons and hints, dropping both gaps first", () => {
	const file = bootstrapProfilesFile({});
	file.profiles.other = {};
	for (const height of [14, 40]) {
		const lines = plain(__testing.routingTablePanel({}, [], [], 120, undefined, height, ["w", "\x1b[C"], [], [], { file }));
		const at = lines.findIndex(line => line.includes("[ Save and switch ]"));
		assert.ok(at > 0);
		const gaps = height === 40;
		const emptyCardRow = (line: string) => /^[│\s]*$/u.test(line);
		assert.equal(emptyCardRow(lines[at - 1]), gaps);
		assert.equal(emptyCardRow(lines[at + 1]), gaps);
		assert.match(lines[at + (gaps ? 2 : 1)], /enter save and switch/);
	}
});

test("profiles spacing leaves a clean save as a no-op and close as one action", () => {
	const results: Array<{ type: string }> = [];
	const lines = plain(__testing.routingTablePanel({}, [], [], 120, undefined, 40, ["s", "\x1b"], [], results as never[]));
	assert.deepEqual(results.map(result => result.type), ["close"]);
	assert.match(lines.join("\n"), /Nothing to save\./);
});

test("panel group gaps yield before content and preserve content coordinates", () => {
 const parts = new Map([
  ["agents", { render: () => ["▾ AGENTS", "  No agents running · /qs:agents"] }],
  ["footer", { render: () => ["▾ CHANGES", "  clean"] }],
 ]);
 const tall = renderPanelSheet(parts, theme, 120, { rows: 20, scrollTop: 0 });
 const lines = plain(tall.lines).map(line => line.trimEnd());
 assert.deepEqual(lines.slice(1, 12), ["", " ACTIVITY", "", " ▾ AGENTS", "   No agents running · /qs:agents", "", "", " STATUS", "", " ▾ CHANGES", "   clean"]);
 const content = lines.slice(1).filter(line => line.trim());
 for (let rows = 9; rows < 13; rows++) {
  const sheet = renderPanelSheet(parts, theme, 120, { rows, scrollTop: 0 });
  assert.equal(sheet.maxScroll, 0);
  assert.deepEqual(plain(sheet.lines).slice(1).map(line => line.trimEnd()).filter(line => line.trim()), content);
  for (const hit of sheet.rows) assert.equal(stripAnsi(sheet.lines[hit.y + 1]).trim(), parts.get(hit.part)!.render()[hit.row].trim());
 }
 const short = renderPanelSheet(parts, theme, 120, { rows: 5, scrollTop: 0 });
 assert.ok(short.maxScroll > 0);
 assert.match(short.lines.at(-1)!, /more · scroll/);
});

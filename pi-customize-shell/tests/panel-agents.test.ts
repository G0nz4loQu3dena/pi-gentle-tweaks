import assert from "node:assert/strict";
import test from "node:test";
import { createPanelSheet } from "../lib/shell-panel-view.ts";
import { AgentsView } from "../lib/agents-view.ts";
import { emptyThread, TASK_EVENT, TaskStore } from "../lib/agents-protocol.ts";
import { stripAnsi } from "../lib/terminal-theme.ts";

const theme = { fg: (_: string, text: string) => text };
const agents = [
 { id: "a", agent: "Writer", model: "model-a", status: "running", lastStep: "Reading source" },
 { id: "b", agent: "Verifier", model: "model-b", status: "running", lastStep: "Running tests" },
 { id: "c", agent: "Scout", model: "model-c", status: "completed", lastStep: "Finished research" },
];
function taskStore() {
 const store = new TaskStore();
 for (const a of agents) store.restore({ ...a, parentSessionId: "parent", createdAt: 0, startedAt: 0, endedAt: a.status === "completed" ? 1 : null, tokens: 0, cost: 0, turns: 0, toolCalls: 0, label: a.agent, mode: "background", prompt: "", cwd: "", sessionPath: null, error: null, result: null } as never, { ...emptyThread(), items: [{ kind: "text", text: `${a.agent} activity`, id: "text", at: 0 }] } as never);
 return store;
}
const reviews = { mode: "on", reviews: [{ id: "r1", target: "first", outcome: "approved", time: "now", lenses: [] }, { id: "r2", target: "second", outcome: "approved", time: "now", lenses: [] }] };
for (const mode of ["off", "on"]) test(`panel agents ${mode}: rows, keyboard, click, return, review and 120-col snapshot`, async t => {
 let view: any, closed = false;
 const opened: string[] = [];
 let child: AgentsView;
 const store = taskStore();
 const rail = { render: () => ["▾ AGENTS", "  none running · /qs:agents"], panelAgents: () => agents, openAgent: (id: string) => new Promise<void>(resolve => {
  opened.push(id);
  child = new AgentsView({ theme, rows: 18, store, sessionId: "parent", initialTaskId: id, now: () => 1000, onCancel() {}, onOpen() {}, onClose: resolve, requestRender() {} });
 }) };
 const returnToPanel = async () => { child.handleInput("\x1b"); child.dispose(); await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); };
 const parts = new Map<string, any>([["agents", rail], ["footer", { render: () => ["▾ CHANGES", "  clean"] }]]);
 const tui = { terminal: { rows: 40 }, requestRender() {} };
 const open = createPanelSheet(() => parts, undefined, async () => reviews as never);
 const pending = open({ ui: { custom: (factory: any) => new Promise(resolve => { view = factory(tui, theme, {}, () => { closed = true; resolve(null); }); }) } } as never);
 await Promise.resolve();
 const render = () => view.render(120).map((s: string) => stripAnsi(s).trimEnd());
 let lines = render();
 assert.deepEqual(lines.slice(1, 13), ["", " ACTIVITY", "", " ▾ AGENTS", "   › Writer · model-a · running · Reading source", "     Verifier · model-b · running · Running tests", "     Scout · model-c · completed · Finished research", "   Tab section · ↑↓ select · Enter open · Esc back", "", "", " STATUS", ""]);
 t.diagnostic(`${mode} panel, 120 cols:\n${lines.join("\n")}`);
 view.handleInput("\x1b[B"); render(); view.handleInput("\r"); await Promise.resolve();
 assert.deepEqual(opened, ["b"]);
 assert.equal(child!.selectedTask()?.id, "b");
 assert.match(child!.render(120).map(stripAnsi).join("\n"), /Verifier activity/);
 await returnToPanel();
 assert.equal(closed, false);
 assert.match(render().join("\n"), /› Verifier/);
 view.handleInput("\x1b[A"); render(); view.handleInput("\r"); await Promise.resolve();
 assert.deepEqual(opened, ["b", "a"]);
 await returnToPanel();
 lines = render();
 const y = lines.findIndex((s: string) => s.includes("Scout ·"));
 view.handleMouse({ type: "click", button: "left", x: 5, y, width: 120, height: 34 }); await Promise.resolve();
 assert.deepEqual(opened, ["b", "a", "c"]);
 assert.equal(child!.selectedTask()?.id, "c");
 await returnToPanel();
 assert.match(render().join("\n"), /› Scout/);
 view.handleInput("\t"); view.handleInput("\x1b[B"); view.handleInput("\r");
 assert.match(render().join("\n"), /REVIEW DETAILS[\s\S]*second/);
 view.handleInput("\x1b"); assert.equal(closed, false);
 view.handleInput("\t"); assert.match(render().join("\n"), /› Scout/);
 view.handleInput("\x1b"); await pending; assert.equal(closed, true);
});
test("panel empty agents retain neutral rows", async () => {
 let view: any;
 const open = createPanelSheet(() => new Map([["agents", { render: () => ["▾ AGENTS", "  none running · /qs:agents"], panelAgents: () => [], openAgent: async () => assert.fail() }]]));
 const pending = open({ ui: { custom: (factory: any) => new Promise(resolve => { view = factory({ terminal: { rows: 24 }, requestRender() {} }, theme, {}, resolve); }) } } as never);
 assert.match(view.render(120).map(stripAnsi).join("\n"), /none running · \/qs:agents/);
 view.handleInput("\r"); view.handleInput("\x1b"); await pending;
});
test("agent view receives requested id, shows live thread, follows and Esc returns directly", t => {
 const store = taskStore();
 let closed = 0;
 const view = new AgentsView({ theme, rows: 18, store, sessionId: "parent", initialTaskId: "b", now: () => 1000, onCancel() {}, onOpen() {}, onClose: () => { closed++; }, requestRender() {} });
 assert.equal(view.selectedTask()?.id, "b");
 const lines = view.render(120).map(s => stripAnsi(s).trimEnd());
 assert.match(lines.join("\n"), /Verifier · running · model-b/);
 assert.match(lines.join("\n"), /Verifier activity/);
 assert.match(lines.join("\n"), /Follow/);
 assert.deepEqual(lines.map(line => line.replace(/\s+│$/, "│")).slice(1, 4), ["│ Verifier · running · model-b · 1s│", "│ Text│", "│   Verifier activity│"]);
 t.diagnostic(`Opened agent, 120 cols:\n${lines.join("\n")}`);
 for (let i = 0; i < 30; i++) store.apply("b", { type: TASK_EVENT.TEXT, text: `\nLive line ${i}` }, 1000);
 assert.match(view.render(120).map(stripAnsi).join("\n"), /Live line 29/);
 view.handleInput("\x1b[5~");
 assert.doesNotMatch(view.render(120).map(stripAnsi).join("\n"), /Live line 29/);
 view.handleInput("f");
 assert.match(view.render(120).map(stripAnsi).join("\n"), /Live line 29/);
 view.handleInput("\x1b"); assert.equal(closed, 1);
 view.dispose();
});

import assert from "node:assert/strict";
import test from "node:test";
import { createPanelSheet } from "../lib/shell-panel-view.ts";
import { AgentsView } from "../lib/agents-view.ts";
import { emptyThread, TaskStore } from "../lib/agents-protocol.ts";
import { stripAnsi } from "../lib/terminal-theme.ts";

const theme = { fg: (_: string, text: string) => text };
const agents = [
 { id: "a", agent: "Writer", model: "model-a", status: "running", lastStep: "Reading source" },
 { id: "b", agent: "Verifier", model: "model-b", status: "running", lastStep: "Running tests" },
];
function taskStore() {
 const store = new TaskStore();
 for (const a of agents) store.restore({ ...a, parentSessionId: "parent", createdAt: 0, startedAt: 0, endedAt: null, tokens: 0, cost: 0, turns: 0, toolCalls: 0, label: a.agent, mode: "background", prompt: "", cwd: "", sessionPath: null, error: null, result: null } as never, { ...emptyThread(), items: [{ kind: "text", text: `${a.agent} activity`, id: "text", at: 0 }] } as never);
 return store;
}
for (const mode of ["off", "on"]) for (const input of ["Enter", "click"]) test(`panel Shell ${mode}: ${input} closes before opening Agents focused on b`, async () => {
 let view: any, closed = false, child: AgentsView | undefined;
 const opened: string[] = [];
 const store = taskStore();
 const rail = { render: () => ["▾ AGENTS"], panelAgents: () => agents, openAgent: async (id: string) => {
  assert.equal(closed, true, "panel must be torn down before Agents opens");
  opened.push(id);
  child = new AgentsView({ theme, rows: 18, store, sessionId: "parent", initialTaskId: id, now: () => 1000, onCancel() {}, onOpen() {}, onClose() {}, requestRender() {} });
 } };
 const tui = { terminal: { rows: 40 }, requestRender() {} };
 const open = createPanelSheet(() => new Map([["agents", rail]]), mode === "on" ? () => tui as never : undefined);
 const pending = open({ ui: { notify() {}, custom: (factory: any) => new Promise(resolve => { view = factory(tui, theme, {}, (value: unknown) => { closed = true; resolve(value); }); }) } } as never);
 const render = () => view.render(120).map(stripAnsi);
 const lines = render();
 if (input === "Enter") { view.handleInput("\x1b[B"); render(); view.handleInput("\r"); }
 else view.handleMouse({ type: "click", button: "left", x: 5, y: lines.findIndex((s: string) => s.includes("Verifier ·")), width: 120, height: 34 });
 await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
 assert.equal(closed, true);
 await pending;
 assert.deepEqual(opened, ["b"]);
 assert.equal(child!.selectedTask()?.id, "b");
 assert.match(child!.render(120).map(stripAnsi).join("\n"), /Verifier activity/);
 child!.dispose();
});
test("panel with no agents opens nothing for Enter or click", async () => {
 let view: any, opened = 0;
 const open = createPanelSheet(() => new Map([["agents", { render: () => ["▾ AGENTS", "  none running · /qs:agents"], panelAgents: () => [], openAgent: async () => { opened++; } }]]));
 const pending = open({ ui: { custom: (factory: any) => new Promise(resolve => { view = factory({ terminal: { rows: 24 }, requestRender() {} }, theme, {}, resolve); }) } } as never);
 const lines = view.render(120).map(stripAnsi);
 view.handleInput("\r");
 view.handleMouse({ type: "click", button: "left", x: 5, y: lines.findIndex((s: string) => s.includes("none running")), width: 120, height: 18 });
 assert.equal(opened, 0);
 view.handleInput("\x1b"); await pending;
});
for (const focused of [false, true]) test(`Agents ${focused ? "focused entry" : "direct entry"} preserves normal Escape navigation`, () => {
 let closed = 0;
 const view = new AgentsView({ theme, rows: 18, store: taskStore(), sessionId: "parent", ...(focused ? { initialTaskId: "b" } : {}), now: () => 1000, onCancel() {}, onOpen() {}, onClose: () => { closed++; }, requestRender() {} });
 view.render(50);
 if (!focused) view.handleInput("\r");
 assert.match(view.render(50).map(stripAnsi).join("\n"), focused ? /Verifier activity/ : /Writer activity/);
 view.handleInput("\x1b");
 assert.equal(closed, 0, "Escape returns from details to the Agents list");
 assert.doesNotMatch(view.render(50).map(stripAnsi).join("\n"), /Verifier activity|Writer activity/);
 view.handleInput("\x1b"); assert.equal(closed, 1);
 view.dispose();
});

import assert from "node:assert/strict";
import test from "node:test";
import { registerStandalonePanel } from "../lib/standalone-panel.ts";
import { stripAnsi } from "../lib/terminal-theme.ts";

test("standalone /qs:panel with no mounted agents stays open until Esc and opens no Agents overlay", async () => {
 const commands = new Map<string, any>();
 let view: any, mounts = 0, closed = 0;
 registerStandalonePanel({
  events: { on: () => () => {}, emit: (_: string, request: any) => request.respond?.({ reviews: [] }) },
  on() {}, registerCommand: (name: string, command: any) => commands.set(name, command),
 } as never, () => 1000);
 const tui = { terminal: { rows: 40 }, requestRender() {} };
 const pending = commands.get("qs:panel").handler("", {
  hasUI: true, sessionManager: { getSessionId: () => "empty" },
  ui: { custom: (factory: any) => new Promise(resolve => {
   mounts++;
   view = factory(tui, { fg: (_: string, text: string) => text }, {}, (value: unknown) => { closed++; resolve(value); });
  }) },
 });
 const lines = view.render(120).map(stripAnsi);
 const y = lines.findIndex((line: string) => line.includes("No agents running"));
 assert.ok(y > 0);
 view.handleInput("\r");
 view.handleMouse({ type: "click", button: "left", x: 5, y, width: 120, height: 34 });
 await Promise.resolve();
 assert.equal(mounts, 1);
 assert.equal(closed, 0);
 view.handleInput("\x1b"); await pending;
 assert.equal(closed, 1);
});

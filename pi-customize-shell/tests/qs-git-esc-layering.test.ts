import assert from "node:assert/strict";
import test from "node:test";
import { TuiMainScreen, type Component, type Focusable, type OverlayHandle, type Terminal } from "@earendil-works/pi-tui";
import { createGitController } from "../lib/qs-git/view.ts";

const flush = () => new Promise<void>(resolve => setImmediate(resolve));
class Box implements Component, Focusable {
 focused = false; typed = "";
 name: string;
 constructor(name: string) { this.name = name; }
 render() { return [this.name]; }
 invalidate() {}
 handleInput(data: string) { this.typed += data; }
}
function rig() {
 let input: (data: string) => void = () => {};
 const terminal = {
  start(on: (data: string) => void) { input = on; }, stop() {}, async drainInput() {}, write() {},
  get columns() { return 160; }, get rows() { return 40; }, get kittyProtocolActive() { return true; },
  moveBy() {}, hideCursor() {}, showCursor() {}, clearLine() {}, clearFromCursor() {}, clearScreen() {}, setTitle() {}, setProgress() {}, setProgramStatus() {},
 } as unknown as Terminal;
 const tui = new TuiMainScreen(terminal, false);
 const editor = new Box("editor"); tui.addChild(editor); tui.setFocus(editor); tui.start();
 let handle: OverlayHandle | undefined;
 const deps: any = {
  readRepository: async () => ({ repo: "f", branch: "main", branches: ["main"], commits: [], total: 0, isRepository: true }),
  readDetail: async () => "D", loadContributions: async () => ({ cached: false, age: 0 }),
 };
 const ctx: any = { cwd: "/tmp/f", hasUI: true, mode: "tui", ui: {
  notify() {}, onTerminalInput: (h: any) => tui.addInputListener(h),
  custom: (factory: any, config: any) => new Promise<void>(resolve => {
   const component = factory(tui, { fg: (_: string, s: string) => s, bold: (s: string) => s }, {}, () => { handle?.hide(); resolve(); });
   handle = tui.showOverlay(component, typeof config.overlayOptions === "function" ? config.overlayOptions() : config.overlayOptions);
   config.onHandle?.(handle);
  }),
 } };
 return { tui, editor, get handle() { return handle; }, controller: createGitController("/tmp/none", "ctrl+\\", deps), ctx,
  send: async (data: string) => { input(data); await flush(); },
  listeners: () => (tui as any).inputListeners.size as number };
}

test("esc goes to a capturing overlay opened on top of the sidebar", async t => {
 const r = rig(); t.after(() => r.tui.stop()); r.controller.press(r.ctx); await flush();
 const top = new Box("settings"); r.tui.showOverlay(top, { anchor: "center", width: 40 }); await flush();
 await r.send("\x1b"); assert.equal(top.typed, "\x1b"); assert.equal(r.controller.isOpen(), true);
});
test("esc goes to an editor-replacing dialog while the sidebar is open", async t => {
 const r = rig(); t.after(() => r.tui.stop()); r.controller.press(r.ctx); await flush();
 const dialog = new Box("confirm"); r.tui.setFocus(dialog); await r.send("\x1b");
 assert.equal(dialog.typed, "\x1b"); assert.equal(r.controller.isOpen(), true);
});
test("no listener leak across every close path; kitty esc consumed, release ignored", async t => {
 const r = rig(); t.after(() => r.tui.stop()); const base = r.listeners();
 for (let i = 0; i < 3; i++) {
  let run = r.controller.press(r.ctx); await flush(); for (const c of "ab") await r.send(c);
  await r.send("\x1b[27;1:3u"); assert.equal(r.controller.isOpen(), true); await r.send("\x1b[27u"); await run;
  run = r.controller.press(r.ctx); await flush(); await r.send("\x1c"); await run;
  run = r.controller.press(r.ctx); await flush(); r.controller.press(r.ctx); await run;
  run = r.controller.press(r.ctx); await flush(); r.handle!.unfocus(); await r.send("\x1b[27u"); await run;
 }
 assert.equal(r.controller.isOpen(), false); assert.equal(r.listeners(), base);
 assert.equal(r.editor.typed, "", "keys typed while the sidebar had focus never reached the editor");
 await r.send("a"); assert.equal(r.editor.typed, "a");
});

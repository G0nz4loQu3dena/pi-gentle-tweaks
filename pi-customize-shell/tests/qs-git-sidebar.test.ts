import assert from "node:assert/strict";
import test from "node:test";
import { TuiMainScreen, visibleWidth, type Component, type Focusable, type OverlayHandle, type Terminal } from "@earendil-works/pi-tui";
import { createGitController, gitLayout, renderSidebar, renderGit, type GitState } from "../lib/qs-git/view.ts";
import type { CommitDetail } from "../lib/qs-git/graph.ts";
import { parseCalendar } from "../lib/qs-git/contributions.ts";
import { layoutGraph, type Commit } from "../lib/qs-git/graph.ts";
import gitExtension from "../extensions/qs-git.ts";

const KEY = "\x1b[103;4u"; // alt+shift+g (CSI-u)
const commit = (i: number, parents: string[] = []): Commit => ({ hash: String(i).padStart(40, "a"), parents, author: "Ada Lovelace", email: "a@b.c", timestamp: 1700000000, refs: "", subject: `commit ${i}` });
const commits = Array.from({ length: 40 }, (_, i) => commit(i, [String(i + 1).padStart(40, "a")]));
const calendarJSON = JSON.stringify({ data: { viewer: { contributionsCollection: { contributionCalendar: { totalContributions: 974, weeks: Array.from({ length: 53 }, (_, w) => ({ contributionDays: Array.from({ length: 7 }, (_, d) => ({ date: new Date(Date.UTC(2025, 0, 5 + w * 7 + d)).toISOString().slice(0, 10), contributionCount: (w + d) % 5 })) })) } } } } });
const repo = { repo: "fixture", branch: "main", branches: ["main", "topic"], commits, total: 400, isRepository: true };
const theme = { fg: (_: string, s: string) => s, bold: (s: string) => s };
const flush = () => new Promise<void>(resolve => setImmediate(resolve));
const state = (over: Partial<GitState> = {}): GitState => ({ ...repo, contributions: { calendar: parseCalendar(calendarJSON), cached: false, age: 0 }, cursor: 1, filter: "", selectedBranch: null, ...over });
const strip = (s: string) => s.replace(/\x1b\[[0-9;]*m/g, "");
const DETAIL: CommitDetail = { hash: "a".repeat(40), author: "Ada", email: "a@b.c", date: "2023-11-14T22:13:20+00:00", timestamp: 1700000000, subject: "DETAIL", body: "", files: [{ path: "file", added: 1, removed: 0, binary: false }], patch: ["diff --git a/file b/file", "@@ -0,0 +1 @@", "+x"], truncated: false };

class Editor implements Component, Focusable {
 focused = false; typed = ""; render() { return ["> " + this.typed]; } invalidate() {}
 handleInput(data: string) { this.typed += data; }
}

/** Real TUI + real focus handling; ctx.ui.custom mirrors Pi's overlay wiring (options resolved once, handle exposed). */
function rig(columns: number, rows = 40, deps: any = {}) {
 const term = { columns, rows };
 let input: (data: string) => void = () => {};
 const terminal: Terminal = {
  start(onInput) { input = onInput; }, stop() {}, async drainInput() {}, write() {},
  get columns() { return term.columns; }, get rows() { return term.rows; }, get kittyProtocolActive() { return true; },
  moveBy() {}, hideCursor() {}, showCursor() {}, clearLine() {}, clearFromCursor() {}, clearScreen() {}, setTitle() {}, setProgress() {}, setProgramStatus() {},
 } as unknown as Terminal;
 const tui = new TuiMainScreen(terminal, false);
 const editor = new Editor(); tui.addChild(editor); tui.setFocus(editor); tui.start();
 let handle: OverlayHandle | undefined, comp: any, customCalls = 0;
 const dependencies = { readRepository: async () => repo, readDetail: async () => DETAIL, loadContributions: async () => ({ calendar: parseCalendar(calendarJSON), cached: false, age: 0 }), ...deps };
 const ctx: any = { cwd: "/tmp/fixture", hasUI: true, mode: "tui", ui: { notify() {}, onTerminalInput: (h: any) => tui.addInputListener(h), custom: (factory: any, config: any) => { customCalls++; return new Promise<void>(resolve => {
  const c = factory(tui, theme, {}, () => { handle?.hide(); resolve(); });
  comp = c;
  const handleSeen = tui.showOverlay(c, typeof config.overlayOptions === "function" ? config.overlayOptions() : config.overlayOptions);
  handle = handleSeen; config.onHandle?.(handleSeen);
 }); } } };
 const controller = createGitController("/tmp/qs-git-agent", "alt+shift+g", dependencies);
 const press = () => { const wasOpen = controller.isOpen(); const p = controller.press(ctx); return wasOpen ? undefined : p; };
 const send = async (data: string) => { input(data); await flush(); };
 const owner = () => (handle?.isFocused() ? "git" : editor.focused ? "editor" : "none");
 const screen = () => { const w = handle?.getBounds()?.width ?? columnsFor(); return strip(comp.render(w).join("\n")); };
 const columnsFor = () => term.columns;
 const resize = async (cols: number, r = term.rows) => { term.columns = cols; term.rows = r; tui.renderNow(true); await flush(); tui.renderNow(true); await flush(); };
 return { tui, editor, term, press, send, owner, screen, resize, controller, get handle() { return handle; }, get customCalls() { return customCalls; }, render: () => { tui.renderNow(true); return handle?.getBounds(); } };
}

for (const [cols, mode] of [[109, "full"], [110, "sidebar"], [160, "sidebar"], [200, "sidebar"], [60, "full"]] as const) test(`layout decision at ${cols} columns is ${mode}`, () => {
 assert.equal(gitLayout(cols, 40).mode, mode);
});
test("sidebar width is 40% clamped to 44..60 and sits above the reserved editor/footer rows", () => {
 assert.deepEqual([110, 130, 160, 200, 300].map(c => gitLayout(c, 40).width), [44, 52, 60, 60, 60]);
 assert.equal(gitLayout(160, 40).height, 32);
 assert.ok(gitLayout(160, 12).height >= 10);
});

test("sidebar content: header, lanes + subject + age without author, grid fitting, hint", () => {
 const lines = renderSidebar(state(), 44, 30, false, theme, 1700000000000 + 4 * 86400000).map(strip);
 const text = lines.join("\n");
 assert.match(lines[1], /⎇ main\s+400 commits/);
 assert.match(text, /● +commit 0 +4d/);
 assert.ok(!/Ada|AL/.test(text), "no author");
 assert.match(text, /Mon/); assert.match(text, /974 contributions/);
 assert.match(lines.at(-2)!, /ctrl\+\\ focus/);
 assert.ok(!text.includes("▸"), "no selection highlight while unfocused");
 const focused = renderSidebar(state(), 44, 30, true, theme).map(strip);
 const hint = focused.slice(-3, -1).join(" ");
 assert.match(focused.join("\n"), /▸ .*commit 1/);
 for (const action of ["↑↓ move", "enter open", "/ filter", "b branch", "esc close"]) assert.ok(hint.includes(action), `${action} in ${hint}`);
 const blank = lines.findIndex(l => /Mon|Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec/.test(l));
 assert.equal(lines[blank - 1].replace(/[│ ]/g, ""), "", "blank gap above the grid");
});
test("rows keep fixed columns: selection marker and lane width never shift the subject", () => {
 const merge: Commit[] = [commit(1, [String(2).padStart(40, "a"), String(3).padStart(40, "a")]), commit(3, [String(4).padStart(40, "a")]), commit(2, [String(4).padStart(40, "a")]), commit(4)];
 for (const render of [(s: GitState) => renderSidebar(s, 50, 30, true, theme), (s: GitState) => renderGit(s, 100, 30, theme)]) {
  const out = render(state({ commits: merge, cursor: 0 })).map(strip);
  const columns = [1, 3, 2, 4].map(i => out.find(l => l.includes(`commit ${i} `))!.indexOf(`commit ${i}`));
  assert.equal(new Set(columns).size, 1, `subjects start in one column: ${columns}`);
 }
});
for (const width of [110, 140, 200]) test(`sidebar never overflows at ${width} columns`, () => {
 const { width: w, height } = gitLayout(width, 36);
 const lines = renderSidebar(state({ detail: "x".repeat(300) }), w, height, true, theme);
 const list = renderSidebar(state({ filter: "commit", searching: true }), w, height, false, theme);
 for (const out of [lines, list]) { assert.equal(out.length, height); assert.ok(out.every(l => visibleWidth(l) <= w)); }
});
for (const width of [60, 100]) test(`full-screen view never overflows at ${width} columns`, () => {
 const out = renderGit(state(), width, 30, theme); assert.equal(out.length, 30); assert.ok(out.every(l => visibleWidth(l) <= width));
});

test("one press at 160 columns opens the sidebar focused: arrows select at once, the editor gets no keys", async t => {
 const r = rig(160); t.after(() => r.tui.stop());
 const running = r.press(); await flush();
 assert.equal(r.owner(), "git");
 const bounds = r.render()!; assert.equal(bounds.col + bounds.width, 160); assert.equal(bounds.row, 0); assert.equal(bounds.width, 60); assert.equal(bounds.height, 32);
 await r.send("\x1b[B"); await r.send("\x1b[B"); assert.match(r.screen(), /▸ .*commit 2/);
 await r.send("h"); assert.equal(r.editor.typed, "", "keys stay in the sidebar");
 await r.send("\x1b"); await running;
 assert.equal(r.controller.isOpen(), false); assert.equal(r.owner(), "editor");
 await r.send("i"); assert.equal(r.editor.typed, "i");
});
test("the key again while the sidebar is open and focused closes it", async t => {
 const r = rig(160); t.after(() => r.tui.stop());
 const running = r.press(); await flush(); await r.send(KEY); await running;
 assert.equal(r.controller.isOpen(), false); assert.equal(r.owner(), "editor");
});
test("esc with the sidebar open but focus handed back to the editor closes it and is consumed; the next esc reaches the editor", async t => {
 const r = rig(160); t.after(() => r.tui.stop());
 const running = r.press(); await flush(); r.handle!.unfocus();
 await r.send("h"); await r.send("\x1b"); await running;
 assert.equal(r.controller.isOpen(), false); assert.equal(r.owner(), "editor");
 assert.equal(r.editor.typed, "h", "the esc that closed the sidebar never reached the editor");
 await r.send("\x1b"); assert.equal(r.editor.typed, "h\x1b", "sidebar closed: esc behaves as before");
});
test("esc inside the open sidebar overlay while focused closes it (consumed, editor untouched)", async t => {
 const r = rig(160); t.after(() => r.tui.stop());
 const running = r.press(); await flush(); assert.equal(r.owner(), "git");
 await r.send("\x1b"); await running;
 assert.equal(r.controller.isOpen(), false); assert.equal(r.owner(), "editor"); assert.equal(r.editor.typed, "");
 await r.send("\x1b"); assert.equal(r.editor.typed, "\x1b");
});
test("esc in a focused search only ends the search; the next esc closes", async t => {
 const r = rig(160); t.after(() => r.tui.stop());
 const running = r.press(); await flush();
 await r.send("/"); await r.send("c"); await r.send("\x1b");
 assert.equal(r.controller.isOpen(), true); await r.send("\x1b"); await running; assert.equal(r.controller.isOpen(), false);
});
test("the sidebar stops listening for esc once closed (no leaked listener)", async t => {
 const r = rig(160); t.after(() => r.tui.stop());
 const running = r.press(); await flush(); await r.send("\x1b"); await running;
 const again = r.press(); await flush(); await r.send("\x1b"); await again;
 await r.send("\x1b"); assert.equal(r.editor.typed, "\x1b");
});
test("enter opens the commit full-screen; esc returns to the sidebar first, then closes", async t => {
 const r = rig(160); t.after(() => r.tui.stop());
 const running = r.press(); await flush();
 await r.send("\r"); await flush();
 assert.match(r.screen(), /DETAIL/); assert.equal(r.render()!.width, 160); assert.equal(r.owner(), "git");
 await r.send("\x1b"); assert.ok(!/DETAIL/.test(r.screen())); assert.equal(r.render()!.width, 60); assert.equal(r.owner(), "git"); assert.equal(r.controller.isOpen(), true);
 await r.send("\x1b"); await running; assert.equal(r.controller.isOpen(), false);
});
test("below 110 columns the view is full-screen and focused; esc closes and returns focus", async t => {
 const r = rig(100); t.after(() => r.tui.stop());
 const running = r.press(); await flush();
 assert.equal(r.owner(), "git"); const b = r.render()!; assert.equal(b.width, 100); assert.equal(b.col, 0);
 await r.send("\r"); await flush(); assert.match(r.screen(), /DETAIL/);
 await r.send("\x1b"); assert.equal(r.owner(), "git"); assert.equal(r.controller.isOpen(), true);
 await r.send("\x1b"); await running;
 assert.equal(r.owner(), "editor"); assert.equal(r.controller.isOpen(), false);
 await r.send("z"); assert.equal(r.editor.typed, "z");
});
test("resize keeps selection, filter, branch and a single focus owner in both directions", async t => {
 const r = rig(160); t.after(() => r.tui.stop());
 const running = r.press(); await flush();
 await r.send("b"); await flush();
 await r.send("/"); for (const c of "commit") await r.send(c); await r.send("\r");
 await r.send("\x1b[B"); await r.send("\x1b[B");
 assert.match(r.screen(), /▸.*commit 2/);
 await r.resize(100); assert.equal(r.owner(), "git"); r.render(); assert.equal(r.handle!.getBounds()!.width, 100);
 assert.match(r.screen(), /▸.*commit 2/); assert.match(r.screen(), /commit/); assert.match(r.screen(), /main/);
 await r.resize(160); assert.equal(r.owner(), "git"); r.render(); assert.equal(r.handle!.getBounds()!.width, 60);
 assert.match(r.screen(), /▸.*commit 2/); assert.match(r.screen(), /\/ commit · main/);
 await r.send(KEY); await running;
 assert.equal(r.owner(), "editor");
});
test("resize while focus was handed back to the editor: full-screen takes input (never none), widening keeps it", async t => {
 const r = rig(160); t.after(() => r.tui.stop());
 const running = r.press(); await flush(); r.handle!.unfocus();
 assert.equal(r.owner(), "editor");
 await r.resize(90); assert.equal(r.owner(), "git");
 await r.resize(170); assert.equal(r.owner(), "git"); assert.equal(r.controller.isOpen(), true);
 await r.press(); await running; assert.equal(r.owner(), "editor");
});
test("resize with open detail keeps it", async t => {
 const r = rig(160); t.after(() => r.tui.stop());
 const running = r.press(); await flush(); await r.send("\r"); await flush();
 await r.resize(100); assert.match(r.screen(), /DETAIL/);
 await r.resize(160); assert.match(r.screen(), /DETAIL/); assert.equal(r.render()!.width, 160);
 await r.send(KEY); await running;
});
test("/qs:git command behaves like the key and does not block; child sessions register nothing", async () => {
 const commands = new Map<string, any>(), shortcuts = new Map<string, any>();
 const pi: any = { registerCommand: (n: string, c: any) => commands.set(n, c), registerShortcut: (k: string, c: any) => shortcuts.set(k, c), sendUserMessage() {} };
 gitExtension(pi, { PI_CODING_AGENT_DIR: "/tmp/qs-git-none", GENTLE_PI_CONFIG_HOME: "/tmp/qs-git-none", GENTLE_PI_AGENTS_CHILD: "1" });
 assert.equal(commands.size + shortcuts.size, 0);
 gitExtension(pi, { PI_CODING_AGENT_DIR: "/tmp/qs-git-none", GENTLE_PI_CONFIG_HOME: "/tmp/qs-git-none" });
 let calls = 0; const ctx: any = { cwd: "/tmp", hasUI: true, mode: "tui", ui: { notify() {}, custom: () => { calls++; return new Promise(() => {}); } } };
 await commands.get("qs:git").handler("", ctx); assert.equal(calls, 1, "handler returns while the view stays open");
});

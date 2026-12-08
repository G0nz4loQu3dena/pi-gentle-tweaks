import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { AgentSession, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { KeybindingsManager, TUI_KEYBINDINGS, visibleWidth } from "@earendil-works/pi-tui";
import settings from "../extensions/qs-settings.ts";

const ENTER = "\r", ESC = "\x1b", DOWN = "\x1b[B", ALT_P = "\x1b[112;3u";
const select = (name = "panel") => ["/", ...name, ENTER];
const record = (name = "panel", key = ALT_P) => [...select(name), ENTER, key];
const ACTIONS = "[ enter · Record key ]  [ s · Save ]  [ d · Remove ]";
const HINTS = "↑↓ command  ←→ column  / search  enter record key  s save  d remove  n new tab  esc close";

const REALISTIC = ["agents", "panel", "commands", "changes", "stats", "usage", "jobs", "images", "profiles", "persona", "mode", "yolo", "background-subagents", "double-esc-cancel", "scratch", "status", "status-timing", "telemetry", "rdd", "review-mode", "review-session-permission", "settings", "help", "update", "theme", "banner", "keymaps", "tools", "permissions", "notifications", "history", "export", "about", "reload", "diagnostics"].map(name => `qs:${name}`);

function setup(t: TestContext) {
	const home = mkdtempSync(join(tmpdir(), "qs-settings-test-"));
	t.after(() => rmSync(home, { recursive: true, force: true }));
	const env = { PI_CODING_AGENT_DIR: home, GENTLE_PI_CONFIG_HOME: home };
	const path = join(home, "qs-settings-shortcuts.json");
	function boot(child = false, width = 120, rows = 30, names?: string[]) {
		const commands = new Map<string, any>(), shortcuts = new Map<string, any>(), defaultShortcuts = new Map<string, any>();
		const messages: [string, string][] = [], sent: unknown[] = [], frames: string[] = [];
		let inputs: string[] = [], options: any;
		const pi = {
			registerCommand: (name: string, value: unknown) => commands.set(name, value),
			// ctrl+q / ctrl+space are the /qs:panel and /qs:settings defaults, not saved shortcuts.
			registerShortcut: (key: string, value: unknown) => (["ctrl+q", "ctrl+space"].includes(key) ? defaultShortcuts : shortcuts).set(key, value),
			getCommands: () => (names ?? ["qs:panel", "qs:agents", "qs:profiles", "qs:mode", "qs:other", "unrelated", ...commands.keys()]).map(name => ({ name, source: "extension", description: `Open ${name}` })),
			sendUserMessage: (...args: unknown[]) => sent.push(args),
		} as unknown as ExtensionAPI;
		settings(pi, { ...env, ...(child ? { GENTLE_PI_AGENTS_CHILD: "1" } : {}) });
		const ctx = {
			mode: "tui", hasUI: true, isIdle: () => true,
			ui: {
				notify: (message: string, level: string) => messages.push([message, level]),
				custom: async (factory: any, config: any) => {
					options = config;
					let done = false;
					const theme = { fg: (_: string, text: string) => text, bg: (_: string, text: string) => text, bold: (s: string) => s };
					const component = await factory({ terminal: { rows }, requestRender() {} }, theme, new KeybindingsManager({ ...TUI_KEYBINDINGS, "app.clear": { defaultKeys: "ctrl+c", description: "Clear" } }), () => { done = true; });
					const frame = () => {
						const lines = component.render(width);
						assert.equal(lines.length, rows, "full-screen height");
						assert.ok(lines.every((line: string) => visibleWidth(line) <= width), "no horizontal overflow");
						frames.push(lines.join("\n"));
					};
					frame();
					for (const input of inputs) {
						assert.equal(done, false, "dialog must still own the input");
						component.handleInput(input);
						frame();
					}
					assert.equal(done, true, "script must close the settings view");
				},
			},
		};
		return { commands, shortcuts, defaultShortcuts, messages, frames, sent, ctx, get options() { return options; },
			async run(keys: string[]) {
				inputs = keys;
				await commands.get("qs:settings").handler("", ctx);
			} };
	}
	return { boot, path };
}

for (const width of [120, 70]) test(`full-screen Shortcuts tab, grouped commands, actions and hints at ${width} columns`, async t => {
	const { boot } = setup(t);
	const r = boot(false, width);
	await r.run([ESC]);
	assert.deepEqual(r.options, { overlay: true, overlayOptions: { anchor: "center", width: "100%", maxHeight: "100%", margin: 0 } });
	const frame = r.frames[0];
	for (const text of ["Shortcuts", "VIEWS", "MODELS & PROFILES", "SESSION", "OTHER", "/qs:panel", "Open qs:agents", "Current", "Pending", ACTIONS]) assert.ok(frame.includes(text), text);
	assert.ok(frame.replace(/[│\n]/g, " ").replace(/\s+/g, " ").includes(HINTS.replace(/\s+/g, " ")), "complete hints, wrapped only on narrow screens");
	if (width === 120) assert.ok(frame.includes(HINTS), "exact wide hint row");
	assert.doesNotMatch(frame, /Settings >|unrelated|Gentle Shell|Gentleman/);
	assert.match(frame, /▸ \/qs:agents/);
	assert.ok(frame.indexOf("Current none · Pending none") > frame.indexOf("OTHER"), "detail below groups");
	assert.ok(frame.indexOf("Current none · Pending none") < frame.indexOf(ACTIONS), "detail above actions");
	t.diagnostic(`Shortcuts ${width} columns:\n${frame}`);
});

for (const [width, count] of [[180, 3], [148, 3], [147, 2], [130, 2], [120, 2], [99, 2], [98, 1], [90, 1], [70, 1], [60, 1]]) test(`responsive columns at ${width}`, async t => {
	const { boot, path } = setup(t);
	writeFileSync(path, JSON.stringify({ schema: 1, bindings: { "qs:agents": "shift+super+a" } }));
	const r = boot(false, width, 55, REALISTIC);
	await r.run([ESC]);
	const frame = r.frames[0], rows = frame.split("\n");
	assert.equal(Math.max(...rows.map(row => (row.match(/\/qs:[\w-]+\s+(?:—|shift\+super\+a)/g) ?? []).length)), count);
	for (const heading of ["VIEWS", "MODELS & PROFILES", "SESSION", "OTHER"]) assert.ok(frame.includes(heading));
	assert.ok(frame.indexOf("Current shift+super+a · Pending shift+super+a") > frame.lastIndexOf("/qs:update"));
	assert.ok(frame.indexOf("Current shift+super+a · Pending shift+super+a") < frame.indexOf(ACTIONS));
	assert.ok(frame.includes("shift+super+a"));
	if ([180, 120, 70].includes(width)) t.diagnostic(`Realistic ${width}:\n${frame}`);
});

const contentRows = (frame: string) => frame.split("\n").slice(1, -1).map(row => row.slice(2, -2).trimEnd());

for (const height of [45, 37, 24]) test(`spacing yields before command content at 120x${height}`, async t => {
	const { boot } = setup(t), r = boot(false, 120, height, REALISTIC);
	await r.run([ESC]);
	const rows = contentRows(r.frames[0]);
	const subtitle = rows.indexOf("Assign keys to /qs:* commands");
	const detail = rows.indexOf("/qs:agents");
	const actions = rows.findIndex(row => row.startsWith(ACTIONS));
	assert.equal(rows.at(-1), "Esc closes and discards unsaved changes.", "notice pinned above bottom border");
	if (height === 45) {
		assert.equal(rows[subtitle + 1], "", "subtitle gap");
		assert.match(rows[subtitle + 2], /VIEWS/);
		assert.equal(rows[detail - 1], "", "columns/detail gap");
		assert.deepEqual(rows.slice(detail, actions), ["/qs:agents", "Open qs:agents", "", "Current none · Pending none", ""]);
		assert.deepEqual(rows.slice(actions + 1), ["", HINTS, "", "Esc closes and discards unsaved changes."]);
		assert.ok(rows.some((row, i) => row.includes("MODELS & PROFILES") && rows[i - 1].slice(0, 56).trim() === ""), "existing gap within the first column");
	} else {
		assert.match(rows[subtitle + 1], /VIEWS/, "subtitle gap yields");
		assert.deepEqual(rows.slice(detail, actions), ["/qs:agents", "Open qs:agents", "Current none · Pending none"]);
		assert.deepEqual(rows.slice(actions + 1), [HINTS, "Esc closes and discards unsaved changes."]);
		assert.notEqual(rows[detail - 1], "", "columns/detail gap yields before scrolling");
		if (height === 37) for (const name of REALISTIC) assert.match(r.frames[0], new RegExp(`/${name}\\s`), `keep ${name} before spending rows on gaps`);
		else assert.match(rows[detail - 1], /\/qs:profiles/, "reclaimed gap displays one more command row");
	}
	t.diagnostic(`Bottom 14 rows at 120x${height}:\n${r.frames[0].split("\n").slice(-14).join("\n")}`);
});

test("gaps yield in a defined order before the complete list needs scrolling", async t => {
	const { boot } = setup(t);
	for (let height = 37; height <= 43; height++) {
		const r = boot(false, 120, height, REALISTIC);
		await r.run([ESC]);
		const rows = contentRows(r.frames[0]);
		const before = (text: string) => rows[rows.findIndex(row => row.startsWith(text)) - 1] === "";
		assert.deepEqual([
			before("/qs:agents"), before(ACTIONS), before(HINTS),
			before("Esc closes"), before("Current"), before("VIEWS"),
		], Array.from({ length: 6 }, (_, i) => i < height - 37), `gap priority at ${height} rows`);
		for (const name of REALISTIC) assert.match(r.frames[0], new RegExp(`/${name}\\s`));
	}
});

test("column navigation follows contiguous visual order and nearest adjacent row", async t => {
	const { boot } = setup(t), r = boot(false, 180, 40, REALISTIC);
	await r.run(["\x1b[C", "\x1b[D", DOWN, "\x1b[A", ...Array(10).fill(DOWN), "\x1b[A", ESC]);
	assert.match(r.frames[1], /▸ \/qs:background-subagents/);
	assert.match(r.frames[2], /▸ \/qs:agents/);
	assert.match(r.frames[3], /▸ \/qs:changes/);
	assert.match(r.frames[4], /▸ \/qs:agents/);
	assert.match(r.frames[14], /▸ \/qs:background-subagents/);
	assert.match(r.frames[15], /▸ \/qs:profiles/);
	const scroll = boot(false, 70, 18, REALISTIC);
	await scroll.run([...Array(34).fill(DOWN), ESC]);
	for (const frame of scroll.frames) {
		assert.match(frame, /▸ \/qs:/);
		assert.ok(frame.includes(ACTIONS));
		assert.match(frame, /Current (none|ctrl\+q|ctrl\+space) · Pending (none|ctrl\+q|ctrl\+space)/);
		assert.ok(frame.includes("esc close"));
	}
	assert.match(scroll.frames.at(-1)!, /▸ \/qs:update/);
});

test("recording stages a key until s saves; restart dispatches the command", async t => {
	const { boot, path } = setup(t);
	const pending = boot();
	await pending.run([...record(), ESC]);
	assert.match(pending.frames.join("\n"), /Recording: press a key combination/);
	assert.match(pending.frames.join("\n"), /Pending\s+alt\+p/);
	assert.match(pending.frames.join("\n"), /Unsaved/);
	assert.equal(existsSync(path), false, "Esc discards unsaved changes");
	const saved = boot();
	await saved.run([...record(), "s", ESC]);
	assert.deepEqual(JSON.parse(readFileSync(path, "utf8")), { schema: 1, bindings: { "qs:panel": "alt+p" } });
	assert.match(saved.frames.at(-1)!, /Saved/);
	assert.match(saved.frames.at(-1)!, /Run \/reload to apply it\./);
	assert.equal(saved.shortcuts.size, 0, "new keys require reload");
	const restarted = boot();
	assert.deepEqual([...restarted.shortcuts.keys()], ["alt+p"]);
	await restarted.shortcuts.get("alt+p").handler(restarted.ctx);
	assert.deepEqual(restarted.sent, [["/qs:panel", { expandPromptTemplates: true }]]);
});

test("change, cancel recording without losing draft, save and remove", async t => {
	const { boot, path } = setup(t);
	await boot().run([...record(), "s", ESC]);
	const r = boot();
	await r.run([...record("panel", "\x1bq"), ENTER, ESC, "s", ESC]);
	assert.match(r.frames.at(-1)!, /Current\s+alt\+q/);
	assert.deepEqual([...boot().shortcuts.keys()], ["alt+q"]);
	const removed = boot();
	await removed.run([...select(), "d", ESC]);
	assert.deepEqual(JSON.parse(readFileSync(path, "utf8")), { schema: 1, bindings: {} });
	assert.match(removed.frames.at(-1)!, /Saved/);
});

for (const [key, owner] of [["\x03", "Pi (tui.input.copy)"], ["\x1ba", "Subagents overlay"], ["\x1bu", "Subscription usage"], ["\x1b[1;4A", "Todo scroll up"]]) {
	test(`collision refuses ${owner} with no persistence change`, async t => {
		const { boot, path } = setup(t);
		await boot().run([...record("panel", "\x1bq"), "s", ESC]);
		const before = readFileSync(path, "utf8"), r = boot();
		await r.run([...record("panel", key), "s", ESC]);
		assert.equal(r.messages.length, 1);
		assert.equal(r.messages[0][1], "warning");
		assert.ok(r.messages[0][0].includes(`is used by ${owner}; choose another key.`));
		assert.ok(r.frames.at(-1)!.includes(r.messages[0][0]));
		assert.equal(readFileSync(path, "utf8"), before);
		assert.deepEqual([...boot().shortcuts.keys()], ["alt+q"]);
	});
}

test("saved and pending shortcut collisions are refused", async t => {
	const { boot, path } = setup(t);
	await boot().run([...record(), "s", ESC]);
	const before = readFileSync(path, "utf8"), r = boot();
	await r.run([...record("other"), "s", ESC]);
	assert.deepEqual(r.messages, [["alt+p is used by /qs:panel; choose another key.", "warning"]]);
	assert.equal(readFileSync(path, "utf8"), before);
	const draft = boot();
	await draft.run([...record("panel", "\x1bq"), ...record("other", "\x1bq"), ESC]);
	assert.deepEqual(draft.messages, [["alt+q is used by /qs:panel; choose another key.", "warning"]]);
	assert.equal(readFileSync(path, "utf8"), before);
	const stillSaved = boot();
	await stillSaved.run([...record("panel", "\x1bq"), ...record("other"), ESC]);
	assert.deepEqual(stillSaved.messages, [["alt+p is used by /qs:panel; choose another key.", "warning"]]);
	assert.equal(readFileSync(path, "utf8"), before);
});

test("remove persists only the selected command, leaving another draft unsaved", async t => {
	const { boot, path } = setup(t);
	await boot().run([...record(), "s", ESC]);
	const r = boot();
	await r.run([...record("other", "\x1bq"), ...select(), "d", ESC]);
	assert.deepEqual(JSON.parse(readFileSync(path, "utf8")), { schema: 1, bindings: {} });
	assert.match(r.frames.at(-1)!, /Unsaved/);
});

for (const width of [120, 70]) test(`short terminal keeps selected command, recording and footer at ${width} columns`, async t => {
	const { boot } = setup(t);
	const r = boot(false, width, 20);
	await r.run([...select(), ENTER, ESC, ESC]);
	assert.match(r.frames.at(-3)!, /Recording: press a key combination/);
	assert.ok(r.frames.at(-3)!.includes(ACTIONS));
	assert.match(r.frames.at(-3)!, /▸ \/qs:panel/);
});

test("Esc recording cancels, search filters, arrows select and empty results disable recording", async t => {
	const { boot, path } = setup(t);
	const r = boot();
	await r.run([...select(), ENTER, ESC, DOWN, ESC]);
	assert.equal(existsSync(path), false);
	assert.deepEqual(r.messages, []);
	const empty = boot();
	await empty.run(["/", ..."zzzz", ENTER, ENTER, "s", "d", ESC]);
	assert.match(empty.frames.at(-1)!, /No matching commands/);
	assert.equal(existsSync(path), false);
	const arrows = boot();
	await arrows.run([DOWN, ESC]);
	assert.match(arrows.frames.at(-1)!, /▸ \/qs:panel/);
});

test("missing/corrupt files stay unchanged on cancellation; children register nothing", async t => {
	const { boot, path } = setup(t);
	assert.equal(boot().shortcuts.size, 0);
	for (const content of ["{bad", "[]", '{"bindings":{"qs:panel":42}}']) {
		writeFileSync(path, content);
		const r = boot();
		assert.equal(r.shortcuts.size, 0);
		await r.run([...select(), ENTER, ESC, ESC]);
		assert.equal(readFileSync(path, "utf8"), content);
	}
	await boot().run([...record(), "s", ESC]);
	const child = boot(true);
	assert.equal(child.commands.size, 0);
	assert.equal(child.shortcuts.size, 0);
});

test("search and recording own n before new-tab navigation", async t => {
 const { boot, path } = setup(t), r = boot();
 await r.run(["/", "n", ENTER, ENTER, "n", ESC]);
 assert.ok(r.frames.every(frame => !frame.includes("What should this tab do?")));
 assert.match(r.frames[2], /Search: > n/);
 assert.equal(existsSync(path), false);
 assert.equal(r.messages.length, 1, "plain n reaches key validation instead of the wizard");
});

for (const busy of [true, false]) test(`saved shortcut uses SDK command dispatch while ${busy ? "busy" : "idle"}, without prompting the agent`, async t => {
 const { boot, path } = setup(t);
 writeFileSync(path, JSON.stringify({ schema: 1, bindings: { "qs:panel": "alt+p" } }));
 const before = readFileSync(path, "utf8"), r = boot();
 const calls: unknown[] = [], prompts: unknown[] = [], errors: unknown[] = [];
 r.ctx.isIdle = () => !busy;
 // Exercise the actual SDK public sendUserMessage → prompt command-dispatch
 // path, with a fake runtime/runner and no provider, credentials or filesystem.
 const session = Object.assign(Object.create(AgentSession.prototype), {
  _isAgentRunActive: busy,
  _extensionRunner: {
   getCommand: (name: string) => name === "qs:panel" ? { handler: async (args: string, ctx: unknown) => { calls.push([args, ctx]); } } : undefined,
   createCommandContext: () => r.ctx,
   emitError: (error: unknown) => errors.push(error),
  },
  agent: { state: { isStreaming: busy }, prompt: (...args: unknown[]) => { prompts.push(args); } },
 });
 assert.equal(session.isStreaming, busy);
 const pending: Promise<void>[] = [];
 const pi: any = {
  registerCommand() {},
  registerShortcut(key: string, value: unknown) { r.shortcuts.set(key, value); },
  getCommands: () => [{ name: "qs:panel", source: "extension" }],
  sendUserMessage: (content: string, options: any) => { pending.push(session.sendUserMessage(content, options)); },
 };
 settings(pi, { PI_CODING_AGENT_DIR: path.slice(0, -"/qs-settings-shortcuts.json".length) });
 await r.shortcuts.get("alt+p").handler(r.ctx);
 await Promise.all(pending);
 assert.deepEqual(calls, [["", r.ctx]]);
 assert.deepEqual(prompts, []);
 assert.deepEqual(errors, []);
 assert.deepEqual(r.messages, []);
 assert.equal(readFileSync(path, "utf8"), before);
});

test("ODD default appears in Shortcuts, can be reassigned, and keeps collision protection for other commands", async t => {
 const { boot, path } = setup(t);
 const r = boot(false, 120, 30, ["qs:odd", "qs:panel", "qs:settings"]);
 await r.run([...select("odd"), ESC]);
 assert.ok(r.frames.some(frame => frame.includes("Current alt+o · Pending alt+o")));
 const changed = boot(false, 120, 30, ["qs:odd", "qs:panel", "qs:settings"]);
 await changed.run([...record("odd", "\x1b[111;7u"), "s", ESC]);
 assert.deepEqual(JSON.parse(readFileSync(path, "utf8")).bindings, { "qs:odd": "ctrl+alt+o" });
 const before = readFileSync(path, "utf8"), collision = boot(false, 120, 30, ["qs:odd", "qs:panel", "qs:settings"]);
 await collision.run([...record("panel", "\x1b[111;3u"), "s", ESC]);
 assert.equal(readFileSync(path, "utf8"), before);
 assert.ok(collision.messages.some(([message]) => message.includes("Toggle ODD on/lite")));
});

test("Git default appears, can be reassigned/restored and protects its key", async t => {
 const { boot, path } = setup(t);
 const names = ["qs:git", "qs:panel", "qs:settings"];
 const initial = boot(false, 120, 30, names);
 await initial.run([...select("git"), ESC]);
 assert.match(initial.frames.join("\n"), /Current ctrl\+\\ · Pending ctrl\+\\/);
 assert.match(initial.frames[0], /\/qs:git\s+ctrl\+\\/);
 const assigned = boot(false, 120, 30, names);
 await assigned.run([...record("git", "\x1b[103;7u"), "s", ESC]);
 assert.deepEqual(JSON.parse(readFileSync(path,"utf8")).bindings,{"qs:git":"ctrl+alt+g"});
 const before = readFileSync(path,"utf8"), collision = boot(false,120,30,names);
 await collision.run([...record("panel", "\x1b[103;7u"), "s", ESC]);
 assert.equal(collision.messages.length, 1); assert.equal(collision.messages[0][1], "warning");
 assert.equal(readFileSync(path,"utf8"),before);
 const removed = boot(false,120,30,names);
 await removed.run([...select("git"), "d", ESC]);
 assert.deepEqual(JSON.parse(readFileSync(path,"utf8")).bindings,{});
 assert.match(removed.frames.at(-1)!,/Current ctrl\+\\ · Pending ctrl\+\\/);
 const defaultOwner = boot(false,120,30,names);
 await defaultOwner.run([...record("panel", "\x1c"), "s", ESC]);
 assert.deepEqual(defaultOwner.messages,[["ctrl+\\ is used by Git history; choose another key.","warning"]], "default git key protected");
 const own = boot(false,120,30,names);
 await own.run([...record("git", "\x1c"), "s", ESC]);
 assert.equal(own.messages.length,1); assert.equal(own.messages[0][1],"info");
});

test("panel and settings defaults appear in Shortcuts, register as keys and protect them", async t => {
 const { boot } = setup(t);
 const names = ["qs:git", "qs:panel", "qs:settings"];
 const r = boot(false,120,30,names);
 await r.run([...select("panel"), ESC]);
 assert.match(r.frames.join("\n"), /Current ctrl\+q · Pending ctrl\+q/);
 const s = boot(false,120,30,names);
 await s.run([...select("settings"), ESC]);
 assert.match(s.frames.join("\n"), /Current ctrl\+space · Pending ctrl\+space/);
 assert.deepEqual([...s.defaultShortcuts.keys()].sort(), ["ctrl+q", "ctrl+space"]); assert.equal(s.shortcuts.size, 0);
 await s.defaultShortcuts.get("ctrl+q").handler({ ui: { notify() {} } });
 assert.deepEqual(s.sent, [["/qs:panel", { expandPromptTemplates: true }]]);
 const clash = boot(false,120,30,names);
 await clash.run([...record("git", "\x11"), "s", ESC]);
 assert.deepEqual(clash.messages,[["ctrl+q is used by Activity panel; choose another key.","warning"]]);
 const child = boot(true,120,30,names);
 assert.equal(child.shortcuts.size + child.defaultShortcuts.size, 0);
 const saved = boot(false,120,30,names);
 await saved.run([...record("panel", "\x12"), "s", ESC]);
 const after = boot(false,120,30,names);
 assert.deepEqual([...after.shortcuts.keys()], ["ctrl+r"]); assert.deepEqual([...after.defaultShortcuts.keys()], ["ctrl+space"], "a saved key replaces the panel default");
});

for (const [name, bytes, key] of [["alt+shift", "\x1b[104;4u", "shift+alt+h"], ["ctrl+shift", "\x1b[104;6u", "ctrl+shift+h"], ["super", "\x1b[104;9u", "super+h"]] as const)
test(`recording ${name}+* warns about modifier reporting but still stages the key`, async t => {
 const { boot, path } = setup(t);
 const r = boot(false,120,30,["qs:git","qs:panel","qs:settings"]);
 await r.run([...record("panel", bytes), "s", ESC]);
 assert.ok(r.messages.some(([m, level]) => level === "warning" && m.includes(key) && m.includes("needs a terminal that reports modifiers (Kitty protocol); on macOS enable Option as Alt or prefer a Ctrl key")), JSON.stringify(r.messages));
 assert.deepEqual(JSON.parse(readFileSync(path,"utf8")).bindings,{"qs:panel":key}, "warned, not refused");
});
test("recording a plain ctrl key gives no modifier warning", async t => {
 const { boot } = setup(t);
 const r = boot(false,120,30,["qs:git","qs:panel","qs:settings"]);
 await r.run([...record("panel", "\x12"), "s", ESC]);
 assert.ok(!r.messages.some(([m]) => /Kitty/.test(m)));
});

test("unavailable command never becomes an agent prompt", async t => {
 const { boot, path } = setup(t);
 writeFileSync(path, JSON.stringify({ schema: 1, bindings: { "qs:missing": "alt+p" } }));
 const r = boot();
 r.ctx.isIdle = () => false;
 await r.shortcuts.get("alt+p").handler(r.ctx);
 assert.deepEqual(r.messages, [["/qs:missing is not available in this session.", "warning"]]);
 assert.deepEqual(r.sent, []);
});

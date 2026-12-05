import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { KeybindingsManager, TUI_KEYBINDINGS } from "@earendil-works/pi-tui";
import settings from "../extensions/qs-settings.ts";

const ENTER = "\r", ESC = "\x1b", DOWN = "\x1b[B";
const open = (name = "panel") => [ENTER, ...name, ENTER, ENTER];
const close = [ESC, ESC, ESC];

function setup(t: TestContext) {
	const home = mkdtempSync(join(tmpdir(), "qs-settings-test-"));
	t.after(() => rmSync(home, { recursive: true, force: true }));
	const env = { PI_CODING_AGENT_DIR: home, GENTLE_PI_CONFIG_HOME: home };
	const path = join(home, "qs-settings-shortcuts.json");
	function boot(child = false) {
		const commands = new Map<string, any>(), shortcuts = new Map<string, any>();
		const messages: [string, string][] = [], sent: unknown[] = [], frames: string[] = [];
		let inputs: string[] = [];
		const pi = {
			registerCommand: (name: string, options: unknown) => commands.set(name, options),
			registerShortcut: (key: string, options: unknown) => shortcuts.set(key, options),
			getCommands: () => ["qs:panel", "qs:agents", "qs:other", "unrelated", ...commands.keys()].map(name => ({ name, description: `Open ${name}` })),
			sendUserMessage: (...args: unknown[]) => sent.push(args),
		} as unknown as ExtensionAPI;
		settings(pi, { ...env, ...(child ? { GENTLE_PI_AGENTS_CHILD: "1" } : {}) });
		const ctx = {
			mode: "tui", hasUI: true, isIdle: () => true,
			ui: {
				notify: (message: string, level: string) => messages.push([message, level]),
				custom: async (factory: any) => {
					let done = false;
					const theme = { fg: (_: string, text: string) => text, bold: (s: string) => s };
					const component = await factory({ terminal: { rows: 30 }, requestRender() {} }, theme, new KeybindingsManager({ ...TUI_KEYBINDINGS, "app.clear": { defaultKeys: "ctrl+c", description: "Clear" } }), () => { done = true; });
					frames.push(component.render(90).join("\n"));
					for (const input of inputs) {
						assert.equal(done, false, "dialog must still own the input");
						component.handleInput(input);
						frames.push(component.render(90).join("\n"));
					}
					assert.equal(done, true, "script must close the settings view");
				},
			},
		};
		return { commands, shortcuts, messages, frames, sent, ctx,
			async run(keys: string[]) {
				inputs = keys;
				assert.ok(commands.has("qs:settings"));
				await commands.get("qs:settings").handler("", ctx);
			} };
	}
	return { boot, path, env };
}

test("capture, save, restart and execute a registered qs command", async t => {
	const { boot } = setup(t);
	const first = boot();
	assert.ok(first.commands.has("qs:settings"));
	await first.run([...open(), "\x1b[112;3u", ...close]);
	assert.match(first.frames.join("\n"), /Press.*combination/);
	assert.deepEqual(first.messages, [["/qs:panel: alt+p. Run /reload to apply it.", "info"]]);
	assert.equal(first.shortcuts.size, 0, "new keys require reload");
	const restarted = boot();
	assert.deepEqual([...restarted.shortcuts.keys()], ["alt+p"]);
	await restarted.shortcuts.get("alt+p").handler(restarted.ctx);
	assert.deepEqual(restarted.sent, [["/qs:panel", { expandPromptTemplates: true }]]);
});

test("missing and corrupt files are empty and never crash", async t => {
	const { boot, path } = setup(t);
	assert.equal(boot().shortcuts.size, 0);
	for (const content of ["{bad", "[]", '{"bindings":{"qs:panel":42}}']) {
		writeFileSync(path, content);
		const r = boot();
		assert.equal(r.shortcuts.size, 0);
		await r.run([...open(), ESC, ...close]);
		assert.equal(readFileSync(path, "utf8"), content, "cancellation preserves even invalid data");
	}
});

test("changing and removing a shortcut survives restart", async t => {
	const { boot } = setup(t);
	await boot().run([...open(), "\x1b[112;3u", ...close]);
	const changed = boot();
	await changed.run([...open(), "\x1bq", ...close]);
	assert.deepEqual([...boot().shortcuts.keys()], ["alt+q"]);
	const removed = boot();
	await removed.run([ENTER, ..."panel", ENTER, DOWN, ENTER, ...close]);
	assert.deepEqual(removed.messages, [["/qs:panel: none. Run /reload to apply it.", "info"]]);
	assert.equal(boot().shortcuts.size, 0);
});

for (const [key, label] of [["\x03", "Pi"], ["\x1ba", "Subagents"], ["\x1bu", "Subscription usage"], ["\x1b[1;4A", "Todo"]]) {
	test(`collision refuses ${label} and preserves saved data`, async t => {
		const { boot, path } = setup(t);
		await boot().run([...open(), "\x1bq", ...close]);
		const before = readFileSync(path, "utf8");
		const r = boot();
		await r.run([...open(), key, ...close]);
		assert.equal(r.messages.length, 1);
		assert.equal(r.messages[0][1], "warning");
		assert.match(r.messages[0][0], new RegExp(label, "i"));
		assert.equal(readFileSync(path, "utf8"), before);
		assert.deepEqual([...boot().shortcuts.keys()], ["alt+q"]);
	});
}

test("another saved shortcut collision is refused, not displaced", async t => {
	const { boot, path } = setup(t);
	await boot().run([...open(), "\x1b[112;3u", ...close]);
	const before = readFileSync(path, "utf8");
	const r = boot();
	await r.run([...open("other"), "\x1b[112;3u", ...close]);
	assert.deepEqual(r.messages, [["alt+p is used by /qs:panel; choose another key.", "warning"]]);
	assert.equal(readFileSync(path, "utf8"), before);
});

test("search only lists qs commands; Esc capture cancels without registering", async t => {
	const { boot } = setup(t);
	const r = boot();
	await r.run([...open(), ESC, ...close]);
	assert.equal(r.shortcuts.size, 0);
	assert.deepEqual(r.messages, []);
	assert.doesNotMatch(r.frames.join("\n"), /unrelated/);
	assert.match(r.frames.join("\n"), /Shortcuts/);
});

test("child session registers nothing, even with saved shortcuts", async t => {
	const { boot } = setup(t);
	await boot().run([...open(), "\x1b[112;3u", ...close]);
	const child = boot(true);
	assert.equal(child.commands.size, 0);
	assert.equal(child.shortcuts.size, 0);
});

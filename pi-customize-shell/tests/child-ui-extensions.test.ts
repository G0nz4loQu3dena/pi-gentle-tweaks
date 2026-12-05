import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import gentleMusic from "../extensions/gentle-music.ts";
import gentleTps from "../extensions/gentle-tps.ts";
import startupBanner from "../extensions/startup-banner.ts";
import qsSettings from "../extensions/qs-settings.ts";

// gentle-shell#3386 phase 2: delegated children (GENTLE_PI_AGENTS_CHILD=1) have no
// terminal, so the UI-only entrypoints register nothing there. Parents are unchanged.

function asChild(t: TestContext, child: boolean) {
	const previous = process.env.GENTLE_PI_AGENTS_CHILD;
	if (child) process.env.GENTLE_PI_AGENTS_CHILD = "1";
	else delete process.env.GENTLE_PI_AGENTS_CHILD;
	t.after(() => {
		if (previous === undefined) delete process.env.GENTLE_PI_AGENTS_CHILD;
		else process.env.GENTLE_PI_AGENTS_CHILD = previous;
	});
}

function recorder() {
	const events: string[] = [];
	const commands: string[] = [];
	const handlers = new Map<string, (...args: any[]) => unknown>();
	const pi = {
		on: (name: string, handler: (...args: any[]) => unknown) => { events.push(name); handlers.set(name, handler); },
		registerCommand: (name: string) => { commands.push(name); },
		registerShortcut: (name: string) => { commands.push(`shortcut:${String(name)}`); },
		getCommands: () => [],
		getAllTools: () => [],
	} as unknown as ExtensionAPI;
	return { pi, events, commands, handlers };
}

test("S1: a child session registers no qs:settings command, shortcut or hook", (t) => {
	asChild(t, true);
	const r = recorder();
	qsSettings(r.pi);
	assert.deepEqual([r.events, r.commands], [[], []]);
});

const usage = { input: 7, output: 20, cacheRead: 3, cacheWrite: 2, totalTokens: 32 };

test("S1: a child session registers no gentle-tps hooks", (t) => {
	asChild(t, true);
	const r = recorder();
	gentleTps(r.pi);
	assert.deepEqual(r.events, []);
});

test("S1: a child session registers no gentle-music command or hook", (t) => {
	asChild(t, true);
	const r = recorder();
	gentleMusic(r.pi);
	assert.deepEqual([r.events, r.commands], [[], []]);
});

test("S1: a child session registers no startup-banner commands or hooks", (t) => {
	asChild(t, true);
	const r = recorder();
	startupBanner(r.pi);
	assert.deepEqual([r.events, r.commands], [[], []]);
});

test("S4: a parent session still gets the gentle-tps notification", (t) => {
	asChild(t, false);
	let now = 0;
	t.mock.method(Date, "now", () => now);
	const r = recorder();
	gentleTps(r.pi);
	assert.deepEqual(r.events, ["agent_start", "agent_end"]);
	const notes: string[] = [];
	r.handlers.get("agent_start")!({}, {});
	now = 1000;
	r.handlers.get("agent_end")!({ messages: [{ role: "assistant", content: [], usage }] }, { hasUI: true, ui: { notify: (m: string) => notes.push(m) } });
	assert.equal(notes.length, 1);
	assert.match(notes[0], /^TPS 20\.0 tok\/s\./);
});

test("S4: a parent session still gets /qs:music and its shutdown hook", (t) => {
	asChild(t, false);
	const r = recorder();
	gentleMusic(r.pi);
	assert.deepEqual(r.commands, ["qs:music"]);
	assert.deepEqual(r.events, ["session_shutdown"]);
});

test("S4: a parent session still gets the startup-banner commands and hooks", (t) => {
	asChild(t, false);
	const r = recorder();
	startupBanner(r.pi);
	assert.deepEqual(r.commands, ["qs:banner", "qs:toggle-rose", "qs:toggle-text-logo", "qs:banner-color"]);
	assert.deepEqual([...new Set(r.events)].sort(), ["session_shutdown", "session_start"]);
});

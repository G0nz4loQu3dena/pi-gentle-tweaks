import assert from "node:assert/strict";
import test from "node:test";
import { syncBuiltinESMExports } from "node:module";
import fs from "node:fs/promises";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import startup, { isPiCliSubcommandInvocation, readBannerConfig, readGitBranch } from "../extensions/startup-banner.ts";
import { setBundledInstallForTesting } from "../lib/gentle-shell-bundled.ts";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { visibleWidth } from "@earendil-works/pi-tui";
import { LOCKUP } from "../lib/quedena-lockup.ts";
import { stripAnsi } from "../lib/terminal-theme.ts";

// The banner reads process.env directly; a suite launched from a delegated
// child must still exercise the parent paths (gentle-shell#1690).
delete process.env.GENTLE_PI_AGENTS_CHILD;

test("startup branch lookup uses direct git argv and hides its Windows child", async () => {
	const calls: Array<{ command: string; args: readonly string[]; options: Record<string, unknown> }> = [];
	const run = ((command: string, args: readonly string[], options: Record<string, unknown>, callback: (error: Error | null, stdout: string) => void) => {
		calls.push({ command, args, options });
		callback(null, "main\n");
	}) as typeof import("node:child_process").execFile;
	assert.equal(await readGitBranch("/repo with spaces & metacharacters", run), "On branch main");
	assert.deepEqual(calls, [{
		command: "git",
		args: ["-C", "/repo with spaces & metacharacters", "branch", "--show-current"],
		options: { encoding: "utf8", shell: false, windowsHide: true, timeout: 3000 },
    }]);
});

// S4: a hung `git branch` (for example a repository rooted at HOME) must not
// keep the banner waiting; a timeout reads as the ordinary failure path.
test("startup branch lookup times out into the not-a-repo fallback", { skip: process.platform === "win32" }, async (t) => {
	const bin = mkdtempSync(join(tmpdir(), "gp-banner-slow-git-"));
	writeFileSync(join(bin, "git"), "#!/bin/sh\nexec sleep 3\n", { mode: 0o755 });
	const previousPath = process.env.PATH;
	process.env.PATH = `${bin}:${previousPath ?? ""}`;
	t.after(() => {
		process.env.PATH = previousPath;
		rmSync(bin, { recursive: true, force: true });
	});
	const started = Date.now();
	assert.equal(await readGitBranch(bin, undefined, 200), "Not a git repo");
	assert.ok(Date.now() - started < 2000, "the lookup must stop at its timeout");
});


async function bannerFixture(t: any, config = {}, policy = "quality") {
	const home = mkdtempSync(join(tmpdir(), "qs-banner-"));
	writeFileSync(join(home, "animations.json"), JSON.stringify({ schema: "gentle-pi.animations/v1", policy }));
	const saved = { ...process.env };
	process.env.GENTLE_PI_CONFIG_HOME = home;
	delete process.env.QS_BANNER_THEME;
	delete process.env.COLORFGBG;
	const argv = process.argv;
	process.argv = ["node", "pi"];
	for (const [key, value] of [["rows", 40], ["columns", 200]] as const) {
		const descriptor = Object.getOwnPropertyDescriptor(process.stdout, key);
		Object.defineProperty(process.stdout, key, { configurable: true, writable: true, value });
		t.after(() => descriptor ? Object.defineProperty(process.stdout, key, descriptor) : Reflect.deleteProperty(process.stdout, key));
	}
	let clock = 0;
	let pulse: Function = () => {};
	let active = false;
	let paints = 0;
	let delay = 0;
	const pending = new Map<number, Function>();
	t.mock.method(performance, "now", () => clock);
	t.mock.method(globalThis, "setTimeout", (fn: Function, ms: number) => { pending.set(ms, fn); return fn; });
	t.mock.method(globalThis, "clearTimeout", (fn: Function) => { for (const [ms, cb] of pending) if (cb === fn) pending.delete(ms); });
	t.mock.method(globalThis, "setInterval", (fn: Function, ms: number) => { pulse = fn; active = true; delay = ms; return fn; });
	t.mock.method(globalThis, "clearInterval", () => { active = false; });
	t.mock.method(fs, "readFile", async () => JSON.stringify(config));
	syncBuiltinESMExports();
	let start: Function;
	let shutdown: Function;
	let header: any;
	let headers = 0;
	startup({ on(name: string, fn: Function) { if (name === "session_start") start = fn; if (name === "session_shutdown") shutdown = fn; },
		registerCommand() {}, getCommands: () => [{ name: "gentle:guide" }], getAllTools: () => [] } as unknown as ExtensionAPI);
	t.after(() => {
		shutdown?.();
		t.mock.restoreAll(); syncBuiltinESMExports();
		process.argv = argv;
		for (const key of ["GENTLE_PI_CONFIG_HOME", "QS_BANNER_THEME", "COLORFGBG"]) {
			if (saved[key] === undefined) delete process.env[key]; else process.env[key] = saved[key];
		}
		rmSync(home, { recursive: true, force: true });
	});
	return {
		async start(reason?: string) {
			await start!({ reason }, { hasUI: true, cwd: "/fixture", ui: { setHeader(factory: Function) {
				headers++; header = factory({ requestRender() { paints++; } }, { fg: (_role: string, text: string) => text });
			} } });
			const boot = pending.get(0); pending.delete(0); boot?.();
		},
		advance(ms: number) { clock += ms; pulse(); },
		get header() { return header; }, get active() { return active; }, get paints() { return paints; },
		get delay() { return delay; }, get headers() { return headers; },
		shutdown() { shutdown!(); },
	};
}

test("Quedena lockup reload uses centered size fallbacks without a tagline", async (t) => {
	const f = await bannerFixture(t);
	await f.start("reload");
	assert.equal(f.active, false);
	for (const [width, size] of [[200, "large"], [93, "medium"], [72, "small"]] as const) {
		const lines = f.header.render(width);
		const grid = LOCKUP[size];
		const pad = " ".repeat(Math.floor((width - grid.chars[0].length) / 2));
		assert.deepEqual(lines.slice(1, 1 + grid.chars.length).map(stripAnsi), grid.chars.map(row => pad + row));
		assert.ok(lines.every((line: string) => visibleWidth(line) <= width));
		assert.doesNotMatch(stripAnsi(lines.join("\n")), /Composable by design|✿|[\u2800-\u28ff]/);
	}
	assert.match(stripAnsi(f.header.render(40).join("\n")), /● Quedena Studio/);
	assert.match(f.header.render(200).join("\n"), /\x1b\[38;2;37;99;235m/);
	assert.match(f.header.render(200).join("\n"), /\x1b\[38;2;248;250;252m/);
});

// Opt-in visual proof through the same public header used by the shell.
function headerSnapshot(header: { render(width: number): string[] }, width: number): string[] {
	return header.render(width).map(stripAnsi).map(line => line.trimEnd());
}

for (const width of [40, 80, 100, 120, 160, 200]) test(`startup stats grid aligns, separates and fills columns at ${width}`, async (t) => {
	const f = await bannerFixture(t);
	await f.start("reload");
	const lines = headerSnapshot(f.header, width);
	if (process.env.QS_BANNER_SNAPSHOTS === "1") console.log(`HEADER ${width}\n${lines.join("\n")}\nEND HEADER ${width}`);
	const grid = [LOCKUP.large, LOCKUP.medium, LOCKUP.small].find(grid => grid.chars[0].length + 4 <= width);
	const blockWidth = grid?.chars[0].length ?? 16;
	const left = Math.floor((width - blockWidth) / 2);
	const lockupEnd = 1 + (grid?.chars.length ?? 1);
	const firstStat = lines.findIndex(line => line.includes("GIT:"));
	assert.equal(firstStat, lockupEnd + 1, "one blank row between lockup and stats");
	assert.equal(lines[lockupEnd].trim(), "");
	const tip = lines.findIndex(line => line.includes("Tip:"));
	assert.equal(lines[tip - 1].trim(), "", "blank row before guide tip");
	const stats = lines.slice(firstStat, tip - 1);
	const labels = ["GIT:", "PATH:", "MCP:", "AGENTS:", "PLUGINS:", "SKILLS:", "EXTENSIONS:", "VER:", "TOOLS:"];
	const positions = labels.map(label => {
		const row = stats.findIndex(line => line.includes(label));
		assert.ok(row >= 0, `${label} appears`);
		return { label, row, col: stats[row].indexOf(label) };
	});
	const columns = [...new Set(positions.map(p => p.col))].sort((a, b) => a - b);
	assert.equal(columns[0], left, "stats share the centered lockup's left edge");
	assert.ok(columns.length <= 3);
	assert.ok(columns.length >= (width >= 80 ? 2 : 1));
	assert.ok(stats.every(line => line.length <= left + blockWidth && line.length <= width));
	assert.deepEqual([...positions].sort((a, b) => a.col - b.col || a.row - b.row).map(p => p.label), labels, "column-major order");
	for (const col of columns) {
		const members = positions.filter(p => p.col === col);
		const valueCol = col + Math.max(...members.map(p => p.label.length)) + 2;
		for (const p of members) {
			assert.equal(stats[p.row].slice(col + p.label.length, valueCol).trim(), "", "labels aligned per column");
			assert.notEqual(stats[p.row][valueCol], " ", "values aligned per column");
		}
	}
	for (const col of columns.slice(1)) {
		assert.ok(stats.every(line => !line.slice(col - 4, col).trim()), "at least four spaces between columns");
	}
	assert.deepEqual(headerSnapshot(f.header, width), lines, "cached static render is unchanged");
});

test("default stats and guide use Quedena slate and white", async (t) => {
	const f = await bannerFixture(t);
	await f.start("reload");
	const lines = f.header.render(200);
	assert.ok(lines.some((line: string) => line.includes("\x1b[38;2;148;163;184mG")));
	assert.ok(lines.some((line: string) => line.includes("\x1b[38;2;248;250;252m/")));
	assert.ok(lines.at(-1).startsWith("\x1b[38;2;148;163;184m"));
});

for (const policy of ["quality", "performance"]) test(`Quedena ${policy}: immediate wall-clock sweep, letter order, 975ms completion and cleanup`, async (t) => {
	const f = await bannerFixture(t, undefined, policy);
	await f.start();
	assert.equal(f.active, true, "animation starts without a settle timer");
	assert.ok(f.header.render(200).slice(1, 12).map(stripAnsi).every((row: string) => !row.trim()));
	assert.equal(f.delay, 16);
	f.advance(125); // tick 5: only left portion of logo
	let rows = f.header.render(200).slice(1, 12).map(stripAnsi);
	assert.ok(rows.some((row: string) => row.trim()));
	const pad = Math.floor((200 - LOCKUP.large.chars[0].length) / 2);
	assert.ok(rows.every((row: string) => !row.slice(pad + 23).trim()), "logo before wordmark");
	const paints = f.paints;
	f.advance(0);
	assert.equal(f.paints, paints, "unchanged frame does not repaint");
	f.advance(150); // tick 11: first letter only
	rows = f.header.render(200).slice(1, 12).map(stripAnsi);
	for (let y = 0; y < rows.length; y++) for (let x = 0; x < LOCKUP.large.fg[y].length; x++) {
		const label = LOCKUP.large.fg[y][x];
		if (label === "a") assert.equal(rows[y][pad + x], LOCKUP.large.chars[y][x]);
		if ("bcdefghijklm".includes(label)) assert.equal(rows[y][pad + x], " ", "later letters remain hidden");
	}
	f.header.invalidate();
	f.advance(100);
	assert.ok(f.paints > paints, "invalidate keeps animation alive");
	f.advance(600); // tick 39 at 975ms: fully drawn after a stalled loop
	assert.equal(f.active, false);
	const final = f.header.render(200);
	await f.start("reload");
	assert.deepEqual(f.header.render(200), final, "975ms frame equals static reload");
	await f.start();
	f.header.dispose();
	const stopped = f.paints;
	assert.equal(f.active, false);
	f.shutdown();
	assert.equal(f.paints, stopped);
});

test("Quedena potato is static; legacy rose/color do not change artwork; text toggle hides it", async (t) => {
	const f = await bannerFixture(t, { showRose: false, showTextLogo: true, color: "cyan" }, "potato");
	await f.start();
	assert.equal(f.active, false);
	assert.match(f.header.render(200).join("\n"), /\x1b\[38;2;37;99;235m/);
	assert.match(f.header.render(200).join("\n"), /\x1b\[38;2;85;170;205m/, "stats retain configured colors");
});

test("Quedena text toggle leaves stats intact", async (t) => {
	const f = await bannerFixture(t, { showRose: true, showTextLogo: false, color: "pink" });
	await f.start("reload");
	const text = stripAnsi(f.header.render(200).join("\n"));
	assert.doesNotMatch(text, /[▗▄▟█▙▖]|Quedena/);
	assert.match(text, /GIT:/);
	assert.match(text, /PATH:/);
});

test("Quedena palette honors COLORFGBG and explicit theme override", async (t) => {
	const f = await bannerFixture(t);
	process.env.COLORFGBG = "0;15";
	await f.start("reload");
	assert.match(f.header.render(200).join("\n"), /\x1b\[38;2;15;23;42m/);
	process.env.QS_BANNER_THEME = "dark";
	await f.start("reload");
	assert.match(f.header.render(200).join("\n"), /\x1b\[38;2;248;250;252m/);
	process.env.QS_BANNER_THEME = "light";
	await f.start("reload");
	assert.match(f.header.render(200).join("\n"), /\x1b\[38;2;15;23;42m/);
});

test("CLI subcommands and skip-sized terminals never install a header", async (t) => {
	const f = await bannerFixture(t);
	process.argv = ["node", "pi", "update"];
	await f.start();
	assert.equal(f.headers, 0);
	process.argv = ["node", "pi"];
	process.stdout.rows = 10;
	await f.start();
	assert.equal(f.headers, 0);
});

test("startup banner counts MCP servers from the active Pi agent dir", async (t) => {
	const agentDir = join(tmpdir(), "gp-banner-agent-dir");
	const previousAgentDir = process.env.PI_CODING_AGENT_DIR;
	process.env.PI_CODING_AGENT_DIR = agentDir;
	t.after(() => {
		if (previousAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
		else process.env.PI_CODING_AGENT_DIR = previousAgentDir;
	});
	t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"] });
	// Only the active agent dir's mcp.json declares two servers; any other
	// mcp.json (for example ~/.pi/agent/mcp.json) declares five.
	t.mock.method(fs, "readFile", async (path: string) => {
		if (String(path) === join(agentDir, "mcp.json")) return JSON.stringify({ mcpServers: { one: {}, two: {} } });
		if (String(path).endsWith("mcp.json")) return JSON.stringify({ mcpServers: { a: {}, b: {}, c: {}, d: {}, e: {} } });
		return JSON.stringify({ showRose: false, showTextLogo: false, color: "pink" });
	});
	t.mock.method(fs, "readdir", async () => [] as any);
	syncBuiltinESMExports();
	t.after(() => { t.mock.restoreAll(); syncBuiltinESMExports(); });
	const argv = process.argv;
	process.argv = ["node"];
	t.after(() => { process.argv = argv; });
	for (const [key, value] of [["rows", 40], ["columns", 160]] as const) {
		const descriptor = Object.getOwnPropertyDescriptor(process.stdout, key);
		Object.defineProperty(process.stdout, key, { configurable: true, writable: true, value });
		t.after(() => descriptor ? Object.defineProperty(process.stdout, key, descriptor) : Reflect.deleteProperty(process.stdout, key));
	}
	let start: Function;
	let shutdown: Function;
	let header: { render(width: number): string[]; dispose(): void };
	const { default: coldStartup } = await import(new URL("../extensions/startup-banner.ts?mcp-agent-dir", import.meta.url).href) as typeof import("../extensions/startup-banner.ts");
	coldStartup({ on: (name: string, fn: Function) => {
		if (name === "session_start") start = fn;
		if (name === "session_shutdown") shutdown = fn;
	}, registerCommand() {}, getCommands: () => [], getAllTools: () => [] } as unknown as ExtensionAPI);
	await start!({}, { hasUI: true, cwd: "/fixture", ui: { setHeader: (factory: Function) => {
		header = factory({ requestRender() {} }, { fg: (_role: string, text: string) => text });
	} } });
	t.mock.timers.tick(200);
	for (let i = 0; i < 5; i++) await Promise.resolve();
	try {
		assert.match(stripAnsi(header!.render(160).join("\n")), /MCP:\s+2 server\(s\)/);
	} finally {
		header!.dispose();
		shutdown!();
	}
});

test("startup banner counts packages, extensions and agents from the active Pi agent dir", async (t) => {
	const agentDir = join(tmpdir(), "gp-banner-active-agent-dir");
	const previousAgentDir = process.env.PI_CODING_AGENT_DIR;
	process.env.PI_CODING_AGENT_DIR = agentDir;
	t.after(() => {
		if (previousAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
		else process.env.PI_CODING_AGENT_DIR = previousAgentDir;
	});
	t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"] });
	// The active agent dir declares one package with two extensions and three
	// agents; any other agent dir (for example ~/.pi/agent) declares more.
	t.mock.method(fs, "readFile", async (path: string) => {
		const file = String(path);
		if (file === join(agentDir, "settings.json")) return JSON.stringify({ packages: ["npm:@acme/pi-kit@1.0.0"] });
		if (file.endsWith("settings.json")) return JSON.stringify({ packages: ["npm:a", "npm:b", "npm:c", "npm:d"] });
		if (file === join(agentDir, "npm", "node_modules", "@acme/pi-kit", "package.json")) {
			return JSON.stringify({ pi: { extensions: ["one.ts", "two.ts"] } });
		}
		if (file.endsWith("package.json")) return JSON.stringify({ pi: { extensions: ["x.ts", "y.ts", "z.ts", "w.ts", "v.ts"] } });
		if (file.endsWith("mcp.json")) return JSON.stringify({ mcpServers: {} });
		return JSON.stringify({ showRose: false, showTextLogo: false, color: "pink" });
	});
	const agentFile = (name: string) => ({ name, isFile: () => true });
	t.mock.method(fs, "readdir", async (path: string) => String(path) === join(agentDir, "agents")
		? [agentFile("one.md"), agentFile("two.md"), agentFile("three.md"), agentFile("sdd-apply.md")] as any
		: [agentFile("a.md"), agentFile("b.md"), agentFile("c.md"), agentFile("d.md"), agentFile("e.md"), agentFile("f.md"), agentFile("g.md")] as any);
	syncBuiltinESMExports();
	t.after(() => { t.mock.restoreAll(); syncBuiltinESMExports(); });
	const argv = process.argv;
	process.argv = ["node"];
	t.after(() => { process.argv = argv; });
	for (const [key, value] of [["rows", 40], ["columns", 160]] as const) {
		const descriptor = Object.getOwnPropertyDescriptor(process.stdout, key);
		Object.defineProperty(process.stdout, key, { configurable: true, writable: true, value });
		t.after(() => descriptor ? Object.defineProperty(process.stdout, key, descriptor) : Reflect.deleteProperty(process.stdout, key));
	}
	let start: Function;
	let shutdown: Function;
	let header: { render(width: number): string[]; dispose(): void };
	const { default: coldStartup } = await import(new URL("../extensions/startup-banner.ts?active-agent-dir-counts", import.meta.url).href) as typeof import("../extensions/startup-banner.ts");
	coldStartup({ on: (name: string, fn: Function) => {
		if (name === "session_start") start = fn;
		if (name === "session_shutdown") shutdown = fn;
	}, registerCommand() {}, getCommands: () => [], getAllTools: () => [] } as unknown as ExtensionAPI);
	await start!({}, { hasUI: true, cwd: "/fixture", ui: { setHeader: (factory: Function) => {
		header = factory({ requestRender() {} }, { fg: (_role: string, text: string) => text });
	} } });
	t.mock.timers.tick(200);
	for (let i = 0; i < 10; i++) await Promise.resolve();
	try {
		const text = stripAnsi(header!.render(160).join("\n"));
		assert.match(text, /PLUGINS:\s+1 package\(s\)/);
		assert.match(text, /EXTENSIONS:\s+2 active/);
		assert.match(text, /AGENTS:\s+3 agents/);
	} finally {
		header!.dispose();
		shutdown!();
	}
});

test("launcher-injected extension directories do not suppress the startup banner", () => {
	// Gentle Shell launches `pi -e <package-root-dir>`; a directory path is not a subcommand.
	assert.equal(isPiCliSubcommandInvocation(["node", "pi", "-e", "/opt/gentle-pi"]), false);
	assert.equal(isPiCliSubcommandInvocation(["node", "pi", "--no-extensions", "-e", "/a", "-e", "/b/ext.mjs"]), false);
	assert.equal(isPiCliSubcommandInvocation(["node", "pi"]), false);
	assert.equal(isPiCliSubcommandInvocation(["node", "pi", "-e", "/opt/gentle-pi", "install"]), false);
	for (const sub of ["install", "remove", "uninstall", "update", "list", "config", "auth"]) {
		assert.equal(isPiCliSubcommandInvocation(["node", "pi", sub, "npm:x"]), true, sub);
	}
});

// gentle-shell#1690: a delegated rpc child has hasUI=true; only a piped stdout
// without rows/columns kept the banner off before the explicit child guard.
test("delegated children never paint the startup banner", async (t) => {
	const previousChild = process.env.GENTLE_PI_AGENTS_CHILD;
	process.env.GENTLE_PI_AGENTS_CHILD = "1";
	t.after(() => {
		if (previousChild === undefined) delete process.env.GENTLE_PI_AGENTS_CHILD;
		else process.env.GENTLE_PI_AGENTS_CHILD = previousChild;
	});
	const home = mkdtempSync(join(tmpdir(), "gp-banner-child-"));
	const previousHome = process.env.GENTLE_PI_CONFIG_HOME;
	process.env.GENTLE_PI_CONFIG_HOME = home;
	t.after(() => {
		if (previousHome === undefined) delete process.env.GENTLE_PI_CONFIG_HOME;
		else process.env.GENTLE_PI_CONFIG_HOME = previousHome;
		rmSync(home, { recursive: true, force: true });
	});
	t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"] });
	t.mock.method(fs, "readFile", async () => JSON.stringify({ showRose: true, showTextLogo: true, color: "pink" }));
	syncBuiltinESMExports();
	t.after(() => { t.mock.restoreAll(); syncBuiltinESMExports(); });
	const argv = process.argv;
	process.argv = ["node"];
	t.after(() => { process.argv = argv; });
	for (const [key, value] of [["rows", 40], ["columns", 160]] as const) {
		const descriptor = Object.getOwnPropertyDescriptor(process.stdout, key);
		Object.defineProperty(process.stdout, key, { configurable: true, writable: true, value });
		t.after(() => descriptor ? Object.defineProperty(process.stdout, key, descriptor) : Reflect.deleteProperty(process.stdout, key));
	}
	let start: Function;
	let shutdown: Function;
	startup({ on: (name: string, fn: Function) => {
		if (name === "session_start") start = fn;
		if (name === "session_shutdown") shutdown = fn;
	}, registerCommand() {}, getCommands: () => [], getAllTools: () => [] } as unknown as ExtensionAPI);
	t.after(() => shutdown?.());
	let headers = 0;
	// #3386: a child registers no hooks at all, so there is no session_start to call.
	await start?.({}, { hasUI: true, cwd: "/fixture", ui: { setHeader: () => { headers++; } } });
	t.mock.timers.tick(50);
	assert.equal(headers, 0);
});

// S9: the config home each of these reads resolves, per case. The OS home is
// a temporary folder in every case, so no case can reach the real one.
// "unset" and "empty" both name ~/.pi/gentle-ai: an empty GENTLE_PI_CONFIG_HOME
// counts as unset (#2201; it used to name the current folder). "bundled" stands in for this package running from
// a bundled install (testing overlay) whose prefix the launcher passed; the
// user's own GENTLE_PI_CONFIG_HOME is then not this install's.
type ConfigHomeCase = "unset" | "empty" | "bundled";
function configHomeCase(t: { after: (fn: () => void) => void }, kind: ConfigHomeCase): { env: NodeJS.ProcessEnv; dir: string; userConfig: string } {
	const base = realpathSync(mkdtempSync(join(tmpdir(), `config-home-${kind}-`)));
	const saved = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE, GENTLE_PI_CONFIG_HOME: process.env.GENTLE_PI_CONFIG_HOME, GENTLE_SHELL_PREFIX: process.env.GENTLE_SHELL_PREFIX, GENTLE_SHELL_CONFIG_HOME: process.env.GENTLE_SHELL_CONFIG_HOME };
	const cwd = process.cwd();
	process.env.HOME = join(base, "home");
	process.env.USERPROFILE = join(base, "home");
	delete process.env.GENTLE_PI_CONFIG_HOME;
	delete process.env.GENTLE_SHELL_PREFIX;
	delete process.env.GENTLE_SHELL_CONFIG_HOME;
	t.after(() => {
		process.chdir(cwd);
		setBundledInstallForTesting(undefined);
		for (const [name, value] of Object.entries(saved)) {
			if (value === undefined) delete process.env[name];
			else process.env[name] = value;
		}
		rmSync(base, { recursive: true, force: true });
	});
	const userConfig = join(base, "user-config");
	if (kind === "unset") return { env: {}, dir: join(base, "home", ".pi", "gentle-ai"), userConfig };
	if (kind === "empty") {
		mkdirSync(join(base, "cwd"));
		process.chdir(join(base, "cwd"));
		return { env: { GENTLE_PI_CONFIG_HOME: "" }, dir: join(base, "home", ".pi", "gentle-ai"), userConfig };
	}
	const prefix = join(base, "prefix");
	mkdirSync(prefix);
	setBundledInstallForTesting({ root: prefix });
	return { env: { GENTLE_SHELL_PREFIX: prefix, GENTLE_PI_CONFIG_HOME: userConfig }, dir: join(prefix, "config", "gentle-ai"), userConfig };
}

for (const kind of ["unset", "empty", "bundled"] as const) {
	test(`the banner reads its settings from the ${kind} config home`, async (t) => {
		const { env, dir, userConfig } = configHomeCase(t, kind);
		Object.assign(process.env, env);
		const write = (folder: string, color: string) => {
			mkdirSync(folder, { recursive: true });
			writeFileSync(join(folder, "banner.json"), JSON.stringify({ showRose: false, showTextLogo: true, color }));
		};
		write(userConfig, "yellow");
		write(dir, "cyan");
		assert.deepEqual(await readBannerConfig(), { showRose: false, showTextLogo: true, color: "cyan" });
	});
}

test("the banner ends with a /gentle:guide reminder on every start, only when the command exists", async (t) => {
	const home = mkdtempSync(join(tmpdir(), "gp-banner-guide-"));
	writeFileSync(join(home, "animations.json"), '{"schema":"gentle-pi.animations/v1","policy":"potato"}');
	const previousHome = process.env.GENTLE_PI_CONFIG_HOME;
	process.env.GENTLE_PI_CONFIG_HOME = home;
	t.after(() => {
		if (previousHome === undefined) delete process.env.GENTLE_PI_CONFIG_HOME;
		else process.env.GENTLE_PI_CONFIG_HOME = previousHome;
		rmSync(home, { recursive: true, force: true });
	});
	t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"] });
	t.mock.method(fs, "readFile", async () => JSON.stringify({ showRose: true, showTextLogo: true, color: "pink" }));
	syncBuiltinESMExports();
	t.after(() => { t.mock.restoreAll(); syncBuiltinESMExports(); });
	const argv = process.argv;
	process.argv = ["node"];
	t.after(() => { process.argv = argv; });
	for (const [key, value] of [["rows", 40], ["columns", 160]] as const) {
		const descriptor = Object.getOwnPropertyDescriptor(process.stdout, key);
		Object.defineProperty(process.stdout, key, { configurable: true, writable: true, value });
		t.after(() => descriptor ? Object.defineProperty(process.stdout, key, descriptor) : Reflect.deleteProperty(process.stdout, key));
	}
	const render = async (commands: { name: string }[]) => {
		let start: Function;
		let header: { render(width: number): string[]; dispose(): void };
		startup({ on: (name: string, fn: Function) => { if (name === "session_start") start = fn; }, registerCommand() {}, getCommands: () => commands, getAllTools: () => [] } as unknown as ExtensionAPI);
		await start!({}, { hasUI: true, cwd: "/fixture", ui: { setHeader: (factory: Function) => {
			header = factory({ requestRender() {} }, { fg: (_role: string, text: string) => text });
		} } });
		t.mock.timers.tick(50);
		const lines = header!.render(160).map(stripAnsi);
		header!.dispose();
		return lines;
	};
	const withGuide = await render([{ name: "gentle:guide" }]);
	assert.equal(withGuide.filter((line) => line.trim() !== "").at(-1)?.trim(), "Tip: run /gentle:guide for a guided tour of Gentle Shell");
	assert.equal((await render([{ name: "gentle:guide" }])).filter((line) => line.includes("/gentle:guide")).length, 1, "shown again on the next start, once");
	assert.equal((await render([])).some((line) => line.includes("/gentle:guide")), false);
});

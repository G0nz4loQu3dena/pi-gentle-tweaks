// Loads the real index.ts through Pi's own extension loader inside a sandbox agent dir.
// Skips cleanly when no Pi installation is found. Never touches the real agent dir:
// PI_CODING_AGENT_DIR points to a fresh temp directory for the whole test.
// Pi lookup order: $PI_CODING_AGENT_PACKAGE_DIR, a resolvable "@earendil-works/pi-coding-agent",
// then <home>/.pi/agent/install/releases/<version>/node_modules/@earendil-works/pi-coding-agent.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const PKG = join("node_modules", "@earendil-works", "pi-coding-agent");
const TESTED_PI = "1.7.0";

function findPi(): string | undefined {
	const fromEnv = process.env.PI_CODING_AGENT_PACKAGE_DIR;
	if (fromEnv && existsSync(join(fromEnv, "package.json"))) return fromEnv;
	try {
		return dirname(dirname(fileURLToPath(import.meta.resolve("@earendil-works/pi-coding-agent"))));
	} catch {
		// not installed next to the repo
	}
	const releases = join(homedir(), ".pi", "agent", "install", "releases");
	try {
		const versions = readdirSync(releases).filter((v) => existsSync(join(releases, v, PKG, "package.json")));
		const pick = versions.includes(TESTED_PI) ? TESTED_PI : versions.sort().pop();
		return pick ? join(releases, pick, PKG) : undefined;
	} catch {
		return undefined;
	}
}

const piDir = findPi();
const indexPath = fileURLToPath(new URL("./index.ts", import.meta.url));

test("index.ts loads through Pi's loader and registers session_start", { skip: piDir ? false : "Pi installation not found" }, async (t) => {
	const root = mkdtempSync(join(tmpdir(), "gentle-tweaks-load-"));
	const agentDir = join(root, "agent");
	const cwd = join(root, "project");
	mkdirSync(agentDir);
	mkdirSync(cwd);
	const prevAgentDir = process.env.PI_CODING_AGENT_DIR;
	const prevShell = process.env.GENTLE_PI_SHELL;
	t.after(() => {
		if (prevAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR; else process.env.PI_CODING_AGENT_DIR = prevAgentDir;
		if (prevShell === undefined) delete process.env.GENTLE_PI_SHELL; else process.env.GENTLE_PI_SHELL = prevShell;
		rmSync(root, { recursive: true, force: true });
	});
	process.env.PI_CODING_AGENT_DIR = agentDir;
	delete process.env.GENTLE_PI_SHELL;
	const original = JSON.stringify({ tuiMode: "fullscreen", packages: ["npm:gentle-pi@5.1.0"] });
	writeFileSync(join(agentDir, "settings.json"), original);

	const pi = await import(pathToFileURL(join(piDir!, "dist", "index.js")).href);
	const result = await pi.discoverAndLoadExtensions([indexPath], cwd, agentDir);
	assert.deepEqual(result.errors, []);
	const ext = result.extensions.find((e: { path: string }) => e.path === indexPath || e.path.endsWith("/gentle-tweaks/index.ts"));
	assert.ok(ext, "gentle-tweaks extension was loaded");
	const handlers = ext.handlers.get("session_start");
	assert.equal(handlers?.length, 1);

	// Load-time effects inside the sandbox: filter applied, nothing added, backup written once.
	assert.equal(process.env.GENTLE_PI_SHELL, "off");
	assert.deepEqual(JSON.parse(readFileSync(join(agentDir, "settings.json"), "utf8")), {
		tuiMode: "regular",
		packages: [{ source: "npm:gentle-pi@5.1.0", extensions: ["-extensions/startup-banner.ts"] }],
		quietStartup: "header",
		extensions: ["-builtin:codemode"],
	});
	assert.equal(readFileSync(join(agentDir, "settings.json.pi-gentle-tweaks.bak"), "utf8"), original);

	const notes: string[] = [];
	const ctx = { mode: "tui", cwd, isProjectTrusted: () => false, ui: { notify: (m: string) => notes.push(m) } };
	await handlers[0]({ type: "session_start" }, ctx);
	assert.deepEqual(notes, ["gentle-tweaks: restored in settings.json: tuiMode, quietStartup, packages, extensions. Restart pi to apply."]);
});

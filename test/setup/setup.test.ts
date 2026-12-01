// Sandbox tests for setup.sh. Every run uses a temporary HOME, a temporary
// PI_CODING_AGENT_DIR and a stub `pi` (PI_BIN) that records its argv; the real
// ~/.pi, shell rc files and Pi CLI are never touched.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const SETUP = path.resolve(here, "../../setup.sh");
const DEFAULT_SOURCE = "git:github.com/G0nz4loQu3dena/pi-gentle-tweaks";
const BEGIN = "# >>> pi-gentle-tweaks >>>";
const END = "# <<< pi-gentle-tweaks <<<";
const BLOCK = `${BEGIN}\nexport GENTLE_PI_SHELL=off\n${END}\n`;

const STUB = `#!/usr/bin/env node
const fs = require("fs");
const path = require("path");
const args = process.argv.slice(2);
fs.appendFileSync(process.env.STUB_PI_LOG, JSON.stringify(args) + "\\n");
if (args[0] === "--version") { console.log(process.env.STUB_PI_VERSION || "1.7.0"); process.exit(0); }
const agent = process.env.PI_CODING_AGENT_DIR;
const file = path.join(agent, "settings.json");
const read = () => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {});
const src = (p) => (typeof p === "string" ? p : p.source);
// Like Pi, local sources are stored relative to the agent dir and matched by resolved path.
const isLocal = (s) => s.startsWith("/") || s.startsWith(".");
const key = (s, base) => (isLocal(s) ? "local:" + path.resolve(base, s) : s);
if (args[0] === "install") {
  if (process.env.STUB_PI_FAIL === "1" || process.env.STUB_PI_FAIL_SOURCE === args[1]) { console.error("stub install failure"); process.exit(1); }
  const s = read();
  s.packages = s.packages || [];
  const stored = isLocal(args[1]) ? path.relative(agent, path.resolve(args[1])) || "." : args[1];
  if (!s.packages.some((p) => key(src(p), agent) === key(args[1], process.cwd()))) s.packages.push(stored);
  fs.mkdirSync(agent, { recursive: true });
  fs.writeFileSync(file, JSON.stringify(s, null, 2) + "\\n");
  if (args[1] === "npm:gentle-pi") {
    const dir = path.join(agent, "npm", "node_modules", "gentle-pi");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: "gentle-pi", version: "5.1.0" }));
  }
  console.log("Installed " + args[1]);
} else if (args[0] === "remove") {
  const s = read();
  s.packages = (s.packages || []).filter((p) => key(src(p), agent) !== key(args[1], process.cwd()));
  // Simulate a Pi that replaces a symlinked settings.json with a regular file.
  if (process.env.STUB_PI_REMOVE_REPLACE === "1") fs.unlinkSync(file);
  fs.writeFileSync(file, JSON.stringify(s, null, 2) + "\\n");
  console.log("Removed " + args[1]);
}
`;

const roots: string[] = [];
after(() => {
	for (const r of roots) fs.rmSync(r, { recursive: true, force: true });
});

type SandboxOptions = {
	settings?: unknown | string | null;
	gentlePiVersion?: string;
	duplicates?: string[];
	shell?: string;
	rc?: string;
	backup?: string;
	config?: string;
};

function sandbox(opts: SandboxOptions = {}) {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "pgt-setup-"));
	roots.push(root);
	const home = path.join(root, "home");
	const agent = path.join(root, "agent");
	const bin = path.join(root, "bin");
	for (const d of [home, agent, bin]) fs.mkdirSync(d, { recursive: true });
	const stub = path.join(bin, "pi");
	fs.writeFileSync(stub, STUB, { mode: 0o755 });
	const log = path.join(bin, "pi.log");
	const settings = path.join(agent, "settings.json");
	if (opts.settings !== null) {
		const value = opts.settings === undefined ? { theme: "dark", packages: [] } : opts.settings;
		fs.writeFileSync(settings, typeof value === "string" ? value : JSON.stringify(value, null, 2) + "\n");
	}
	if (opts.gentlePiVersion) {
		const dir = path.join(agent, "npm", "node_modules", "gentle-pi");
		fs.mkdirSync(dir, { recursive: true });
		fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: "gentle-pi", version: opts.gentlePiVersion }));
	}
	for (const name of opts.duplicates ?? []) {
		fs.mkdirSync(path.join(agent, "extensions", name), { recursive: true });
		fs.writeFileSync(path.join(agent, "extensions", name, "index.ts"), `// ${name}\n`);
	}
	const shell = opts.shell ?? "/bin/zsh";
	const rcName = path.basename(shell) === "bash" ? ".bashrc" : ".zshrc";
	const rc = path.join(home, rcName);
	if (opts.rc !== undefined) fs.writeFileSync(rc, opts.rc);
	if (opts.backup !== undefined) fs.writeFileSync(settings + ".pi-gentle-tweaks.bak", opts.backup);
	if (opts.config !== undefined) fs.writeFileSync(path.join(agent, "gentle-tweaks.json"), opts.config);
	const env: Record<string, string> = {
		PATH: process.env.PATH ?? "/usr/bin:/bin",
		HOME: home,
		PI_CODING_AGENT_DIR: agent,
		PI_BIN: stub,
		SHELL: shell,
		STUB_PI_LOG: log,
		TMPDIR: os.tmpdir(),
	};
	return { root, home, agent, bin, stub, log, settings, rc, backup: settings + ".pi-gentle-tweaks.bak", env };
}

type Box = ReturnType<typeof sandbox>;

function run(box: Box, args: string[], extraEnv: Record<string, string> = {}) {
	const r = spawnSync("bash", [SETUP, ...args], {
		env: { ...box.env, ...extraEnv },
		input: "",
		encoding: "utf8",
		timeout: 20000,
	});
	return { code: r.status, out: r.stdout, err: r.stderr };
}

function calls(box: Box): string[][] {
	if (!fs.existsSync(box.log)) return [];
	return fs
		.readFileSync(box.log, "utf8")
		.split("\n")
		.filter(Boolean)
		.map((l) => JSON.parse(l));
}

function hashTree(...dirs: string[]): string {
	const h = createHash("sha256");
	const walk = (dir: string) => {
		for (const name of fs.readdirSync(dir).sort()) {
			const p = path.join(dir, name);
			const st = fs.lstatSync(p);
			h.update(`${p}|${st.mode}|`);
			if (st.isSymbolicLink()) h.update(fs.readlinkSync(p));
			else if (st.isDirectory()) walk(p);
			else h.update(fs.readFileSync(p));
		}
	};
	for (const d of dirs) walk(d);
	return h.digest("hex");
}

const snapshot = (box: Box) => hashTree(box.home, box.agent);
const countBlocks = (text: string) => text.split("\n").filter((l) => l === BEGIN).length;
const migratedDirs = (box: Box) => fs.readdirSync(box.agent).filter((n) => n.startsWith("pi-gentle-tweaks-migrated-"));

function configured(): SandboxOptions {
	return {
		settings: {
			packages: [
				{ source: "npm:gentle-pi@5.1.0", extensions: ["-extensions/startup-banner.ts"] },
				"npm:gentle-engram",
				DEFAULT_SOURCE,
			],
		},
		gentlePiVersion: "5.1.0",
		rc: `export FOO=1\n${BLOCK}`,
		backup: "{}\n",
	};
}

// ------------------------------------------------------------------ usage

test("usage errors exit 2 and --help exits 0", () => {
	const box = sandbox();
	for (const args of [[], ["bogus"], ["doctor", "--nope"], ["apply", "--source"], ["verify", "--restore-settings"], ["doctor", "apply"]]) {
		const r = run(box, args);
		assert.equal(r.code, 2, `args ${JSON.stringify(args)}: ${r.err}`);
		assert.match(r.err, /^Error: /);
	}
	const help = run(box, ["--help"]);
	assert.equal(help.code, 0);
	assert.match(help.out, /^Usage: \.\/setup\.sh <command> \[options\]/);
	assert.match(help.out, /--source <pi-source>/);
	assert.deepEqual(calls(box), []);
});

// ----------------------------------------------------------------- doctor

test("doctor on a fresh system is read-only and plans every step", () => {
	const box = sandbox({ rc: "export FOO=1\n" });
	const before = snapshot(box);
	const r = run(box, ["doctor"]);
	assert.equal(r.code, 0, r.out);
	assert.equal(snapshot(box), before, "doctor must not modify files");
	assert.match(r.out, /\[ok\]   Pi: .* \(version 1\.7\.0\)/);
	assert.match(r.out, /\[ok\]   settings\.json: valid JSON/);
	assert.match(r.out, /\[warn\] gentle-pi: not configured \(apply installs npm:gentle-pi\)/);
	assert.match(r.out, /\[info\] gentle-engram: not configured \(optional\)/);
	assert.match(r.out, /\[info\] pi-gentle-tweaks: not installed/);
	assert.match(r.out, /\[info\] shell: zsh, block missing in /);
	assert.match(r.out, /\[ok\]   user config: .* absent \(defaults apply\)/);
	assert.ok(r.out.includes(`  1. Back up ${box.settings} to ${box.backup}`));
	assert.ok(r.out.includes("  2. Install gentle-pi: pi install npm:gentle-pi"));
	assert.ok(r.out.includes(`  3. Install this package: pi install ${DEFAULT_SOURCE}`));
	assert.ok(r.out.includes(`  4. Add 'export GENTLE_PI_SHELL=off' block to ${box.rc}`));
	assert.ok(r.out.includes("  5. Restart pi to load the changes"));
	assert.deepEqual(calls(box), [["--version"]]);
});

test("doctor on an already configured system plans nothing", () => {
	const box = sandbox(configured());
	const before = snapshot(box);
	const r = run(box, ["doctor"]);
	assert.equal(r.code, 0, r.out);
	assert.equal(snapshot(box), before);
	assert.match(r.out, /\[ok\]   gentle-pi: configured in settings\.json/);
	assert.match(r.out, /\[ok\]   gentle-pi: installed \(version 5\.1\.0\)/);
	assert.match(r.out, /\[info\] gentle-engram: configured/);
	assert.match(r.out, /\[ok\]   pi-gentle-tweaks: already configured in settings\.json/);
	assert.match(r.out, /\[ok\]   shell: zsh, block present in /);
	assert.ok(r.out.includes("  (nothing to do - already applied)"));
});

test("doctor reports local duplicate copies and plans their migration", () => {
	const box = sandbox({ ...configured(), duplicates: ["gentle-tweaks", "usage-footer"] });
	const before = snapshot(box);
	const r = run(box, ["doctor"]);
	assert.equal(r.code, 0, r.out);
	assert.equal(snapshot(box), before);
	for (const name of ["gentle-tweaks", "usage-footer"]) {
		const p = path.join(box.agent, "extensions", name);
		assert.ok(r.out.includes(`[warn] local duplicate copy: ${p} (apply moves it to a migration backup)`));
		assert.ok(r.out.includes(`Move local duplicate ${p} to ${box.agent}/pi-gentle-tweaks-migrated-<timestamp>/`));
	}
	assert.ok(r.out.includes("  3. Restart pi to load the changes"));
});

test("doctor on an unsupported shell prints manual instructions", () => {
	const box = sandbox({ shell: "/usr/bin/fish" });
	const before = snapshot(box);
	const r = run(box, ["doctor"]);
	assert.equal(r.code, 0, r.out);
	assert.equal(snapshot(box), before);
	assert.match(r.out, /\[warn\] shell: fish not supported automatically \(zsh and bash only\)/);
	assert.ok(r.out.includes("  export GENTLE_PI_SHELL=off"));
	assert.match(r.out, /Manual step: add 'export GENTLE_PI_SHELL=off' to your fish startup file/);
	assert.doesNotMatch(r.out, /block to /);
});

test("doctor warns on untested versions without failing", () => {
	const box = sandbox({ ...configured(), gentlePiVersion: "5.0.0" });
	const r = run(box, ["doctor"], { STUB_PI_VERSION: "1.8.0" });
	assert.equal(r.code, 0, r.out);
	assert.match(r.out, /\[warn\] Pi: .* \(version 1\.8\.0; tested with 1\.7\.0\)/);
	assert.match(r.out, /\[warn\] gentle-pi: installed \(version 5\.0\.0; tested with 5\.1\.0\)/);
});

test("doctor fails when Pi is missing or settings.json is invalid, still read-only", () => {
	const missing = sandbox();
	const before = snapshot(missing);
	const r1 = run(missing, ["doctor"], { PI_BIN: path.join(missing.root, "nope", "pi") });
	assert.equal(r1.code, 1);
	assert.match(r1.out, /\[fail\] Pi: not found/);
	assert.match(r1.out, /curl -fsSL https:\/\/pi\.dev\/install\.sh \| sh/);
	assert.equal(snapshot(missing), before);

	const invalid = sandbox({ settings: "{ not json" });
	const before2 = snapshot(invalid);
	const r2 = run(invalid, ["doctor"]);
	assert.equal(r2.code, 1);
	assert.match(r2.out, /\[fail\] settings\.json: invalid JSON/);
	assert.equal(snapshot(invalid), before2);
});

test("doctor warns about an invalid user config", () => {
	const box = sandbox({ ...configured(), config: "{ nope" });
	const r = run(box, ["doctor"]);
	assert.equal(r.code, 0);
	assert.match(r.out, /\[warn\] user config: .*gentle-tweaks\.json is invalid JSON \(defaults are used\)/);
});

// ------------------------------------------------------------------ apply

test("apply installs, migrates, writes the rc block, and is idempotent", () => {
	const original = JSON.stringify({ theme: "dark", packages: [] }, null, 2) + "\n";
	const box = sandbox({ rc: "export FOO=1", duplicates: ["gentle-tweaks", "usage-footer"] });
	const r = run(box, ["apply", "--yes"]);
	assert.equal(r.code, 0, r.out + r.err);
	assert.deepEqual(calls(box), [
		["install", "npm:gentle-pi"],
		["install", DEFAULT_SOURCE],
	]);
	assert.ok(r.out.includes(`gentle-pi is missing; running: ${box.stub} install npm:gentle-pi`));
	assert.ok(r.out.includes(`Running: ${box.stub} install ${DEFAULT_SOURCE}`));
	assert.match(r.out, /Restart pi/);
	assert.equal(fs.readFileSync(box.backup, "utf8"), original);
	const migrated = migratedDirs(box);
	assert.equal(migrated.length, 1);
	assert.match(migrated[0], /^pi-gentle-tweaks-migrated-\d{8}-\d{6}/);
	assert.deepEqual(fs.readdirSync(path.join(box.agent, migrated[0])).sort(), ["gentle-tweaks", "usage-footer"]);
	assert.equal(fs.existsSync(path.join(box.agent, "extensions", "gentle-tweaks")), false);
	assert.equal(fs.existsSync(path.join(box.agent, "extensions", "usage-footer")), false);
	assert.equal(fs.readFileSync(box.rc, "utf8"), `export FOO=1\n${BLOCK}`);

	const before = snapshot(box);
	const again = run(box, ["apply", "--yes"]);
	assert.equal(again.code, 0, again.out);
	assert.match(again.out, /Already applied; nothing to do\./);
	assert.equal(snapshot(box), before, "second apply must change nothing");
	assert.equal(calls(box).length, 2);
	assert.equal(countBlocks(fs.readFileSync(box.rc, "utf8")), 1);
	assert.equal(migratedDirs(box).length, 1);
});

test("apply never overwrites an existing settings backup", () => {
	const box = sandbox({ backup: "OLD BACKUP\n" });
	const r = run(box, ["apply", "--yes"]);
	assert.equal(r.code, 0, r.out);
	assert.equal(fs.readFileSync(box.backup, "utf8"), "OLD BACKUP\n");
});

test("apply with a local --source passes its absolute path to pi install", () => {
	const box = sandbox({ settings: { packages: ["npm:gentle-pi"] }, gentlePiVersion: "5.1.0" });
	const src = path.join(box.root, "src", "pi-gentle-tweaks");
	fs.mkdirSync(src, { recursive: true });
	const r = run(box, ["apply", "--source", src, "--yes"]);
	assert.equal(r.code, 0, r.out);
	assert.deepEqual(calls(box), [["install", fs.realpathSync(src)]]);
	const again = run(box, ["apply", "--source", src, "--yes"]);
	assert.match(again.out, /Already applied; nothing to do\./);
	assert.equal(calls(box).length, 1);
});

for (const rel of ["my-checkout", path.join("dir with spaces", "my checkout")]) {
	test(`local --source stored relative to the agent dir is recognized (${rel})`, () => {
		const box = sandbox({ settings: { packages: ["npm:gentle-pi"] }, gentlePiVersion: "5.1.0", rc: "export FOO=1\n" });
		const src = path.join(box.root, "src", rel);
		fs.mkdirSync(src, { recursive: true });
		const abs = fs.realpathSync(src);
		const r = run(box, ["apply", "--source", src, "--yes"]);
		assert.equal(r.code, 0, r.out);
		assert.deepEqual(calls(box), [["install", abs]]);
		const stored = JSON.parse(fs.readFileSync(box.settings, "utf8")).packages;
		assert.deepEqual(stored, ["npm:gentle-pi", path.relative(box.agent, abs)]);
		assert.ok(!path.isAbsolute(stored[1]));

		const v = run(box, ["verify", "--source", src]);
		assert.equal(v.code, 0, v.out);
		assert.match(v.out, /^PASS pi-gentle-tweaks configured in settings\.json$/m);

		const d = run(box, ["doctor", "--source", src]);
		assert.equal(d.code, 0, d.out);
		assert.match(d.out, /\[ok\]   pi-gentle-tweaks: already configured in settings\.json/);
		assert.ok(d.out.includes("  (nothing to do - already applied)"), d.out);

		const before = snapshot(box);
		const again = run(box, ["apply", "--source", src, "--yes"]);
		assert.equal(again.code, 0, again.out);
		assert.match(again.out, /Already applied; nothing to do\./);
		assert.equal(snapshot(box), before);
		assert.deepEqual(calls(box).filter((c) => c[0] !== "--version"), [["install", abs]]);

		const u = run(box, ["uninstall", "--source", src, "--yes"]);
		assert.equal(u.code, 0, u.out);
		assert.ok(u.out.includes(`Running: ${box.stub} remove ${abs}`), u.out);
		assert.deepEqual(calls(box).at(-1), ["remove", abs]);
		assert.deepEqual(JSON.parse(fs.readFileSync(box.settings, "utf8")).packages, ["npm:gentle-pi"]);
		assert.equal(fs.readFileSync(box.rc, "utf8"), "export FOO=1\n");
	});
}

test("an unrelated local .../pi-gentle-tweaks entry is not this package", () => {
	const box = sandbox({ settings: { packages: ["npm:gentle-pi", "/elsewhere/pi-gentle-tweaks"] }, gentlePiVersion: "5.1.0" });
	const d = run(box, ["doctor"]);
	assert.equal(d.code, 0, d.out);
	assert.match(d.out, /\[info\] pi-gentle-tweaks: not installed/);
	assert.ok(d.out.includes(`Install this package: pi install ${DEFAULT_SOURCE}`), d.out);

	const other = path.join(box.root, "other", "pi-gentle-tweaks");
	fs.mkdirSync(other, { recursive: true });
	const v = run(box, ["verify", "--source", other]);
	assert.match(v.out, /^FAIL pi-gentle-tweaks configured in settings\.json$/m);
});

test("local entries resolve absolute, symlinked and missing paths", () => {
	const box = sandbox({ ...configured() });
	const src = path.join(box.root, "src", "my-checkout");
	fs.mkdirSync(src, { recursive: true });
	const alias = path.join(box.root, "alias");
	fs.symlinkSync(src, alias);
	const write = (entry: string) =>
		fs.writeFileSync(box.settings, JSON.stringify({ packages: ["npm:gentle-pi", entry] }) + "\n");

	write(alias);
	assert.match(run(box, ["verify", "--source", src]).out, /^PASS pi-gentle-tweaks configured/m);
	write(path.relative(box.agent, src));
	assert.match(run(box, ["verify", "--source", alias]).out, /^PASS pi-gentle-tweaks configured/m);
	fs.mkdirSync(path.join(box.home, "co"));
	write("~/co");
	assert.match(run(box, ["verify", "--source", path.join(box.home, "co")]).out, /^PASS pi-gentle-tweaks configured/m);
	assert.match(run(box, ["verify", "--source", src]).out, /^FAIL pi-gentle-tweaks configured/m);

	// A deleted checkout is still recognized and removed by its absolute path.
	const gone = path.join(fs.realpathSync(box.root), "gone", "my-checkout");
	write(path.relative(box.agent, gone));
	assert.match(run(box, ["verify", "--source", gone]).out, /^PASS pi-gentle-tweaks configured/m);
	const u = run(box, ["uninstall", "--source", gone, "--yes"]);
	assert.equal(u.code, 0, u.out);
	assert.deepEqual(calls(box).at(-1), ["remove", gone]);
	assert.deepEqual(JSON.parse(fs.readFileSync(box.settings, "utf8")).packages, ["npm:gentle-pi"]);
});

test("the default git source matches its https and @ref forms", () => {
	for (const entry of [
		`${DEFAULT_SOURCE}@v1`,
		"https://github.com/G0nz4loQu3dena/pi-gentle-tweaks.git",
		"git://github.com/G0nz4loQu3dena/pi-gentle-tweaks",
		"git:git@github.com:G0nz4loQu3dena/pi-gentle-tweaks",
	]) {
		const box = sandbox({ ...configured(), settings: { packages: ["npm:gentle-pi", entry] } });
		const d = run(box, ["doctor"]);
		assert.match(d.out, /\[ok\]   pi-gentle-tweaks: already configured in settings\.json/, entry);
	}
});

test("uninstall of a source that is not configured exits 1 without pi remove", () => {
	const box = sandbox({ settings: { packages: ["npm:gentle-pi"] }, rc: `export FOO=1\n${BLOCK}` });
	const src = path.join(box.root, "src", "my-checkout");
	fs.mkdirSync(src, { recursive: true });
	const r = run(box, ["uninstall", "--source", src, "--yes"]);
	assert.equal(r.code, 1, r.out);
	assert.ok(r.out.includes(`[fail] ${fs.realpathSync(src)} is not configured in settings.json; nothing to remove with pi remove.`), r.out);
	assert.deepEqual(calls(box), []);
	assert.deepEqual(JSON.parse(fs.readFileSync(box.settings, "utf8")).packages, ["npm:gentle-pi"]);
});

test("apply writes the block to ~/.bashrc for bash", () => {
	const box = sandbox({ shell: "/bin/bash" });
	const r = run(box, ["apply", "--yes"]);
	assert.equal(r.code, 0, r.out);
	assert.equal(fs.readFileSync(path.join(box.home, ".bashrc"), "utf8"), BLOCK);
	assert.equal(fs.existsSync(path.join(box.home, ".zshrc")), false);
});

test("apply refuses without --yes when stdin is not a terminal", () => {
	const box = sandbox({ duplicates: ["gentle-tweaks"] });
	const before = snapshot(box);
	const r = run(box, ["apply"]);
	assert.equal(r.code, 1);
	assert.match(r.out, /Refusing to continue: stdin is not a terminal\. Re-run with --yes to confirm\./);
	assert.equal(snapshot(box), before);
	assert.deepEqual(calls(box), []);
});

test("apply without Pi prints install guidance and changes nothing", () => {
	const box = sandbox();
	const before = snapshot(box);
	const r = run(box, ["apply", "--yes"], { PI_BIN: path.join(box.root, "nope", "pi") });
	assert.equal(r.code, 1);
	assert.match(r.out, /Pi was not found/);
	assert.match(r.out, /curl -fsSL https:\/\/pi\.dev\/install\.sh \| sh/);
	assert.match(r.out, /This setup never installs Pi itself\./);
	assert.equal(snapshot(box), before);
});

test("apply fails with exit 1 when pi install fails", () => {
	const box = sandbox();
	const r = run(box, ["apply", "--yes"], { STUB_PI_FAIL: "1" });
	assert.equal(r.code, 1);
	assert.match(r.out, /\[fail\] pi install npm:gentle-pi failed\./);
});

// ----------------------------------------------------------------- verify

test("verify passes after apply", () => {
	const box = sandbox();
	assert.equal(run(box, ["apply", "--yes"]).code, 0);
	const r = run(box, ["verify"]);
	assert.equal(r.code, 0, r.out);
	assert.doesNotMatch(r.out, /^FAIL/m);
	for (const line of [
		"PASS Pi found",
		"PASS settings.json is valid JSON",
		"PASS settings.json backup exists",
		"PASS gentle-pi configured in settings.json",
		"PASS pi-gentle-tweaks configured in settings.json",
		"PASS no local duplicate copies",
		"PASS GENTLE_PI_SHELL block present",
		"PASS user config absent (defaults apply)",
	]) {
		assert.ok(r.out.includes(line), `missing: ${line}\n${r.out}`);
	}
});

test("verify fails on a fresh system, duplicates and an invalid config", () => {
	const fresh = sandbox();
	const r1 = run(fresh, ["verify"]);
	assert.equal(r1.code, 1);
	assert.match(r1.out, /^FAIL pi-gentle-tweaks configured in settings\.json$/m);
	assert.match(r1.out, /^FAIL gentle-pi configured in settings\.json$/m);
	assert.match(r1.out, /^FAIL GENTLE_PI_SHELL block present/m);
	assert.match(r1.out, /^FAIL settings\.json backup exists/m);

	const dup = sandbox({ ...configured(), duplicates: ["usage-footer"] });
	const r2 = run(dup, ["verify"]);
	assert.equal(r2.code, 1);
	assert.match(r2.out, /^FAIL no local duplicate copies/m);

	const cfg = sandbox({ ...configured(), config: "{ nope" });
	const r3 = run(cfg, ["verify"]);
	assert.equal(r3.code, 1);
	assert.match(r3.out, /^FAIL user config is valid JSON/m);

	const ok = sandbox({ ...configured(), config: '{"gentleShell":"off"}' });
	const r4 = run(ok, ["verify"]);
	assert.equal(r4.code, 0, r4.out);
	assert.match(r4.out, /^PASS user config is valid JSON/m);
});

// -------------------------------------------------------------- uninstall

test("uninstall calls pi remove and removes only the rc block", () => {
	const box = sandbox({ rc: "export FOO=1\n", duplicates: ["gentle-tweaks"] });
	assert.equal(run(box, ["apply", "--yes"]).code, 0);
	fs.appendFileSync(box.rc, "export BAR=2\n");
	const r = run(box, ["uninstall", "--yes"]);
	assert.equal(r.code, 0, r.out);
	assert.deepEqual(calls(box).at(-1), ["remove", DEFAULT_SOURCE]);
	assert.equal(fs.readFileSync(box.rc, "utf8"), "export FOO=1\nexport BAR=2\n");
	const settings = JSON.parse(fs.readFileSync(box.settings, "utf8"));
	assert.deepEqual(settings.packages, ["npm:gentle-pi"]);
	assert.ok(fs.existsSync(box.backup), "backup is kept");
	assert.equal(migratedDirs(box).length, 1, "migrated backups are never deleted");
	assert.match(r.out, /Removed the pi-gentle-tweaks block from /);
	assert.match(r.out, /Migrated backups are kept \(never deleted\):/);
	assert.match(r.out, /restore with: \.\/setup\.sh uninstall --restore-settings/);
});

test("a begin marker without an end marker is never edited", () => {
	const rc = "a\n# >>> pi-gentle-tweaks >>>\nexport GENTLE_PI_SHELL=off\nkeep\n";
	const msg = "'# >>> pi-gentle-tweaks >>>' at line 2 has no matching '# <<< pi-gentle-tweaks <<<'; fix the file by hand.";

	const box = sandbox({ ...configured(), rc });
	const u = run(box, ["uninstall", "--yes"]);
	assert.equal(u.code, 1, u.out);
	assert.ok(u.out.includes(`[fail] ${box.rc}: ${msg}`), u.out);
	assert.deepEqual(fs.readFileSync(box.rc), Buffer.from(rc));
	assert.deepEqual(calls(box), [], "nothing else is changed");

	const fresh = sandbox({ rc });
	const before = snapshot(fresh);
	const a = run(fresh, ["apply", "--yes"]);
	assert.equal(a.code, 1, a.out);
	assert.ok(a.out.includes(`[fail] ${fresh.rc}: ${msg}`), a.out);
	assert.equal(snapshot(fresh), before);
	assert.deepEqual(calls(fresh), []);

	const d = run(fresh, ["doctor"]);
	assert.equal(d.code, 1, d.out);
	assert.ok(d.out.includes(`[fail] ${fresh.rc}: ${msg}`), d.out);
	assert.equal(snapshot(fresh), before);

	const v = run(box, ["verify"]);
	assert.equal(v.code, 1, v.out);
	assert.match(v.out, /^FAIL GENTLE_PI_SHELL block well-formed in /m);
});

test("uninstall removes well-formed blocks, including several, and keeps the rest", () => {
	const box = sandbox({ ...configured(), rc: `a\n${BLOCK}b\n${BLOCK}c\n` });
	const r = run(box, ["uninstall", "--yes"]);
	assert.equal(r.code, 0, r.out);
	assert.equal(fs.readFileSync(box.rc, "utf8"), "a\nb\nc\n");
});

test("uninstall refuses without --yes when stdin is not a terminal", () => {
	const box = sandbox(configured());
	const before = snapshot(box);
	const r = run(box, ["uninstall"]);
	assert.equal(r.code, 1);
	assert.match(r.out, /Refusing to continue/);
	assert.equal(snapshot(box), before);
	assert.deepEqual(calls(box), []);
});

test("uninstall --restore-settings restores settings.json from the backup", () => {
	const box = sandbox();
	const original = fs.readFileSync(box.settings, "utf8");
	assert.equal(run(box, ["apply", "--yes"]).code, 0);
	const r = run(box, ["uninstall", "--yes", "--restore-settings"]);
	assert.equal(r.code, 0, r.out);
	assert.equal(fs.readFileSync(box.settings, "utf8"), original);
	assert.match(r.out, /Restored .*settings\.json from /);
	assert.ok(fs.existsSync(box.backup));

	const nobackup = sandbox(configured());
	fs.rmSync(nobackup.backup);
	const r2 = run(nobackup, ["uninstall", "--yes", "--restore-settings"]);
	assert.equal(r2.code, 1);
	assert.match(r2.out, /No backup at .*; settings\.json was not restored\./);
});

test("uninstall --restore-settings writes through a symlinked settings.json", () => {
	const box = sandbox();
	const dir = path.dirname(box.settings);
	const real = path.join(dir, "dotfiles", "settings.json");
	fs.mkdirSync(path.dirname(real));
	fs.renameSync(box.settings, real);
	fs.symlinkSync(path.join("dotfiles", "settings.json"), box.settings);
	const original = fs.readFileSync(real, "utf8");
	assert.equal(run(box, ["apply", "--yes"]).code, 0);
	const r = run(box, ["uninstall", "--yes", "--restore-settings"]);
	assert.equal(r.code, 0, r.out);
	assert.ok(fs.lstatSync(box.settings).isSymbolicLink(), "settings.json is still a symlink");
	assert.equal(fs.readFileSync(real, "utf8"), original);
	assert.deepEqual(fs.readdirSync(path.dirname(real)), ["settings.json"], "no temp file left next to the target");
});

// ------------------------------------------------------ review findings (T6b)

test("R3-001 fresh install without settings.json records a no-backup marker and verify passes", () => {
	const box = sandbox({ settings: null, rc: "export FOO=1\n" });
	const marker = box.backup + ".none";
	const before = snapshot(box);
	const d = run(box, ["doctor"]);
	assert.equal(d.code, 0, d.out);
	assert.equal(snapshot(box), before);
	assert.ok(d.out.includes(`  1. Record that no settings.json existed before apply: create ${marker}`), d.out);

	const a = run(box, ["apply", "--yes"]);
	assert.equal(a.code, 0, a.out);
	assert.equal(fs.readFileSync(marker, "utf8"), "");
	assert.equal(fs.existsSync(box.backup), false);
	assert.ok(a.out.includes(`No settings.json existed; recorded that in ${marker}`), a.out);

	const v = run(box, ["verify"]);
	assert.equal(v.code, 0, v.out);
	assert.ok(v.out.includes(`PASS settings.json backup not needed: no settings.json existed before apply (${marker})`), v.out);

	// A .bak taken later (e.g. by the extension) is not the original state: the marker wins.
	fs.writeFileSync(box.backup, '{"packages":["npm:gentle-pi"]}\n');
	const u = run(box, ["uninstall", "--yes", "--restore-settings"]);
	assert.equal(u.code, 0, u.out);
	assert.ok(u.out.includes(`No settings.json existed before apply (${marker}); nothing to restore, settings.json is left as it is.`), u.out);
	assert.deepEqual(JSON.parse(fs.readFileSync(box.settings, "utf8")).packages, ["npm:gentle-pi"]);
	assert.ok(fs.existsSync(marker));
});

test("R3-003 apply keeps local copies when installing this package fails", () => {
	const box = sandbox({ duplicates: ["gentle-tweaks", "usage-footer"] });
	const d = run(box, ["doctor"]);
	const install = d.out.indexOf(`Install this package: pi install ${DEFAULT_SOURCE}`);
	const move = d.out.indexOf("Move local duplicate");
	assert.ok(install > 0 && move > install, `install is planned before the move\n${d.out}`);

	const r = run(box, ["apply", "--yes"], { STUB_PI_FAIL_SOURCE: DEFAULT_SOURCE });
	assert.equal(r.code, 1, r.out);
	assert.deepEqual(calls(box).filter((c) => c[0] !== "--version"), [
		["install", "npm:gentle-pi"],
		["install", DEFAULT_SOURCE],
	]);
	assert.ok(
		r.out.includes(`[fail] pi install ${DEFAULT_SOURCE} failed. Local copies in ${box.agent}/extensions were not moved.`),
		r.out,
	);
	for (const name of ["gentle-tweaks", "usage-footer"]) {
		assert.ok(fs.existsSync(path.join(box.agent, "extensions", name, "index.ts")), name);
	}
	assert.equal(migratedDirs(box).length, 0);
});

for (const [label, inner] of [
	["other content", "export GENTLE_PI_SHELL=on\n"],
	["empty", ""],
] as const) {
	test(`R3-004 a balanced block without the export line (${label}) is reported, repaired and fails verify`, () => {
		const rc = `a\n${BEGIN}\n${inner}${END}\nb\n`;
		const box = sandbox({ ...configured(), rc });
		const v = run(box, ["verify"]);
		assert.equal(v.code, 1, v.out);
		assert.ok(v.out.includes(`FAIL GENTLE_PI_SHELL block contains 'export GENTLE_PI_SHELL=off' in ${box.rc}`), v.out);

		const before = snapshot(box);
		const d = run(box, ["doctor"]);
		assert.equal(d.code, 0, d.out);
		assert.equal(snapshot(box), before);
		assert.ok(d.out.includes(`[warn] shell: zsh, block in ${box.rc} does not contain 'export GENTLE_PI_SHELL=off' (apply repairs it)`), d.out);
		assert.ok(d.out.includes(`  1. Repair the pi-gentle-tweaks block in ${box.rc} (content: 'export GENTLE_PI_SHELL=off')`), d.out);

		const a = run(box, ["apply", "--yes"]);
		assert.equal(a.code, 0, a.out);
		assert.equal(fs.readFileSync(box.rc, "utf8"), `a\n${BLOCK}b\n`);
		assert.deepEqual(calls(box).filter((c) => c[0] !== "--version"), []);

		const after = snapshot(box);
		const again = run(box, ["apply", "--yes"]);
		assert.match(again.out, /Already applied; nothing to do\./);
		assert.equal(snapshot(box), after);
		assert.equal(run(box, ["verify"]).code, 0);
	});
}

test("R3-002 uninstall removes the configured entry, not the requested spelling", () => {
	const configuredEntry = `${DEFAULT_SOURCE}@v1`;
	const box = sandbox({ ...configured(), settings: { packages: ["npm:gentle-pi", configuredEntry] } });
	const r = run(box, ["uninstall", "--source", "https://github.com/G0nz4loQu3dena/pi-gentle-tweaks", "--yes"]);
	assert.equal(r.code, 0, r.out);
	assert.ok(r.out.includes(`  - Run: pi remove ${configuredEntry}`), r.out);
	assert.ok(r.out.includes(`Running: ${box.stub} remove ${configuredEntry}`), r.out);
	assert.deepEqual(calls(box).at(-1), ["remove", configuredEntry]);
	assert.deepEqual(JSON.parse(fs.readFileSync(box.settings, "utf8")).packages, ["npm:gentle-pi"]);
});

test("R1-001 restore prints the backup time and warns that later changes are discarded", () => {
	const box = sandbox();
	assert.equal(run(box, ["apply", "--yes"]).code, 0);
	const t = Date.UTC(2001, 1, 3, 4, 5, 6) / 1000;
	fs.utimesSync(box.backup, t, t);
	const r = run(box, ["uninstall", "--yes", "--restore-settings"], { TZ: "UTC" });
	assert.equal(r.code, 0, r.out);
	const plan = `  - Restore ${box.settings} from ${box.backup} (backup taken 2001-02-03 04:05:06)`;
	const warning =
		"[warn] Restoring discards every change made to settings.json since 2001-02-03 04:05:06 (by you, Pi or other packages).";
	assert.ok(r.out.includes(plan), r.out);
	assert.ok(r.out.includes(warning), r.out);
	assert.ok(r.out.indexOf(warning) < r.out.indexOf("Running:"), "warning comes before any change");
});

// ------------------------------------------------------ review findings (T6c)

// Puts an executable `name` shim first on PATH and returns the env override.
function shim(box: Box, name: string, body: string) {
	const dir = path.join(box.root, "shim");
	fs.mkdirSync(dir, { recursive: true });
	fs.writeFileSync(path.join(dir, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
	return { PATH: `${dir}:${box.env.PATH}` };
}

const INVALID_RC = `a\n${BEGIN}\nexport GENTLE_PI_SHELL=on\n${END}\nb\n`;
const failures: [string, (box: Box) => Record<string, string>][] = [
	["awk exits 1", (box) => shim(box, "awk", "exit 1")],
	["awk prints nothing", (box) => shim(box, "awk", "exit 0")],
	["mktemp fails", (box) => ({ TMPDIR: path.join(box.root, "no-such-tmp") })],
];
const rewrites: [string, string, string[]][] = [
	["uninstall block removal", `export FOO=1\n${BLOCK}export BAR=2\n`, ["uninstall", "--yes"]],
	["apply block repair", INVALID_RC, ["apply", "--yes"]],
];
for (const [what, rc, args] of rewrites) {
	for (const [label, makeEnv] of failures) {
		test(`R1-002/R4-001 ${what} never truncates the rc when ${label}`, () => {
			const box = sandbox({ ...configured(), rc });
			const r = run(box, args, makeEnv(box));
			assert.equal(r.code, 1, r.out + r.err);
			assert.deepEqual(fs.readFileSync(box.rc), Buffer.from(rc));
			assert.ok(r.out.includes(`[fail] ${box.rc}: could not rewrite the pi-gentle-tweaks block (`), r.out + r.err);
			assert.ok(r.out.includes("); the file was left unchanged."), r.out);
		});
	}
}

test("R3-001 apply repairs only invalid blocks and keeps valid blocks byte-identical", () => {
	const valid = `${BEGIN}\nexport GENTLE_PI_SHELL=off\nexport USER_LINE=1\n${END}\n`;
	const rc = `a\n${valid}b\n${BEGIN}\nexport GENTLE_PI_SHELL=on\n${END}\nc\n`;
	const box = sandbox({ ...configured(), rc: undefined });
	// The rc is a symlink: the rewrite goes through it.
	const real = path.join(box.home, "dotfiles-zshrc");
	fs.writeFileSync(real, rc);
	fs.symlinkSync(real, box.rc);
	const a = run(box, ["apply", "--yes"]);
	assert.equal(a.code, 0, a.out);
	assert.ok(a.out.includes(`Repaired the pi-gentle-tweaks block in ${box.rc}`), a.out);
	assert.equal(fs.readFileSync(real, "utf8"), `a\n${valid}b\n${BLOCK}c\n`);
	assert.ok(fs.lstatSync(box.rc).isSymbolicLink(), "rc is still a symlink");
	assert.equal(run(box, ["verify"]).code, 0);
});

test("R3-002 the backup time is when apply took the backup, not the settings.json mtime", () => {
	const box = sandbox();
	const old = Date.UTC(2020, 0, 1) / 1000;
	fs.utimesSync(box.settings, old, old);
	const a = run(box, ["apply", "--yes"]);
	assert.equal(a.code, 0, a.out);
	assert.ok(Math.abs(fs.statSync(box.backup).mtimeMs - Date.now()) < 120_000, "backup mtime is recent");
	const r = run(box, ["uninstall", "--restore-settings"], { TZ: "UTC" });
	assert.equal(r.code, 1, r.out);
	assert.match(r.out, /\(backup taken \d{4}-\d\d-\d\d \d\d:\d\d:\d\d\)/);
	assert.doesNotMatch(r.out, /2020-/);
});

test("R1-001 restore re-resolves settings.json after pi remove replaced the symlink", () => {
	const box = sandbox();
	const real = path.join(box.agent, "dotfiles", "settings.json");
	fs.mkdirSync(path.dirname(real));
	fs.renameSync(box.settings, real);
	fs.symlinkSync(path.join("dotfiles", "settings.json"), box.settings);
	const original = fs.readFileSync(real, "utf8");
	assert.equal(run(box, ["apply", "--yes"]).code, 0);
	const r = run(box, ["uninstall", "--yes", "--restore-settings"], { STUB_PI_REMOVE_REPLACE: "1" });
	assert.equal(r.code, 0, r.out);
	assert.ok(!fs.lstatSync(box.settings).isSymbolicLink(), "pi replaced the symlink");
	assert.equal(fs.readFileSync(box.settings, "utf8"), original, "the live settings.json holds the backup");
	assert.ok(
		r.out.includes(
			`[warn] ${box.settings} changed during pi remove: it now resolves to ${box.settings} (was ${real}); restoring onto the current target.`,
		),
		r.out,
	);
	assert.ok(r.out.includes(`Restored ${box.settings} from ${box.backup}`), r.out);
	assert.ok(!fs.readdirSync(box.agent).some((n) => n.endsWith(".pi-gentle-tweaks.tmp")), "no temp file left");
});

test("R1-002 restore fails on a cyclic settings.json symlink without changing anything", () => {
	const box = sandbox({ ...configured() });
	fs.rmSync(box.settings);
	fs.symlinkSync("loop.json", box.settings);
	fs.symlinkSync("settings.json", path.join(box.agent, "loop.json"));
	const before = snapshot(box);
	const r = run(box, ["uninstall", "--yes", "--restore-settings"]);
	assert.equal(r.code, 1, r.out);
	assert.ok(
		r.out.includes(`[fail] ${box.settings}: symlink chain is cyclic or longer than 40 links; nothing was changed.`),
		r.out,
	);
	assert.equal(snapshot(box), before);
	assert.deepEqual(calls(box), []);
});

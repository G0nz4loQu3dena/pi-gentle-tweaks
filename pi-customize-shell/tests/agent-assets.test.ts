import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { installPackageAssets, updatePackageManagedSddAgentOwnership } from "../lib/agent-assets.ts";
import { applySavedModelConfig, createGentleAiExtension } from "../extensions/gentle-ai.ts";
import { createHash } from "node:crypto";

test("unchanged forced refresh writes no assets or manifest and reports zero updates", (t) => {
 const home = fs.mkdtempSync(join(tmpdir(), "asset-idempotency-"));
 const previous = process.env.GENTLE_PI_AGENT_HOME;
 process.env.GENTLE_PI_AGENT_HOME = home;
 t.after(() => {
  t.mock.restoreAll(); syncBuiltinESMExports();
  if (previous === undefined) delete process.env.GENTLE_PI_AGENT_HOME;
  else process.env.GENTLE_PI_AGENT_HOME = previous;
  fs.rmSync(home, { recursive: true, force: true });
 });
 const first = installPackageAssets(home, true);
 assert.ok(first.agents > 0);
 const writes: string[] = [];
 const write = fs.writeFileSync;
 t.mock.method(fs, "writeFileSync", (path, ...args) => {
  if (!String(path).endsWith("managed-assets.lock")) writes.push(String(path));
  return write(path, ...args);
 });
 syncBuiltinESMExports();
 assert.deepEqual(installPackageAssets(home, true), { agents: 0, chains: 0, support: 0, skipped: 0 });
 assert.deepEqual(writes, [], "only the existing installer synchronization lock may be written");
 assert.deepEqual(installPackageAssets(home, false), { agents: 0, chains: 0, support: 0, skipped: first.agents + first.chains + first.support });
 assert.deepEqual(writes, []);
});

function startupFixture(t: test.TestContext) {
 const root = fs.mkdtempSync(join(tmpdir(), "asset-startup-"));
 const home = join(root, "agent-home");
 const configHome = join(root, "config");
 fs.mkdirSync(configHome);
 const env = { GENTLE_PI_AGENT_HOME: home, GENTLE_PI_CONFIG_HOME: configHome, HOME: root, USERPROFILE: root };
 const previous = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]));
 Object.assign(process.env, env);
 t.after(() => {
  t.mock.restoreAll(); syncBuiltinESMExports();
  for (const [key, value] of Object.entries(previous)) {
   if (value === undefined) delete process.env[key]; else process.env[key] = value;
  }
  fs.rmSync(root, { recursive: true, force: true });
 });
 const config = {
  "gentle-ai-explore": { model: "provider/first", thinking: "high" },
  "gentle-ai-worker": { model: "provider/second", thinking: "low" },
 };
 const save = () => fs.writeFileSync(join(configHome, "models.json"), JSON.stringify(config));
 save();
 const hooks = new Map<string, Function>();
 createGentleAiExtension({ nativeReviewCli: null, processEnv: { GENTLE_PI_AGENTS_CHILD: "0" } })({
  on(name, handler) { hooks.set(name, handler); }, registerCommand() {}, registerTool() {},
 } as any);
 const notices: string[] = [];
 const ctx = { cwd: root, hasUI: true, ui: { notify(message: string) { notices.push(message); } } } as any;
 const start = () => hooks.get("session_start")!({}, ctx);
 const writes: string[] = [];
 const write = fs.writeFileSync;
 t.mock.method(fs, "writeFileSync", (path, ...args) => {
  if (String(path).startsWith(join(home, "agents") + "/")) writes.push(String(path));
  return write(path, ...args);
 });
 syncBuiltinESMExports();
 return { root, home, config, save, ctx, start, notices, writes };
}

test("first startup without saved routing installs assets silently", async t => {
 const f = startupFixture(t);
 fs.writeFileSync(join(process.env.GENTLE_PI_CONFIG_HOME!, "models.json"), "{}");
 await f.start();
 assert.ok(fs.existsSync(join(f.home, "agents/gentle-ai-worker.md")));
 assert.ok(f.writes.length > 0, "silent startup still installs the required assets");
 assert.deepEqual(f.notices, []);
});

test("consecutive startups with saved profiles perform no second agent writes or notice", async t => {
 const f = startupFixture(t);
 await f.start();
 assert.ok(f.notices.some(message => message.startsWith("Applied saved model config")));
 assert.ok(f.notices.every(message => !message.includes("Gentleman")));
 const manifestPath = join(f.home, "gentle-ai/managed-assets.json");
 const manifest = fs.readFileSync(manifestPath, "utf8");
 const agents = fs.readdirSync(join(f.home, "agents")).map(name => join(f.home, "agents", name));
 const before = agents.map(path => fs.readFileSync(path, "utf8"));
 f.writes.length = 0; f.notices.length = 0;
 await f.start();
 assert.deepEqual(agents.map(path => fs.readFileSync(path, "utf8")), before);
 assert.equal(fs.readFileSync(manifestPath, "utf8"), manifest);
 assert.deepEqual(f.writes, []);
 assert.deepEqual(f.notices, []);
 assert.equal((await applySavedModelConfig(f.ctx)).updated, 0);
});

test("changing one saved model changes only that agent at startup", async t => {
 const f = startupFixture(t);
 await f.start();
 f.config["gentle-ai-explore"].model = "provider/changed";
 f.save(); f.writes.length = 0; f.notices.length = 0;
 await f.start();
 // Managed routing uses an atomic temporary file, so count its parent target
 // by the final content as well as the one write, not the temporary basename.
 assert.equal(f.writes.length, 1);
 assert.match(fs.readFileSync(join(f.home, "agents/gentle-ai-explore.md"), "utf8"), /^model: provider\/changed$/m);
 assert.match(fs.readFileSync(join(f.home, "agents/gentle-ai-worker.md"), "utf8"), /^model: provider\/second$/m);
 assert.equal(f.notices.length, 1);
 assert.match(f.notices[0], /\(2 routing update\(s\)\)/);
 assert.match(f.notices[0], /Global delegation\/review assets ready: 0 new agent\(s\), 0 new chain\(s\), 0 new support file\(s\)/);
});

test("startup upgrades one packaged asset while preserving saved routing", async t => {
 const f = startupFixture(t);
 await f.start();
 const key = "agents/gentle-ai-explore.md";
 const path = join(f.home, key);
 const current = fs.readFileSync(path, "utf8");
 const old = current + "\nPrevious package version.\n";
 assert.equal(updatePackageManagedSddAgentOwnership(path, current, old), true);
 f.writes.length = 0; f.notices.length = 0;
 await f.start();
 assert.deepEqual(f.writes, [path]);
 assert.equal(fs.readFileSync(path, "utf8"), current);
 const manifest = JSON.parse(fs.readFileSync(join(f.home, "gentle-ai/managed-assets.json"), "utf8"));
 assert.equal(manifest.assets[key], createHash("sha256").update(current).digest("hex"));
 assert.equal((await applySavedModelConfig(f.ctx)).updated, 0);
 assert.equal(f.notices.length, 1);
 assert.match(f.notices[0], /\(0 routing update\(s\)\)/);
 assert.match(f.notices[0], /1 new agent\(s\), 0 new chain\(s\), 0 new support file\(s\)/);
});

test("startup refresh preserves user edits and drops ownership even with managed routing preservation", async t => {
 const f = startupFixture(t);
 await f.start();
 const path = join(f.home, "agents/gentle-ai-explore.md");
 const edited = fs.readFileSync(path, "utf8") + "\nUser-authored instruction.\n";
 fs.writeFileSync(path, edited);
 f.writes.length = 0;
 assert.deepEqual(installPackageAssets(f.root, true, ["delegation", "review"], undefined, { preserveManagedAgentRouting: true }),
  { agents: 0, chains: 0, support: 0, skipped: 1 });
 assert.equal(fs.readFileSync(path, "utf8"), edited);
 assert.deepEqual(f.writes, []);
 const manifest = JSON.parse(fs.readFileSync(join(f.home, "gentle-ai/managed-assets.json"), "utf8"));
 assert.equal(manifest.assets["agents/gentle-ai-explore.md"], undefined);
});

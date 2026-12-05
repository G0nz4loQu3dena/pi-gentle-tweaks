import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { installPackageAssets } from "../lib/agent-assets.ts";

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

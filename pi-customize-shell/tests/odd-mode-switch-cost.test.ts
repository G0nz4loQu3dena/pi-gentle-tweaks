import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after, mock } from "node:test";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { registerOddMode } from "../lib/odd-mode.ts";

const now = 1_800_000_000_000;
mock.method(Date, "now", () => now);
after(() => mock.restoreAll());

function response(age: number) {
 return { type: "message", timestamp: new Date(now - age).toISOString(), message: { role: "assistant", timestamp: now - age } };
}
/** A session whose context carries `chars` of user text (chars/4 tokens) plus a one-token reply; extra entries go first. */
function conversation(chars: number, before: object[] = []) {
 let id = 0; const chain: any[] = [];
 const add = (entry: any) => { chain.push({ id: `e${++id}`, parentId: chain.at(-1)?.id ?? null, timestamp: new Date(now).toISOString(), ...entry }); };
 for (const entry of before) add(entry);
 add({ type: "message", message: { role: "user", content: [{ type: "text", text: "x".repeat(chars) }], timestamp: now } });
 add({ type: "message", message: { role: "assistant", content: [{ type: "text", text: "ok" }], timestamp: now } });
 return { getEntries: () => chain, getLeafId: () => chain.at(-1).id };
}
function harness(t: any, extra: Record<string, string> = {}) {
 const home = mkdtempSync(join(tmpdir(), "odd-switch-cost-"));
 t.after(() => rmSync(home, { recursive: true, force: true }));
 const file = join(home, "odd-mode.json");
 writeFileSync(file, '{"schema":1,"mode":"on"}\n');
 const original = readFileSync(file, "utf8");
 const commands = new Map<string, any>(), shortcuts = new Map<string, any>();
 const notices: unknown[][] = [], statuses: unknown[][] = [], confirms: string[][] = [];
 let accept = true;
 const ctx: any = {
  hasUI: true,
  getContextUsage: () => ({ tokens: 151_600, contextWindow: 200_000 }),
  sessionManager: { ...conversation(100_000), getBranch: () => [response(60_000), { type: "message", timestamp: new Date(now).toISOString(), message: { role: "user" } }] },
  ui: {
   confirm: async (title: string, message: string) => { confirms.push([title, message]); return accept; },
   notify: (...args: unknown[]) => notices.push(args),
   setStatus: (...args: unknown[]) => statuses.push(args),
  },
 };
 registerOddMode({ registerCommand: (n: string, c: any) => commands.set(n, c), registerShortcut: (n: string, c: any) => shortcuts.set(n, c) } as unknown as ExtensionAPI,
  { GENTLE_PI_CONFIG_HOME: home, PI_CODING_AGENT_DIR: home, ...extra });
 return {
  ctx, commands, shortcuts, notices, statuses, confirms,
  reject() { accept = false; },
  command: (arg = "") => commands.get("qs:odd").handler(arg, ctx),
  shortcut: () => shortcuts.get("alt+o").handler(ctx),
  unchanged(label = "ODD") {
   assert.equal(readFileSync(file, "utf8"), original);
   assert.deepEqual(statuses, []);
   assert.deepEqual(notices, [[`ODD unchanged (${label}).`, "info"]]);
  },
  switched(mode = "lite") {
   assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), { schema: 1, mode });
   const label = mode === "lite" ? "ODD lite" : "ODD";
   assert.deepEqual(statuses, [["qs:odd", label]]);
   assert.deepEqual(notices, [[`${label} — applies from the next message`, "info"]]);
  },
  seedLite() { writeFileSync(file, '{"schema":1,"mode":"lite"}\n'); },
 };
}

for (const route of ["command", "shortcut"] as const) {
 for (const accept of [true, false]) test(`${route}: warm large cache ${accept ? "confirmed" : "cancelled"}`, async t => {
  const h = harness(t); if (!accept) h.reject();
  await h[route]();
  assert.equal(h.confirms.length, 1);
  assert.equal(h.confirms[0][0], "Switch to ODD lite?");
  assert.match(h.confirms[0][1], /~152k tokens/);
  assert.match(h.confirms[0][1], /system prompt and tools/);
  assert.match(h.confirms[0][1], /next message.*uncached \(once\).*Continue\?/);
  if (accept) h.switched(); else h.unchanged();
 });
}
test("explicit on switches from lite after confirmation", async t => {
 const h = harness(t); h.seedLite(); await h.command("on");
 assert.equal(h.confirms[0]?.[0], "Switch to ODD?"); h.switched("on");
});
test("explicit lite asks once the conversation itself reaches 20k tokens", async t => {
 const h = harness(t); Object.assign(h.ctx.sessionManager, conversation(80_000));
 await h.command("lite"); assert.equal(h.confirms.length, 1);
 assert.match(h.confirms[0][1], /~152k tokens/); assert.match(h.confirms[0][1], /~20k of them conversation/); h.switched();
});
test("a fresh session (fixed prompt and a hello) switches without asking, whatever the prompt size", async t => {
 const h = harness(t); h.ctx.getContextUsage = () => ({ tokens: 60_000 }); Object.assign(h.ctx.sessionManager, conversation("Hola".length));
 await h.command(); assert.deepEqual(h.confirms, []); h.switched();
});
test("after compaction only the kept context counts", async t => {
 const h = harness(t);
 const big = { type: "message", message: { role: "user", content: [{ type: "text", text: "y".repeat(400_000) }], timestamp: now } };
 const session = conversation(4, [big, { type: "compaction", summary: "short summary", firstKeptEntryId: "e3", tokensBefore: 100_000 }]);
 Object.assign(h.ctx.sessionManager, session);
 await h.command(); assert.deepEqual(h.confirms, []); h.switched();
 const without = harness(t); Object.assign(without.ctx.sessionManager, conversation(4, [big]));
 await without.command(); assert.equal(without.confirms.length, 1, "the same history without compaction asks");
});
for (const [retention, age, asks] of [
 ["", 299_999, true], ["", 300_000, false], ["", 1_800_000, false],
 ["long", 1_800_000, true], ["long", 3_600_000, false],
] as const) test(`TTL ${retention || "default"}, response age ${age}`, async t => {
 const h = harness(t, { PI_CACHE_RETENTION: retention });
 // A newer user entry must not refresh the last model response's cache age.
 h.ctx.sessionManager.getBranch = () => [response(age), { type: "message", timestamp: new Date(now).toISOString(), message: { role: "user" } }];
 await h.command(); assert.equal(h.confirms.length, asks ? 1 : 0); h.switched();
});
for (const unavailable of ["small", "no session entries", "no UI", "no confirm", "no usage", "unknown tokens", "no usage method", "no branch method", "no timestamps", "invalid timestamp", "no assistant", "latest assistant unknown"])
 test(`${unavailable}: switches without confirmation`, async t => {
  const h = harness(t);
  switch (unavailable) {
   case "small": Object.assign(h.ctx.sessionManager, conversation(79_992)); break;
   case "no session entries": delete h.ctx.sessionManager.getEntries; break;
   case "no UI": h.ctx.hasUI = false; break;
   case "no confirm": delete h.ctx.ui.confirm; break;
   case "no usage": h.ctx.getContextUsage = () => undefined; break;
   case "unknown tokens": h.ctx.getContextUsage = () => ({ tokens: null }); break;
   case "no usage method": delete h.ctx.getContextUsage; break;
   case "no branch method": delete h.ctx.sessionManager.getBranch; break;
   case "no timestamps": h.ctx.sessionManager.getBranch = () => [{ type: "message", message: { role: "assistant" } }]; break;
   case "invalid timestamp": h.ctx.sessionManager.getBranch = () => [{ ...response(0), timestamp: "invalid" }]; break;
   case "no assistant": h.ctx.sessionManager.getBranch = () => [{ type: "message", timestamp: new Date(now).toISOString(), message: { role: "user" } }]; break;
   case "latest assistant unknown": h.ctx.sessionManager.getBranch = () => [response(0), { type: "message", message: { role: "assistant" } }]; break;
  }
  await h.command(); assert.deepEqual(h.confirms, []); h.switched();
 });
test("status and same lite mode never ask", async t => {
 const h = harness(t); h.seedLite();
 await h.command("status");
 assert.deepEqual(h.confirms, []);
 assert.deepEqual(h.statuses, [["qs:odd", "ODD lite"]]); assert.deepEqual(h.notices, [["ODD lite", "info"]]);
 h.statuses.length = 0; h.notices.length = 0;
 await h.command("lite"); assert.deepEqual(h.confirms, []); h.switched();
});
test("invalid input keeps existing warning without asking", async t => {
 const h = harness(t); await h.command("bad");
 assert.deepEqual(h.confirms, []); assert.deepEqual(h.statuses, []);
 assert.deepEqual(h.notices, [["Usage: /qs:odd [lite|on|status]. ODD unchanged.", "warning"]]);
});
test("children register nothing", t => {
 const h = harness(t, { GENTLE_PI_AGENTS_CHILD: "1" });
 assert.equal(h.commands.size, 0); assert.equal(h.shortcuts.size, 0);
});

for (const route of ["command", "shortcut"] as const) test(`${route}: a failing confirmation dialog leaves ODD unchanged and says so`, async t => {
 const h = harness(t);
 h.ctx.ui.confirm = async () => { throw new Error("ui disposed"); };
 await assert.doesNotReject(h[route]());
 assert.deepEqual(h.statuses, []);
 assert.deepEqual(h.notices, [["ODD unchanged (ODD): the confirmation could not be shown.", "warning"]]);
});

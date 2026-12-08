import assert from "node:assert/strict";
import test from "node:test";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

// Runtime tests load the extension through Pi's own modules (jiti + @earendil-works/*).
// Pi is located, in order:
//   1. $PI_INSTALL_DIR — a Pi install dir (`current-version` + `releases/<v>/node_modules`),
//      a directory with a `node_modules`, or a `node_modules` dir itself;
//   2. the default Pi install dir: `${PI_CODING_AGENT_DIR:-~/.pi/agent}/install`;
//   3. the nearest `node_modules` above this file (peer dependencies after `npm install`).
// When none contains @earendil-works/pi-coding-agent, these tests are skipped with a reason.
const hasPi = (modules: string) => existsSync(join(modules, "@earendil-works/pi-coding-agent/package.json"));
function modulesIn(dir: string): string | undefined {
  const candidates: string[] = [];
  const versionFile = join(dir, "current-version");
  if (existsSync(versionFile)) candidates.push(join(dir, "releases", readFileSync(versionFile, "utf8").trim(), "node_modules"));
  candidates.push(join(dir, "node_modules"), dir);
  return candidates.find(hasPi);
}
function nearestModules(): string | undefined {
  for (let dir = dirname(fileURLToPath(import.meta.url)); ; dir = dirname(dir)) {
    if (hasPi(join(dir, "node_modules"))) return join(dir, "node_modules");
    if (dirname(dir) === dir) return undefined;
  }
}
const explicit = process.env.PI_INSTALL_DIR;
const agentDir = process.env.PI_CODING_AGENT_DIR || join(homedir(), ".pi", "agent");
const modules = explicit ? modulesIn(explicit) : modulesIn(join(agentDir, "install")) ?? nearestModules();
const skip = modules ? false : explicit
  ? `Pi not found in PI_INSTALL_DIR=${explicit}`
  : "Pi not found: set PI_INSTALL_DIR to a Pi install directory or run `npm install` at the repository root";
const it = (name: string, fn: () => unknown) => skip ? test(name, { skip }, fn) : test(name, fn);

let setupFooter: any, footerLines: any, wrapGroups: any, alignedRows: any, readAnthropicJson: any, visibleWidth: any, sessionTotals: any, patchInteractiveMode: any;
if (modules) {
  const require = createRequire(join(modules, "@earendil-works/pi-coding-agent/package.json"));
  const { createJiti } = require("jiti");
  const aliases = Object.fromEntries(["pi-coding-agent", "pi-ai", "pi-tui", "pi-agent-core"].map(p => [`@earendil-works/${p}`, join(modules, "@earendil-works", p, "dist/index.js")]));
  const jiti = createJiti(import.meta.url, { alias: aliases });
  ({ setupFooter } = await jiti.import("../index.ts"));
  ({ patchInteractiveMode } = await jiti.import("../../gentle-tweaks/index.ts"));
  ({ footerLines, wrapGroups, alignedRows } = await jiti.import("../view.ts"));
  ({ readAnthropicJson } = await jiti.import("../query.ts"));
  ({ visibleWidth } = await jiti.import(join(modules, "@earendil-works/pi-tui/dist/index.js")));
  ({ sessionTotals } = await jiti.import("../data.ts"));
}
const flush = () => new Promise(resolve => setTimeout(resolve, 10));

function fixture(query: any, statuses = new Map(), options = { margin: 2, rightStatuses: ["qs:odd"] }) {
  const handlers = new Map<string, Function[]>();
  const commands = new Map();
  let component: any;
  let factory: any;
  let restored = false;
  const theme = { fg: (_: string, s: string) => s, bold: (s: string) => s };
  const ctx: any = { mode: "tui", cwd: homedir(), model: { provider: "openai-codex", id: "gpt-example", reasoning: true, contextWindow: 500000 }, thinkingLevel: "medium",
    sessionManager: { getSessionId: () => "fixture", getSessionName: () => "", getEntries: () => [] },
    getContextUsage: () => ({ percent: 11, contextWindow: 500000 }),
    ui: { notify() {}, setFooter(f: any) {
      component?.dispose(); component = undefined; factory = f;
      if (!f) { restored = true; return; }
      component = f({ requestRender() {} }, theme, { onBranchChange: () => () => {}, getGitBranch: () => "main", getExtensionStatuses: () => statuses });
    } },
  };
  const pi: any = { on(name: string, fn: Function) { handlers.set(name, [...(handlers.get(name) ?? []), fn]); }, registerCommand(name: string, value: any) { commands.set(name, value); }, getSettings: () => ({ compaction: { enabled: true } }) };
  setupFooter(pi, query, options);
  const emit = async (name: string, event = {}, context = ctx) => { for (const fn of handlers.get(name) ?? []) await fn(event, context); };
  return { ctx, emit, commands, theme, get component() { return component; }, get restored() { return restored; } };
}

it("footer fits narrow/wide terminals; keeps session data, path, model and custom statuses", () => {
  const f = fixture(async () => ({ state: "No data", checkedAt: 0 }));
  const totals = sessionTotals([{ type: "message", message: { role: "assistant", usage: { input: 65000, output: 4400, cacheRead: 637000, cacheWrite: 0, cost: { total: .211 } } } }]);
  for (const width of [1, 20, 40, 80, 120, 200]) {
    const lines = footerLines(f.ctx, f.theme, width, totals, { state: "No data", checkedAt: 0 }, "main", ["custom status"]);
    assert.ok(lines.every((l: string) => visibleWidth(l) <= width));
    if (width >= 80) {
      const all = lines.join("\n");
      for (const value of ["65.0k", "4.4k", "Ctx", "gpt-example", "custom status"]) assert.ok(all.includes(value), value);
    }
  }
  assert.equal(wrapGroups(["a", "b"], 0).length, 0);
});

it("narrow footer keeps cwd/branch on its own truncated line (no drop)", () => {
 const f = fixture(async () => ({ state: "unused", checkedAt: 0 }));
 f.ctx.model = { id: "claude-opus-5-5", provider: "anthropic", reasoning: true, contextWindow: 1000000 };
 f.ctx.cwd = "/tmp/github/some/deep/project-dir";
 for (const width of [60, 45, 30]) {
  const lines = footerLines(f.ctx, f.theme, width, sessionTotals([]), { state: "unused", checkedAt: 0 }, "master", [], false, 0, true);
  assert.equal(lines.length, 3, `metrics, model, cwd at ${width}`);
  assert.ok(lines.every((l: string) => visibleWidth(l) <= width));
  assert.ok(lines[1].includes("claude-"), `model at ${width}`);
  assert.ok(/project|⎇/.test(lines[2]), `cwd/branch kept at ${width}`);
 }
});

it("ODD indicator boundary: hidden until metrics+2+label fit, right edge = model edge", () => {
 const f = fixture(async () => ({ state: "unused", checkedAt: 0 }));
 f.ctx.cwd = "/tmp/github/some/deep/project-dir";
 // Keep the boundary above 60 columns, where the default margins are two per side.
 const totals = { ...sessionTotals([]), input: 610, output: 187500 };
 const render = (w: number) => footerLines(f.ctx, f.theme, w, totals, { state: "unused", checkedAt: 0 }, "main", [], false, 0, true, undefined, ["ODD lite"]);
 const need = visibleWidth(render(200)[0].replace("ODD lite", "").trim()) + 2 + 8 + 4;
 assert.ok(!render(need - 1)[0].includes("ODD"));
 assert.ok(render(need)[0].trimEnd().endsWith("ODD lite"));
 const lines = render(need);
 const model = lines.find((l: string) => l.includes("gpt-example"));
 assert.equal(visibleWidth(lines[0].trimEnd()), visibleWidth(model.trimEnd()));
});

it("right-routed colored statuses strip full ANSI sequences before layout", () => {
 const f = fixture(async () => ({ state: "unused", checkedAt: 0 }));
 const render = (label: string) => footerLines(f.ctx, f.theme, 160, sessionTotals([]), { state: "unused", checkedAt: 0 }, "main", [], false, 0, true, undefined, [label]);
 assert.deepEqual(render("\x1b[31mODD lite\x1b[0m"), render("ODD lite"));
 assert.deepEqual(render("\x1b]8;;https://example.invalid\x07ODD lite\x1b]8;;\x07"), render("ODD lite"));
});

it("oversized margins preserve at least 20 content columns across footer and statuses", () => {
 const f = fixture(async () => ({ state: "unused", checkedAt: 0 }));
 let widget: any;
 const proto: any = { setExtensionStatus() {}, setExtensionWidget(_k: string, value: any) { widget = value; }, resetExtensionUI() {} };
 patchInteractiveMode({ margin: 1000000, rightStatuses: ["qs:odd"] }, proto);
 proto.resetExtensionUI();
 const status = "12345678901234567890";
 proto.setExtensionStatus("custom", status);
 for (const width of [20, 30, 40, 60, 70, 160]) {
  const margin = Math.min(1000000, width < 40 ? 0 : width < 60 ? 1 : 1000000, Math.max(0, Math.floor((width - 20) / 2)));
  assert.equal(widget({}, f.theme).render(width)[0], " ".repeat(margin) + status + " ".repeat(margin));
  const lines = footerLines(f.ctx, f.theme, width, sessionTotals([]), { state: "unused", checkedAt: 0 }, "main", [], false, 0, true, { margin: 1000000, rightStatuses: ["qs:odd"] });
  assert.ok(lines.every((l: string) => visibleWidth(l) <= width));
  assert.ok(lines[1].includes("gpt-example"));
 }
 proto.resetExtensionUI();
});

it("footer routes configured statuses once, requests render and shares responsive margins", () => {
 const stored = new Map(); let widget: any; let renders = 0;
 const proto: any = {
  setExtensionStatus(k: string, v: string) { if (v === undefined) stored.delete(k); else stored.set(k,v); renders++; },
  setExtensionWidget(_k: string, v: any) { widget = v; }, resetExtensionUI() {},
 };
 assert.equal(patchInteractiveMode({ margin: 2, rightStatuses: ["qs:odd", "custom"] }, proto), true);
 const f = fixture(async () => ({ state: "unused", checkedAt: 0 }));
 for (const label of ["ODD", "ODD lite"]) {
  proto.setExtensionStatus("gentle:mode", "Permissions: SUPER-YOLO");
  const before = renders; proto.setExtensionStatus("qs:odd", label); assert.ok(renders > before);
  for (const width of [30, 40, 60, 120, 200]) {
   const margin = width < 40 ? 0 : width < 60 ? 1 : 2;
   const status = widget({}, f.theme).render(width);
   assert.equal(status.length, 1); assert.ok(!status[0].includes("ODD"));
   assert.ok(status[0].startsWith(" ".repeat(margin) + "Permissions"));
   const lines = footerLines(f.ctx, f.theme, width, sessionTotals([]), { state: "unused", checkedAt: 0 }, "main", [], false, 0, true, undefined, [...stored.values()]);
   assert.ok(lines.length === 2 || lines.length === 3);
   assert.ok([...status, ...lines].every((line: string) => visibleWidth(line) <= width));
   assert.ok([...status, ...lines].every((line: string) => line.endsWith(" ".repeat(margin))));
   if (width >= 120) {
    assert.equal(lines[0].trimEnd().endsWith(label), true);
    assert.equal(visibleWidth(lines[0].trimEnd()), width - margin);
    assert.equal(visibleWidth(lines[1].trimEnd()), width - margin);
    assert.equal(lines.join("\n").split(label).length - 1, 1);
   } else if (width <= 40) assert.ok(!lines[0].includes("ODD"));
  }
 }
 proto.setExtensionStatus("custom", "SECONDARY"); assert.equal(stored.get("custom"), "SECONDARY");
 proto.setExtensionStatus("qs:odd", undefined); assert.ok(!stored.has("qs:odd"));
 // /reload reuses the patched prototype but must take the new configuration.
 patchInteractiveMode({ margin: 4, rightStatuses: ["other"] }, proto);
 proto.resetExtensionUI();
 proto.setExtensionStatus("custom", "STATUS");
 proto.setExtensionStatus("other", "RIGHT");
 assert.equal(stored.get("other"), "RIGHT");
 assert.equal(stored.has("custom"), false);
 assert.equal(widget({}, f.theme).render(120)[0], "    STATUS    ");
 proto.resetExtensionUI();
});

test("owner footer plain-text renders at 160, 70, 60, 45 and 30 columns", { skip }, t => {
 const f = fixture(async () => ({ state: "unused", checkedAt: 0 }));
 f.ctx.model = { id: "claude-opus-5-5", provider: "anthropic", reasoning: true };
 f.ctx.cwd = "/tmp/github/some/deep/project-dir";
 f.ctx.getContextUsage = () => ({ percent: 49.4, contextWindow: 1000000 });
 const now = 1000000;
 const report = { capturedAt: now, buckets: [
  { id: "five_hour", label: "5h", used: 61, unit: "percent", windowMinutes: 300, resetsAt: now / 1000 + 6480 },
  { id: "seven_day", label: "7d", used: 66, unit: "percent", windowMinutes: 10080, resetsAt: now / 1000 + 237600 },
 ], metrics: [] };
 let widget: any;
 const proto: any = { setExtensionStatus() {}, setExtensionWidget(_k: string, value: any) { widget = value; }, resetExtensionUI() {} };
 patchInteractiveMode({ margin: 2, rightStatuses: ["qs:odd"] }, proto);
 proto.resetExtensionUI();
 proto.setExtensionStatus("gentle:mode", "Permissions: SUPER-YOLO");
 proto.setExtensionStatus("engram", "🧠 gonzaloquedena · ✓ saved #26");
 proto.setExtensionStatus("jobs", "⧗ 1 job");
 proto.setExtensionStatus("gentle:yolo", "💥 SUPER YOLO ON");
 for (const width of [160, 70, 60, 45, 30]) for (const label of ["ODD", "ODD lite"]) {
  const totals = { ...sessionTotals([]), input: 610, output: 187500 };
  const lines = [...widget({}, f.theme).render(width), ...footerLines(f.ctx, f.theme, width, totals,
   { state: "ready", checkedAt: now, report }, "master", [], false, now, true, undefined, [label])];
  assert.equal(lines.length, width >= 70 ? 3 : 4);
  assert.ok(lines.every(line => visibleWidth(line) <= width));
  if (width === 160) assert.ok(lines[1].trimEnd().endsWith(label));
  else assert.ok(!lines.join("\n").includes("ODD"));
  t.diagnostic(`${width} columns / ${label}\n${lines.join("\n").replace(/\x1b\[[0-9;]*m/g, "")}`);
 }
 proto.resetExtensionUI();
});

it("installed footer routes only configured keys and reads updated statuses on every render", async () => {
 const statuses = new Map([["custom", "CUSTOM"], ["other", "preserved"]]);
 const f = fixture(async () => ({ state: "unused", checkedAt: 0 }), statuses, { margin: 4, rightStatuses: ["custom"] });
 await f.emit("session_start"); await flush();
 let lines = f.component.render(200);
 assert.ok(lines[0].trimEnd().endsWith("CUSTOM"));
 assert.equal(visibleWidth(lines[0].trimEnd()), 196);
 assert.ok(lines.slice(1).join("\n").includes("preserved"));
 assert.equal(lines.join("\n").split("CUSTOM").length - 1, 1);
 statuses.set("custom", "UPDATED"); lines = f.component.render(200);
 assert.ok(lines[0].trimEnd().endsWith("UPDATED")); assert.ok(!lines.join("\n").includes("CUSTOM"));
 await f.emit("session_shutdown");
});

it("indicator drops before usage truncation and custom margins apply", () => {
 const f = fixture(async () => ({ state: "unused", checkedAt: 0 }));
 const render = (width: number, statuses: string[] = [], options?: any) => footerLines(f.ctx, f.theme, width, sessionTotals([]), { state: "unused", checkedAt: 0 }, "main", [], false, 0, true, options, statuses);
 const base = render(200)[0].trimEnd().trimStart();
 const width = visibleWidth(base) + 4;
 assert.equal(render(width, ["ODD lite"])[0], render(width)[0]);
 for (const margin of [0, 4]) {
  const lines = render(200, ["CUSTOM"], { margin, rightStatuses: ["custom"] });
  assert.equal(lines.length, 2);
  assert.equal(visibleWidth(lines[0].trimEnd()), 200 - margin);
  assert.ok(lines[0].trimEnd().endsWith("CUSTOM"));
 }
});

it("shared responsive grid aligns separators across sections and wrapped lines", () => {
  const color = (s: string) => `\x1b[36m${s}\x1b[0m`;
  const rows = [
    { label: "SESSION", cells: [color("↑ 156.4k ↓ 28.1k"), "Cache R 7.3M W 0 CH 99.8%", "≈$1.301 ref.", "Ctx 33.3% / 500.0k auto"] },
    { label: "ACCOUNT", cells: [color("Codex · 5h ━──── 17.0% used ↻ 4h 24m END1"), "Codex · week ━━━━─ 80.0% used ↻ 2d 3h END2", "Credits none", "Usage limit resets 1", "Plan: plus", "14s ago"] },
  ];
  for (const width of [24, 40, 80, 120, 200, 300, 80]) {
    const lines = alignedRows(rows, width, color);
    const boundaries = (line: string) => [...line.matchAll(/│/gu)].map(m => visibleWidth(line.slice(0, m.index)));
    assert.ok(lines.every((line: string) => visibleWidth(line) <= width), `width ${width}`);
    assert.ok(lines.every((line: string) => JSON.stringify(boundaries(line)) === JSON.stringify(boundaries(lines[0]))), `alignment ${width}`);
    const text = lines.join("\n");
    for (const marker of ["SESSION", "ACCOUNT", "END1", "END2", "Credits", "14s"]) assert.ok(text.includes(marker), `${marker} at ${width}`);
    assert.ok(!text.includes("…"), "data wraps rather than disappearing");
    const expectedColumns = width >= 200 ? 4 : width >= 120 ? 3 : width >= 80 ? 2 : 1;
    assert.equal(boundaries(lines[0]).length, expectedColumns);
  }
  assert.deepEqual(alignedRows(rows, 0), []);
  assert.ok(alignedRows(rows, 20).every((line: string) => visibleWidth(line) <= 20));
});

it("single metrics row keeps quotas and hides explicitly unwanted fields", () => {
  const f = fixture(async () => ({ state: "unused", checkedAt: 0 }));
  const now = 1000000;
  const report = { providerId: "openai-codex", providerName: "Codex", source: "fixture", capturedAt: now - 14000,
    semantics: { kind: "consumer-subscription", label: "quota" },
    buckets: [300, 10080].map((windowMinutes, i) => ({ id: `codex:${i}`, groupId: "codex", groupLabel: "Codex", label: "Limit", used: i ? 81 : 20, unit: "percent", windowMinutes, resetsAt: now / 1000 + 15600 })),
    metrics: [{ id: "credits", label: "Credits", value: "none" }, { id: "reset-credits", label: "Usage limit resets", value: 1 }], notes: ["Plan: plus"] };
  const lines = footerLines(f.ctx, f.theme, 240, sessionTotals([]), { state: "ready", checkedAt: now, report }, undefined, [], false, now);
  const body = lines.slice(0, -1);
  assert.equal(body.length, 1, "tokens, quotas and context share one row");
  assert.ok(Math.max(...body.map(visibleWidth)) < 160, "columns fit content rather than stretching");
  assert.match(lines.at(-1), /gpt-example.*openai-codex.*medium/);
  assert.ok(!lines.at(-1).includes("ACCOUNT"), "model row comes below metrics");
  const text = body.join("\n");
  for (const value of ["↑ 0", "↓ 0", "5h 20% ↻4h20m", "7d 81%", "Ctx 11.0% / 500.0k auto"]) assert.ok(text.includes(value), value);
  for (const hidden of ["SESSION", "ACCOUNT", "Cred.", "Resets", "Plan", "upd.", "ref.", "$", "R0", "W0", "CH"]) assert.ok(!text.includes(hidden), hidden);
  const extraReport = { ...report, notes: ["Extra Usage: ON", "Extra Usage: OFF", "Plan: plus"] };
  const extra = footerLines(f.ctx, f.theme, 240, sessionTotals([]), { state: "ready", checkedAt: now, report: extraReport }, undefined, [], true, now).join("\n");
  assert.doesNotMatch(extra, /Extra|Plan|Cred\.|Resets|upd\./);
});

it("metrics stay on one row across widths and above model identity", () => {
  const f = fixture(async () => ({ state: "No data", checkedAt: 0 }));
  for (const width of [40, 80, 120, 240, 300]) {
    const lines = footerLines(f.ctx, f.theme, width, sessionTotals([]), { state: "No data", checkedAt: 0 });
    assert.ok(lines.every((line: string) => visibleWidth(line) <= width));
    const model = lines.findIndex((line: string) => line.includes("gpt-example"));
    assert.equal(model, 1);
    assert.match(lines[0], /↑ 0.*↓ 0/);
    assert.ok(!lines.some((line: string) => /SESSION|ACCOUNT/.test(line)));
  }
});

it("switching models cancels old requests and ignores their late results", async () => {
  const requests: any[] = [];
  const f = fixture((ctx: any, signal: AbortSignal) => new Promise(resolve => requests.push({ provider: ctx.model.provider, signal, resolve })));
  await f.emit("session_start"); await flush();
  f.ctx.model = { ...f.ctx.model, provider: "new-provider", id: "new-model" };
  await f.emit("model_select"); await flush();
  assert.equal(requests.length, 2); assert.equal(requests[0].signal.aborted, true);
  requests[1].resolve({ state: "new quota", checkedAt: Date.now() }); await flush();
  requests[0].resolve({ state: "old quota", checkedAt: Date.now() }); await flush();
  const text = f.component.render(150).join("\n");
  assert.match(text, /new quota/); assert.doesNotMatch(text, /old quota/);
  await f.emit("session_shutdown");
});

it("fresh event context objects do not discard a valid in-flight account report", async () => {
  let complete: any;
  const f = fixture(() => new Promise(resolve => { complete = resolve; }));
  await f.emit("session_start"); await flush();
  await f.emit("thinking_level_select", {}, { ...f.ctx, thinkingLevel: "high" });
  complete({ state: "valid account quota", checkedAt: Date.now() }); await flush();
  assert.match(f.component.render(150).join("\n"), /valid account quota/);
  await f.emit("session_shutdown");
});

it("failures stay in the UI, never reject the agent; disabling restores native footer", async () => {
  const f = fixture(async () => { throw new Error("secret/raw upstream error"); });
  await f.emit("session_start"); await flush();
  const text = f.component.render(150).join("\n");
  assert.match(text, /query/); assert.match(text, /failed/); assert.doesNotMatch(text, /secret/);
  await f.commands.get("usage-footer").handler("off", f.ctx);
  assert.equal(f.restored, true);
  await f.emit("session_shutdown");
});

it("print/RPC modes never start background quota requests", async () => {
  for (const mode of ["print", "json", "rpc"]) {
    let calls = 0;
    const f = fixture(async () => { calls++; return { state: "unused", checkedAt: 0 }; });
    f.ctx.mode = mode;
    await f.emit("session_start"); await f.emit("model_select"); await f.emit("turn_start"); await flush();
    assert.equal(calls, 0); assert.equal(f.component, undefined);
    await f.emit("session_shutdown");
  }
});

it("Anthropic read uses fixed HTTPS endpoint, rejects redirects and bounds body size", async () => {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = (async (url: string, init: any) => {
      assert.equal(url, "https://api.anthropic.com/api/oauth/usage");
      assert.equal(init.redirect, "error"); assert.equal(init.headers.Authorization, "Bearer fixture");
      return new Response(JSON.stringify({ five_hour: { utilization: 0 } }));
    }) as any;
    assert.deepEqual(await readAnthropicJson({ Authorization: "Bearer fixture" }, new AbortController().signal), { five_hour: { utilization: 0 } });
    globalThis.fetch = (async () => new Response("x".repeat(65537))) as any;
    await assert.rejects(readAnthropicJson({}, new AbortController().signal), /too large/);
    globalThis.fetch = (async () => new Response("private upstream body", { status: 401 })) as any;
    await assert.rejects(readAnthropicJson({}, new AbortController().signal), /^Error: Usage endpoint HTTP 401$/);
  } finally { globalThis.fetch = original; }
});

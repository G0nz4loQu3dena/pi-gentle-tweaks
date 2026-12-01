import assert from "node:assert/strict";
import test from "node:test";
import { clean, countdown, quotaSegments, sessionTotals, withAnthropicPlan, type UsageReport } from "../data.ts";

const report = (): UsageReport => ({ providerId: "anthropic", providerName: "Anthropic", capturedAt: 0,
  source: "fixture", semantics: { kind: "consumer-subscription", label: "quota" }, buckets: [], metrics: [] });

test("Anthropic plan: zero is real data; missing values are not zero; resets are seconds", () => {
  const r = withAnthropicPlan(report(), { five_hour: { utilization: 0, resets_at: "2030-01-01T00:00:00Z" },
    seven_day: { utilization: 23 }, seven_day_opus: null, extra_usage: { is_enabled: false } });
  assert.equal(r.buckets.length, 2);
  assert.equal(r.buckets[0].used, 0);
  assert.equal(r.buckets[0].resetsAt, Date.parse("2030-01-01T00:00:00Z") / 1000);
  assert.equal(r.buckets[1].resetsAt, undefined);
  assert.deepEqual(r.notes, ["Extra Usage: OFF"]);
});

test("invalid or absent Anthropic counters stay unknown", () => {
  for (const utilization of [undefined, "23", NaN, Infinity, -1]) {
    assert.equal(withAnthropicPlan(report(), { five_hour: { utilization } }).buckets.length, 0);
  }
});

test("Extra enabled is distinct from charged; raw units are not guessed", () => {
  const r = withAnthropicPlan(report(), { extra_usage: { is_enabled: true } });
  assert.deepEqual(r.metrics, []);
  assert.ok(r.notes?.includes("Extra Usage: ON"));
});

test("cumulative native totals preserve compaction, cache warming and tool usage", () => {
  const usage = { input: 10, output: 20, cacheRead: 90, cacheWrite: 0, reasoning: 5, cost: { total: 0.1 } };
  const t = sessionTotals([
    { type: "message", message: { role: "assistant", usage } },
    { type: "message", message: { role: "toolResult", usage } },
    { type: "message", message: { role: "user", usage } },
    ...["usage", "compaction", "branch_summary"].map(type => ({ type, usage })),
  ]);
  assert.equal(t.input, 50);
  assert.equal(t.output, 100); // reasoning is a subset, never added twice
  assert.equal(t.cacheRead, 450);
  assert.equal(t.hit, 90);
  assert.equal(t.cost, 0.5);
  assert.equal(t.estimated, true);
});

test("provider-reported dollars are separate from catalog reference prices", () => {
  assert.equal(sessionTotals([{ type: "usage", usage: { cost: { total: 2, totalFromProvider: true } } }]).estimated, false);
});

test("countdowns never imply an expired window has reset", () => {
  assert.equal(countdown(3600, 0), "1h 0m");
  assert.equal(countdown(0, 1000), "pendiente");
});

test("unknown provider shows no invented percentages", () => {
  assert.deepEqual(quotaSegments({ state: "no disponible", checkedAt: 0 }, "anything"), [{ text: "no disponible", tone: "muted" }]);
});

test("Codex account windows apply to GPT models; other model groups do not leak", () => {
  const r = report(); r.providerId = "openai-codex";
  r.buckets = [
    { id: "codex:primary", label: "Primary", groupId: "codex", modelKeys: ["codex"], used: 12, unit: "percent", windowMinutes: 300 },
    { id: "other", label: "Other", modelKeys: ["other-model"], used: 95, unit: "percent" },
  ];
  const s = quotaSegments({ report: r, state: "ready", checkedAt: 0 }, "gpt-6.1-sol", 0);
  assert.ok(s.some(x => x.text.includes("12%")));
  assert.ok(!s.some(x => x.text.includes("95%")));
});

test("provider units and missing limits remain distinct", () => {
  const r = report();
  r.buckets = [{ id: "monthly", label: "Premium", remaining: 20, unit: "count" }];
  r.metrics = [{ id: "balance", label: "Balance", value: 2, unit: "currency", currency: "CNY" }];
  const text = quotaSegments({ report: r, state: "ready", checkedAt: 0 }, "", 0).map(s => s.text).join(" ");
  assert.match(text, /20 restante/); assert.match(text, /2.00 CNY/); assert.doesNotMatch(text, /USD|unlimited|\/ 0/);
});

test("control characters cannot inject terminal lines", () => {
  assert.equal(clean("abc\x1b\n\t\x07\u009b\u2028xyz"), "abcxyz");
});

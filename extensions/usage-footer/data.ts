import type { UsageReport } from "@narumitw/pi-usage/src/types.ts";

export type { UsageReport };
export type Tone = "accent" | "success" | "warning" | "error" | "muted" | "dim";
export type Segment = { text: string; tone: Tone; kind?: "meta" };
export type Snapshot = { report?: UsageReport; state: string; checkedAt: number };

export const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);
// Provider labels must never become terminal escape sequences or multiline UI.
export const clean = (s: string) => s.replace(/[\x00-\x1f\x7f-\x9f\u2028\u2029]/gu, "");
export const compact = (n: number) => n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : `${Math.round(n)}`;
export const severity = (used: number): Tone => used >= 90 ? "error" : used >= 70 ? "warning" : "success";
export function countdown(resetSeconds: number, now = Date.now()): string {
  const minutes = Math.ceil((resetSeconds * 1000 - now) / 60000);
  if (minutes <= 0) return "pendiente";
  if (minutes >= 1440) return `${Math.floor(minutes / 1440)}d ${Math.floor(minutes % 1440 / 60)}h`;
  return minutes >= 60 ? `${Math.floor(minutes / 60)}h ${minutes % 60}m` : `${minutes}m`;
}

/** Enrich the library's extra-spend report with ordinary plan windows. All resets use seconds. */
export function withAnthropicPlan(report: UsageReport, payload: unknown): UsageReport {
  if (!payload || typeof payload !== "object") throw new Error("Invalid usage response");
  const root = payload as Record<string, unknown>;
  const buckets = [...report.buckets];
  for (const [key, label, windowMinutes] of [["five_hour", "5h", 300], ["seven_day", "semana", 10080], ["seven_day_opus", "Opus semanal", 10080], ["seven_day_sonnet", "Sonnet semanal", 10080]] as const) {
    const raw = root[key];
    if (!raw || typeof raw !== "object") continue;
    const v = raw as Record<string, unknown>;
    if (!finite(v.utilization) || v.utilization < 0) continue;
    const reset = typeof v.resets_at === "string" ? Date.parse(v.resets_at) / 1000 : undefined;
    buckets.push({ id: key, label, used: v.utilization, unit: "percent", limit: 100, windowMinutes,
      ...(finite(reset) ? { resetsAt: reset } : {}) });
  }
  const extra = root.extra_usage as Record<string, unknown> | undefined;
  const notes = (report.notes ?? []).filter(n => n !== "Claude extra usage is disabled.");
  notes.push(extra?.is_enabled === true ? "Extra Usage: ON" : extra?.is_enabled === false ? "Extra Usage: OFF" : "Extra Usage: sin datos");
  return { ...report, semantics: { kind: "consumer-subscription", label: "Claude: cuota de cuenta y uso extra" }, buckets, notes };
}

export type Totals = { input: number; output: number; cacheRead: number; cacheWrite: number; cost: number; estimated: boolean; hit?: number };
/** Match Pi's native cumulative totals, including compactions, nested tool usage and cache warming. */
export function sessionTotals(entries: readonly any[]): Totals {
  const totals: Totals = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0, estimated: false };
  let priced = false;
  for (const e of entries) {
    const message = e.type === "message" ? e.message : undefined;
    const usage = message && (message.role === "assistant" || message.role === "toolResult") ? message.usage
      : ["usage", "compaction", "branch_summary"].includes(e.type) ? e.usage : undefined;
    if (!usage) continue;
    for (const k of ["input", "output", "cacheRead", "cacheWrite"] as const) if (finite(usage[k])) totals[k] += usage[k];
    if (finite(usage.cost?.total)) {
      priced = true;
      totals.cost += usage.cost.total;
      if (usage.cost.totalFromProvider !== true) totals.estimated = true;
    }
    if (message?.role === "assistant") {
      const prompt = usage.input + usage.cacheRead + usage.cacheWrite;
      totals.hit = prompt > 0 ? usage.cacheRead / prompt * 100 : undefined;
    }
  }
  if (!priced) totals.estimated = true;
  return totals;
}

export function quotaSegments(snapshot: Snapshot, modelId: string, now = Date.now()): Segment[] {
  const report = snapshot.report;
  if (!report) return [{ text: snapshot.state, tone: "muted" }];
  const segments: Segment[] = [];
  for (const b of report.buckets) {
    // Shared account buckets always apply; never display a different model's allowance.
    const matchesModel = b.modelKeys?.some(k => modelId.toLowerCase().includes(k.toLowerCase().replaceAll("*", "")));
    if (b.modelKeys?.length && b.groupId !== "codex" && !matchesModel) continue;
    const label = b.id === "seven_day_opus" ? "Opus 7d" : b.id === "seven_day_sonnet" ? "Sonnet 7d"
      : b.windowMinutes === 300 ? "5h" : b.windowMinutes === 10080 ? "7d" : clean(b.label);
    const group = b.groupLabel && b.groupId !== "codex" ? `${clean(b.groupLabel)} · ` : "";
    let text: string;
    let tone: Tone = "accent";
    if (b.unit === "percent") {
      const used = finite(b.used) ? b.used : finite(b.remaining) ? 100 - b.remaining : undefined;
      if (used === undefined) continue;
      text = `${group}${label} ${Number(used.toFixed(1))}%`;
      tone = severity(used);
    } else {
      const value = finite(b.used) ? `${compact(b.used)} usado` : finite(b.remaining) ? `${compact(b.remaining)} restante` : undefined;
      if (!value) continue;
      const unit = b.unit === "usd" ? " USD" : "";
      text = `${group}${clean(b.label)} ${value}${finite(b.limit) ? ` / ${compact(b.limit)}` : ""}${unit}`;
    }
    if (finite(b.resetsAt)) text += ` ↻${countdown(b.resetsAt, now).replaceAll(" ", "")}`;
    segments.push({ text, tone });
  }
  for (const m of report.metrics) {
    const value = typeof m.value === "number" ? (m.unit === "usd" || m.unit === "currency" ? m.value.toFixed(2) : compact(m.value)) : clean(String(m.value));
    const label = m.id === "credits" ? "Créd." : m.id === "reset-credits" ? "Resets" : clean(m.label);
    const displayValue = m.id === "credits" && value === "none" ? "sin" : value;
    segments.push({ text: `${label} ${displayValue}${m.currency ? ` ${clean(m.currency)}` : m.unit === "usd" ? " USD" : m.unit === "percent" ? "%" : ""}`, tone: "accent", kind: "meta" });
  }
  for (const n of report.notes ?? []) segments.push({ text: clean(n).replace("Extra Usage:", "Extra").replace(/^Plan: /u, "Plan "), tone: n.includes("Extra Usage: ON") ? "warning" : "muted", kind: "meta" });
  if (!segments.length) segments.push({ text: "Cuota no disponible para este modelo", tone: "muted" });
  const age = Math.max(0, Math.floor((now - report.capturedAt) / 1000));
  segments.push({ text: `act.${age < 60 ? `${age}s` : `${Math.floor(age / 60)}m`}`, tone: age > 120 ? "warning" : "dim", kind: "meta" });
  return segments;
}

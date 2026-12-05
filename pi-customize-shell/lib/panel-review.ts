import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { renderPanelHeader, renderPanelRow, type PanelTheme } from "./shell-panel.ts";
import { sanitizeTerminalText } from "./terminal-theme.ts";
import { wrapTextWithAnsi } from "@earendil-works/pi-tui";

/** Display-only request. No operation, consent, or execution inputs are accepted. */
export const PANEL_REVIEW_READ = "gentle-ai:panel-review-read";
export interface PanelReview {
 id: string; target: string; outcome: string; time?: string; selectedLenses?: string[];
 lenses: { lens: string; text: string }[];
}
export interface PanelReviews { mode?: string; progress?: string; reviews: PanelReview[]; unavailable?: boolean; loading?: boolean }
const record = (v: unknown): Record<string, any> => v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, any> : {};
const text = (v: unknown): string | undefined => typeof v === "string" && v ? sanitizeTerminalText(v) : undefined;
export const panelReviewOutcome = (state: unknown) => state === "approved" || state === "closed" ? "approved" : state === "correction_required" ? "correction" : ["escalated", "invalidated", "superseded", "recovered"].includes(String(state)) ? "stopped" : text(state) ?? "Outcome unavailable";

/** Read retained public tool results, not private stores, prompts or bindings. */
export function sessionReviewHistory(entries: readonly unknown[]): PanelReview[] {
 const reviews = new Map<string, PanelReview>();
 for (const entry of entries) {
  const message = record(record(entry).message);
  if (message.role !== "toolResult" || !["gentle_review", "gentle_review_capture", "gentle_review_capture_group"].includes(message.toolName)) continue;
  const details = record(message.details), result = record(details.result), closure = record(details.closure);
  const authority = record(result.authority);
  const id = text(authority.lineage_id ?? result.lineage_id ?? closure.lineage_id ?? details.lineage_id);
  if (!id) continue;
  const previous = reviews.get(id);
  const findings = record(result.non_blocking_findings).findings;
  const lenses = Array.isArray(findings) ? findings.flatMap((v: unknown) => {
   const f = record(v), claim = text(f.claim);
   return claim ? [{ lens: text(f.lens) ?? "Lens unavailable", text: [text(f.severity), text(f.disposition), text(f.location), claim].filter(Boolean).join(" · ") }] : [];
  }) : previous?.lenses ?? [];
  const timestamp = new Date(message.timestamp ?? record(entry).timestamp);
  reviews.delete(id);
  reviews.set(id, { id, target: text(result.target_identity ?? closure.target_identity) ?? previous?.target ?? id,
   outcome: authority.state ?? result.state ?? closure.state ? panelReviewOutcome(authority.state ?? result.state ?? closure.state) : previous?.outcome ?? "Outcome unavailable",
   selectedLenses: Array.isArray(result.selected_lenses) ? result.selected_lenses.map(text).filter((s): s is string => !!s) : previous?.selectedLenses,
   time: Number.isFinite(timestamp.getTime()) ? timestamp.toISOString() : previous?.time, lenses });
 }
 return [...reviews.values()].reverse();
}

export async function readPanelReviews(read: () => Promise<PanelReviews>): Promise<PanelReviews> {
 try { return await read(); } catch { return { reviews: [], unavailable: true }; }
}

/** Owner already bounds its native reads. Discovery itself is bounded too. */
export function loadPanelReviews(pi: ExtensionAPI, ctx: ExtensionContext): Promise<PanelReviews> {
 return readPanelReviews(() => new Promise((resolve) => {
  let settled = false;
  const timer = setTimeout(() => {
   settled = true;
   let reviews: PanelReview[] = [];
   try { reviews = sessionReviewHistory(ctx.sessionManager.getBranch?.() ?? []); } catch { /* source no longer mounted */ }
   resolve({ reviews, unavailable: true });
  }, 1500);
  const respond = (data: PanelReviews) => { if (settled) return; settled = true; clearTimeout(timer); resolve(data); };
  try { pi.events.emit(PANEL_REVIEW_READ, { context: ctx, respond }); }
  catch { clearTimeout(timer); resolve({ reviews: [], unavailable: true }); }
 }));
}

export function renderPanelReviews(data: PanelReviews, theme: PanelTheme, width: number, selected: number, sectionNavigation = false): string[] {
 const row = (s: string, muted = false) => renderPanelRow(width, theme.fg(muted ? "muted" : "text", sanitizeTerminalText(s)));
 return [renderPanelHeader(theme, width, { title: "Review", open: true }),
  row(`Automatic review: ${data.mode ?? "not available"}`, !data.mode),
  ...(data.loading ? [row("Loading…", true)] : []),
  ...(data.progress ? [row(data.progress)] : []),
  ...(data.unavailable ? [row("Not available in this view.", true)] : []),
  ...(!data.loading && !data.reviews.length ? [row("No reviews yet.", true)] : []),
  ...data.reviews.flatMap((review, i) => [row(`${i === selected ? "›" : " "} ${review.target} · ${review.outcome} · ${review.time ?? "Time unavailable"}`)]),
  ...(data.reviews.length ? [row(sectionNavigation ? "Tab section · ↑↓ select · Enter open review · Esc back" : "Enter open review · Tab next review · Esc back", true)] : []),
 ];
}
export function renderReviewDetail(review: PanelReview, theme: PanelTheme, width: number): string[] {
 const rows = [renderPanelHeader(theme, width, { title: "Review details", open: true })];
 for (const line of [review.target, `${review.outcome} · ${review.time ?? "Time unavailable"}`, ...review.lenses.map(f => `${f.lens}: ${f.text}`)]) {
  rows.push(...wrapTextWithAnsi(sanitizeTerminalText(line), Math.max(1, width - 2)).map(line => renderPanelRow(width, line)));
 }
 if (!review.lenses.length) rows.push(renderPanelRow(width, theme.fg("muted", "Findings and advisories per lens are not available in this view.")));
 return rows;
}

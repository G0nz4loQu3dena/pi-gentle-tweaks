import assert from "node:assert/strict";
import test from "node:test";
import { readPanelReviews, renderPanelReviews, renderReviewDetail, sessionReviewHistory } from "../lib/panel-review.ts";
import { renderPanelSheet } from "../lib/shell-panel.ts";
import { renderAgentsSection } from "../lib/agents-widget.ts";
import { stripAnsi } from "../lib/terminal-theme.ts";
import { createPanelSheet } from "../lib/shell-panel-view.ts";
import { loadPanelReviews, PANEL_REVIEW_READ } from "../lib/panel-review.ts";
const theme = { fg: (_: string, text: string) => text };
const history = [{ type: "message", message: { role: "toolResult", toolName: "gentle_review", timestamp: 1000, details: { result: { schema: "gentle-ai.review-integration.status/v9", authority: { lineage_id: "candidate-1", state: "correction_required" }, target_identity: "commit-123", non_blocking_findings: { findings: [{ lens: "security", claim: "Check boundary", severity: "WARNING", disposition: "advisory" }] } } } } }];
test("sheet loads asynchronously, Enter opens selected detail, Esc returns, existing scroll and q close", async () => {
 let view: any, closed = 0, reads = 0;
 let resolveRead!: (value: any) => void;
 const tui = { terminal: { rows: 40 }, requestRender() {} };
 const parts = new Map([["footer", { render: () => ["▾ CHANGES", "  clean", "▾ INTEGRATIONS", "  Connected"] }]]);
 const open = createPanelSheet(() => parts, undefined, () => { reads++; return new Promise(resolve => { resolveRead = resolve; }); });
 const ctx = { ui: { custom: (factory: any) => new Promise(resolve => { view = factory(tui, theme, {}, () => { closed++; resolve(null); }); }) } };
 const pending = open(ctx as never);
 const render = () => view.render(120).map((x: string) => stripAnsi(x).trimEnd()).join("\n");
 assert.match(render(), /Loading…/);
 assert.equal(reads, 1);
 const reviews = sessionReviewHistory(history);
 resolveRead({ mode: "on", reviews: [...reviews, { ...reviews[0], target: "second" }] });
 await Promise.resolve();
 view.handleInput("\t");
 view.handleInput("\r");
 assert.match(render(), /REVIEW DETAILS[\s\S]*second[\s\S]*security/);
 assert.doesNotMatch(render(), /INTEGRATIONS/);
 view.handleInput("\x1b");
 assert.equal(closed, 0);
 assert.match(render(), /INTEGRATIONS/);
 view.handleInput("j"); view.handleInput("k");
 view.handleInput("q"); await pending;
 assert.equal(closed, 1);
});
test("discovery uses only the read-only display event, no tool, model or write calls", async () => {
 let reads = 0;
 const forbidden = () => assert.fail("Must not write or call models/tools");
 const pi = { events: { emit: (channel: string, request: any) => { assert.equal(channel, PANEL_REVIEW_READ); reads++; request.respond({ mode: "on", reviews: [] }); } }, exec: forbidden, sendUserMessage: forbidden, appendEntry: forbidden };
 assert.deepEqual(await loadPanelReviews(pi as never, {} as never), { mode: "on", reviews: [] });
 assert.equal(reads, 1);
});
test("local session evidence keeps target, time and per-lens advisories", () => {
 const reviews = sessionReviewHistory(history);
 assert.equal(reviews[0].target, "commit-123");
 assert.equal(reviews[0].time, "1970-01-01T00:00:01.000Z");
 assert.match(renderReviewDetail(reviews[0], theme, 118).join("\n"), /security[\s\S]*Check boundary/);
});
test("review reads only supplied read sources; missing sources stay neutral", async () => {
 let reads = 0;
 const forbidden = () => { throw new Error("write/model call"); };
 const source = { read: async () => { reads++; return { mode: "off", reviews: sessionReviewHistory(history) }; }, write: forbidden, model: forbidden };
 const data = await readPanelReviews(source.read);
 assert.equal(reads, 1);
 assert.match(renderPanelReviews(data, theme, 118, 0).join("\n"), /Automatic review: off/);
 assert.match(renderPanelReviews({ mode: "on", reviews: [], progress: "reviewing · security" }, theme, 118, 0).join("\n"), /Automatic review: on[\s\S]*reviewing · security[\s\S]*No reviews yet/);
 assert.match(renderPanelReviews(await readPanelReviews(async () => { throw Error(); }), theme, 118, 0).join("\n"), /Not available in this view/);
});
test("both panel modes share separated groups and a 120-column sample snapshot", t => {
 for (const mode of ["off", "on"]) {
  const parts = new Map(["todo", "jobs", "agents"].map((key, i) => [key, { render: () => [`▾ ${["TODOS", "JOBS", "AGENTS"][i]}`, `  Sample ${key}`] }]));
  parts.set("agents", { render: () => renderAgentsSection([], theme, 118, 0, { collapsed: false }) });
  parts.set("footer", { render: () => ["▾ CHANGES", "  2 files", "", ...renderPanelReviews({ mode: "on", reviews: sessionReviewHistory(history) }, theme, 118, 0), "", "▾ INTEGRATIONS", "  Not available in this view."] });
  const lines = renderPanelSheet(parts, theme, 120, { rows: 32, scrollTop: 0 }).lines.map(stripAnsi);
  const snapshot = lines.map(x => x.trimEnd()).join("\n");
  assert.match(snapshot, /ACTIVITY\n\n[\s\S]*TODOS[\s\S]*JOBS[\s\S]*AGENTS[\s\S]*STATUS\n\n[\s\S]*CHANGES[\s\S]*REVIEW[\s\S]*INTEGRATIONS/);
  assert.doesNotMatch(snapshot, /Gentle Shell|\bidle\b/);
  assert.deepEqual(lines.slice(1, 26).map(x => x.trimEnd()), ["", " ACTIVITY", "", " ▾ TODOS", "   Sample todo", "", " ▾ JOBS", "   Sample jobs", "", " ▾ AGENTS", "   No agents running · /qs:agents", "", "", " STATUS", "", " ▾ CHANGES", "   2 files", "", " ▾ REVIEW", "   Automatic review: on", "   › commit-123 · correction · 1970-01-01T00:00:01.000Z", "   Enter open review · Tab next review · Esc back", "", " ▾ INTEGRATIONS", "   Not available in this view."]);
  assert.ok(lines.every(x => x.length === 120));
  t.diagnostic(`${mode}, 120 cols:\n${snapshot}`);
 }
 assert.deepEqual(renderReviewDetail(sessionReviewHistory(history)[0], theme, 118).map(x => stripAnsi(x).trimEnd()), ["▾ REVIEW DETAILS", "  commit-123", "  correction · 1970-01-01T00:00:01.000Z", "  security: WARNING · advisory · Check boundary"]);
 t.diagnostic(`Review detail, 120 cols:\n${renderPanelSheet(new Map([["review-detail", { render: () => renderReviewDetail(sessionReviewHistory(history)[0], theme, 118) }]]), theme, 120, { rows: 14, scrollTop: 0 }).lines.map(x => stripAnsi(x).trimEnd()).join("\n")}`);
});

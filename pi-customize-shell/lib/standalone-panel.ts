import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { TUI } from "@earendil-works/pi-tui";
import { createPanelSheet } from "./shell-panel-view.ts";
import { renderPanelHeader, renderPanelRow, type PanelTheme } from "./shell-panel.ts";
import { sidebarState } from "./shell-sidebar.ts";
import { JOBS_SIDEBAR_EVENT, isJobsSidebarSnapshot, type RunningJobDisplay } from "./jobs-sidebar-state.ts";
import { renderJobsSection } from "./jobs-widget.ts";
import { renderAgentsSection } from "./agents-widget.ts";
import { REVIEW_SIDEBAR_EVENT, REVIEW_SIDEBAR_LABELS, REVIEW_SCOPE_UNAVAILABLE, isReviewSidebarSnapshot, type ReviewSidebarSnapshot } from "./review-sidebar-state.ts";
import { sanitizeTerminalText } from "./terminal-theme.ts";
import { loadPanelReviews } from "./panel-review.ts";

/** Panel-only state: existing Todo/Agents own their stores and terminal parts.
 * Changes and Integrations require Shell's footer, so never initialize them here.
 */
export function registerStandalonePanel(pi: ExtensionAPI, now: () => number): void {
	let sessionId: string | undefined;
	let jobs: RunningJobDisplay[] = [];
	let review: ReviewSidebarSnapshot | undefined;
	let panelTui: TUI | undefined;
	const reset = (id: string | undefined) => { sessionId = id; jobs = []; review = undefined; };
	const unsubscribeJobs = pi.events.on(JOBS_SIDEBAR_EVENT, (value) => {
		const event = value as { sessionId?: unknown; snapshot?: unknown } | undefined;
		if (!sessionId || event?.sessionId !== sessionId || !isJobsSidebarSnapshot(event.snapshot)) return;
		jobs = event.snapshot.jobs.map(({ id, label, startedAt, status, endedAt, exitCode }) => ({ id, label, startedAt, status, endedAt, exitCode }));
		panelTui?.requestRender();
	});
	const unsubscribeReview = pi.events.on(REVIEW_SIDEBAR_EVENT, (value) => {
		const event = value as { sessionId?: unknown; snapshot?: unknown } | undefined;
		if (!sessionId || event?.sessionId !== sessionId || !isReviewSidebarSnapshot(event.snapshot)) return;
		review = { state: event.snapshot.state, scope: event.snapshot.scope };
		panelTui?.requestRender();
	});
	pi.on("session_start", (_event, ctx) => reset(ctx.sessionManager.getSessionId()));
	pi.on("session_tree", () => { review = undefined; panelTui?.requestRender(); });
	pi.on("session_shutdown", () => {
		reset(undefined);
		panelTui = undefined;
		unsubscribeJobs();
		unsubscribeReview();
	});
	const openPanel = createPanelSheet((tui, theme) => {
		panelTui = tui;
		const parts = new Map(sidebarState(tui).parts);
		const section = (title: string, note: string, width: number, theme: PanelTheme) => [
			renderPanelHeader(theme, width, { title, open: true }),
			renderPanelRow(width, theme.fg("muted", note)),
		];
		// Read mounted live renderers, never copy Todo or Agents' private stores.
		for (const [key, title] of [["todo", "Todos"], ["agents", "Agents"]] as const) {
			const live = parts.get(key);
			parts.set(key, { ...live, render: (width) => {
				const rows = live?.render(width) ?? [];
				return rows.length ? rows : key === "agents"
					? renderAgentsSection([], theme, width, now(), { collapsed: false })
					: section(title, "No active items or source unavailable.", width, theme);
			}, invalidate() {} });
		}
		parts.set("jobs", { render: (width) => {
			const rows = renderJobsSection(jobs, theme, width, now(), { collapsed: false });
			return rows.length ? rows : section("Jobs", "No jobs reported.", width, theme);
		}, invalidate() {} });
		parts.set("footer", { render: (width) => [
			...section("Changes", "Not available in this view.", width, theme),
			"",
			...(review ? [
				renderPanelHeader(theme, width, { title: "Review", open: true }),
				renderPanelRow(width, theme.fg(review.state === "consent" ? "warning" : "text", REVIEW_SIDEBAR_LABELS[review.state])),
				...(review.scope === REVIEW_SCOPE_UNAVAILABLE ? [] : [renderPanelRow(width, sanitizeTerminalText(review.scope))]),
			] : section("Review", "No review reported.", width, theme)),
			"",
			...section("Integrations", "Not available in this view.", width, theme),
		], invalidate() {} });
		return parts;
	}, undefined, ctx => loadPanelReviews(pi, ctx));
	pi.registerCommand("qs:panel", {
		description: "Show activity and status. Tab switches Agents/Review; ↑↓ selects; Enter or agent click closes Panel and opens /qs:agents focused on that agent; Esc returns or closes Panel. Review is read-only.",
		handler: async (_args, ctx) => {
			if (!ctx.hasUI) return;
			const id = ctx.sessionManager.getSessionId();
			if (id !== sessionId) reset(id);
			try { await openPanel(ctx); } finally { panelTui = undefined; }
		},
	});
}

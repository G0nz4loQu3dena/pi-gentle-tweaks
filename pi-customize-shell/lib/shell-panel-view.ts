import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { Key, matchesKey, type TUI, type TuiMouseEvent } from "@earendil-works/pi-tui";
import { panelSheetBackHit, renderPanelSheet, renderPanelHeader, renderPanelRow, type PanelTheme } from "./shell-panel.ts";
import { withOverlayRepaint } from "./overlay-repaint.ts";
import { renderPanelReviews, renderReviewDetail, type PanelReviews } from "./panel-review.ts";
import { sanitizeTerminalText, stripAnsi } from "./terminal-theme.ts";

export interface PanelAgent { id: string; agent: string; model?: string; status?: string; lastStep?: string }
/** Optional capabilities supplied by the existing Agents owner, never a copied store. */
export interface PanelAgentSource {
	panelAgents?(): readonly PanelAgent[];
	/** Open the existing /qs:agents overlay focused on this task, after the sheet closes. */
	openAgent?(id: string): Promise<void>;
}
type PanelParts = ReadonlyMap<string, { render(width: number): string[] } & PanelAgentSource>;
/** Work row, editor rule, input, closing row, status bar and a spare. */
const SHEET_RESERVED_ROWS = 6;

/** Shared on-demand sheet; does not install a footer, editor, or sidebar layout. */
export function createPanelSheet(
	readParts: (tui: TUI, theme: PanelTheme) => PanelParts,
	hostTui?: () => TUI | undefined,
	loadReviews?: (ctx: ExtensionContext) => Promise<PanelReviews>,
): (ctx: ExtensionContext) => Promise<null | undefined> {
	// The sheet leaves the editor's [ Panel ] clickable, so an open sheet is reused
	// instead of stacking another overlay per click.
	let openSheet: Promise<null | undefined> | undefined;
	const openPanelSheet = (ctx: ExtensionContext) => {
		if (openSheet) return openSheet;
		const opened = showPanelSheet(ctx).finally(() => { if (openSheet === opened) openSheet = undefined; });
		openSheet = opened;
		return opened;
	};
	const showPanelSheet = async (ctx: ExtensionContext): Promise<null> => {
		const next = await ctx.ui.custom<(() => Promise<void>) | null>(
			(tui, theme, _keybindings, done) => {
				const close = withOverlayRepaint(tui, done);
				let scrollTop = 0;
				let maxScroll = 0;
				let backHovered = false;
				let sheetWidth = 0;
				let reviews: PanelReviews = { reviews: [], loading: true };
				let selected = 0;
				let detail = false;
				let overviewScroll = 0;
				let active = true;
				let focus: "agents" | "review" | undefined;
				let selectedAgent: string | undefined;
				let agents: readonly PanelAgent[] = [];
				let agentSource: PanelAgentSource | undefined;
				let openingAgent = false;
				let revealSelection = false;
				let hits: Array<{ y: number; id: string }> = [];
				const openAgent = () => {
					if (!active || !selectedAgent || !agentSource?.openAgent || openingAgent) return;
					const source = agentSource;
					const id = selectedAgent;
					openingAgent = true;
					active = false;
					close(() => source.openAgent!(id));
				};
				const back = () => {
					if (detail) { detail = false; scrollTop = overviewScroll; tui.requestRender(); }
					else { active = false; close(null); }
				};
				if (loadReviews) void loadReviews(ctx).then(data => { if (active) { reviews = data; tui.requestRender(); } }, () => { if (active) { reviews = { reviews: [], unavailable: true }; tui.requestRender(); } });
				return {
					render(width: number) {
						sheetWidth = width;
						// Hang from the top and leave the bottom rows to the work row, the
						// editor and the status bar, so the input stays visible.
						// The sections live on the shell's sidebar terminal, the one its footer drew on,
						// and a section the rail hides (the Todos switch) stays hidden here too.
						const host = hostTui?.() ?? tui;
						const rows = Math.max(4, (host.terminal?.rows ?? 24) - SHEET_RESERVED_ROWS);
						const parts = new Map(readParts(host, theme));
						agentSource = parts.get("agents");
						agents = agentSource?.panelAgents?.() ?? [];
						if (!agents.some(agent => agent.id === selectedAgent)) selectedAgent = agents[0]?.id;
						focus ??= agents.length ? "agents" : "review";
						if (!agents.length) focus = "review";
						if (agents.length && !detail) parts.set("agents", { render: w => [
							renderPanelHeader(theme, w, { title: focus === "agents" ? "Agents" : "Agents · Tab to focus", open: true }),
							...agents.map(agent => renderPanelRow(w, theme.fg(focus === "agents" && agent.id === selectedAgent ? "accent" : "text", sanitizeTerminalText(`${focus === "agents" && agent.id === selectedAgent ? "›" : " "} ${[agent.agent, agent.model, agent.status, agent.lastStep].filter(Boolean).join(" · ")}`)))),
							renderPanelRow(w, theme.fg("muted", "Tab section · ↑↓ select · Enter /qs:agents · Esc back")),
						] });
						if (loadReviews) {
							if (detail && reviews.reviews[selected]) {
								parts.clear();
								parts.set("review-detail", { render: w => renderReviewDetail(reviews.reviews[selected]!, theme, w) });
							} else {
								const footer = parts.get("footer");
								parts.set("footer", { render: w => {
									const lines = footer?.render(w) ?? [];
									const start = lines.findIndex(line => /^[▾▸] REVIEW\b/.test(stripAnsi(line).trim()));
									const next = lines.findIndex((line, i) => i > start && /^[▾▸] /.test(stripAnsi(line).trim()));
									const insert = start >= 0 ? start : lines.findIndex(line => /^[▾▸] INTEGRATIONS\b/.test(stripAnsi(line).trim()));
									const at = insert < 0 ? lines.length : insert;
									// Preserve the rail's live event-fed phase/scope while the
									// read-only inventory loads (and after it has loaded).
									const live = start < 0 ? [] : lines.slice(start + 1, next < 0 ? lines.length : next)
										.filter(line => stripAnsi(line).trim() && !stripAnsi(line).includes("No review reported."));
									const reviewRows = renderPanelReviews(reviews, theme, w, focus === "review" ? selected : -1, agents.length > 0);
									return [...lines.slice(0, at), ...reviewRows.slice(0, 2), ...live, ...reviewRows.slice(2), "", ...lines.slice(start < 0 ? at : next < 0 ? lines.length : next)];
								} });
							}
						}
						let sheet = renderPanelSheet(parts, theme, width, { rows, scrollTop, backHovered });
						if (revealSelection && !detail) {
							const footerRows = focus === "review" ? parts.get("footer")?.render(width - 2) ?? [] : [];
							const target = focus === "agents"
								? sheet.rows.find(row => row.part === "agents" && row.row === agents.findIndex(agent => agent.id === selectedAgent) + 1)
								: sheet.rows.find(row => row.part === "footer" && stripAnsi(footerRows[row.row] ?? "").trim().startsWith("› "));
							if (target) {
								if (target.y < scrollTop) scrollTop = target.y;
								else if (target.y >= scrollTop + rows - 2) scrollTop = target.y - rows + 3;
								scrollTop = Math.min(sheet.maxScroll, Math.max(0, scrollTop));
								sheet = renderPanelSheet(parts, theme, width, { rows, scrollTop, backHovered });
							}
							revealSelection = false;
						}
						maxScroll = sheet.maxScroll;
						scrollTop = Math.min(scrollTop, maxScroll);
						hits = detail ? [] : sheet.rows.filter(row => row.part === "agents" && row.row > 0 && row.row <= agents.length)
							.map(row => ({ y: row.y + 1 - scrollTop, id: agents[row.row - 1]!.id }))
							.filter(hit => hit.y > 0 && hit.y < rows && (scrollTop === maxScroll || hit.y < rows - 1));
						return sheet.lines;
					},
					handleInput(data: string) {
						if (openingAgent) return;
						if (matchesKey(data, Key.escape) || data === "q") { back(); return; }
						if (!detail) {
							if (data === "\t") {
								if (agents.length) focus = focus === "agents" ? "review" : "agents";
								else if (reviews.reviews.length) selected = (selected + 1) % reviews.reviews.length;
								revealSelection = true; tui.requestRender(); return;
							}
							const delta = matchesKey(data, Key.down) || data === "j" ? 1 : matchesKey(data, Key.up) || data === "k" ? -1 : 0;
							if (delta && (focus === "agents" ? agents.length : reviews.reviews.length)) {
								if (focus === "agents") selectedAgent = agents[Math.max(0, Math.min(agents.length - 1, agents.findIndex(agent => agent.id === selectedAgent) + delta))]!.id;
								else selected = Math.max(0, Math.min(reviews.reviews.length - 1, selected + delta));
								revealSelection = true; tui.requestRender(); return;
							}
							if (matchesKey(data, Key.enter)) {
								if (focus === "agents") openAgent();
								else if (reviews.reviews[selected]) { detail = true; overviewScroll = scrollTop; scrollTop = 0; tui.requestRender(); }
								return;
							}
						}
						if (matchesKey(data, Key.down) || data === "j") scrollTop = Math.min(maxScroll, scrollTop + 1);
						else if (matchesKey(data, Key.up) || data === "k") scrollTop = Math.max(0, scrollTop - 1);
						else return;
						tui.requestRender();
					},
					// `esc back` is a control too: hover paints it, a click closes the sheet; the wheel scrolls.
					handleMouse(event: TuiMouseEvent) {
						const onBack = panelSheetBackHit(sheetWidth || event.width, event.x, event.y);
						if (event.type === "move" && onBack !== backHovered) { backHovered = onBack; return { handled: true, render: true }; }
						if (event.type === "click" && event.button === "left" && onBack) { back(); return { handled: true, render: true }; }
						if (!openingAgent && !detail && event.type === "click" && event.button === "left" && event.width === sheetWidth && event.x >= 1 && event.x < sheetWidth - 1) {
							const hit = hits.find(hit => hit.y === event.y);
							if (hit) { focus = "agents"; selectedAgent = hit.id; openAgent(); return { handled: true, render: true }; }
						}
						if (event.type === "wheel") {
							scrollTop = Math.max(0, Math.min(maxScroll, scrollTop + Math.sign(event.wheelDelta ?? 0)));
							return { handled: true, render: true };
						}
						return undefined;
					},
					invalidate() {},
				};
			},
			{ overlay: true, overlayOptions: { width: "100%", anchor: "top-center" } },
		);
		// ui.custom has torn down the sheet before the Agents owner mounts its overlay.
		openSheet = undefined;
		if (next) {
			try { await next(); }
			catch { ctx.ui.notify("Agent view is not available.", "warning"); }
		}
		return null;
	};

	return openPanelSheet;
}

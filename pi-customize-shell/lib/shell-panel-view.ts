import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { Key, matchesKey, type TUI, type TuiMouseEvent } from "@earendil-works/pi-tui";
import { panelSheetBackHit, renderPanelSheet, type PanelTheme } from "./shell-panel.ts";
import { withOverlayRepaint } from "./overlay-repaint.ts";
import { renderPanelReviews, renderReviewDetail, type PanelReviews } from "./panel-review.ts";
import { stripAnsi } from "./terminal-theme.ts";

type PanelParts = ReadonlyMap<string, { render(width: number): string[] }>;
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
	const showPanelSheet = (ctx: ExtensionContext) =>
		ctx.ui.custom<null>(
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
									const reviewRows = renderPanelReviews(reviews, theme, w, selected);
									return [...lines.slice(0, at), ...reviewRows.slice(0, 2), ...live, ...reviewRows.slice(2), "", ...lines.slice(start < 0 ? at : next < 0 ? lines.length : next)];
								} });
							}
						}
						const sheet = renderPanelSheet(parts, theme, width, { rows, scrollTop, backHovered });
						maxScroll = sheet.maxScroll;
						scrollTop = Math.min(scrollTop, maxScroll);
						return sheet.lines;
					},
					handleInput(data: string) {
						if (matchesKey(data, Key.escape) || data === "q") { back(); return; }
						if (loadReviews && !detail && reviews.reviews.length) {
							if (data === "\t") { selected = (selected + 1) % reviews.reviews.length; tui.requestRender(); return; }
							if (matchesKey(data, Key.enter)) { detail = true; overviewScroll = scrollTop; scrollTop = 0; tui.requestRender(); return; }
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

	return openPanelSheet;
}

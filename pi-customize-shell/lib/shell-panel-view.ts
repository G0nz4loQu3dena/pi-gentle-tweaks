import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { Key, matchesKey, type TUI, type TuiMouseEvent } from "@earendil-works/pi-tui";
import { panelSheetBackHit, renderPanelSheet, type PanelTheme } from "./shell-panel.ts";
import { withOverlayRepaint } from "./overlay-repaint.ts";

type PanelParts = ReadonlyMap<string, { render(width: number): string[] }>;
/** Work row, editor rule, input, closing row, status bar and a spare. */
const SHEET_RESERVED_ROWS = 6;

/** Shared on-demand sheet; does not install a footer, editor, or sidebar layout. */
export function createPanelSheet(
	readParts: (tui: TUI, theme: PanelTheme) => PanelParts,
	hostTui?: () => TUI | undefined,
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
				return {
					render(width: number) {
						sheetWidth = width;
						// Hang from the top and leave the bottom rows to the work row, the
						// editor and the status bar, so the input stays visible.
						// The sections live on the shell's sidebar terminal, the one its footer drew on,
						// and a section the rail hides (the Todos switch) stays hidden here too.
						const host = hostTui?.() ?? tui;
						const rows = Math.max(4, (host.terminal?.rows ?? 24) - SHEET_RESERVED_ROWS);
						const parts = readParts(host, theme);
						const sheet = renderPanelSheet(parts, theme, width, { rows, scrollTop, backHovered });
						maxScroll = sheet.maxScroll;
						scrollTop = Math.min(scrollTop, maxScroll);
						return sheet.lines;
					},
					handleInput(data: string) {
						if (matchesKey(data, Key.escape) || data === "q") { close(null); return; }
						if (matchesKey(data, Key.down) || data === "j") scrollTop = Math.min(maxScroll, scrollTop + 1);
						else if (matchesKey(data, Key.up) || data === "k") scrollTop = Math.max(0, scrollTop - 1);
						else return;
						tui.requestRender();
					},
					// `esc back` is a control too: hover paints it, a click closes the sheet; the wheel scrolls.
					handleMouse(event: TuiMouseEvent) {
						const onBack = panelSheetBackHit(sheetWidth || event.width, event.x, event.y);
						if (event.type === "move" && onBack !== backHovered) { backHovered = onBack; return { handled: true, render: true }; }
						if (event.type === "click" && event.button === "left" && onBack) { close(null); return { handled: true, render: true }; }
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

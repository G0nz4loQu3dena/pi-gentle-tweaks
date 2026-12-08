import { truncateToWidth } from "@earendil-works/pi-tui";

/** Shared geometry: preserve a usable content area even with an oversized setting. */
export function footerGeometry(width: number, configured: number) {
 const margin = Math.min(configured, width < 40 ? 0 : width < 60 ? 1 : configured,
  Math.max(0, Math.floor((width - 20) / 2)));
 return { margin, innerWidth: Math.max(0, width - 2 * margin) };
}

export function insetFooterLine(text: string, width: number, configured: number): string {
 const { margin, innerWidth } = footerGeometry(width, configured);
 return " ".repeat(margin) + truncateToWidth(text, innerWidth) + " ".repeat(margin);
}

/**
 * A blank row before each footer group, only when the complete body and
 * footer still fit. Call before windowing content: spacing must yield first.
 * The frame's borders are excluded from all row counts.
 */
export function panelFooterGap(available: number, bodyRows: number, footerRows: number, groups = 1): number {
	return available >= bodyRows + footerRows + groups ? 1 : 0;
}

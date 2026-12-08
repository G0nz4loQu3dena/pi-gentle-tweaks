import type { ExtensionContext, Theme } from "@earendil-works/pi-coding-agent";
import { stripTerminalSequences, truncateToWidth, visibleWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { defaultConfig, type FooterConfig } from "../gentle-tweaks/config.ts";
import { footerGeometry, insetFooterLine } from "../gentle-tweaks/footer-layout.ts";
import { clean, compact, quotaSegments, severity, type Segment, type Snapshot, type Totals } from "./data.ts";

/** Wrap whole groups first; only an individual oversized group is truncated. */
export function wrapGroups(groups: readonly string[], width: number, separator = "   │   "): string[] {
  if (width < 1) return [];
  const lines: string[] = [];
  let line = "";
  for (const group of groups) {
    const next = line ? line + separator + group : group;
    if (line && visibleWidth(next) > width) {
      lines.push(truncateToWidth(line, width));
      line = truncateToWidth(group, width);
    } else line = truncateToWidth(next, width);
  }
  if (line) lines.push(line);
  return lines;
}

/** One shared column geometry for every section, recalculated on terminal resize. */
export function alignedRows(rows: readonly { label: string; cells: readonly string[] }[], width: number,
  dim: (text: string) => string = text => text): string[] {
  if (width < 1) return [];
  const lines: string[] = [];
  // On very small terminals, stack values without sacrificing space to gutters.
  if (width < 24) {
    for (const row of rows) {
      lines.push(...wrapTextWithAnsi(dim(row.label), width));
      for (const cell of row.cells) lines.push(...wrapTextWithAnsi(cell, width));
    }
    return lines.map(line => truncateToWidth(line, width));
  }
  const labelWidth = 7;
  const separatorWidth = 3;
  const available = width - labelWidth - separatorWidth;
  const columns = Math.min(4, Math.max(1, Math.floor((available + separatorWidth) / 35)));
  const cellWidth = Math.floor((available - separatorWidth * (columns - 1)) / columns);
  const widths = Array.from({ length: columns }, (_, i) => {
    const capacity = cellWidth + (i < (available - separatorWidth * (columns - 1)) % columns ? 1 : 0);
    const natural = Math.max(1, ...rows.flatMap(row => row.cells.filter((_, index) => index % columns === i).map(visibleWidth)));
    return Math.min(capacity, natural);
  });
  const separator = dim(" │ ");
  const pad = (text: string, size: number) => text + " ".repeat(Math.max(0, size - visibleWidth(text)));
  for (const row of rows) {
    let firstLine = true;
    for (let offset = 0; offset < row.cells.length; offset += columns) {
      const cells = widths.map((size, i) => wrapTextWithAnsi(row.cells[offset + i] ?? "", size));
      const height = Math.max(1, ...cells.map(cell => cell.length));
      for (let line = 0; line < height; line++) {
        const label = firstLine ? row.label : "";
        firstLine = false;
        lines.push(dim(pad(label, labelWidth)) + separator + cells.map((cell, i) => pad(cell[line] ?? "", widths[i])).join(separator));
      }
    }
  }
  return lines.map(line => truncateToWidth(line, width));
}

/** Keep the root and as many trailing folders as fit: `~/…/parent/current`. */
export function shortenPath(path: string, max: number): string {
  if (visibleWidth(path) <= max) return path;
  const parts = path.split("/");
  const head = parts[0] === "" ? "/" : parts[0] + "/";
  let tail = parts[parts.length - 1];
  for (let i = parts.length - 2; i > 0; i--) {
    const next = parts[i] + "/" + tail;
    if (visibleWidth(head + "…/" + next) > max) break;
    tail = next;
  }
  const result = head + "…/" + tail;
  return visibleWidth(result) <= max ? result : "…" + tail.slice(-(max - 1));
}

export function footerLines(ctx: ExtensionContext, theme: Theme, width: number, totals: Totals, snapshot: Snapshot,
  branch?: string, statuses: readonly string[] = [], _extraInUse = false, now = Date.now(), autoCompact = true,
  options: FooterConfig = defaultConfig().footer, rightStatuses: readonly string[] = []): string[] {
  const outerWidth = width;
  width = footerGeometry(width, options.margin).innerWidth;
  const fg = (tone: Segment["tone"], s: string) => theme.fg(tone, s);
  // Generic display-only shortening: the user's home directory (from $HOME) is shown as "~".
  const home = process.env.HOME;
  let cwd = ctx.cwd;
  if (home && (cwd === home || cwd.startsWith(home + "/"))) cwd = "~" + cwd.slice(home.length);
  const model = fg("accent", theme.bold(clean(ctx.model?.id ?? "no model"))) + fg("muted", `  ${clean(ctx.model?.provider ?? "—")}`) +
    fg("warning", ctx.model?.reasoning ? `  ◇ ${ctx.thinkingLevel ?? "off"}` : "");
  const extras = (branch ? fg("accent", `  ⎇ ${clean(branch)}`) : "") +
    (ctx.sessionManager.getSessionName() ? fg("muted", `  · ${clean(ctx.sessionManager.getSessionName()!)}`) : "");
  // Long paths are shortened in the middle so the model stays on the same row.
  const room = Math.min(60, width - visibleWidth(model) - visibleWidth(extras) - 4);
  const path = fg("dim", shortenPath(clean(cwd), Math.max(12, room))) + extras;
  const identity = visibleWidth(path) + visibleWidth(model) + 4 <= width
    ? [path + " ".repeat(width - visibleWidth(path) - visibleWidth(model)) + model]
    : [" ".repeat(Math.max(0, width - visibleWidth(model))) + truncateToWidth(model, width), truncateToWidth(path, width)];
  const usage = ctx.getContextUsage();
  const percent = usage?.percent;
  const context = `${percent == null ? "?" : percent.toFixed(1) + "%"} / ${compact(usage?.contextWindow ?? ctx.model?.contextWindow ?? 0)}`;
  const stats = [
    fg("accent", `↑ ${compact(totals.input)}`) + "  " + fg("success", `↓ ${compact(totals.output)}`),
    fg(percent == null ? "muted" : severity(percent), `Ctx ${context}${autoCompact ? " auto" : ""}`),
  ];
  const parts = quotaSegments(snapshot, ctx.model?.id ?? "", now);
  const account = parts.filter(p => p.kind !== "meta").map(p => fg(p.tone, p.text));
  // One metrics row, without section labels or secondary account metadata.
  const metrics = [stats[0], ...account, stats[1]].join(fg("dim", " │ "));
  const label = rightStatuses.map(value => clean(stripTerminalSequences(value))).filter(Boolean).join(" · ");
  const indicator = label ? fg("muted", label) : "";
  // Indicators never displace usage: drop them first, then truncate metrics if necessary.
  const metricsLine = indicator && visibleWidth(metrics) + 2 + visibleWidth(indicator) <= width
    ? metrics + " ".repeat(width - visibleWidth(metrics) - visibleWidth(indicator)) + indicator
    : truncateToWidth(metrics, width);
  const lines = width > 0 ? [metricsLine] : [];
  if (statuses.length) lines.push(...wrapGroups(statuses, width, fg("dim", "   ·   ")));
  return [...lines, ...identity].map(line => insetFooterLine(line, outerWidth, options.margin));
}

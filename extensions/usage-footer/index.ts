import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { sessionTotals, type Snapshot } from "./data.ts";
import { readUsage } from "./query.ts";
import { footerLines } from "./view.ts";
import { loadConfig, resolveAgentDir, type FooterConfig } from "../gentle-tweaks/config.ts";

const REFRESH_MS = 60_000;
const DEADLINE_MS = 15_000;
type Query = (ctx: ExtensionContext, signal: AbortSignal) => Promise<Snapshot>;

// Injection keeps lifecycle/renderer tests offline. No prompts, tools, payloads or auth policies are changed.
export function setupFooter(pi: ExtensionAPI, query: Query = readUsage,
  options: FooterConfig = loadConfig(resolveAgentDir()).config.footer) {
  let ctx: ExtensionContext | undefined;
  let enabled = true;
  let timer: ReturnType<typeof setInterval> | undefined;
  let controller: AbortController | undefined;
  let generation = 0;
  let lastAttempt = 0;
  let snapshot: Snapshot = { state: "Fetching quota…", checkedAt: 0 };
  let totals = sessionTotals([]);
  let extraInUse = false;
  let repaint = () => {};

  const cancel = () => { generation++; controller?.abort(); controller = undefined; };
  const stop = () => { cancel(); if (timer) clearInterval(timer); timer = undefined; };
  const refresh = (force = false) => {
    if (!enabled || ctx?.mode !== "tui" || controller || (!force && Date.now() - lastAttempt < REFRESH_MS)) return;
    const owner = ctx;
    const model = owner.model;
    const sessionId = owner.sessionManager.getSessionId();
    const version = ++generation;
    const request = new AbortController();
    controller = request;
    lastAttempt = Date.now();
    // Do not retain old account snapshots while current identity is being resolved.
    snapshot = { state: "Fetching quota…", checkedAt: lastAttempt };
    repaint();
    const deadline = setTimeout(() => request.abort(), DEADLINE_MS);
    const current = () => enabled && ctx !== undefined && generation === version && ctx.model === model &&
      ctx.sessionManager.getSessionId() === sessionId;
    // Race cancellation even when an external adapter fails to honour AbortSignal.
    let abortListener: () => void;
    const cancelled = new Promise<never>((_, reject) => {
      abortListener = () => reject(new Error("Usage query cancelled"));
      request.signal.addEventListener("abort", abortListener, { once: true });
    });
    void Promise.race([Promise.resolve().then(() => query(owner, request.signal)), cancelled]).then(result => {
      if (current() && !request.signal.aborted) snapshot = result;
    }, () => {
      if (current()) snapshot = { state: "Quota unavailable · query failed; retrying in 1m", checkedAt: Date.now() };
    }).finally(() => {
      clearTimeout(deadline);
      request.signal.removeEventListener("abort", abortListener);
      if (controller === request) controller = undefined;
      if (current()) repaint();
    });
  };
  const update = (next: ExtensionContext) => { ctx = next; totals = sessionTotals(next.sessionManager.getEntries()); repaint(); };
  const install = (next: ExtensionContext) => {
    if (next.mode !== "tui") return;
    stop();
    update(next);
    next.ui.setFooter((tui, theme, footerData) => {
      repaint = () => tui.requestRender();
      const unsub = footerData.onBranchChange(repaint);
      return {
        invalidate() {},
        dispose() { unsub(); stop(); repaint = () => {}; },
        render(width) {
          if (!ctx) return [];
          const statuses = [...footerData.getExtensionStatuses()];
          return footerLines(ctx, theme, width, totals, snapshot, footerData.getGitBranch() ?? undefined,
            statuses.filter(([key]) => !options.rightStatuses.includes(key)).map(([, text]) => text),
            extraInUse, Date.now(), pi.getSettings().compaction?.enabled !== false, options,
            options.rightStatuses.flatMap(key => { const text = footerData.getExtensionStatuses().get(key); return text ? [text] : []; }));
        },
      };
    });
    lastAttempt = 0;
    refresh(true);
    timer = setInterval(() => { repaint(); refresh(); }, 15_000);
    timer.unref();
  };

  pi.on("session_start", (_event, next) => { if (enabled) install(next); });
  pi.on("session_shutdown", () => { stop(); ctx = undefined; });
  pi.on("model_select", (_event, next) => {
    if (!enabled || next.mode !== "tui") return;
    cancel(); extraInUse = false; update(next); refresh(true);
  });
  pi.on("thinking_level_select", (_event, next) => { if (enabled && next.mode === "tui") { ctx = next; repaint(); } });
  const updateStats = (_event: unknown, next: ExtensionContext) => { if (enabled && next.mode === "tui") update(next); };
  pi.on("message_end", updateStats);
  pi.on("session_compact", updateStats);
  pi.on("session_tree", updateStats);
  pi.on("turn_start", (_event, next) => { if (enabled && next.mode === "tui") { ctx = next; refresh(); } });
  pi.on("agent_settled", (_event, next) => { if (enabled && next.mode === "tui") { update(next); refresh(); } });
  pi.on("after_provider_response", (event, next) => {
    if (!enabled || next.mode !== "tui" || next.model?.provider !== "anthropic") return;
    const value = Object.entries(event.headers).find(([key]) => key.toLowerCase() === "anthropic-ratelimit-unified-overage-in-use")?.[1];
    if (value === "true" || value === "false") { extraInUse = value === "true"; repaint(); }
  });
  pi.registerCommand("usage-footer", {
    description: "Quotas: refresh to update; off/on to restore the native footer or enable this one",
    handler: async (args, next) => {
      if (next.mode !== "tui") { next.ui.notify("The usage footer requires interactive (TUI) mode.", "info"); return; }
      if (args.trim() === "off") {
        enabled = false; stop(); next.ui.setFooter(undefined);
      } else if (args.trim() === "on") {
        enabled = true; install(next);
      } else if (args.trim() === "refresh" || !args.trim()) {
        if (!enabled) { next.ui.notify("Enable it with /usage-footer on", "info"); return; }
        cancel(); update(next); refresh(true);
      } else next.ui.notify("/usage-footer [refresh|off|on]", "info");
    },
  });
}

export default function (pi: ExtensionAPI) { setupFooter(pi); }

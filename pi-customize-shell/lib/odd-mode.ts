import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buildSessionContext, estimateTokens, getAgentDir, type ExtensionAPI, type ExtensionContext } from "@earendil-works/pi-coding-agent";
import { gentlePiConfigHome } from "./agent-home.ts";
import { writeJsonAtomic } from "../extensions/history/atomic-write.ts";
import { effectiveKey, loadKeymaps } from "./keymaps.ts";
import { readShortcuts } from "./qs-settings/store.ts";

export type OddMode = "on" | "lite";

/** Pi and agent-provider versions use different names for the named-agent marker. */
export function isNamedAgentStartEvent(event: unknown): boolean {
 const read = (path: string[]) => {
  let current: unknown = event;
  for (const key of path) {
   if (current === null || typeof current !== "object") return undefined;
   current = (current as Record<string, unknown>)[key];
  }
  return typeof current === "string" && current.trim().length > 0;
 };
 return [["agentName"], ["agent"], ["name"], ["agent", "name"], ["subagent", "name"]].some(read);
}
export const ODD_MODE_FILE = "odd-mode.json";
export const ODD_STATUS_KEY = "qs:odd";
const runs = new WeakMap<object, OddMode>();
const boundaries = new WeakMap<object, OddMode>();

/** Missing/invalid configuration preserves the historical prompt. Children never inherit lite. */
export function readOddMode(env: NodeJS.ProcessEnv = process.env): OddMode {
 if (env.GENTLE_PI_AGENTS_CHILD === "1") return "on";
 try {
  const data = JSON.parse(readFileSync(join(gentlePiConfigHome(env), ODD_MODE_FILE), "utf8"));
  return data?.schema === 1 && data.mode === "lite" ? "lite" : "on";
 } catch { return "on"; }
}

export function oddModeLabel(mode: OddMode): string { return mode === "lite" ? "ODD lite" : "ODD"; }

/** Pin at the user-message boundary, so a busy shortcut never changes an in-flight run. */
export function beginOddModeRun(manager: object | undefined, env: NodeJS.ProcessEnv = process.env, boundary?: object): OddMode {
 const mode = (boundary ? boundaries.get(boundary) : undefined) ?? readOddMode(env);
 if (boundary) boundaries.set(boundary, mode);
 // Minimal/headless hosts may not expose a session manager.
 if (manager) runs.set(manager, mode);
 return mode;
}

export function oddModeForRun(manager: object | undefined, env: NodeJS.ProcessEnv = process.env): OddMode {
 return env.GENTLE_PI_AGENTS_CHILD === "1" ? "on" : (manager ? runs.get(manager) : undefined) ?? readOddMode(env);
}

/** Registered by gentle-ai, not a separate auto-loaded extension. */
export function registerOddMode(pi: ExtensionAPI, env: NodeJS.ProcessEnv = process.env): void {
 if (env.GENTLE_PI_AGENTS_CHILD === "1") return;
 const publish = (ctx: { ui: { setStatus?: (key: string, text: string) => void } }, mode: OddMode) => ctx.ui.setStatus?.(ODD_STATUS_KEY, oddModeLabel(mode));
 const change = async (arg: string, ctx: ExtensionContext) => {
  const current = readOddMode(env);
  if (arg === "status") { publish(ctx, current); ctx.ui.notify(oddModeLabel(current), "info"); return; }
  if (arg !== "" && arg !== "on" && arg !== "lite") { ctx.ui.notify("Usage: /qs:odd [lite|on|status]. ODD unchanged.", "warning"); return; }
  const next: OddMode = arg === "on" || arg === "lite" ? arg : current === "on" ? "lite" : "on";
  if (next !== current && ctx.hasUI && typeof ctx.ui.confirm === "function") {
   // Session-entry timestamps record persistence of the response, unlike the
   // assistant message timestamp, which records when its request started.
   let cachedTokens: number | undefined, conversationTokens = 0;
   try {
    const tokens = ctx.getContextUsage?.()?.tokens;
    const manager = ctx.sessionManager;
    // Only the conversation is avoidable cost: the fixed prompt and tools of either mode are
    // re-sent by any new session too. Count what the next request carries (after compaction),
    // independent of which mode wrote the earlier replies.
    const messages = manager?.getEntries && manager.getLeafId ? buildSessionContext(manager.getEntries(), manager.getLeafId()).messages : [];
    const conversation = messages.reduce((sum, message) => sum + estimateTokens(message), 0);
    if (typeof tokens === "number" && Number.isFinite(tokens) && conversation >= 20_000) {
     const last = manager?.getBranch?.().findLast(entry => entry.type === "message" && entry.message.role === "assistant");
     const at = last?.timestamp ? Date.parse(last.timestamp) : NaN;
     const age = Date.now() - at;
     const ttl = env.PI_CACHE_RETENTION === "long" ? 3_600_000 : 300_000;
     if (age >= 0 && age < ttl) { cachedTokens = Math.max(tokens, conversation); conversationTokens = conversation; }
    }
   } catch { /* Minimal hosts may not expose context or branch data. */ }
   if (cachedTokens !== undefined) {
    let confirmed: boolean;
    try {
     confirmed = await ctx.ui.confirm(
      `Switch to ${oddModeLabel(next)}?`,
      `This session holds ~${Math.round(cachedTokens / 1000)}k tokens of cached context, ~${Math.round(conversationTokens / 1000)}k of them conversation. Switching ODD mode changes the system prompt and tools, so your next message re-sends all of it uncached (once). Continue?`,
     );
    } catch {
     // A dialog that cannot be shown (UI disposed, replaced) is never a yes.
     ctx.ui.notify(`ODD unchanged (${oddModeLabel(current)}): the confirmation could not be shown.`, "warning");
     return;
    }
    if (!confirmed) { ctx.ui.notify(`ODD unchanged (${oddModeLabel(current)}).`, "info"); return; }
   }
  }
  if (!writeJsonAtomic(join(gentlePiConfigHome(env), ODD_MODE_FILE), { schema: 1, mode: next })) {
   ctx.ui.notify("Could not save ODD mode. ODD unchanged.", "error"); return;
  }
  publish(ctx, next);
  ctx.ui.notify(`${oddModeLabel(next)} — applies from the next message`, "info");
 };
 pi.registerCommand("qs:odd", {
  description: "Toggle ODD on/lite, or set lite|on|status. Persists; applies from the next message, including while busy. Confirms warm prompt-cache cost for large contexts. Alt+O cycles by default.",
  handler: async (args, ctx) => { await change(args.trim().toLowerCase(), ctx); },
 });
 // /qs:settings owns a saved command shortcut; never also register the default.
 const agentDir = env === process.env ? getAgentDir() : env.PI_CODING_AGENT_DIR || getAgentDir();
 const key = readShortcuts(agentDir)["qs:odd"] ? undefined : effectiveKey("odd", env, loadKeymaps(env).bindings);
 if (key) pi.registerShortcut?.(key as Parameters<ExtensionAPI["registerShortcut"]>[0], {
  description: "Toggle /qs:odd on/lite (next message)", handler: async ctx => { await change("", ctx); },
 });
 // The owning gentle-ai startup hook publishes status without adding an await
 // before its epoch guard; shutdown must not revive a stale startup owner.
}

import { getAgentDir, type ExtensionAPI, type ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { KeyId } from "@earendil-works/pi-tui";
import { effectiveKey, loadKeymaps } from "../lib/keymaps.ts";
import { readShortcuts } from "../lib/qs-settings/store.ts";
import { createGitController } from "../lib/qs-git/view.ts";

export default function git(pi: ExtensionAPI, env: NodeJS.ProcessEnv = process.env): void {
 if (env.GENTLE_PI_AGENTS_CHILD === "1") return;
 const agentDir = env === process.env ? getAgentDir() : env.PI_CODING_AGENT_DIR || getAgentDir();
 const saved = readShortcuts(agentDir)["qs:git"];
 const key = saved ? undefined : effectiveKey("git", env, loadKeymaps(env).bindings);
 // One controller: the command and the key share the closed → sidebar → focused → closed cycle.
 const controller = createGitController(agentDir, (saved ?? key ?? "ctrl+\\") as string);
 const toggle = (ctx: ExtensionContext) => {
  if (!ctx.hasUI || ctx.mode !== "tui") { ctx.ui.notify("/qs:git requires interactive TUI mode.", "warning"); return; }
  // Deliberately not awaited: the sidebar must not hold the editor or the running session.
  controller.press(ctx)?.catch(() => ctx.ui.notify("/qs:git could not open.", "error"));
 };
 pi.registerCommand("qs:git", {
  description: "Git history and GitHub contributions: sidebar from 110 columns (press again to focus, again to close; Esc closes), full screen below. ↑↓ commit, PgUp/PgDn page, / filter, b branch, Enter details, r refresh, Esc closes (back from details).",
  handler: async (_args, ctx) => { toggle(ctx); },
 });
 // /qs:settings registers saved command keys; do not double-register them.
 if (key) pi.registerShortcut(key as KeyId, {
  description: "Open Git history sidebar (again: focus, again: close)",
  handler: async ctx => { toggle(ctx); },
 });
}

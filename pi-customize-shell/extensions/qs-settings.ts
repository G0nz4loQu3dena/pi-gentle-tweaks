import { getAgentDir, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { KeyId } from "@earendil-works/pi-tui";
import { effectiveKey, loadKeymaps } from "../lib/keymaps.ts";
import { readShortcuts } from "../lib/qs-settings/store.ts";
import { openSettings } from "../lib/qs-settings/view.ts";

export default function settings(pi: ExtensionAPI, env: NodeJS.ProcessEnv = process.env): void {
	if (env.GENTLE_PI_AGENTS_CHILD === "1") return;
	const agentDir = env === process.env ? getAgentDir() : env.PI_CODING_AGENT_DIR || getAgentDir();
	pi.registerCommand("qs:settings", {
		description: "Open full-screen settings: Tab/Shift+Tab switches only Shortcuts and custom forms; n creates a new tab outside editors. Shortcuts: ↑↓ command, ←→ column, / search, Enter record, s save, d remove. Forms: ↑↓ field, Enter edit, space toggle, s save, r reset, ←→ tabs. Custom tabs: e change on top, u undo, h history, x discard draft, Del confirm delete. n new tab: description → name (r suggests 3) → confirm inherited session model → background Draft; r retries failures. Wizard: Shift+Enter newline, Esc back/cancel. Esc closes; unsaved field edits are discarded, stored Drafts remain until x. Run /reload when indicated.",
		handler: async (_args, ctx) => {
			if (!ctx.hasUI || ctx.mode !== "tui") {
				ctx.ui.notify("/qs:settings requires interactive TUI mode.", "warning");
				return;
			}
			await openSettings(pi, ctx, env, agentDir);
		},
	});
	// The host snapshots extension shortcuts at startup and /reload. Do not
	// pretend that registering a key from a running dialog applies it live.
	const registerCommandKey = (command: string, key: string) => {
		pi.registerShortcut(key as KeyId, {
			description: `Run /${command}`,
			handler: async ctx => {
				if (!pi.getCommands().some(item => item.name === command && item.source === "extension")) {
					ctx.ui.notify(`/${command} is not available in this session.`, "warning");
					return;
				}
				// SDK prompt dispatch resolves extension commands before the streaming
				// gate and calls their handler with a fresh command context. No editor
				// text, user message or model turn is created for a registered command.
				pi.sendUserMessage(`/${command}`, { expandPromptTemplates: true });
			},
		});
	};
	const saved = readShortcuts(agentDir);
	for (const [command, key] of Object.entries(saved)) registerCommandKey(command, key);
	// Default keys of the commands this extension opens for the whole package (/qs:panel, /qs:settings); a key
	// saved here for the command, or an environment/keymaps override, replaces the default. /qs:git, /qs:odd
	// register their own.
	const keymaps = loadKeymaps(env).bindings;
	for (const [id, command] of [["panel", "qs:panel"], ["settings", "qs:settings"]] as const) {
		const key = saved[command] ? undefined : effectiveKey(id, env, keymaps);
		if (key) registerCommandKey(command, key);
	}
}

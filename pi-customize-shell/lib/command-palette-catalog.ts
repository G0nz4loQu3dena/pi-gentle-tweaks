import type { CommandPaletteGroup, CommandPaletteItem } from "./command-palette.ts";

// The curated command set for the command palette: an OpenCode-style
// grouped menu, not a raw listing of every registered extension command.
// Only command + label live here; the live description and any shortcut
// hint are attached at build time by buildCommandPaletteGroups, from the
// actual registration and the shell's configured shortcuts.

export interface CommandPaletteCatalogItem {
	command: string;
	label: string;
}

export interface CommandPaletteCatalogGroup {
	title: string;
	items: readonly CommandPaletteCatalogItem[];
}

export const COMMAND_PALETTE_CATALOG: readonly CommandPaletteCatalogGroup[] = [
	{
		title: "Configuration",
		items: [
			{ command: "qs:settings", label: "Settings · shortcuts" },
			{ command: "qs:profiles", label: "Models and profiles" },
			{ command: "qs:persona", label: "Switch persona" },
			{ command: "qs:review-mode", label: "Review mode (receipt-driven development)" },
			{ command: "qs:background-subagents", label: "Background subagents" },
			{ command: "qs:double-esc-cancel", label: "Require double Esc to cancel" },
			{ command: "qs:customize", label: "Customization · appearance + audio notifications" },
			{ command: "qs:animations", label: "Animation mode" },
			{ command: "qs:vim", label: "Vim opt-in · Pi slash commands" },
			{ command: "qs:telemetry", label: "Telemetry" },
			{ command: "qs:dev-binary", label: "Gentle AI dev binary" },
		],
	},
	{
		title: "Session",
		items: [
			{ command: "qs:guide", label: "Guided tour of the shell" },
			{ command: "qs:yolo", label: "🚀 YOLO 🔥 session permission" },
			{ command: "qs:changes", label: "Browse changes" },
			{ command: "qs:git", label: "Git history and contributions" },
			{ command: "qs:agents", label: "Subagents" },
			{ command: "qs:jobs", label: "Background jobs" },
			{ command: "qs:usage", label: "Subscription usage" },
			{ command: "qs:review-session-permission", label: "Review session permission" },
			{ command: "qs:voice", label: "Voice dictation · local Parakeet" },
			{ command: "qs:design", label: "Design · HTML artboards" },
		],
	},
	{
		title: "Diagnostics",
		items: [
			{ command: "qs:status", label: "Gentle AI status" },
			{ command: "qs:doctor", label: "Doctor" },
		],
	},
	{
		title: "Skills",
		items: [{ command: "skill-registry:refresh", label: "Refresh skill registry" }],
	},
];

/**
 * Build the palette's groups for one session: keep only catalog entries
 * whose command is actually registered (so a missing extension never shows
 * a dead row), attach that registration's live description and an optional
 * shortcut hint, and drop any group left with no items. Catalog order is
 * preserved throughout.
 */
export function buildCommandPaletteGroups(registered: readonly { name: string; description?: string }[], shortcuts: Readonly<Record<string, string | undefined>>): CommandPaletteGroup[] {
	const byName = new Map(registered.map((command) => [command.name, command]));
	const groups: CommandPaletteGroup[] = [];
	for (const group of COMMAND_PALETTE_CATALOG) {
		const items: CommandPaletteItem[] = [];
		for (const entry of group.items) {
			const found = byName.get(entry.command);
			if (!found) continue;
			items.push({ command: entry.command, label: entry.label, description: found.description, shortcut: shortcuts[entry.command] });
		}
		if (items.length > 0) groups.push({ title: group.title, items });
	}
	return groups;
}

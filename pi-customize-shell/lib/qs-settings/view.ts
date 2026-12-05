import type { ExtensionAPI, ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { Input, SelectList, fuzzyFilter, isKeyRelease, matchesKey, truncateToWidth } from "@earendil-works/pi-tui";
import { keyFromInput, keymapLabel, keymapOwner, loadKeymaps, normalizeKeyId, KEYMAP_RELOAD_NOTICE } from "../keymaps.ts";
import { readShortcuts, saveShortcuts } from "./store.ts";

// Sections are routes rather than hard-coded rows inside the shortcut editor.
// Future settings pages can add a route here without changing command discovery.
const SECTIONS = [{ value: "shortcuts", page: "commands" as const, label: "Shortcuts", description: "Assign keys to /qs:* commands" }];
const EXTRA_PACKAGE_KEYS: Readonly<Record<string, string>> = {
	"ctrl+shift+r": "Prompt history",
	"shift+alt+up": "Todo scroll up",
	"shift+alt+down": "Todo scroll down",
};

export async function openSettings(pi: ExtensionAPI, ctx: ExtensionCommandContext, env: NodeJS.ProcessEnv, agentDir: string): Promise<void> {
	await ctx.ui.custom<void>((tui, theme, keybindings, done) => {
		let page: "sections" | "commands" | "actions" | "capture" = "sections";
		let command = "", notice = "";
		const search = new Input();
		search.focused = true;
		const listTheme = {
			selectedPrefix: (s: string) => theme.fg("accent", s),
			selectedText: (s: string) => theme.fg("accent", s),
			description: (s: string) => theme.fg("muted", s),
			scrollInfo: (s: string) => theme.fg("dim", s),
			noMatch: (s: string) => theme.fg("warning", s),
		};
		const rows = Math.max(1, Math.min(12, tui.terminal.rows - 9));
		const sections = new SelectList(SECTIONS, rows, listTheme);
		const commandItems = pi.getCommands().filter(c => c.name.startsWith("qs:")).map(c => ({ value: c.name, label: `/${c.name}`, description: c.description }));
		let commands = new SelectList(commandItems, rows, listTheme);
		const actions = new SelectList([
			{ value: "capture", label: "Set / change shortcut" },
			{ value: "remove", label: "Remove shortcut" },
		], rows, listTheme);
		function report(message: string, type: "info" | "warning" | "error") {
			notice = message;
			ctx.ui.notify(message, type);
		}
		function save(key?: string) {
			const next = { ...readShortcuts(agentDir) };
			if (key) next[command] = key;
			else delete next[command];
			if (saveShortcuts(agentDir, next)) report(`/${command}: ${key ?? "none"}. ${KEYMAP_RELOAD_NOTICE}`, "info");
			else report("Could not save shortcuts; previous settings are unchanged.", "error");
		}
		function collision(key: string): string | undefined {
			const other = Object.entries(readShortcuts(agentDir)).find(([name, saved]) => name !== command && saved === key);
			if (other) return `/${other[0]}`;
			const packageOwner = keymapOwner(key, env, loadKeymaps(env).bindings);
			if (packageOwner) return keymapLabel(packageOwner);
			if (EXTRA_PACKAGE_KEYS[key]) return EXTRA_PACKAGE_KEYS[key];
			const builtin = Object.entries(keybindings.getResolvedBindings()).find(([, keys]) => {
				const values = Array.isArray(keys) ? keys : [keys];
				return values.some(value => typeof value === "string" && normalizeKeyId(value) === key);
			});
			return builtin ? `Pi (${builtin[0]})` : undefined;
		}
		return {
			get focused() { return search.focused; },
			set focused(value: boolean) { search.focused = value; },
			render(width: number): string[] {
				const header = theme.fg("accent", page === "sections" ? "Settings" : "Settings > Shortcuts");
				const lines = [header];
				if (page === "sections") lines.push(...sections.render(width));
				else if (page === "commands") lines.push("Search /qs:* commands:", ...search.render(width), ...commands.render(width));
				else {
					lines.push(`/${command}: ${readShortcuts(agentDir)[command] ?? "none"}`);
					if (page === "capture") lines.push("Press the key combination now (for example Alt+P). Esc cancels capture.");
					else lines.push(...actions.render(width));
				}
				if (notice) lines.push(notice);
				lines.push(page === "commands" ? "Type to search · Up/Down select · Enter opens · Esc back" : "Up/Down select · Enter opens · Esc back / close");
				return lines.map(line => truncateToWidth(line, width));
			},
			handleInput(data: string): void {
				if (isKeyRelease(data)) return;
				if (page === "capture") {
					page = "actions";
					if (!matchesKey(data, "escape")) {
						const parsed = keyFromInput(data);
						if ("error" in parsed) report(parsed.error, "warning");
						else {
							const owner = collision(parsed.key);
							if (owner) report(`${parsed.key} is used by ${owner}; choose another key.`, "warning");
							else save(parsed.key);
						}
					}
				} else if (keybindings.matches(data, "tui.select.cancel")) {
					if (page === "sections") { done(); return; }
					page = page === "commands" ? "sections" : "commands";
					notice = "";
				} else if (keybindings.matches(data, "tui.select.confirm")) {
					if (page === "sections") {
						const section = SECTIONS.find(item => item.value === sections.getSelectedItem()?.value);
						if (section) page = section.page;
					} else if (page === "commands") {
						const selected = commands.getSelectedItem();
						if (selected) { command = selected.value; page = "actions"; actions.setSelectedIndex(0); notice = ""; }
					} else if (actions.getSelectedItem()?.value === "remove") save();
					else page = "capture";
				} else {
					const list = page === "sections" ? sections : page === "commands" ? commands : actions;
					if (keybindings.matches(data, "tui.select.up")) list.handleInput("\x1b[A");
					else if (keybindings.matches(data, "tui.select.down")) list.handleInput("\x1b[B");
					else if (page === "commands") {
						search.handleInput(data);
						commands = new SelectList(fuzzyFilter(commandItems, search.getValue(), item => `${item.label} ${item.description ?? ""}`), rows, listTheme);
					}
				}
				tui.requestRender();
			},
			invalidate() { search.invalidate(); sections.invalidate(); commands.invalidate(); actions.invalidate(); },
		};
	}, { blocked: { kind: "question", message: "Configure shortcuts" } });
}

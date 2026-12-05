import type { ExtensionAPI, ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { Input, fuzzyFilter, isKeyRelease, matchesKey, truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import { keyFromInput, keymapLabel, keymapOwner, loadKeymaps, normalizeKeyId, KEYMAP_RELOAD_NOTICE } from "../keymaps.ts";
import { createNativeFullscreenInteraction } from "../native-fullscreen-interaction.ts";
import { panelFooterGap } from "../panel-footer.ts";
import { sanitizeTerminalText } from "../terminal-theme.ts";
import { readShortcuts, saveShortcuts } from "./store.ts";

// New settings pages extend this tab registry, not an intermediate menu.
const TABS = [{ id: "shortcuts", label: "Shortcuts" }];
const GROUPS = [
	{ label: "VIEWS", commands: ["agents", "panel", "commands", "changes", "stats", "usage", "jobs", "images"] },
	{ label: "MODELS & PROFILES", commands: ["profiles", "persona"] },
	{ label: "SESSION", commands: ["mode", "yolo", "background-subagents", "double-esc-cancel", "scratch", "status", "status-timing", "telemetry", "rdd", "review-mode", "review-session-permission"] },
	{ label: "OTHER", commands: [] },
];
const HINTS = "↑↓ command  / search  enter record key  s save  d remove  esc close";
const EXTRA_PACKAGE_KEYS: Readonly<Record<string, string>> = {
	"ctrl+shift+r": "Prompt history",
	"shift+alt+up": "Todo scroll up",
	"shift+alt+down": "Todo scroll down",
};

export async function openSettings(pi: ExtensionAPI, ctx: ExtensionCommandContext, env: NodeJS.ProcessEnv, agentDir: string): Promise<void> {
	await ctx.ui.custom<void>((tui, theme, keybindings, done) => {
		let stored = { ...readShortcuts(agentDir) }, draft = { ...stored };
		let cursor = 0, recording = false, searching = false, notice = "";
		const warnings: Record<string, string> = {};
		const search = new Input();
		const groupOf = (name: string) => GROUPS.findIndex(group => group.commands.includes(name.slice(3)) || group.label === "OTHER");
		const commands = pi.getCommands().filter(c => c.name.startsWith("qs:")).sort((a, b) => groupOf(a.name) - groupOf(b.name) || a.name.localeCompare(b.name));
		const filtered = () => fuzzyFilter(commands, search.getValue(), c => `${c.name} ${c.description ?? ""}`);
		const selected = () => filtered()[cursor];
		const dirty = () => Object.keys({ ...stored, ...draft }).some(name => stored[name] !== draft[name]);
		function report(message: string, type: "info" | "warning" | "error") {
			notice = message;
			ctx.ui.notify(message, type);
		}
		function collision(key: string, command: string, bindings?: Record<string, string>): string | undefined {
			// A pending replacement must not free its still-active saved key.
			const other = (bindings ? Object.entries(bindings) : [...Object.entries(readShortcuts(agentDir)), ...Object.entries(draft)]).find(([name, saved]) => name !== command && saved === key);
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
		function save(remove?: string) {
			const latest = { ...readShortcuts(agentDir) }, next = { ...latest };
			const changed = remove ? [remove] : Object.keys({ ...stored, ...draft }).filter(name => stored[name] !== draft[name]);
			if (!changed.length) return;
			for (const name of changed) {
				if (remove || !draft[name]) delete next[name];
				else next[name] = draft[name];
			}
			for (const [name, key] of Object.entries(next)) {
				const owner = collision(key, name, next);
				if (owner) { warnings[name] = `${key} is used by ${owner}; choose another key.`; report(warnings[name], "warning"); return; }
			}
			if (!saveShortcuts(agentDir, next)) { report("Could not save shortcuts; previous settings are unchanged.", "error"); return; }
			if (remove) {
				delete stored[remove];
				delete draft[remove];
				delete warnings[remove];
			} else { stored = next; draft = { ...next }; for (const name of changed) delete warnings[name]; }
			report(`${remove ? `/${remove}: none. ` : "Shortcuts saved. "}${KEYMAP_RELOAD_NOTICE}`, "info");
		}
		const panel = {
			render(width: number): string[] {
				const inner = Math.max(0, width - 4), available = Math.max(0, tui.terminal.rows - 2);
				const fit = (s: string, size: number) => {
					const clipped = truncateToWidth(s, size, "…");
					return clipped + " ".repeat(Math.max(0, size - visibleWidth(clipped)));
				};
				const text = (s: string, role: Parameters<typeof theme.fg>[0] = "text") => theme.fg(role, sanitizeTerminalText(s));
				const wrap = (s: string, separator = " ") => {
					const lines: string[] = [];
					let line = "";
					for (const word of sanitizeTerminalText(s).split(separator)) {
						if (line && visibleWidth(`${line}${separator}${word}`) > inner) { lines.push(line); line = ""; }
						line += (line ? separator : "") + word;
					}
					return [...lines, line];
				};
				const lines = [text(`  ${TABS.map(tab => tab.label).join("    ")}  `, "accent"), text("━".repeat(Math.min(13, inner)), "accent") + text("─".repeat(Math.max(0, inner - 13)), "border")];
				lines.push(searching ? text("Search: ", "accent") + search.render(Math.max(1, inner - 8))[0] : text(search.getValue() ? `Filter: ${search.getValue()} · / to edit` : "Assign keys to /qs:* commands", "muted"));
				const command = selected(), split = inner >= 86, left = Math.min(40, Math.floor(inner * 0.4));
				const detail = command ? [text(`/${command.name}`, "accent"), text(command.description ?? "", "muted"), "", text(`Current   ${stored[command.name] ?? "none"}`), text(`Pending   ${draft[command.name] ?? "none"}`, stored[command.name] !== draft[command.name] ? "warning" : "text"), ...(recording ? [text("Recording: press a key combination (Esc cancels).", "warning")] : []), ...(warnings[command.name] ? [text(warnings[command.name], "warning")] : [])] : [text("No matching commands", "muted")];
				const list: { line: string; name?: string }[] = [];
				let group = -1;
				for (const item of filtered()) {
					const next = groupOf(item.name);
					if (next !== group) { if (list.length) list.push({ line: "" }); list.push({ line: text(GROUPS[next].label, "muted") }); group = next; }
					const label = `${item === command ? "▸ " : "  "}/${item.name}`;
					const key = stored[item.name] ?? "—", budget = split ? left : inner;
					list.push({ name: item.name, line: text(fit(label, Math.max(0, budget - visibleWidth(key) - 2)) + `  ${key}`, item === command ? "accent" : "text") });
				}
				if (!list.length) list.push({ line: text("No matching commands", "muted") });
				const status = dirty() ? "Unsaved" : "Saved";
				const buttons = text("[ enter · Record key ]", command && !recording ? "accent" : "dim") + "  " + text("[ s · Save ]", dirty() && !recording ? "accent" : "dim") + "  " + text("[ d · Remove ]", command && (stored[command.name] || draft[command.name]) && !recording ? "accent" : "dim");
				const footerGroups = [
					[buttons + " ".repeat(Math.max(1, inner - visibleWidth(buttons) - status.length)) + text(status, dirty() ? "warning" : "success")],
					wrap(HINTS, "  ").map(s => text(s, "dim")),
					wrap(notice || "Esc closes and discards unsaved changes.").map(s => text(s, "muted")),
				];
				const footerRows = footerGroups.reduce((count, group) => count + group.length, 0);
				const gap = panelFooterGap(available, lines.length + (split ? Math.max(list.length, detail.length) : list.length + detail.length + 1), footerRows, footerGroups.length);
				const room = Math.max(0, available - lines.length - footerRows - gap * footerGroups.length);
				const detailRoom = Math.min(detail.length, split ? room : Math.max(0, room - 3));
				const listRoom = split ? room : Math.max(0, room - detailRoom - 1);
				const focus = list.findIndex(row => row.name === command?.name);
				const start = Math.max(0, Math.min(focus - Math.floor(listRoom / 2), list.length - listRoom));
				const shown = list.slice(start, start + listRoom);
				if (split) {
					for (let i = 0; i < Math.min(room, Math.max(shown.length, detail.length)); i++) lines.push(fit(shown[i]?.line ?? "", left) + text("  │  ", "border") + fit(detail[i] ?? "", inner - left - 5));
				} else lines.push(...shown.map(row => row.line), "", ...detail.slice(0, detailRoom));
				for (const group of footerGroups) {
					if (gap) lines.push("");
					lines.push(...group);
				}
				while (lines.length < available) lines.push("");
				if (tui.terminal.rows < 2) return lines.slice(0, tui.terminal.rows).map(s => truncateToWidth(s, width));
				const border = (s: string) => text(s, "border");
				return [border(`╭${"─".repeat(inner + 2)}╮`), ...lines.slice(0, available).map(s => border("│ ") + fit(s, inner) + border(" │")), border(`╰${"─".repeat(inner + 2)}╯`)].map(s => truncateToWidth(s, width));
			},
			handleInput(data: string): void {
				if (isKeyRelease(data)) return;
				if (recording) {
					recording = false;
					if (matchesKey(data, "escape")) return;
					const parsed = keyFromInput(data), command = selected();
					if (!command) return;
					if ("error" in parsed) { warnings[command.name] = parsed.error; report(parsed.error, "warning"); }
					else {
						const owner = collision(parsed.key, command.name);
						if (owner) { warnings[command.name] = `${parsed.key} is used by ${owner}; choose another key.`; report(warnings[command.name], "warning"); }
						else { draft[command.name] = parsed.key; delete warnings[command.name]; notice = "Press s to save. Esc discards unsaved changes."; }
					}
					return;
				}
				if (searching) {
					if (matchesKey(data, "escape") || matchesKey(data, "return")) { searching = false; search.focused = false; }
					else { search.handleInput(data); cursor = 0; }
					return;
				}
				if (matchesKey(data, "escape")) { done(); return; }
				if (keybindings.matches(data, "tui.select.up")) cursor = Math.max(0, cursor - 1);
				else if (keybindings.matches(data, "tui.select.down")) cursor = Math.min(Math.max(0, filtered().length - 1), cursor + 1);
				else if (data === "/") { searching = true; search.setValue(""); search.focused = true; cursor = 0; }
				else if (matchesKey(data, "return") && selected()) { recording = true; notice = ""; }
				else if (data === "s") save();
				else if (data === "d" && selected() && (stored[selected()!.name] || draft[selected()!.name])) save(selected()!.name);
			},
			invalidate() { search.invalidate(); },
		};
		const container = createNativeFullscreenInteraction({ keyboardTarget: panel, requestRender: () => tui.requestRender() });
		container.addChild(panel);
		return container;
	}, { overlay: true, overlayOptions: { anchor: "center", width: "100%", maxHeight: "100%", margin: 0 } });
}

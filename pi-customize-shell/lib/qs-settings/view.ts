import type { ExtensionAPI, ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { Input, fuzzyFilter, isKeyRelease, matchesKey, truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import { keyFromInput, keymapLabel, keymapOwner, loadKeymaps, normalizeKeyId, KEYMAP_RELOAD_NOTICE } from "../keymaps.ts";
import { createNativeFullscreenInteraction } from "../native-fullscreen-interaction.ts";
import { sanitizeTerminalText } from "../terminal-theme.ts";
import { panelFooterGap } from "../panel-footer.ts";
import { readShortcuts, saveShortcuts } from "./store.ts";

// New settings pages extend this tab registry, not an intermediate menu.
const TABS = [{ id: "shortcuts", label: "Shortcuts" }];
const GROUPS = [
	{ label: "VIEWS", commands: ["agents", "panel", "commands", "changes", "stats", "usage", "jobs", "images"] },
	{ label: "MODELS & PROFILES", commands: ["profiles", "persona"] },
	{ label: "SESSION", commands: ["mode", "yolo", "background-subagents", "double-esc-cancel", "scratch", "status", "status-timing", "telemetry", "rdd", "review-mode", "review-session-permission"] },
	{ label: "OTHER", commands: [] },
];
const HINTS = "↑↓ command  ←→ column  / search  enter record key  s save  d remove  esc close";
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
		type Cell = { label: string; name?: string };
		let columns: Cell[][] = [];
		// Contiguous whole-group partitions preserve ↑↓ order. Minimize the tallest
		// column, then its spread; four groups do not need continuation headings.
		function layout(inner: number): Cell[][] {
			const items = filtered();
			const keyWidth = Math.max(visibleWidth("shift+super+a"), ...Object.values(stored).map(visibleWidth));
			const minimum = Math.max(...GROUPS.map(g => visibleWidth(g.label)), ...commands.map(c => 2 + visibleWidth(`/${c.name}`) + 2 + keyWidth));
			const groups = GROUPS.map((g, i) => [{ label: g.label }, ...items.filter(c => groupOf(c.name) === i).map(c => ({ label: `/${c.name}`, name: c.name }))]).filter(g => g.length > 1);
			if (!groups.length) return [[{ label: "No matching commands" }]];
			const count = Math.min(groups.length, 3, Math.max(1, Math.floor((inner + 3) / (minimum + 3))));
			const join = (gs: Cell[][]) => gs.flatMap((g, i) => i ? [{ label: "" }, ...g] : g);
			let best: Cell[][] = [], score = Infinity;
			function partition(start: number, remaining: number, prior: Cell[][]) {
				if (remaining === 1) {
					const candidate = [...prior, join(groups.slice(start))], heights = candidate.map(c => c.length);
					const value = Math.max(...heights) * 1000 + Math.max(...heights) - Math.min(...heights);
					if (value < score) { score = value; best = candidate; }
					return;
				}
				for (let end = start + 1; end <= groups.length - remaining + 1; end++) partition(end, remaining - 1, [...prior, join(groups.slice(start, end))]);
			}
			partition(0, count, []);
			return best;
		}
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
				const command = selected();
				const current = `Current ${command ? stored[command.name] ?? "none" : "none"}`;
				const pending = `Pending ${command ? draft[command.name] ?? "none" : "none"}`;
				const detail = command ? [text(`/${command.name}`, "accent"), text(truncateToWidth(sanitizeTerminalText(command.description ?? ""), inner, "…"), "muted"), ...(visibleWidth(`${current} · ${pending}`) <= inner ? [text(`${current} · ${pending}`, stored[command.name] !== draft[command.name] ? "warning" : "text")] : [text(current), text(pending)]), ...(recording ? [text("Recording: press a key combination (Esc cancels).", "warning")] : []), ...(warnings[command.name] ? wrap(warnings[command.name]).map(s => text(s, "warning")) : [])] : [text("No matching commands", "muted")];
				columns = layout(inner);
				const columnWidth = Math.floor((inner - 3 * (columns.length - 1)) / columns.length);
				const listHeight = Math.max(...columns.map(c => c.length));
				const status = dirty() ? "Unsaved" : "Saved";
				const buttons = text("[ enter · Record key ]", command && !recording ? "accent" : "dim") + "  " + text("[ s · Save ]", dirty() && !recording ? "accent" : "dim") + "  " + text("[ d · Remove ]", command && (stored[command.name] || draft[command.name]) && !recording ? "accent" : "dim");
				const footerGroups = [
					[buttons + " ".repeat(Math.max(1, inner - visibleWidth(buttons) - status.length)) + text(status, dirty() ? "warning" : "success")],
					wrap(HINTS, "  ").map(s => text(s, "dim")),
					wrap(notice || "Esc closes and discards unsaved changes.").map(s => text(s, "muted")),
				];
				const footerRows = footerGroups.reduce((count, group) => count + group.length, 0);
				// Budget against the complete list before windowing: decorative gaps
				// yield before any command row. Drop order: subtitle, description,
				// hints/notice, actions/hints, detail/actions, columns/detail.
				let reserved = lines.length + listHeight + detail.length;
				const gap = () => {
					const rows = panelFooterGap(available, reserved, footerRows);
					reserved += rows;
					return rows;
				};
				const detailGap = gap();
				const footerGaps = footerGroups.map(() => gap());
				const descriptionGap = command ? gap() : 0;
				const subtitleGap = gap();
				if (descriptionGap) detail.splice(2, 0, "");
				if (subtitleGap) lines.push("");
				const listRoom = Math.max(1, available - lines.length - footerRows - detail.length - detailGap - footerGaps.reduce((sum, rows) => sum + rows, 0));
				const focus = Math.max(0, ...columns.map(c => c.findIndex(row => row.name === command?.name)));
				const start = Math.max(0, Math.min(focus - Math.floor(listRoom / 2), listHeight - listRoom));
				for (let row = start; row < Math.min(listHeight, start + listRoom); row++) {
					lines.push(columns.map(column => {
						const cell = column[row];
						if (!cell?.name) return fit(text(cell?.label ?? "", "muted"), columnWidth);
						const key = stored[cell.name] ?? "—", active = cell.name === command?.name;
						return fit(text(fit(`${active ? "▸ " : "  "}${cell.label}`, Math.max(0, columnWidth - visibleWidth(key) - 2)) + `  ${key}`, active ? "accent" : "text"), columnWidth);
					}).join("   "));
				}
				// Unused list viewport rows keep the detail and footer pinned at the
				// bottom; they never consume room needed by command content.
				const tailRows = detail.length + detailGap + footerRows + footerGaps.reduce((sum, rows) => sum + rows, 0);
				while (lines.length < available - tailRows) lines.push("");
				if (detailGap) lines.push("");
				lines.push(...detail);
				for (const [index, group] of footerGroups.entries()) {
					if (footerGaps[index]) lines.push("");
					lines.push(...group);
				}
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
				else if (matchesKey(data, "left") || matchesKey(data, "right")) {
					const name = selected()?.name, col = columns.findIndex(c => c.some(cell => cell.name === name));
					const row = columns[col]?.findIndex(cell => cell.name === name) ?? 0;
					const adjacent = columns[col + (matchesKey(data, "left") ? -1 : 1)];
					const nearest = adjacent?.map((cell, index) => ({ ...cell, distance: Math.abs(index - row) })).filter(cell => cell.name).sort((a, b) => a.distance - b.distance)[0];
					if (nearest) cursor = filtered().findIndex(c => c.name === nearest.name);
				}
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

import type { ExtensionAPI, ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { Input, fuzzyFilter, isKeyRelease, matchesKey, truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import { keyFromInput, effectiveKey, needsModifierReporting, MODIFIER_REPORTING_WARNING, keymapLabel, keymapOwner, loadKeymaps, normalizeKeyId, KEYMAP_RELOAD_NOTICE } from "../keymaps.ts";
import { createNativeFullscreenInteraction } from "../native-fullscreen-interaction.ts";
import { sanitizeTerminalText } from "../terminal-theme.ts";
import { panelFooterGap } from "../panel-footer.ts";
import { readShortcuts, saveShortcuts } from "./store.ts";

import { CustomTabStore } from "./custom-tabs/store.ts";
import { SETTINGS_REGISTRY } from "./custom-tabs/registry.ts";
import { TabForm } from "./tabs-view/form.ts";

import { createNewTabView } from "./tabs-view/new-tab.ts";
import { CustomTabView } from "./tabs-view/custom-tab.ts";
import { sessionModelCall, settingsBuilder } from "./builder/session.ts";
import { slugFromName } from "./custom-tabs/schema.ts";
const GROUPS = [
	{ label: "VIEWS", commands: ["agents", "panel", "commands", "changes", "git", "stats", "usage", "jobs", "images"] },
	{ label: "MODELS & PROFILES", commands: ["profiles", "persona"] },
	{ label: "SESSION", commands: ["odd", "mode", "yolo", "background-subagents", "double-esc-cancel", "scratch", "status", "status-timing", "telemetry", "rdd", "review-mode", "review-session-permission"] },
	{ label: "OTHER", commands: [] },
];
/** Commands whose default key lives in the shared keymaps (shown and protected here). */
const DEFAULT_KEY_ACTIONS: Readonly<Record<string, string>> = { "qs:odd": "odd", "qs:git": "git", "qs:panel": "panel", "qs:settings": "settings" };
const HINTS = "↑↓ command  ←→ column  / search  enter record key  s save  d remove  n new tab  esc close";
const EXTRA_PACKAGE_KEYS: Readonly<Record<string, string>> = {
	"ctrl+shift+r": "Prompt history",
	"shift+alt+up": "Todo scroll up",
	"shift+alt+down": "Todo scroll down",
};

export async function openSettings(pi: ExtensionAPI, ctx: ExtensionCommandContext, env: NodeJS.ProcessEnv, agentDir: string): Promise<void> {
	let unsubscribe: (() => void) | undefined;
	try { await ctx.ui.custom<void>((tui, theme, keybindings, done) => {
		let stored = { ...readShortcuts(agentDir) }, draft = { ...stored };
		let cursor = 0, recording = false, searching = false, notice = "", focused = true;
		const warnings: Record<string, string> = {};
		const search = new Input();
		const validation = { registry: SETTINGS_REGISTRY, installedSkills: pi.getCommands().filter(command => command.source === "skill" || command.name.startsWith("skill:")).map(command => command.name.replace(/^skill:/, "")) };
		const tabStore = new CustomTabStore(agentDir, validation);
		const builder = settingsBuilder(pi, ctx, agentDir, tabStore, validation);
		let tabs = builder.listTabs(), tabIndex = 0, changing = false;
		const forms = new Map<string, CustomTabView>();
		function refresh() {
			const active = tabs[tabIndex - 1]?.slug, plus = tabIndex === tabs.length + 1;
			const next = builder.listTabs();
			for (const tab of next) {
				const old = tabs.find(item => item.slug === tab.slug);
				if (!old || old.status !== tab.status || old.error !== tab.error) forms.delete(tab.slug);
			}
			tabs = next;
			if (plus) tabIndex = tabs.length + 1;
			else if (active) { const index = tabs.findIndex(tab => tab.slug === active); tabIndex = index < 0 ? 0 : index + 1; }
		}
		const newTabView = createNewTabView({ tui, theme, builder,
			modelLabel: () => {
				builder.setModelCall(sessionModelCall(ctx));
				return ctx.model ? `${ctx.model.provider}/${ctx.model.id} · ${ctx.thinkingLevel ?? pi.getThinkingLevel?.() ?? "off"}` : "unavailable · off";
			},
			onCancel: () => { if (!changing) tabIndex = 0; changing = false; },
			onBuild: request => {
				changing = false;
				void builder.build(request);
				refresh();
				tabIndex = tabs.findIndex(tab => tab.slug === (request.slug ?? slugFromName(request.name))) + 1;
				tui.requestRender();
			},
		});
		unsubscribe = builder.subscribe(() => { refresh(); tui.requestRender(); });
		const tabLabels = () => ["Shortcuts", ...tabs.map(tab => `${tab.name ?? tab.slug}${tab.status === "draft" ? " · Draft" : tab.status === "building" ? " · Building…" : tab.status === "error" ? ` · ! ${sanitizeTerminalText(tab.error ?? "Build failed").replace(/\s+/g, " ")}` : tab.status === "broken" ? " · !" : ""}`), "+"];
		function customForm() {
			const tab = tabs[tabIndex - 1];
			if (!tab || tab.status === "broken" || tab.status === "building" || tab.status === "error") return;
			if (!forms.has(tab.slug)) {
				const result = tabStore.readTab(tab.slug);
				if (result.ok === false) { tab.status = "broken"; tab.error = result.errors.join("; "); return; }
				const spec = result.value.draft?.spec ?? result.value.spec;
				if (spec) {
					const form = new TabForm(spec, tabStore, { agentDir, configHome: env.GENTLE_PI_CONFIG_HOME }, report, !!result.value.draft);
					forms.set(tab.slug, new CustomTabView(form, tabStore, !!result.value.draft, report, () => { forms.delete(tab.slug); refresh(); }, (name, slug) => { changing = true; newTabView.reset({ name, slug }); }));
				}
			}
			return forms.get(tab.slug);
		}
		function moveTab(delta: number) { tabIndex = (tabIndex + delta + tabs.length + 1) % (tabs.length + 1); }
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
			if (packageOwner && DEFAULT_KEY_ACTIONS[command] !== packageOwner) return keymapLabel(packageOwner);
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
			get focused() { return focused; },
			set focused(value: boolean) {
				focused = value;
				search.focused = value && searching;
				newTabView.focused = value && (changing || tabIndex === tabs.length + 1);
				for (const [slug, form] of forms) form.focused = value && slug === tabs[tabIndex - 1]?.slug && !changing;
			},
			render(width: number): string[] {
				refresh();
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
				// Derive both rows from the same rendered labels and viewport origin.
				const labels = tabLabels().map((label, index) => index === tabIndex && index <= tabs.length ? `[ ${label} ]` : label);
				let strip = labels.join("    ");
				let activeStart = visibleWidth(labels.slice(0, tabIndex).join("    ")) + (tabIndex > 0 ? 4 : 0);
				if (visibleWidth(`  ${strip}  `) > inner && tabIndex > 0 && tabIndex <= tabs.length) {
					strip = labels.slice(tabIndex).join("    ");
					activeStart = 0;
				}
				strip = truncateToWidth(`  ${strip}  `, inner, "…");
				const underlineStart = Math.min(inner, activeStart + 2);
				const underlineWidth = tabIndex <= tabs.length ? Math.max(0, Math.min(visibleWidth(labels[tabIndex]), visibleWidth(strip) - underlineStart)) : 0;
				const lines = [text(strip, "accent"), text("─".repeat(underlineStart), "border") + text("━".repeat(underlineWidth), "accent") + text("─".repeat(inner - underlineStart - underlineWidth), "border")];
				if (tabIndex > 0) {
					const form = changing || tabIndex === tabs.length + 1 ? newTabView : customForm(), tab = tabs[tabIndex - 1];
					if (form) form.focused = focused;
					const body = form ? form.render(inner, Math.max(0, available - lines.length), theme) : tab?.status === "building" ? [text("Building…", "muted"), "", text("Build runs in the background. You can switch tabs or close /qs:settings.", "dim")] : [...wrap(`! ${(tab?.error ?? "Tab unavailable").replace(/\s+/g, " ")}`).map(s => text(s, "warning")), "", text(tab?.status === "error" ? "r retry · tab/shift+tab tabs · n new tab · esc close" : "tab/shift+tab tabs · n new tab · esc close", "dim")];
					lines.push(...body);
					while (lines.length < available) lines.push("");
					const border = (s: string) => text(s, "border");
					return [border(`╭${"─".repeat(inner + 2)}╮`), ...lines.slice(0, available).map(s => border("│ ") + fit(s, inner) + border(" │")), border(`╰${"─".repeat(inner + 2)}╯`)].slice(0, tui.terminal.rows).map(s => truncateToWidth(s, width));
				}
				lines.push(searching ? text("Search: ", "accent") + search.render(Math.max(1, inner - 8))[0] : text(search.getValue() ? `Filter: ${search.getValue()} · / to edit` : "Assign keys to /qs:* commands", "muted"));
				const command = selected();
				const defaultAction = command ? DEFAULT_KEY_ACTIONS[command.name] : undefined;
				const defaultKey = defaultAction ? effectiveKey(defaultAction, env, loadKeymaps(env).bindings) : undefined;
				const current = `Current ${command ? stored[command.name] ?? defaultKey ?? "none" : "none"}`;
				const pending = `Pending ${command ? draft[command.name] ?? defaultKey ?? "none" : "none"}`;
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
						const action = DEFAULT_KEY_ACTIONS[cell.name];
						const key = stored[cell.name] ?? (action ? effectiveKey(action, env, loadKeymaps(env).bindings) : undefined) ?? "—", active = cell.name === command?.name;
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
				refresh();
				if (recording) {
					recording = false;
					if (matchesKey(data, "escape")) return;
					const parsed = keyFromInput(data), command = selected();
					if (!command) return;
					if ("error" in parsed) { warnings[command.name] = parsed.error; report(parsed.error, "warning"); }
					else {
						const owner = collision(parsed.key, command.name);
						if (owner) { warnings[command.name] = `${parsed.key} is used by ${owner}; choose another key.`; report(warnings[command.name], "warning"); }
						else {
							draft[command.name] = parsed.key; delete warnings[command.name]; notice = "Press s to save. Esc discards unsaved changes.";
							if (needsModifierReporting(parsed.key)) { warnings[command.name] = `${parsed.key} ${MODIFIER_REPORTING_WARNING}.`; report(warnings[command.name], "warning"); }
						}
					}
					return;
				}
				if (searching) {
					if (matchesKey(data, "escape") || matchesKey(data, "return")) { searching = false; search.focused = false; }
					else { search.handleInput(data); cursor = 0; }
					return;
				}
				const form = changing || tabIndex === tabs.length + 1 ? newTabView : tabIndex > 0 ? customForm() : undefined;
				if (form?.insideField) { form.handleInput(data); return; }
				if (data === "n") { changing = false; newTabView.reset(); tabIndex = tabs.length + 1; return; }
				if (matchesKey(data, "tab") || matchesKey(data, "shift+tab")) { moveTab(matchesKey(data, "shift+tab") ? -1 : 1); return; }
				if (matchesKey(data, "escape")) { done(); return; }
				if (tabIndex > 0) {
					if (matchesKey(data, "left") || matchesKey(data, "right")) moveTab(matchesKey(data, "left") ? -1 : 1);
					else if (data === "r" && tabs[tabIndex - 1]?.status === "error") void builder.retry(tabs[tabIndex - 1].slug);
					else form?.handleInput(data);
					return;
				}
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
			invalidate() { search.invalidate(); newTabView.invalidate(); for (const form of forms.values()) form.invalidate(); },
		};
		const container = createNativeFullscreenInteraction({ keyboardTarget: panel, requestRender: () => tui.requestRender() });
		container.addChild(panel);
		Object.defineProperty(container, "focused", { get: () => panel.focused, set: (value: boolean) => { panel.focused = value; } });
		return container;
	}, { overlay: true, overlayOptions: { anchor: "center", width: "100%", maxHeight: "100%", margin: 0 } });
	} finally { unsubscribe?.(); }
}

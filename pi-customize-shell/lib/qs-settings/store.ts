import { readFileSync } from "node:fs";
import { join } from "node:path";
import { writeJsonAtomic } from "../../extensions/history/atomic-write.ts";
import { normalizeKeyId } from "../keymaps.ts";

export const SHORTCUTS_FILE = "qs-settings-shortcuts.json";
export type Shortcuts = Readonly<Record<string, string>>;

/** Invalid or unreadable settings behave exactly like a missing file. */
export function readShortcuts(agentDir: string): Shortcuts {
	try {
		const data = JSON.parse(readFileSync(join(agentDir, SHORTCUTS_FILE), "utf8"));
		if (data?.schema !== 1 || !data.bindings || typeof data.bindings !== "object" || Array.isArray(data.bindings)) return {};
		const bindings: Record<string, string> = {};
		const keys = new Set<string>();
		for (const [command, value] of Object.entries(data.bindings)) {
			if (!/^qs:[\w:-]+$/.test(command) || typeof value !== "string") return {};
			const key = normalizeKeyId(value);
			if (!key || !/^(?:(?:ctrl|shift|alt|super)\+)*(?:[a-z0-9]|f(?:[1-9]|1[0-2])|escape|enter|tab|space|backspace|delete|insert|clear|home|end|pageup|pagedown|up|down|left|right|[\x21-\x2f\x3a-\x40\x5b-\x60\x7b-\x7e])$/.test(key)) return {};
			if (!/(?:ctrl|alt|super)\+/.test(key) && !/^f(?:[1-9]|1[0-2])$/.test(key)) return {};
			if (keys.has(key)) return {};
			keys.add(key);
			bindings[command] = key;
		}
		return bindings;
	} catch {
		return {};
	}
}

export function saveShortcuts(agentDir: string, bindings: Shortcuts): boolean {
	return writeJsonAtomic(join(agentDir, SHORTCUTS_FILE), { schema: 1, bindings });
}

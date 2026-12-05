import { chmodSync, lstatSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { writeJsonFileAtomicallySync } from "../../agent-profiles.ts";
import { isRecord, type Value } from "./schema.ts";

export type PiSettingKey = "theme" | "tuiMode" | "quietStartup";
// Pi's theme loader supplies system (generated), dark and light. Package
// themes use their declared names, not a second hand-maintained option list.
// Atomic replacement creates a fresh 0600 file; keep the mode the owner already had (0644 for new files).
function writeJsonKeepingMode(path: string, text: string): void {
	let mode = 0o644;
	try { mode = statSync(path).mode & 0o777; } catch { // new file: default mode
	}
	writeJsonFileAtomicallySync(path, text);
	chmodSync(path, mode);
}

const themesDir = new URL("../../../themes/", import.meta.url);
export const PI_THEME_OPTIONS: readonly string[] = Object.freeze([...new Set([
	"system", "dark", "light",
	...readdirSync(themesDir).filter(file => file.endsWith(".json")).map(file => {
		const theme = JSON.parse(readFileSync(new URL(file, themesDir), "utf8"));
		if (typeof theme.name !== "string" || !theme.name || /[\/\\\p{Cc}]/u.test(theme.name)) throw new Error(`${file}: invalid packaged theme name`);
		return theme.name as string;
	}),
])].sort());
export const PI_SETTING_OPTIONS: Readonly<Record<PiSettingKey, readonly string[]>> = Object.freeze({
	theme: PI_THEME_OPTIONS,
	tuiMode: Object.freeze(["fullscreen", "regular"]),
	quietStartup: Object.freeze(["false", "header", "true"]),
});

// Compatibility with the ROOT extensions/gentle-tweaks/config.ts. That local
// package cannot be imported by a separately installed gentle-pi package.
// settings.values REPLACES the default object when present, rather than merging.
const ENFORCED_DEFAULTS = { tuiMode: "regular", quietStartup: "header" };
const PI_DEFAULTS = { theme: "system", tuiMode: "fullscreen", quietStartup: false };
function document(agentDir: string, file: string): Record<string, unknown> | undefined {
	const path = join(agentDir, file);
	try {
		// Never replace a symlink with a regular file or follow it outside the
		// allowlisted home. Unsupported storage surfaces an error unchanged.
		if (!lstatSync(path).isFile()) throw new Error(`${file}: must be a regular non-symlink file`);
		const value: unknown = JSON.parse(readFileSync(path, "utf8"));
		if (!isRecord(value)) throw new Error(`${file}: must contain an object`);
		return value;
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
		throw new Error(`${file}: ${error instanceof Error ? error.message : "unreadable"}`);
	}
}
function enforcingValues(config: Record<string, unknown>): Record<string, unknown> {
	if (Object.hasOwn(config, "settings") && !isRecord(config.settings)) throw new Error("gentle-tweaks.json.settings: must be an object");
	const settings = config.settings as Record<string, unknown> | undefined;
	if (settings && Object.hasOwn(settings, "values")) {
		if (!isRecord(settings.values)) throw new Error("gentle-tweaks.json.settings.values: must be an object");
		return settings.values;
	}
	return { ...ENFORCED_DEFAULTS };
}
/** Selects are strings in tab values; quietStartup has boolean values on disk. */
export function readPiSetting(agentDir: string, key: PiSettingKey): Value {
	const config = document(agentDir, "gentle-tweaks.json");
	const values = config ? enforcingValues(config) : {};
	const settings = document(agentDir, "settings.json") ?? {};
	const value = Object.hasOwn(values, key) ? values[key] : Object.hasOwn(settings, key) ? settings[key] : PI_DEFAULTS[key];
	if (key === "quietStartup") {
		if (value === true || value === false) return String(value);
		if (value === "header") return value;
		throw new Error("quietStartup: stored value must be boolean or header");
	}
	if (typeof value !== "string") throw new Error(`${key}: stored value must be a string`);
	return value;
}
/**
 * Called only after registry option validation. Preflight BOTH documents before
 * touching either. Write the enforcing owner first so startup cannot revert a
 * successfully applied settings.json value. Each replacement is atomic, not a
 * two-file transaction: a second-write failure is reported, never hidden.
 */
export function writePiSetting(agentDir: string, key: PiSettingKey, value: Value, onWritten: (path: string) => void = () => {}): void {
	if (!Object.hasOwn(PI_SETTING_OPTIONS, key) || typeof value !== "string" || !PI_SETTING_OPTIONS[key].includes(value)) throw new Error(`target.pi.${key}: must be one of the options`);
	const settings = document(agentDir, "settings.json") ?? {};
	const config = document(agentDir, "gentle-tweaks.json");
	const values = config ? enforcingValues(config) : undefined;
	const stored = key === "quietStartup" && value !== "header" ? value === "true" : value;
	if (config && values) {
		const next = { ...config, settings: { ...(config.settings as Record<string, unknown> | undefined), values: { ...values, [key]: stored } } };
		const path = join(agentDir, "gentle-tweaks.json");
		writeJsonKeepingMode(path, `${JSON.stringify(next, null, 2)}\n`);
		onWritten(path);
	}
	const path = join(agentDir, "settings.json");
	writeJsonKeepingMode(path, `${JSON.stringify({ ...settings, [key]: stored }, null, 2)}\n`);
	onWritten(path);
}

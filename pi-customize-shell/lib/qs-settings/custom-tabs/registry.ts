import { lstatSync, readFileSync, unlinkSync } from "node:fs";
import { writeJsonFileAtomicallySync } from "../../agent-profiles.ts";
import { join } from "node:path";
import { gentlePiConfigHome } from "../../agent-home.ts";
import { BANNER_COLORS, DEFAULT_BANNER_CONFIG, readBannerConfigSync, writeBannerConfigSync, type BannerConfig } from "../../banner-config.ts";
import { CHROME_SURFACE, DENSITY, HEADER_PLACEMENT, STATUS_PLACEMENT, VISUAL_SECTION_KEYS, resolveVisualSettings, writeVisualSettings, type VisualSettings } from "../../visual-customization-policy.ts";
import { failure, success, valueError, type RegistryTarget, type Result, type Value } from "./schema.ts";
import { PI_SETTING_OPTIONS, readPiSetting, writePiSetting, type PiSettingKey } from "./pi-settings.ts";

export interface SettingsLocation {
	/** Pass the exact agentDir resolved by /qs:settings; never guess a second Pi home. */
	agentDir: string;
	/** Gentle settings are NOT under the agent dir. Override explicitly in tests. */
	configHome?: string;
}
export interface SettingEntry extends RegistryTarget {
	readonly label: string;
	readonly storage: "gentle-config" | "agent";
	readonly file: "banner.json" | "visual-customization.json" | "settings.json";
	readonly keyPath: readonly string[];
	readonly enforcedBy?: { readonly file: "gentle-tweaks.json"; readonly keyPath: readonly string[] };
	readonly setter: "writeBannerConfigSync" | "writeVisualSettings" | "writePiSetting";
	readonly needsReload: boolean;
	readonly description: string;
}
const banner = (key: keyof BannerConfig, label: string, options?: readonly string[]): SettingEntry => ({
	id: `banner.${key}`, label, storage: "gentle-config", file: "banner.json", keyPath: [key], setter: "writeBannerConfigSync",
	type: options ? "select" : "toggle", ...(options ? { options } : {}), needsReload: true, description: `${label} for the startup banner. Run /reload to apply.`,
});
const visual = (key: string, label: string, options?: readonly string[]): SettingEntry => ({
	id: `visual.${key}`, label, storage: "gentle-config", file: "visual-customization.json", keyPath: key.split("."), setter: "writeVisualSettings",
	type: options ? "select" : "toggle", ...(options ? { options } : {}), needsReload: true, description: `${label} in the shell layout. Run /reload to apply.`,
});
const piSetting = (key: PiSettingKey, label: string): SettingEntry => ({
	id: `pi.${key}`, label, storage: "agent", file: "settings.json", keyPath: [key], setter: "writePiSetting",
	enforcedBy: Object.freeze({ file: "gentle-tweaks.json", keyPath: Object.freeze(["settings", "values", key]) }),
	type: "select", options: PI_SETTING_OPTIONS[key], needsReload: true,
	description: `${label}: updates gentle-tweaks.json settings.values when present and settings.json. When gentle-tweaks.json is absent, writes settings.json only. ${key === "quietStartup" ? "Select false (full startup), header (header only), or true (quiet); true/false are stored as booleans. " : ""}Run /reload to apply.`,
});
/** Fixed capabilities only; model JSON cannot supply file paths, setters, or option lists. */
export const SETTINGS_REGISTRY: readonly SettingEntry[] = Object.freeze([
	piSetting("theme", "Pi theme"), piSetting("tuiMode", "Pi TUI mode"), piSetting("quietStartup", "Pi startup output"),
	banner("color", "Banner color", [...BANNER_COLORS]), banner("showRose", "Show banner mark"), banner("showTextLogo", "Show banner text"),
	visual("statusPlacement", "Status placement", Object.values(STATUS_PLACEMENT)),
	visual("headerPlacement", "Header placement", Object.values(HEADER_PLACEMENT)),
	visual("density", "Layout density", Object.values(DENSITY)),
	visual("surface", "Chrome surface", Object.values(CHROME_SURFACE)),
	...VISUAL_SECTION_KEYS.map(key => visual(`visibility.${key}`, `Show ${key}`)),
].map(entry => Object.freeze({ ...entry, keyPath: Object.freeze([...entry.keyPath]), ...(entry.options ? { options: Object.freeze([...entry.options]) } : {}) })));

function readDocument(entry: SettingEntry, home: string): BannerConfig | VisualSettings {
	if (entry.file === "banner.json") {
		const read = readBannerConfigSync(home);
		if (read.status === "invalid") throw new Error("banner.json: unreadable or invalid settings");
		if (read.status === "valid") {
			// The legacy reader projects known keys. Refuse extensions rather than
			// dropping them through its whole-document setter.
			const raw = JSON.parse(readFileSync(join(home, "banner.json"), "utf8"));
			if (Object.keys(raw).length !== 3) throw new Error("banner.json: unknown keys; refusing to overwrite");
			return read.config;
		}
		return { ...DEFAULT_BANNER_CONFIG };
	}
	const read = resolveVisualSettings({ gentlePiConfigHome: home });
	if (read.malformed || read.readError) throw new Error("visual-customization.json: unreadable or invalid settings");
	return read.settings;
}
function get(document: BannerConfig | VisualSettings, path: readonly string[]): Value {
	let value: unknown = document;
	for (const key of path) value = (value as Record<string, unknown>)[key];
	return value as Value;
}
const message = (error: unknown) => error instanceof Error ? error.message : "settings: operation failed";
export function readSetting(id: string, location: SettingsLocation): Result<Value> {
	const entry = SETTINGS_REGISTRY.find(entry => entry.id === id);
	if (!entry) return failure("target: unknown setting");
	try {
		if (entry.setter === "writePiSetting") return success(readPiSetting(location.agentDir, entry.keyPath[0] as PiSettingKey));
		return success(get(readDocument(entry, location.configHome ?? gentlePiConfigHome()), entry.keyPath));
	}
	catch (error) { return failure(message(error)); }
}
/** Validate and preflight the whole form before invoking any format owner.
 * Atomic per file, with best-effort rollback across files; not a concurrent-writer transaction.
 * Rollback failures are explicit and must never be presented as Saved.
 */
export function writeSettings(values: Record<string, unknown>, location: SettingsLocation): Result<{ needsReload: boolean }> {
 const errors: string[] = [];
 const entries: SettingEntry[] = [];
 for (const [id, value] of Object.entries(values)) {
  const entry = SETTINGS_REGISTRY.find(entry => entry.id === id);
  if (!entry) { errors.push(`target.${id}: unknown setting`); continue; }
  const reason = valueError(entry.type, value, entry.options);
  if (reason) errors.push(`target.${id}: ${reason}`);
  entries.push(entry);
 }
 if (errors.length) return failure(...errors);
 const snapshots = new Map<string, string | undefined>();
 const written = new Set<string>();
 try {
  for (const entry of entries) {
   const read = readSetting(entry.id, location);
   if (read.ok === false) return read;
   const home = entry.storage === "agent" ? location.agentDir : location.configHome ?? gentlePiConfigHome();
   const files = entry.enforcedBy ? [entry.file, entry.enforcedBy.file] : [entry.file];
   for (const file of files) {
    const path = join(home, file);
    if (snapshots.has(path)) continue;
    try {
     if (!lstatSync(path).isFile()) throw new Error(`${file}: must be a regular non-symlink file`);
     snapshots.set(path, readFileSync(path, "utf8"));
    } catch (error) {
     if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
     snapshots.set(path, undefined);
    }
   }
  }
 } catch (error) { return failure(message(error)); }
 for (const entry of entries) {
  const result = applySetting(entry.id, values[entry.id], location, path => { written.add(path); });
  if (result.ok === true) continue;
  const rollbackErrors: string[] = [];
  for (const path of [...written].reverse()) {
   const original = snapshots.get(path);
   try {
    if (original === undefined) {
     try { unlinkSync(path); } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
    } else writeJsonFileAtomicallySync(path, original);
   } catch (error) { rollbackErrors.push(`Rollback failed for ${path}: ${message(error)}`); }
  }
  return failure(...result.errors, ...(rollbackErrors.length ? rollbackErrors : ["Changes rolled back; nothing saved."]));
 }
 return success({ needsReload: entries.some(entry => entry.needsReload) });
}

/** Read-modify-write through the existing format owner; invalid stored documents are never repaired implicitly. */
export function writeSetting(id: string, value: unknown, location: SettingsLocation): Result<Value> {
	return applySetting(id, value, location, () => {});
}
function applySetting(id: string, value: unknown, location: SettingsLocation, onWritten: (path: string) => void): Result<Value> {
	const entry = SETTINGS_REGISTRY.find(entry => entry.id === id);
	if (!entry) return failure("target: unknown setting");
	const reason = valueError(entry.type, value, entry.options);
	if (reason) return failure(`target.${id}: ${reason}`);
	try {
		if (entry.setter === "writePiSetting") {
			writePiSetting(location.agentDir, entry.keyPath[0] as PiSettingKey, value as Value, onWritten);
			return success(value as Value);
		}
		const home = location.configHome ?? gentlePiConfigHome();
		const document = readDocument(entry, home);
		let parent = document as unknown as Record<string, unknown>;
		for (const key of entry.keyPath.slice(0, -1)) parent = parent[key] as Record<string, unknown>;
		parent[entry.keyPath.at(-1)!] = value;
		if (entry.setter === "writeBannerConfigSync") writeBannerConfigSync(document as BannerConfig, home);
		else writeVisualSettings(document as VisualSettings, { gentlePiConfigHome: home });
		const path = join(home, entry.file);
		onWritten(path);
		// Keep the format owner responsible for validation, normalization and siblings.
		// Only pretty-print its serialized result with the shared atomic text writer.
		writeJsonFileAtomicallySync(path, `${JSON.stringify(JSON.parse(readFileSync(path, "utf8")), null, 2)}\n`);
		return success(value as Value);
	} catch (error) { return failure(message(error)); }
}

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gentlePiConfigHome } from "../../agent-home.ts";
import { BANNER_COLORS, DEFAULT_BANNER_CONFIG, readBannerConfigSync, writeBannerConfigSync, type BannerConfig } from "../../banner-config.ts";
import { CHROME_SURFACE, DENSITY, HEADER_PLACEMENT, STATUS_PLACEMENT, VISUAL_SECTION_KEYS, resolveVisualSettings, writeVisualSettings, type VisualSettings } from "../../visual-customization-policy.ts";
import { failure, success, valueError, type RegistryTarget, type Result, type Value } from "./schema.ts";

export interface SettingsLocation {
	/** Pass the exact agentDir resolved by /qs:settings; never guess a second Pi home. */
	agentDir: string;
	/** Gentle settings are NOT under the agent dir. Override explicitly in tests. */
	configHome?: string;
}
export interface SettingEntry extends RegistryTarget {
	readonly label: string;
	readonly storage: "gentle-config";
	readonly file: "banner.json" | "visual-customization.json";
	readonly keyPath: readonly string[];
	readonly setter: "writeBannerConfigSync" | "writeVisualSettings";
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
/** Fixed capabilities only; model JSON cannot supply file paths, setters, or option lists. */
export const SETTINGS_REGISTRY: readonly SettingEntry[] = Object.freeze([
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
	try { return success(get(readDocument(entry, location.configHome ?? gentlePiConfigHome()), entry.keyPath)); }
	catch (error) { return failure(message(error)); }
}
/** Read-modify-write through the existing format owner; invalid stored documents are never repaired implicitly. */
export function writeSetting(id: string, value: unknown, location: SettingsLocation): Result<Value> {
	const entry = SETTINGS_REGISTRY.find(entry => entry.id === id);
	if (!entry) return failure("target: unknown setting");
	const reason = valueError(entry.type, value, entry.options);
	if (reason) return failure(`target.${id}: ${reason}`);
	try {
		const home = location.configHome ?? gentlePiConfigHome();
		const document = readDocument(entry, home);
		let parent = document as unknown as Record<string, unknown>;
		for (const key of entry.keyPath.slice(0, -1)) parent = parent[key] as Record<string, unknown>;
		parent[entry.keyPath.at(-1)!] = value;
		if (entry.setter === "writeBannerConfigSync") writeBannerConfigSync(document as BannerConfig, home);
		else writeVisualSettings(document as VisualSettings, { gentlePiConfigHome: home });
		return success(value as Value);
	} catch (error) { return failure(message(error)); }
}

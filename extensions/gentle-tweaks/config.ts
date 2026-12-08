// User configuration for gentle-tweaks: `<agentDir>/gentle-tweaks.json`.
// Pure module (no Pi imports) so it can be unit tested with plain node:test.
//
// - Absent file: defaults.
// - Invalid JSON or a non-object document: defaults plus one warning.
// - Unknown keys are ignored; wrongly typed values fall back to their default.
// - `settings.values`, `settings.lists` and `settings.packageFilters` each replace
//   their default object as a whole when present.
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export const CONFIG_FILE = "gentle-tweaks.json";

/** Per-resource filter for a package entry, e.g. `{ extensions: ["-extensions/startup-banner.ts"] }`. */
export type PackageFilter = Record<string, string[]>;

export type SettingsConfig = {
	/** Scalar settings restored when changed or removed. */
	values: Record<string, unknown>;
	/** List settings: missing entries are appended, nothing is removed. */
	lists: Record<string, string[]>;
	/** Filters applied only to package entries already present in settings.json. */
	packageFilters: Record<string, PackageFilter>;
};

export type FooterConfig = { margin: number; rightStatuses: string[] };

export type GentleTweaksConfig = {
	gentleShell: "off" | "keep";
	statusLine: boolean;
	projectWarnings: boolean;
	footer: FooterConfig;
	settings: SettingsConfig;
};

export function defaultConfig(): GentleTweaksConfig {
	return {
		gentleShell: "off",
		statusLine: true,
		projectWarnings: true,
		footer: { margin: 2, rightStatuses: ["qs:odd"] },
		settings: {
			values: { tuiMode: "regular", quietStartup: "header" },
			lists: { extensions: ["-builtin:codemode"] },
			packageFilters: { "npm:gentle-pi": { extensions: ["-extensions/startup-banner.ts"] } },
		},
	};
}

export function resolveAgentDir(env: Record<string, string | undefined> = process.env, home: string = homedir()): string {
	return env.PI_CODING_AGENT_DIR || join(home, ".pi", "agent");
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

const isStringArray = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === "string");

function stringLists(v: Record<string, unknown>): Record<string, string[]> {
	const out: Record<string, string[]> = {};
	for (const [key, list] of Object.entries(v)) {
		if (Array.isArray(list)) out[key] = list.filter((x): x is string => typeof x === "string");
	}
	return out;
}

function packageFilters(v: Record<string, unknown>): Record<string, PackageFilter> {
	const out: Record<string, PackageFilter> = {};
	for (const [source, filter] of Object.entries(v)) {
		if (!isObject(filter)) continue;
		out[source] = Object.fromEntries(Object.entries(filter).filter(([, list]) => isStringArray(list))) as PackageFilter;
	}
	return out;
}

export function mergeConfig(user: unknown): GentleTweaksConfig {
	const config = defaultConfig();
	if (!isObject(user)) return config;
	if (user.gentleShell === "off" || user.gentleShell === "keep") config.gentleShell = user.gentleShell;
	if (typeof user.statusLine === "boolean") config.statusLine = user.statusLine;
	if (typeof user.projectWarnings === "boolean") config.projectWarnings = user.projectWarnings;
	if (isObject(user.footer)) {
		const { margin, rightStatuses } = user.footer;
		if (typeof margin === "number" && Number.isSafeInteger(margin) && margin >= 0) config.footer.margin = margin;
		if (isStringArray(rightStatuses)) config.footer.rightStatuses = [...new Set(rightStatuses)];
	}
	const settings = user.settings;
	if (isObject(settings)) {
		if (isObject(settings.values)) config.settings.values = { ...settings.values };
		if (isObject(settings.lists)) config.settings.lists = stringLists(settings.lists);
		if (isObject(settings.packageFilters)) config.settings.packageFilters = packageFilters(settings.packageFilters);
	}
	return config;
}

export function loadConfig(agentDir: string): { config: GentleTweaksConfig; warning?: string } {
	const file = join(agentDir, CONFIG_FILE);
	let raw: string;
	try {
		raw = readFileSync(file, "utf8");
	} catch (error) {
		if ((error as NodeJS.ErrnoException)?.code === "ENOENT") return { config: defaultConfig() };
		return { config: defaultConfig(), warning: `gentle-tweaks: invalid ${file} (unreadable); using defaults.` };
	}
	let parsed: unknown;
	try {
		parsed = JSON.parse(raw);
	} catch {
		return { config: defaultConfig(), warning: `gentle-tweaks: invalid ${file} (not valid JSON); using defaults.` };
	}
	if (!isObject(parsed)) return { config: defaultConfig(), warning: `gentle-tweaks: invalid ${file} (expected a JSON object); using defaults.` };
	return { config: mergeConfig(parsed) };
}

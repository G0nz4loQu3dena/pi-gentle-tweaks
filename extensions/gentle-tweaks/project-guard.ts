// Pure logic (no Pi imports) to detect when a project's .pi/settings.json overrides the
// user configuration that gentle-tweaks protects. Detection only: it never writes project
// files, which belong to the repository.
//
// Pi's package/extension/skill rules (filters, autoload:false deltas, built-ins) are NOT
// reimplemented here: index.ts asks Pi's own resolver for the effective result without and
// with the project, and this module only compares both results.
import { join } from "node:path";
import type { SettingsConfig } from "./config.ts";

// "npm:gentle-pi@5.1.0" and "npm:gentle-pi" are the same package: compare without the version.
export function packageName(source: unknown): string | undefined {
	if (typeof source !== "string") return undefined;
	if (!source.startsWith("npm:")) return source;
	const spec = source.slice(4);
	const at = spec.lastIndexOf("@");
	return "npm:" + (at > 0 ? spec.slice(0, at) : spec); // at === 0 is a scope (@org/pkg)
}

// Scalar values: in Pi the project value replaces the user value (deep merge).
export function scalarOverrides(project: unknown, wanted: Record<string, unknown>): string[] {
	if (typeof project !== "object" || project === null || Array.isArray(project)) return [];
	const p = project as Record<string, unknown>;
	return Object.entries(wanted)
		.filter(([key, value]) => key in p && JSON.stringify(p[key]) !== JSON.stringify(value))
		.map(([key, value]) => `${key}=${JSON.stringify(p[key])} (yours: ${JSON.stringify(value)})`);
}

export type Resource = { path: string; enabled: boolean };
export type Resolved = { extensions: Resource[]; skills: Resource[] };
// A resource the user disabled, recognized by the end of its resolved path.
export type Target = { kind: keyof Resolved; pathSuffix: string; label: string };

const KINDS: (keyof Resolved)[] = ["extensions", "skills"];
const isKind = (k: string): k is keyof Resolved => (KINDS as string[]).includes(k);
const isExclusion = (x: string) => x.startsWith("-") || x.startsWith("!");

// Directory name a package is installed under, used as the start of its resource paths.
function packageDir(source: string): string {
	const name = packageName(source)!;
	if (name.startsWith("npm:")) return name.slice(4);
	const tail = name.replace(/[/\\]+$/, "").split(/[/\\:]/).pop() ?? name;
	return tail.replace(/@[^@]*$/, "").replace(/\.git$/, "");
}

/** Disabled resources derived from the config: package filter exclusions and "-" list entries. */
export function buildTargets(config: SettingsConfig, home: string): Target[] {
	const fromFilters = Object.entries(config.packageFilters).flatMap(([source, filter]) =>
		Object.entries(filter)
			.filter(([kind]) => isKind(kind))
			.flatMap(([kind, list]) =>
				list.filter(isExclusion).map((x) => {
					const path = x.slice(1);
					return { kind: kind as keyof Resolved, pathSuffix: `${packageDir(source)}/${path}`, label: path };
				}),
			),
	);
	const fromLists = KINDS.flatMap((kind) =>
		(config.lists[kind] ?? [])
			.filter((x) => x.startsWith("-"))
			.map((x) => {
				const raw = x.slice(1);
				return { kind, pathSuffix: raw.startsWith("~/") ? join(home, raw.slice(2)) : raw, label: raw };
			}),
	);
	return [...fromFilters, ...fromLists];
}

const isOn = (list: Resource[] | undefined, suffix: string) =>
	(list ?? []).some((r) => r.enabled && (r.path === suffix || r.path.endsWith("/" + suffix)));

// Warns for every resource disabled without the project and enabled with it.
export function newlyEnabled(base: Resolved, withProject: Resolved, targets: Target[]): string[] {
	return targets
		.filter((t) => !isOn(base[t.kind], t.pathSuffix) && isOn(withProject[t.kind], t.pathSuffix))
		.map((t) => `${t.kind}: re-enables ${t.label}`);
}

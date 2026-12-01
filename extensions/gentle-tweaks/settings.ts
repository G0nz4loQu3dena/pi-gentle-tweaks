// Enforcement of the user's settings.json preferences. Pure module (no Pi imports).
//
// - Values are restored when changed or removed.
// - Lists only gain missing entries; nothing is removed.
// - Package filters only touch entries that already exist: packages are never added.
// - The file is backed up once, before the first write ever, and written atomically.
// - Nothing is written when nothing changed or when the file cannot be read/parsed.
import { chmodSync, constants, copyFileSync, readFileSync, realpathSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { PackageFilter, SettingsConfig } from "./config.ts";
import { packageName } from "./project-guard.ts";

export const BACKUP_SUFFIX = ".pi-gentle-tweaks.bak";

type PackageEntry = { source?: unknown; [key: string]: unknown };

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Returns the entry with the filter applied, or undefined when nothing changes. */
function filterEntry(entry: unknown, filter: PackageFilter): unknown {
	if (typeof entry === "string") {
		const lists = Object.entries(filter).filter(([, list]) => list.length > 0);
		if (!lists.length) return undefined;
		// Object form keeps the source verbatim, including a pinned version.
		return { source: entry, ...Object.fromEntries(lists.map(([key, list]) => [key, [...list]])) };
	}
	if (!isObject(entry)) return undefined;
	let next: PackageEntry | undefined;
	for (const [key, wanted] of Object.entries(filter)) {
		const current = entry[key];
		if (current !== undefined && !Array.isArray(current)) continue; // unknown shape: leave it alone
		// An empty list means "nothing from this package": that is the user's choice, keep it.
		if (Array.isArray(current) && current.length === 0) continue;
		const have = (current as unknown[] | undefined) ?? [];
		const missing = wanted.filter((x) => !have.includes(x));
		if (!missing.length) continue;
		next ??= { ...entry };
		next[key] = [...have, ...missing];
	}
	return next;
}

/** Applies `filters` to package entries already present in `settings.packages`. Never adds packages. */
export function applyPackageFilters(settings: { packages?: unknown }, filters: Record<string, PackageFilter>): boolean {
	if (!Array.isArray(settings.packages)) return false; // absent or unknown shape: nothing to filter
	const wanted = new Map<string, PackageFilter>();
	for (const [source, filter] of Object.entries(filters)) {
		const name = packageName(source);
		if (name) wanted.set(name, filter);
	}
	let changed = false;
	const list = settings.packages.map((entry: unknown) => {
		const source = typeof entry === "string" ? entry : isObject(entry) ? entry.source : undefined;
		const name = packageName(source);
		const filter = name === undefined ? undefined : wanted.get(name);
		if (!filter) return entry;
		const next = filterEntry(entry, filter);
		if (next === undefined) return entry;
		changed = true;
		return next;
	});
	if (changed) settings.packages = list;
	return changed;
}

/** Applies values, package filters and lists to `settings` in place. Returns the changed keys. */
export function applySettingsConfig(settings: Record<string, unknown>, config: SettingsConfig): string[] {
	const changed: string[] = [];
	for (const [key, value] of Object.entries(config.values)) {
		if (JSON.stringify(settings[key]) === JSON.stringify(value)) continue;
		settings[key] = structuredClone(value);
		changed.push(key);
	}
	if (applyPackageFilters(settings, config.packageFilters)) changed.push("packages");
	for (const [key, wanted] of Object.entries(config.lists)) {
		const current = settings[key];
		if (current !== undefined && !Array.isArray(current)) continue; // unknown shape: leave it alone
		const have = (current as unknown[] | undefined) ?? [];
		const missing = wanted.filter((w) => !have.includes(w));
		if (!missing.length) continue;
		settings[key] = [...have, ...missing];
		changed.push(key);
	}
	return changed;
}

/** Resolves symlinks so the write replaces the real file and a symlinked settings.json stays a symlink. */
function writeTarget(file: string): string {
	try {
		return realpathSync(file);
	} catch (error) {
		if ((error as { code?: string })?.code === "ENOENT") return file; // nothing to follow yet
		throw error;
	}
}

/** Backs up `file` once (never overwriting an existing backup) and replaces it atomically. */
export function writeSettingsFile(file: string, settings: unknown): void {
	try {
		// copyFileSync follows a symlink: the backup holds the real content.
		copyFileSync(file, file + BACKUP_SUFFIX, constants.COPYFILE_EXCL);
	} catch (error) {
		const code = (error as { code?: string })?.code;
		if (code !== "EEXIST" && code !== "ENOENT") throw error; // no backup, no write
	}
	const target = writeTarget(file);
	// The temp file lives next to the real target so the rename stays on one filesystem.
	const tmp = `${target}.pi-gentle-tweaks.${process.pid}.tmp`;
	try {
		writeFileSync(tmp, JSON.stringify(settings, null, 2) + "\n", { flag: "wx" });
		try {
			chmodSync(tmp, statSync(target).mode & 0o777);
		} catch {
			// original missing or mode not readable: keep the default mode
		}
		renameSync(tmp, target);
	} catch (error) {
		try {
			unlinkSync(tmp);
		} catch {
			// temp file was never created or already renamed
		}
		throw error;
	}
}

/** Enforces `config` on `<agentDir>/settings.json`. Returns the changed keys (empty when nothing was written). */
export function enforceSettingsFile(agentDir: string, config: SettingsConfig): string[] {
	const file = join(agentDir, "settings.json");
	try {
		const settings: unknown = JSON.parse(readFileSync(file, "utf8"));
		if (!isObject(settings)) return []; // unknown shape: do not touch
		const changed = applySettingsConfig(settings, config);
		if (changed.length) writeSettingsFile(file, settings);
		return changed;
	} catch {
		return []; // unreadable, invalid or not writable: leave the file as it is
	}
}

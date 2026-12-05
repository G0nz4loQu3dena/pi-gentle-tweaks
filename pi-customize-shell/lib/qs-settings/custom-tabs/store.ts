import { randomUUID } from "node:crypto";
import { lstatSync, mkdirSync, readFileSync, readdirSync, renameSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { writeJsonAtomic } from "../../../extensions/history/atomic-write.ts";
import { failure, isRecord, isSlug, success, validateTabSpec, validateValues, type Result, type TabSpec, type ValidationContext, type Value } from "./schema.ts";

export interface HistoryEntry { version: number; request: string; createdAt: string; parent: number | null }
interface Draft { spec: TabSpec; request: string; parent: number | null; createdAt: string }
export interface TabState {
	slug: string;
	current: number | null;
	spec?: TabSpec;
	draft: Draft | null;
	history: HistoryEntry[];
	values: Record<string, Value>;
}
export interface TabListing { slug: string; status: "saved" | "draft" | "broken"; name?: string; error?: string }
const missing = (error: unknown) => (error as NodeJS.ErrnoException)?.code === "ENOENT";
const number = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0;
const message = (error: unknown) => error instanceof Error ? error.message : "tabs: operation failed";

/**
 * The host supplies the SAME resolved agentDir as /qs:settings. Every file is
 * written through the shortcuts store's atomic writer. Version numbers are
 * monotonic across branches; history is oldest-first. `current` is a JSON number.
 * Delete is a tombstone, discard is a null draft: neither destroys saved history.
 * Writes are synchronous and atomic per file, not a cross-process transaction.
 * A partial write fails closed as broken, rather than silently repairing history.
 */
export class CustomTabStore {
	private readonly root: string;
	private readonly agentDir: string;
	private readonly context: ValidationContext;
	constructor(agentDir: string, context: ValidationContext) {
		this.agentDir = resolve(agentDir);
		this.root = join(this.agentDir, "qs-settings", "tabs");
		this.context = context;
	}
	private attempt<T>(action: () => T): Result<T> {
		try { return success(action()); } catch (error) { return failure(message(error)); }
	}
	/** Refuse symlinks inside our owned tree, including tab directories. */
	private safe(path: string): void {
		const parts = relative(this.agentDir, path).split(sep);
		if (parts.includes("..")) throw new Error("tabs: path escapes agent directory");
		let at = this.agentDir;
		for (const part of parts) {
			at = join(at, part);
			try { if (lstatSync(at).isSymbolicLink()) throw new Error(`${at}: symlinks are not supported`); }
			catch (error) { if (!missing(error)) throw error; }
		}
	}
	private directory(slug: string): string {
		if (!isSlug(slug)) throw new Error("slug: must be kebab-case");
		const path = join(this.root, slug); this.safe(path); return path;
	}
	private read(dir: string, file: string, fallback?: unknown): unknown {
		const path = join(dir, file);
		try { this.safe(path); return JSON.parse(readFileSync(path, "utf8")); }
		catch (error) {
			if (missing(error) && fallback !== undefined) return fallback;
			throw new Error(`${file}: ${message(error)}`);
		}
	}
	private write(dir: string, file: string, value: unknown): void {
		const path = join(dir, file); this.safe(path);
		if (!writeJsonAtomic(path, value)) throw new Error(`${file}: atomic write failed`);
	}
	private spec(input: unknown, slug: string, path: string): TabSpec {
		const checked = validateTabSpec(input, this.context);
		if (checked.ok === false) throw new Error(`${path}: ${checked.errors.join("; ")}`);
		if (checked.value.slug !== slug) throw new Error(`${path}.slug: must match tab directory`);
		return checked.value;
	}
	private load(slug: string): TabState {
		const dir = this.directory(slug);
		const deleted = this.read(dir, "deleted.json", false);
		if (typeof deleted !== "boolean") throw new Error("deleted.json: must be a boolean");
		if (deleted) throw new Error("tab: deleted");
		const rawHistory = this.read(dir, "history.json", []);
		if (!Array.isArray(rawHistory)) throw new Error("history.json: must be an array");
		const history: HistoryEntry[] = [];
		const specs = new Map<number, TabSpec>();
		for (const item of rawHistory) {
			if (!isRecord(item) || Object.keys(item).length !== 4 || !["version", "request", "createdAt", "parent"].every(key => Object.hasOwn(item, key))
				|| !number(item.version) || item.version !== history.length + 1
				|| typeof item.request !== "string" || !item.request.trim() || typeof item.createdAt !== "string" || Number.isNaN(Date.parse(item.createdAt))
				|| !(item.parent === null ? history.length === 0 : number(item.parent) && specs.has(item.parent))) throw new Error("history.json: invalid version, request, timestamp or parent");
			specs.set(item.version, this.spec(this.read(dir, `v${item.version}.json`), slug, `v${item.version}.json`));
			history.push(item as unknown as HistoryEntry);
		}
		// An interrupted save may leave a version before its history record.
		// Surface that state instead of ever reusing/overwriting the filename.
		try {
			for (const file of readdirSync(dir)) {
				if (/^v[0-9]+\.json$/.test(file) && !history.some(entry => file === `v${entry.version}.json`)) throw new Error(`${file}: version missing from history.json`);
			}
		} catch (error) { if (!missing(error)) throw error; }
		const current = this.read(dir, "current", null);
		if (!(current === null ? !history.length : number(current) && specs.has(current))) throw new Error("current: must reference a saved version");
		const rawDraft = this.read(dir, "draft.json", null);
		let draft: Draft | null = null;
		if (rawDraft !== null) {
			if (!isRecord(rawDraft) || Object.keys(rawDraft).length !== 4 || !["spec", "request", "parent", "createdAt"].every(key => Object.hasOwn(rawDraft, key))
				|| typeof rawDraft.request !== "string" || !rawDraft.request.trim() || typeof rawDraft.createdAt !== "string" || Number.isNaN(Date.parse(rawDraft.createdAt))
				|| rawDraft.parent !== current) throw new Error("draft.json: invalid request, timestamp or parent");
			draft = { spec: this.spec(rawDraft.spec, slug, "draft.json"), request: rawDraft.request, parent: current as number | null, createdAt: rawDraft.createdAt };
		}
		const spec = current === null ? undefined : specs.get(current as number);
		const rawValues = this.read(dir, "values.json", {});
		const values = spec ? validateValues(spec, rawValues, this.context.registry) : isRecord(rawValues) && Object.keys(rawValues).length === 0 ? success({}) : failure("values: no saved spec");
		if (values.ok === false) throw new Error(`values.json: ${values.errors.join("; ")}`);
		return { slug, current: current as number | null, spec, draft, history, values: values.value };
	}
	readTab(slug: string): Result<TabState> {
		return this.attempt(() => {
			const state = this.load(slug);
			if (!state.spec && !state.draft) throw new Error("tab: not found");
			return state;
		});
	}
	createDraft(input: unknown, request: string): Result<TabState> {
		const checked = validateTabSpec(input, this.context);
		if (checked.ok === false) return checked;
		return this.attempt(() => {
			if (typeof request !== "string" || !request.trim()) throw new Error("request: must be a non-empty string");
			const dir = this.directory(checked.value.slug);
			if (this.read(dir, "deleted.json", false) === true) {
				// Retain deleted history outside the active slug namespace.
				const trash = join(this.root, ".trash"); this.safe(trash);
				mkdirSync(trash, { recursive: true });
				renameSync(dir, join(trash, `${checked.value.slug}-${Date.now()}-${randomUUID()}`));
			}
			const state = this.load(checked.value.slug);
			if (state.current !== null || state.draft) throw new Error("tab: already exists; use changeOnTop");
			return this.putDraft(state, checked.value, request);
		});
	}
	private putDraft(state: TabState, spec: TabSpec, request: string): TabState {
		if (typeof request !== "string" || !request.trim()) throw new Error("request: must be a non-empty string");
		const draft: Draft = { spec, request, parent: state.current, createdAt: new Date().toISOString() };
		this.write(this.directory(state.slug), "draft.json", draft);
		return { ...state, draft };
	}
	changeOnTop(slug: string, input: unknown, request: string): Result<TabState> {
		const checked = validateTabSpec(input, this.context);
		if (checked.ok === false) return checked;
		return this.attempt(() => {
			const state = this.load(slug);
			if (!state.spec) throw new Error("current: no saved version");
			if (state.draft) throw new Error("draft: save or discard before requesting a change");
			if (checked.value.slug !== slug) throw new Error("slug: cannot change an existing tab slug");
			return this.putDraft(state, checked.value, request);
		});
	}
	/** Keep only still-compatible values when moving between specs. No registry target is applied here. */
	private compatibleValues(spec: TabSpec, values: Record<string, Value>): Record<string, Value> {
		return Object.fromEntries(Object.entries(values).filter(([id, value]) => validateValues(spec, { [id]: value }, this.context.registry).ok));
	}
	saveDraft(slug: string): Result<TabState> {
		return this.attempt(() => {
			const state = this.load(slug), draft = state.draft;
			if (!draft) throw new Error("draft: no draft to save");
			const dir = this.directory(slug), version = state.history.length + 1;
			const entry: HistoryEntry = { version, request: draft.request, createdAt: draft.createdAt, parent: draft.parent };
			this.write(dir, `v${version}.json`, draft.spec);
			this.write(dir, "history.json", [...state.history, entry]);
			this.write(dir, "values.json", this.compatibleValues(draft.spec, state.values));
			this.write(dir, "current", version);
			this.write(dir, "draft.json", null);
			return this.load(slug);
		});
	}
	discardDraft(slug: string): Result<void> {
		return this.attempt(() => { this.load(slug); this.write(this.directory(slug), "draft.json", null); });
	}
	private move(slug: string, state: TabState, version: number): TabState {
		if (state.draft) throw new Error("draft: save or discard before changing versions");
		if (!state.history.some(entry => entry.version === version)) throw new Error("version: unknown saved version");
		const dir = this.directory(slug), spec = this.spec(this.read(dir, `v${version}.json`), slug, `v${version}.json`);
		this.write(dir, "values.json", this.compatibleValues(spec, state.values));
		this.write(dir, "current", version);
		return this.load(slug);
	}
	jumpTo(slug: string, version: number): Result<TabState> { return this.attempt(() => this.move(slug, this.load(slug), version)); }
	undo(slug: string): Result<TabState> {
		return this.attempt(() => {
			const state = this.load(slug), parent = state.history.find(entry => entry.version === state.current)?.parent;
			if (parent == null) throw new Error("current: no parent to undo to");
			return this.move(slug, state, parent);
		});
	}
	history(slug: string): Result<HistoryEntry[]> { return this.attempt(() => this.load(slug).history); }
	deleteTab(slug: string): Result<void> {
		// Confirmation belongs to the UI. Tombstone even broken tabs without parsing their contents.
		return this.attempt(() => { this.write(this.directory(slug), "deleted.json", true); });
	}
	listTabs(): TabListing[] {
		try {
			this.safe(this.root);
			return readdirSync(this.root, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name)).flatMap(entry => {
				if (entry.name === ".trash") return [];
				if (!entry.isDirectory() && !entry.isSymbolicLink()) return [];
				try {
					const state = this.load(entry.name);
					if (!state.spec && !state.draft) return [];
					return [{ slug: entry.name, name: state.spec?.name ?? state.draft!.spec.name, status: state.draft ? "draft" : "saved" } as TabListing];
				} catch (error) {
					if (message(error) === "tab: deleted") return [];
					return [{ slug: entry.name, status: "broken", error: message(error) } as TabListing];
				}
			});
		} catch (error) { return missing(error) ? [] : [{ slug: "", status: "broken", error: message(error) }]; }
	}
	readValues(slug: string): Result<Record<string, Value>> { return this.attempt(() => this.load(slug).values); }
	writeValues(slug: string, input: unknown): Result<Record<string, Value>> {
		return this.attempt(() => {
			const state = this.load(slug);
			if (!state.spec) throw new Error("current: no saved version");
			const values = validateValues(state.spec, input, this.context.registry);
			if (values.ok === false) throw new Error(values.errors.join("; "));
			this.write(this.directory(slug), "values.json", values.value);
			return values.value;
		});
	}
}

import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import preferences from "../extensions/qs-preferences.ts";
import { CustomTabStore } from "../lib/qs-settings/custom-tabs/store.ts";
import { SETTINGS_REGISTRY } from "../lib/qs-settings/custom-tabs/registry.ts";
import { validateTabSpec } from "../lib/qs-settings/custom-tabs/schema.ts";

const heading = "## Owner preferences (from /qs:settings)";
const context = { registry: SETTINGS_REGISTRY, installedSkills: ["qscommit"] };
const spec = (fields: any[] = [{ type: "text", id: "commits", label: "Commits", skill: "qscommit" }]) => ({ version: 1, name: "Owner", slug: "owner", description: "Owner choices", kind: "preferences", fields });
function ok(result: any) { assert.equal(result.ok, true, JSON.stringify(result)); return result.value; }
function fixture(t: TestContext, child = false) {
	const dir = mkdtempSync(join(tmpdir(), "qs-preferences-"));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	const store = new CustomTabStore(dir, context);
	const handlers = new Map<string, (...args: any[]) => any>();
	preferences({ on: (name: string, fn: any) => handlers.set(name, fn) } as unknown as ExtensionAPI, { PI_CODING_AGENT_DIR: dir, ...(child ? { GENTLE_PI_AGENTS_CHILD: "1" } : {}) });
	return { dir, store, handlers,
		start: async () => { assert.ok(handlers.has("session_start")); await handlers.get("session_start")!({}, {}); },
		run: async (skills: any[] = [], extra = {}, options: any = { appendSystemPrompt: "golden", skills }) => {
			assert.ok(handlers.has("before_agent_start"));
			const result = await handlers.get("before_agent_start")!({ systemPrompt: "golden", systemPromptOptions: options, ...extra }, {});
			assert.equal(result, undefined); return options;
		},
		save: (input = spec()) => { ok(store.createDraft(input, "initial")); ok(store.saveDraft(input.slug)); },
	};
}

test("no tabs leaves the golden prompt and filesystem unchanged", async t => {
	const f = fixture(t); await f.start();
	assert.deepEqual(await f.run(), { appendSystemPrompt: "golden", skills: [] });
	assert.deepEqual(readdirSync(f.dir), []);
});
test("saved values and defaults produce one exact block; empty values and settings are omitted", async t => {
	const f = fixture(t); f.save(spec([
		{ type: "text", id: "commits", label: "Commits" },
		{ type: "select", id: "detail", label: "Response detail", options: ["concise", "long"], default: "concise" },
		{ type: "text", id: "empty", label: "Empty", default: " " },
	]));
	ok(f.store.writeValues("owner", { commits: "English, Conventional Commits", empty: "" }));
	ok(f.store.createDraft({ version: 1, name: "Shell", slug: "shell", description: "Settings", kind: "settings", fields: [{ type: "toggle", id: "rose", label: "Rose", target: "banner.showRose" }] }, "settings")); ok(f.store.saveDraft("shell"));
	await f.start();
	const options = await f.run();
	assert.equal(options.appendSystemPrompt, `golden\n\n${heading}\n- Commits: English, Conventional Commits\n- Response detail: concise`);
	await f.run([], {}, options); assert.equal(options.appendSystemPrompt.match(/## Owner preferences/g)?.length, 1);
});
test("installed skill uses Pi's resolved SKILL.md path", async t => {
	const f = fixture(t); f.save(); ok(f.store.writeValues("owner", { commits: "English" })); await f.start();
	const path = join(f.dir, "skills/qscommit/SKILL.md");
	assert.equal((await f.run([{ name: "qscommit", filePath: path, description: "Commit" }])).appendSystemPrompt,
		`golden\n\n${heading}\n- Commits: English — skill: qscommit (load ${path} before this kind of work)`);
});
test("uninstalled skill retains its saved preference and names the missing skill", async t => {
	const f = fixture(t); f.save(); ok(f.store.writeValues("owner", { commits: "English" })); await f.start();
	assert.equal((await f.run()).appendSystemPrompt, `golden\n\n${heading}\n- Commits: English (skill qscommit not installed)`);
});
test("drafts, broken and deleted tabs are silently ignored", async t => {
	const f = fixture(t); f.save(); ok(f.store.writeValues("owner", { commits: "English" }));
	writeFileSync(join(f.dir, "qs-settings/tabs/owner/values.json"), "{broken");
	ok(f.store.createDraft({ ...spec(), name: "Draft", slug: "draft" }, "draft"));
	f.save({ ...spec(), name: "Deleted", slug: "deleted" }); ok(f.store.deleteTab("deleted"));
	await f.start(); assert.equal((await f.run()).appendSystemPrompt, "golden");
});
test("a saved tab with a pending draft injects only its saved definition and values", async t => {
	const f = fixture(t); f.save(); ok(f.store.writeValues("owner", { commits: "English" }));
	ok(f.store.changeOnTop("owner", spec([{ type: "text", id: "other", label: "Draft only", default: "Hidden" }]), "edit")); await f.start();
	assert.equal((await f.run()).appendSystemPrompt, `golden\n\n${heading}\n- Commits: English (skill qscommit not installed)`);
});
test("children register nothing; named in-process agents receive nothing", async t => {
	assert.deepEqual([...fixture(t, true).handlers.keys()], []);
	const f = fixture(t); f.save(spec([{ type: "text", id: "detail", label: "Detail", default: "concise" }])); await f.start();
	for (const extra of [{ agentName: "writer" }, { agent: "writer" }, { name: "writer" }, { agent: { name: "writer" } }, { subagent: { name: "writer" } }]) {
		assert.equal((await f.run([], extra)).appendSystemPrompt, "golden");
	}
});
test("session start and reload re-read saved values instead of retaining stale preferences", async t => {
	const f = fixture(t); f.save(); ok(f.store.writeValues("owner", { commits: "First" })); await f.start();
	assert.match((await f.run()).appendSystemPrompt, /Commits: First/);
	ok(f.store.writeValues("owner", { commits: "Second" })); await f.start();
	assert.match((await f.run()).appendSystemPrompt, /Commits: Second/);
	const handlers = new Map<string, any>();
	preferences({ on: (name: string, fn: any) => handlers.set(name, fn) } as unknown as ExtensionAPI, { PI_CODING_AGENT_DIR: f.dir });
	const options = { appendSystemPrompt: "golden", skills: [] };
	await handlers.get("before_agent_start")({ systemPromptOptions: options }, {});
	assert.match(options.appendSystemPrompt, /Commits: Second/);
});
test("block is bounded to 2048 UTF-8 bytes with a deterministic whole-line truncation marker", async t => {
	const f = fixture(t); const value = "界".repeat(160);
	f.save(spec(Array.from({ length: 20 }, (_, i) => ({ type: "text", id: `f${i}`, label: `Field ${i}`, default: value }))));
	await f.start(); const block = (await f.run()).appendSystemPrompt.slice("golden\n\n".length);
	assert.equal(block, `${heading}\n${[0, 1, 2, 3].map(i => `- Field ${i}: ${value}`).join("\n")}\n[Owner preferences truncated]`);
	assert.ok(Buffer.byteLength(block, "utf8") <= 2048);
	assert.equal((await f.run()).appendSystemPrompt, `golden\n\n${block}`);
});
test("historical skill validation is opt-in and still rejects malformed skill references", () => {
	const missing = { ...context, installedSkills: [] };
	assert.deepEqual(validateTabSpec(spec(), missing), { ok: false, errors: ["fields[0].skill: unknown installed skill"] });
	const historical = { ...missing, allowHistoricalSkills: true };
	assert.equal(validateTabSpec(spec(), historical).ok, true);
	for (const skill of [null, 1, "", "   "]) {
		assert.equal(validateTabSpec(spec([{ type: "text", id: "commits", label: "Commits", skill }]), historical).ok, false);
	}
});

test("prompt controls collapse to exactly a heading and one item line", async t => {
 const f = fixture(t); f.save(spec([{ type: "text", id: "detail", label: "Detail" }]));
 ok(f.store.writeValues("owner", { detail: "Value\n## X\r\n\u2028\u0085\u009f\u2029End" }));
 await f.start();
 assert.equal((await f.run()).appendSystemPrompt, `golden\n\n${heading}\n- Detail: Value ## X End`);
});

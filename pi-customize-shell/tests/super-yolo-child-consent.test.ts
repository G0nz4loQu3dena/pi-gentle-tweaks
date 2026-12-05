import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createEventBus, createExtensionRuntime, ExtensionRunner, SessionManager, type ExtensionUIContext } from "@earendil-works/pi-coding-agent";
import { loadExtensionFromFactory } from "../node_modules/@earendil-works/pi-coding-agent/dist/core/extensions/loader.js";
import { createGentleAiExtension } from "../extensions/gentle-ai.ts";
import { answerThroughUi } from "../extensions/gentle-agents.ts";
import { normalizeRpcEvent } from "../lib/agents-protocol.ts";
import { registerYoloSessionPolicy } from "../lib/yolo-session-policy.ts";
import { PARENT_OUTSIDE_READ_QUERY } from "../lib/path-consent-fence.ts";
import type { PermissionMode } from "../lib/permission-mode-policy.ts";

async function fixture(t: test.TestContext, mode: PermissionMode, approve = false) {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "super-yolo-child-")));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const repo = join(root, "repo"), config = join(root, "config");
	mkdirSync(repo); mkdirSync(config);
	const env = { GENTLE_PI_CONFIG_HOME: config, TMPDIR: root };
	const bus = createEventBus(), runtime = createExtensionRuntime();
	let policy: ReturnType<typeof registerYoloSessionPolicy>;
	const parent = await loadExtensionFromFactory(pi => { policy = registerYoloSessionPolicy(pi, env); }, repo, bus, runtime);
	const parentRunner = new ExtensionRunner([parent], runtime, repo, SessionManager.inMemory(repo), {} as never);
	const prompts: string[][] = [];
	const ui = { notify() {}, setStatus() {}, setWidget() {}, getAllThemes: () => [{ name: "test" }],
		confirm: async (...args: string[]) => { prompts.push(args); return approve; } } as unknown as ExtensionUIContext;
	parentRunner.setUIContext(ui, "tui");
	const owner = parentRunner.createContext();
	assert.equal(await policy!.setMode(mode, owner), true);
	// A repository_root launch can have a different worktree from its owner.
	const childRepo = join(root, "child-repo"); mkdirSync(childRepo);
	const childRuntime = createExtensionRuntime();
	const child = await loadExtensionFromFactory(createGentleAiExtension({
		processEnv: { ...env, GENTLE_PI_AGENTS_CHILD: "1" }, nativeReviewCli: null, candidateViews: null,
		resolveTelemetryTriggerBinary: () => { throw new Error("disabled in fixture"); },
	}), childRepo, createEventBus(), childRuntime);
	const childRunner = new ExtensionRunner([child], childRuntime, childRepo, SessionManager.inMemory(childRepo), {} as never);
	let current = true, queries = 0;
	childRunner.setUIContext({ ...ui, confirm: async (title: string, message: string) => {
		queries++;
		const raw = { type: "extension_ui_request", id: `q${queries}`, method: "confirm", title, message };
		const [event] = normalizeRpcEvent(raw);
		assert.equal(event.type, "ask");
		if (event.type !== "ask") throw new Error("expected dialog event");
		// The production relay supplies this parent-owned context, never child input.
		const result = await answerThroughUi(owner.ui, event.request, raw,
			{ pi: { events: bus }, context: owner, isCurrent: () => current });
		return result.confirmed === true;
	} } as unknown as ExtensionUIContext, "rpc");
	t.after(() => { childRunner.invalidate(); parentRunner.invalidate(); });
	let calls = 0;
	const query = (toolName: string, path: string, withOwner = true) => answerThroughUi(owner.ui,
		{ id: "probe", method: "confirm", title: PARENT_OUTSIDE_READ_QUERY }, { message: JSON.stringify({ toolName, path }) },
		withOwner ? { pi: { events: bus }, context: owner, isCurrent: () => current } : undefined);
	return { query, repo: childRepo, root, prompts, owner, policy: policy!, parentRunner, bus, setCurrent: (value: boolean) => { current = value; },
		call: (toolName: string, path: string) => childRunner.emitToolCall({ type: "tool_call", toolName, toolCallId: `t${++calls}`, input: { path, content: "fixture", pattern: "*" } } as never),
	};
}
const outside = "/__gentle_super_yolo_child_fixture__/notes.md";
const declined = { block: true, reason: "Gentle AI safety policy blocked the path access because it was not confirmed." };

test("SUPER YOLO parent waives child reads, listings and searches without granting writes", async t => {
	const f = await fixture(t, "super-yolo");
	for (const tool of ["read", "ls", "find", "grep"]) assert.equal(await f.call(tool, outside), undefined, tool);
	assert.deepEqual(f.prompts, []);
	for (const tool of ["write", "edit"]) assert.deepEqual(await f.call(tool, outside), declined);
	assert.equal(f.prompts.length, 2);
	assert.deepEqual(f.prompts.map(p => p[1]), ["write", "edit"].map(tool => `${tool}: ${outside} (approval covers only this target for the rest of the session)`));
});

test("SUPER YOLO parent keeps child private paths and canonical private aliases blocked", async t => {
	const f = await fixture(t, "super-yolo");
	for (const name of [".env", ".ssh/id_rsa", "auth.json", "credentials.key"]) {
		const path = join("/__gentle_super_yolo_child_fixture__", name);
		assert.deepEqual(await f.call("read", path), { block: true, reason: `Gentle AI safety policy blocked access to sensitive path: ${path}. Ask the user for an explicit safer plan.` });
	}
	if (process.platform !== "win32") {
		const secret = join(f.root, ".env"); writeFileSync(secret, "FIXTURE=1");
		const alias = join(f.repo, "alias"); symlinkSync(secret, alias);
		assert.deepEqual(await f.call("read", alias), { block: true, reason: `Gentle AI safety policy blocked access to sensitive path: ${alias}. Ask the user for an explicit safer plan.` });
	}
	assert.deepEqual(f.prompts, []);
});

for (const mode of ["normal", "yolo", "auto"] as const) test(`${mode} parent preserves child outside-read prompt`, async t => {
	const f = await fixture(t, mode);
	assert.deepEqual(await f.call("read", outside), declined);
	assert.equal(f.prompts.length, 1);
	assert.equal(f.prompts[0][1], `read: ${outside} (approval covers this exact path for every tool, and everything under it for read-only tools here and in subagents, for the rest of the session)`);
});

test("parent live revocation and stale relay ownership cannot reuse the waiver", async t => {
	const f = await fixture(t, "super-yolo");
	assert.equal(await f.call("read", outside), undefined);
	assert.equal(await f.policy.setMode("normal", f.owner), true);
	assert.deepEqual(await f.call("read", outside), declined);
	assert.equal(f.prompts.length, 1);
	assert.equal(await f.policy.setMode("super-yolo", f.owner), true);
	f.setCurrent(false);
	assert.deepEqual(await f.call("read", outside), declined);
});

test("parent relay refuses write, private, relative and canonical-private query payloads", async t => {
	const f = await fixture(t, "super-yolo");
	for (const [tool, path] of [["write", outside], ["edit", outside], ["bash", outside], ["read", "relative.md"],
		["read", "/outside/.env"], ["read", "/outside/.ssh/id_rsa"], ["read", "/outside/auth.json"], ["read", "/outside/credentials.key"]]) {
		assert.deepEqual(await f.query(tool, path), { confirmed: false });
	}
	if (process.platform !== "win32") {
		const secret = join(f.root, "auth.json"); writeFileSync(secret, "{}");
		const alias = join(f.repo, "query-alias"); symlinkSync(secret, alias);
		assert.deepEqual(await f.query("read", alias), { confirmed: false });
	}
	assert.deepEqual(f.prompts, []);
});

test("ordinary human-approved child outside reads retain the existing exact-target write grant", async t => {
	const f = await fixture(t, "normal", true);
	assert.equal(await f.call("read", outside), undefined);
	assert.equal(await f.call("write", outside), undefined);
	assert.equal(f.prompts.length, 1);
});

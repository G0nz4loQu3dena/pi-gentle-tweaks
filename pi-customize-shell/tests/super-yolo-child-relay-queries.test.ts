// Direct parent-relay abuse cases live alongside the end-to-end child tests.
import assert from "node:assert/strict";
import test from "node:test";
import { answerThroughUi } from "../extensions/gentle-agents.ts";
import { PARENT_OUTSIDE_READ_QUERY } from "../lib/path-consent-fence.ts";

test("a child cannot self-authorize a standing-read query without a parent owner", async () => {
	let prompts = 0;
	const ui = { confirm: async () => { prompts++; return true; } } as never;
	for (const message of [JSON.stringify({ toolName: "read", path: "/outside/notes.md", mode: "super-yolo" }), "malformed"]) {
		assert.deepEqual(await answerThroughUi(ui, { id: "probe", method: "confirm", title: PARENT_OUTSIDE_READ_QUERY }, { message }), { confirmed: false });
	}
	assert.equal(prompts, 0);
});

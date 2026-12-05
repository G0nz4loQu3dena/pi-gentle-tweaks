import { getAgentDir, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { appendSystemPromptOnce } from "../lib/append-system-prompt.ts";
import { isRecord } from "../lib/qs-settings/custom-tabs/schema.ts";
import { readPreferences, renderPreferences } from "../lib/qs-settings/preferences/prompt.ts";

// Mirror the host's named-agent shapes, as gentle-ai does: in-process agents
// share the extension instance but must not inherit the owner's preferences.
function isNamedAgent(event: unknown): boolean {
	if (!isRecord(event)) return false;
	return [event.agentName, event.agent, event.name,
		isRecord(event.agent) ? event.agent.name : undefined,
		isRecord(event.subagent) ? event.subagent.name : undefined,
	].some(name => typeof name === "string" && !!name.trim());
}

export default function preferences(pi: ExtensionAPI, env: NodeJS.ProcessEnv = process.env): void {
	if (env.GENTLE_PI_AGENTS_CHILD === "1") return;
	const agentDir = env === process.env ? getAgentDir() : env.PI_CODING_AGENT_DIR || getAgentDir();
	let snapshot: ReturnType<typeof readPreferences> | undefined;
	// New sessions (and a freshly loaded extension after /reload) never reuse
	// previous values. Resolve skill paths later, when Pi supplies its skills.
	pi.on("session_start", () => { snapshot = readPreferences(agentDir); });
	pi.on("before_agent_start", event => {
		if (isNamedAgent(event) || !event.systemPromptOptions) return;
		snapshot ??= readPreferences(agentDir);
		const skills = event.systemPromptOptions.skills ?? [];
		appendSystemPromptOnce(event.systemPromptOptions, renderPreferences(snapshot, skills));
	});
}

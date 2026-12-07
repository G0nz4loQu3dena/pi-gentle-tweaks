import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { COMMON_ENGRAM_TOOLS, toolDiet } from "../lib/tool-diet.ts";

/** Lifecycle hooks run after extension registration; repeat at the message
 * boundary for Engram versions that register their tools during startup. */
export default function (pi: ExtensionAPI, env: NodeJS.ProcessEnv = process.env): void {
 const apply = toolDiet(pi, name => name.startsWith("mem_") && !COMMON_ENGRAM_TOOLS.has(name));
 const refresh = () => apply(env.QS_ENGRAM_ALL_TOOLS !== "1");
 pi.on("session_start", refresh);
 pi.on("before_agent_start", refresh);
}

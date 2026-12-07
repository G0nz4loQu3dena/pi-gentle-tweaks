import assert from "node:assert/strict";
import test from "node:test";
import { createGentleAiExtension } from "../extensions/gentle-ai.ts";
import agents from "../extensions/gentle-agents.ts";
import choice from "../extensions/ask-user-choice.ts";
import design from "../extensions/gentle-design.ts";

const tools=new Map<string,any>();
const pi:any={on(){},registerCommand(){},registerTool(t:any){tools.set(t.name,t)},registerShortcut(){},registerMessageRenderer(){},registerEntryRenderer(){},events:{on(){},emit(){}}};
createGentleAiExtension({nativeReviewCli:null,processEnv:{}})(pi);agents(pi);choice(pi);design(pi);
const cases = [
 ["orchestrator_session_id", ["never retain old task state", "keep it current as tasks change", "Existing Pi names and human renames are preserved"]],
 ["orchestrator_list", ["other", "doing classified work"]],
 ["ask_user_choice", ["single-select", "ordered"]],
 ["gentle_design", ["system board", "records it as chosen"]],
] as const;
for (const [name, phrases] of cases) test(`${name}: trimmed description retains qualifiers`, () => {
 for(const phrase of phrases)assert.ok(tools.get(name).description.includes(phrase),phrase);
});
test("gentle_review input retains escalation meaning and rejection contract",()=>{
 const description=tools.get("gentle_review").parameters.properties.input.description;
 for(const phrase of ["so the tier and consent read high", "any other shape is rejected, and omitting it means no escalation"])assert.ok(description.includes(phrase),phrase);
});

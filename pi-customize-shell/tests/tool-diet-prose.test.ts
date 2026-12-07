import assert from "node:assert/strict";
import test from "node:test";
import { createGentleAiExtension } from "../extensions/gentle-ai.ts";
import gentleAgents from "../extensions/gentle-agents.ts";
import gentleDesign from "../extensions/gentle-design.ts";
import gentleGuide from "../extensions/gentle-guide.ts";
import gentleTodo from "../extensions/gentle-todo.ts";
import choice from "../extensions/ask-user-choice.ts";
import question from "../extensions/ask-user-question.ts";

test("tool prose stays compact without changing schemas or required guidance",()=>{
 const tools=new Map<string,any>();
 const pi:any={on(){},registerCommand(){},registerTool(t:any){tools.set(t.name,t)},registerShortcut(){},registerMessageRenderer(){},registerEntryRenderer(){},events:{on(){},emit(){}}};
 createGentleAiExtension({nativeReviewCli:null,processEnv:{}})(pi);gentleAgents(pi);gentleDesign(pi);gentleGuide(pi);gentleTodo(pi,{});choice(pi);question(pi);
 for(const [name,max]of [["orchestrator_session_id",750],["gentle_design",500],["gentle_guide",210],["todo",80],["ask_user_question",95],["ask_user_choice",125]] as const)assert.ok(tools.get(name).description.length<=max,`${name}: ${tools.get(name).description.length} > ${max}`);
 assert.ok(tools.get("gentle_review").parameters.properties.input.description.length<=1150);
 assert.match(tools.get("subagent_run").parameters.properties.repository_root.description,/interactive session-scoped consent/);
 assert.match(tools.get("gentle_review_run").description,/input-required \(correction plan; with its findings and the non-blocking findings when the provider reports the non-blocking ones\)/);
});

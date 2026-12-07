import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createGentleAiExtension, __testing } from "../extensions/gentle-ai.ts";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const review = ["gentle_review", "gentle_review_run", "gentle_review_capture", "gentle_review_capture_group", "gentle_review_scope", "gentle_review_future"];
function recorder() {
 const hooks = new Map<string, Function[]>(), commands = new Map<string, any>(), tools = new Map<string, any>();
 const registered = ["read", review[0], "bash", ...review.slice(1), "unrelated", "user-disabled"];
 let active = registered.filter(n=>n!=="user-disabled");
 const pi: any = { on(n:string,h:Function){hooks.set(n,[...hooks.get(n)??[],h]);}, events:{on(){},emit(){}},registerCommand(n:string,c:any){commands.set(n,c)},registerShortcut(){},registerTool(t:any){tools.set(t.name,t)},registerMessageRenderer(){},getActiveTools:()=>active,getAllTools:()=>[...new Set([...registered,...active,...tools.keys()])].map(name=>({name})),setActiveTools(a:string[]){for(const n of a)if(!registered.includes(n))registered.push(n);active=a} };
 return {pi,commands,tools,active:()=>active,async emit(n:string,e:any,ctx:any){for(const h of hooks.get(n)??[])await h(e,ctx)}};
}
for(const mode of ["on","lite"])for(const rdd of ["on","off"])test(`${mode}/RDD ${rdd}: review declarations and restoring on`,async t=>{
 const home=mkdtempSync(join(tmpdir(),"tool-diet-"));t.after(()=>rmSync(home,{recursive:true,force:true}));
 __testing.clearRddStatusMemoForTesting();
 const h=recorder();const env={GENTLE_PI_CONFIG_HOME:home,GENTLE_PI_AGENT_HOME:home,PI_CODING_AGENT_DIR:home,GENTLE_AI_TELEMETRY:"0"};
 createGentleAiExtension({processEnv:env,nativeReviewCli:{reviewMode:async()=>({operation:"status",scope:"clone",status:{global:rdd,cloneLocal:"",effective:rdd,source:"global"}})} as any})(h.pi);
 const ctx:any={cwd:home,hasUI:false,mode:"print",ui:{notify(){},setStatus(){}},sessionManager:{getSessionId:()=>home,getBranch:()=>[],getCwd:()=>home}};
 await h.commands.get("qs:odd").handler(mode,ctx);
 await h.emit("before_agent_start",{systemPromptOptions:{appendSystemPrompt:""}},ctx);
 for(const name of review)assert.equal(h.active().includes(name),mode==="on"&&rdd==="on",name);
 assert.ok(h.active().includes("unrelated"));
 if(rdd==="on") {await h.commands.get("qs:odd").handler("on",ctx);await h.emit("before_agent_start",{systemPromptOptions:{appendSystemPrompt:""}},ctx);for(const name of review)assert.ok(h.active().includes(name),name);}
});

test("Engram subset is applied after late registration, preserves other tools; opt-out restores removed tools",async()=>{
 const { default: extension } = await import("../extensions/qs-tool-diet.ts");
 const h=recorder();const env:NodeJS.ProcessEnv={}; extension(h.pi as ExtensionAPI,env);
 const names=["mem_search","mem_save","mem_update","mem_get_observation","mem_context","mem_session_summary","mem_doctor","mem_session_end","mem_judge"];
 h.pi.setActiveTools([...h.active(),...names]);
 const ctx:any={};await h.emit("before_agent_start",{},ctx);
 assert.deepEqual(h.active().filter(n=>n.startsWith("mem_")),names.slice(0,6));assert.ok(h.active().includes("unrelated"));
 env.QS_ENGRAM_ALL_TOOLS="1";await h.emit("before_agent_start",{},ctx);
 for(const name of names)assert.ok(h.active().includes(name),name);
 env.QS_ENGRAM_ALL_TOOLS="0";await h.emit("before_agent_start",{},ctx);assert.deepEqual(h.active().filter(n=>n.startsWith("mem_")),names.slice(0,6));
});

test("on → lite → on → RDD off → lite → on preserves registered order and user deactivation",async t=>{
 const home=mkdtempSync(join(tmpdir(),"tool-order-"));t.after(()=>rmSync(home,{recursive:true,force:true}));
 const h=recorder();let rdd="on";
 // A user-deactivated review tool must stay inactive even when review returns.
 h.pi.setActiveTools(h.active().filter(n=>n!=="gentle_review_future"));
 const env={GENTLE_PI_CONFIG_HOME:home,GENTLE_PI_AGENT_HOME:home,PI_CODING_AGENT_DIR:home,GENTLE_AI_TELEMETRY:"0"};
 createGentleAiExtension({processEnv:env,nativeReviewCli:{reviewMode:async()=>({operation:"status",scope:"clone",status:{global:rdd,cloneLocal:"",effective:rdd,source:"global"}})}} as any)(h.pi);
 const ctx:any={cwd:home,hasUI:false,mode:"print",ui:{notify(){},setStatus(){}},sessionManager:{getSessionId:()=>home,getBranch:()=>[],getCwd:()=>home}};
 const fresh=[...h.active()];
 const step=async(mode:string,status:string)=>{
  rdd=status;__testing.clearRddStatusMemoForTesting();
  await h.commands.get("qs:odd").handler(mode,ctx);
  await h.emit("before_agent_start",{systemPromptOptions:{appendSystemPrompt:""}},ctx);
  assert.deepEqual(h.active(),mode==="on"&&status==="on"?fresh:fresh.filter(n=>!review.includes(n)));
  assert.ok(!h.active().includes("user-disabled"));
  assert.ok(!h.active().includes("gentle_review_future"));
 };
 await step("on","on");await step("lite","on");await step("on","on");
 await step("on","off");await step("lite","off");await step("on","on");
});

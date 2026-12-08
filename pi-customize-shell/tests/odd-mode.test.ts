import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import childProcess from "node:child_process";
import { syncBuiltinESMExports } from "node:module";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { createGentleAiExtension } from "../extensions/gentle-ai.ts";
import gentleTodo from "../extensions/gentle-todo.ts";
import { renderShellBar, renderShellStatusBar, buildShellHeaderModel, renderShellHeaderBar } from "../lib/shell-bar.ts";
import { writeFileSync } from "node:fs";
import { effectiveKey, keymapOwner, commandKeymapId } from "../lib/keymaps.ts";

const root = mkdtempSync(join(tmpdir(), "odd-mode-"));
after(() => rmSync(root, { recursive: true, force: true }));
let serial = 0;
function harness(envExtra: Record<string, string> = {}, config?: string, nativeReviewCli: any = null) {
 const home = config ?? join(root, String(++serial)); mkdirSync(home, { recursive: true });
 const env = { GENTLE_PI_CONFIG_HOME: home, PI_CODING_AGENT_DIR: home, GENTLE_PI_AGENT_HOME: home, GENTLE_AI_TELEMETRY: "0", ...envExtra };
 const handlers = new Map<string, Function[]>(), commands = new Map<string, any>(), shortcuts = new Map<string, any>(), tools = new Map<string, any>();
 const notices: string[] = [], sent: any[] = [], statuses = new Map<string, string>();
 const pi: any = { on(n: string, h: Function) { handlers.set(n, [...handlers.get(n) ?? [], h]); }, events: { on() {}, emit() {} }, registerCommand(n: string, c: any) { commands.set(n,c); }, registerShortcut(n: string,c: any) { shortcuts.set(n,c); }, registerTool(t: any) { tools.set(t.name,t); }, registerMessageRenderer() {}, sendMessage(m: any) { sent.push(m); }, getActiveTools: () => ["read", "edit", "bash", "write"] };
 createGentleAiExtension({ nativeReviewCli, processEnv: env, resolveTelemetryTriggerBinary: () => join(home,"absent") })(pi as ExtensionAPI);
 let idle = true;
 const ctx: any = { cwd: home, mode: "tui", hasUI: true, isIdle: () => idle, getContextUsage: () => ({ tokens: 200000, contextWindow: 250000 }), ui: { notify(m: string) { notices.push(m); }, setStatus(k: string,v: string) { statuses.set(k,v); }, setWidget() {} }, sessionManager: { getSessionId: () => home, getBranch: () => [], getCwd: () => home } };
 async function emit(n: string,e: any = {}) { const out = []; for (const h of handlers.get(n) ?? []) out.push(await h(e,ctx)); return out; }
 async function prompt(extra: any = {}) { const e = { systemPrompt: "base", systemPromptOptions: { appendSystemPrompt: "" }, ...extra }; await emit("before_agent_start", e); return e.systemPromptOptions.appendSystemPrompt; }
 return { home, env, pi, ctx, handlers, commands, shortcuts, notices, sent, statuses, tools, emit, prompt, busy() { idle=false; } };
}
async function odd(h: ReturnType<typeof harness>, arg = "") { assert.ok(h.commands.has("qs:odd"), "public /qs:odd command registered"); await h.commands.get("qs:odd").handler(arg,h.ctx); }

test("on remains byte-identical; lite is compact with persona/language/safety but no routing or index", async t => {
 const h=harness(); const on=await h.prompt(); await odd(h,"lite"); const lite=await h.prompt();
 assert.match(on,/Run these steps in this order/);
 assert.match(lite,/ODD lite/); assert.match(lite,/Current persona mode: gentleman/); assert.match(lite,/same language the user writes in/);
 for (const s of ["private", "protected", "publishing", "destructive", "inline", "relevant check once", "no feature documents", "no Engram task mirrors", "no automatic", "genuine decisions"]) assert.ok(lite.includes(s),s);
 for (const s of ["Run these steps in this order", "Receipt-driven development:", "orchestrator-verification.md", "Lazy", "review execution contract"]) assert.ok(!lite.includes(s),s);
 assert.ok(Buffer.byteLength(lite)<6000); t.diagnostic(`injected on ${Buffer.byteLength(on)} B; lite ${Buffer.byteLength(lite)} B`);
 await odd(h,"on"); assert.equal(await h.prompt(),on);
});
for (const mode of ["on", "lite"]) test(`${mode}: long generated scripts and documents use files and targeted edits`, async () => {
 const h = harness(); await odd(h, mode); const prompt = await h.prompt();
 const rule = "For long generated scripts or documents (more than ~150 lines), write them to a file once, then use targeted edits; never regenerate the whole file to change a part. Run long scripts from the file.";
 assert.equal(prompt.split(rule).length - 1, 1, "the complete script-editing rule is injected exactly once");
});

test("lite review requests require switching on first", async () => {
 const h=harness(); await odd(h,"lite"); const lite=await h.prompt();
 assert.ok(lite.includes("review tools are unavailable"));
 assert.ok(lite.includes("switch with /qs:odd on (alt+o) first"));
 assert.ok(!lite.includes("no review lifecycle unless the user asks"));
});

test("toggle, key cycle, status and persistence; invalid arguments do not change storage", async () => {
 const h=harness(); await odd(h,"status"); assert.equal(h.notices.at(-1),"ODD");
 await odd(h); assert.equal(h.notices.at(-1),"ODD lite — applies from the next message");
 const saved=readFileSync(join(h.home,"odd-mode.json"),"utf8");
 await odd(h,"bad"); assert.equal(h.notices.at(-1),"Usage: /qs:odd [lite|on|status]. ODD unchanged."); assert.equal(readFileSync(join(h.home,"odd-mode.json"),"utf8"),saved); assert.equal(h.sent.length,0);
 const fresh=harness({},h.home); assert.match(await fresh.prompt(),/ODD lite/);
 assert.ok(fresh.shortcuts.has("alt+o")); await fresh.shortcuts.get("alt+o").handler(fresh.ctx); assert.doesNotMatch(await fresh.prompt(),/## ODD lite/);
 await fresh.shortcuts.get("alt+o").handler(fresh.ctx); assert.match(await fresh.prompt(),/ODD lite/); assert.equal(fresh.statuses.get("qs:odd"),"ODD lite");
});
test("primary startup publishes persisted status and toggles update it immediately", async () => {
 const h=harness(); await h.emit("session_start"); assert.equal(h.statuses.get("qs:odd"),"ODD");
 await odd(h,"lite"); assert.equal(h.statuses.get("qs:odd"),"ODD lite");
 const fresh=harness({},h.home); await fresh.emit("session_start"); assert.equal(fresh.statuses.get("qs:odd"),"ODD lite");
 await fresh.shortcuts.get("alt+o").handler(fresh.ctx); assert.equal(fresh.statuses.get("qs:odd"),"ODD");
 const child=harness({GENTLE_PI_AGENTS_CHILD:"1"}); await child.emit("session_start"); assert.equal(child.statuses.has("qs:odd"),false);
});

test("busy toggle preserves current run and applies at next before_agent_start", async () => {
 const h=harness(); await h.prompt(); h.busy(); await h.shortcuts.get("alt+o").handler(h.ctx);
 const event={ toolName:"bash", toolCallId:"c", input:{command:"git commit -m test"}, content:[{type:"text",text:"ok"}], isError:false };
 // A mode switch does not replace the current prompt or start another turn.
 assert.equal(h.sent.length,0); assert.equal(h.notices.at(-1),"ODD lite — applies from the next message");
 const current=await h.emit("tool_result",{...event,toolName:"read",input:{path:join(h.home,"file")}});
 assert.ok(current.some(r=>r?.content?.some((c:any)=>c.text?.includes("Context backstop:"))),"busy toggle keeps current on-run steering");
 assert.match(await h.prompt(),/ODD lite/);
 const result=await h.emit("tool_result",event); assert.ok(result.every(r=>r===undefined));
 const settle=await h.emit("agent_before_settle",{outcome:"completed",entries:[],context:{contextMessages:[{role:"assistant",content:[{type:"text",text:"Risk: item 3"}]}]}});
 assert.ok(!settle.some(r=>r?.continue)); assert.equal(h.sent.length,0);
});
test("lite suppresses todo prompt and nags but keeps the public todo tool", async () => {
 const h=harness(); gentleTodo(h.pi,h.env); await odd(h,"lite"); const prompt=await h.prompt(); assert.doesNotMatch(prompt,/## Todo list/);
 const todo=h.tools.get("todo"); assert.ok(todo); await todo.execute("t",{action:"write",tasks:[{title:"Check"}]},undefined,undefined,h.ctx);
 for(let i=0;i<5;i++) await h.emit("turn_end",{toolResults:[],message:{role:"assistant",content:[{type:"toolCall"}]}});
 await h.emit("context_with_system",{messages:[]}); assert.ok(!h.sent.some(m=>m.customType==="gentle-todo-reminder"));
 await odd(h,"on"); assert.match(await h.prompt(),/## Todo list/); await h.emit("context_with_system",{messages:[]}); assert.ok(h.sent.some(m=>m.customType==="gentle-todo-reminder"));
});
for(const child of ["child","named"]) test(`${child} prompt unaffected by lite`,async()=>{
 const h=harness(child==="child"?{GENTLE_PI_AGENTS_CHILD:"1"}:{});
 if(child==="child") assert.ok(!h.commands.has("qs:odd")); else await odd(h,"lite");
 assert.equal(await h.prompt(child==="named"?{agentName:"worker"}:{}),"");
});
test("footer places ODD mode beside the model without duplicating status",()=>{
 const model:any={cwd:"project",branch:null,dirty:0,modelId:"model",effort:undefined,contextPercent:0,contextWindow:100000,costTotal:0,subscription:false,statuses:["ODD lite"]};
 const theme:any={fg:(_r:string,t:string)=>t,bold:(t:string)=>t};
 const line=renderShellBar(model,theme,200).join("\n"); assert.match(line,/model ODD lite/); assert.equal(line.split("ODD lite").length,2);
 assert.match(renderShellStatusBar(model,theme,200).rows.join("\n"),/model ODD lite/);
 assert.equal(buildShellHeaderModel(model).oddStatus,"ODD lite");
 assert.match(renderShellHeaderBar(buildShellHeaderModel(model),theme,200).text,/model ODD lite/);
});

test("lite omits the mirrored review contract even when the native provider is available",async t=>{
 let reads=0;
 const h=harness({},undefined,{reviewMode:async()=>{reads++;return {operation:"status",scope:"clone",status:{global:"on",cloneLocal:"",effective:"on",source:"global"}};}});
 gentleTodo(h.pi,h.env);
 const on=await h.prompt(); assert.match(on,/Gentle AI review execution contract/); const before=reads;
 await odd(h,"lite"); const lite=await h.prompt(); assert.equal(reads,before); assert.ok(Buffer.byteLength(lite)<6000); assert.doesNotMatch(lite,/## Todo list/); assert.doesNotMatch(lite,/Gentle AI review execution contract|Receipt-driven development:|Lazy asset paths/);
 t.diagnostic(`native-available injected on ${Buffer.byteLength(on)} B; lite ${Buffer.byteLength(lite)} B`);
});
for(const mode of ["on","lite"]) test(`${mode}: exploration and verifier steering honor mode`,async()=>{
 const h=harness(); await odd(h,mode); await h.prompt(); h.busy();
 for(let i=0;i<4;i++) {
  const event={toolCallId:`read-${i}`,toolName:"read",input:{path:join(h.home,"source.ts")}};
  await h.emit("tool_call",event); await h.emit("tool_result",{...event,isError:false,content:[{type:"text",text:"source"}]});
 }
 assert.equal(h.sent.filter(m=>m.customType==="gentle-pi.exploration-budget").length,mode==="on"?1:0);
 const settled=await h.emit("agent_before_settle",{outcome:"completed",entries:[],context:{contextMessages:[{role:"assistant",content:[{type:"text",text:"Risk: item 3 (contract)"}]}]}});
 assert.equal(settled.some(r=>r?.continue),mode==="on");
});
test("default shortcut is in the shared collision catalog and saved /qs:settings bindings replace it",async()=>{
 assert.equal(effectiveKey("odd",{}),"alt+o"); assert.equal(commandKeymapId("qs:odd"),"odd"); assert.equal(keymapOwner("alt+o",{},{}),"odd");
 const h=harness(); writeFileSync(join(h.home,"qs-settings-shortcuts.json"),JSON.stringify({schema:1,bindings:{"qs:odd":"ctrl+alt+o"}}));
 const fresh=harness({},h.home); assert.ok(!fresh.shortcuts.has("alt+o"));
});
for(const mode of ["on","lite"]) test(`${mode}: commit slice notices honor mode without making a commit`,async()=>{
 const h=harness(); await odd(h,mode); await h.prompt();
 const original=childProcess.execFile;
 try {
  childProcess.execFile=((_file:any,args:any,_options:any,callback:any)=>{
   const output=args[0]==="symbolic-ref"?(args.includes("HEAD")?"feature":"origin/main"):args[0]==="merge-base"?"base":args[0]==="rev-list"?"1":args[0]==="diff"?"2\t0\tsource.ts\0":"";
   callback(null,output,""); return {};
  }) as any;
  syncBuiltinESMExports();
  const result=await h.emit("tool_result",{toolCallId:"commit",toolName:"bash",input:{command:"git commit -m requested"},isError:false,content:[{type:"text",text:"committed"}]});
  assert.equal(result.some(r=>r?.content?.some((c:any)=>c.text?.includes("Commit slice:"))),mode==="on");
 } finally { childProcess.execFile=original; syncBuiltinESMExports(); }
});
test("a busy toggle between extension handlers uses one message-boundary snapshot",async()=>{
 const h=harness();
 h.pi.on("before_agent_start",async()=>odd(h,"lite")); gentleTodo(h.pi,h.env);
 const first=await h.prompt(); assert.match(first,/Run these steps in this order/); assert.match(first,/## Todo list/);
 const next=await h.prompt(); assert.match(next,/ODD lite/); assert.doesNotMatch(next,/## Todo list/);
});
test("lite retains read safety guards and the reply-language anchor",async()=>{
 const h=harness(); await odd(h,"lite"); await h.prompt();
 const blocked=await h.emit("tool_call",{toolCallId:"secret",toolName:"read",input:{path:join(h.home,".env")}});
 assert.ok(blocked.some(r=>r?.block));
 await h.emit("input",{text:"Please fix this",source:"interactive"});
 const messages=[{role:"system",content:"prompt",timestamp:0},{role:"user",content:[{type:"text",text:"Please fix this"}],timestamp:1},{role:"custom",customType:"gentle-agents.result",content:"Subagent finished.",timestamp:2}];
 await h.emit("context",{messages:messages.slice(1)});
 const result=await h.emit("context_with_system",{messages});
 assert.ok(result.some(r=>JSON.stringify(r)?.includes("reply-language")));
});

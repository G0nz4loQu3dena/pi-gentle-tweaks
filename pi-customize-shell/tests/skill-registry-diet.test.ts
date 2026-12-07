import assert from "node:assert/strict";
import test from "node:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import registry from "../extensions/skill-registry.ts";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

test("same-name owner roots are listed once, preferring Pi's advertised copy",async t=>{
 const root=mkdtempSync(join(tmpdir(),"skills-diet-")); const home=process.env.HOME;process.env.HOME=root;t.after(()=>{if(home===undefined)delete process.env.HOME;else process.env.HOME=home;rmSync(root,{recursive:true,force:true});});
 const local=join(root,".claude/skills/duplicate/SKILL.md"),listed=join(root,".agents/skills/duplicate/SKILL.md");
 for(const path of [local,listed]){mkdirSync(dirname(path),{recursive:true});writeFileSync(path,"---\nname: duplicate\ndescription: Trigger: duplicate\n---\n");}
 const hooks=new Map<string,Function[]>(); registry({on(n:string,h:Function){hooks.set(n,[...hooks.get(n)??[],h]);},registerFlag(){},registerCommand(){},getFlag(){return false}} as unknown as ExtensionAPI);
 const event:any={systemPromptOptions:{skills:[{name:"duplicate",filePath:listed,description:"Pi winner"}],appendSystemPrompt:""}};
 const ctx:any={cwd:root,sessionManager:{getSessionId:()=>root}};
 for(const h of hooks.get("before_agent_start")??[])await h(event,ctx);
 assert.doesNotMatch(event.systemPromptOptions.appendSystemPrompt,/`duplicate`/);
});

test("disk scan memo hits unchanged mtimes, misses directory/file changes and invalidation",async t=>{
 const { createSkillScanMemo }=await import("../lib/skill-scan-memo.ts");
 const root=mkdtempSync(join(tmpdir(),"skill-memo-"));t.after(()=>rmSync(root,{recursive:true,force:true}));
 const file=join(root,"SKILL.md");writeFileSync(file,"first");let calls=0;
 const memo=createSkillScanMemo(async()=>{calls++;return {paths:[root,file],value:calls}});
 assert.equal(await memo.read(root),1);assert.equal(await memo.read(root),1);assert.equal(calls,1);
 const time=new Date(Date.now()+5000);utimesSync(root,time,time);
 assert.equal(await memo.read(root),2);
 writeFileSync(file,"updated content");assert.equal(await memo.read(root),3);
 memo.clear();assert.equal(await memo.read(root),4);
});

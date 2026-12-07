import assert from "node:assert/strict";
import test from "node:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, utimesSync, symlinkSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import registry from "../extensions/skill-registry.ts";
import { isIndexedSkillTarget } from "../lib/path-consent-fence.ts";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

test("byte-identical same-name owner copies are listed once",async t=>{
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

for (const kind of ["different", "identical", "symlink"] as const) test(`project scope winner vs Pi-listed user skill: ${kind}`, async t => {
 const root=mkdtempSync(join(tmpdir(),"skill-winner-"));
 const oldHome=process.env.HOME; process.env.HOME=root;
 t.after(()=>{if(oldHome===undefined)delete process.env.HOME;else process.env.HOME=oldHome;rmSync(root,{recursive:true,force:true});});
 const cwd=join(root,"project"), listed=join(root,".pi/agent/skills/foo/SKILL.md"), local=join(cwd,".claude/skills/foo/SKILL.md");
 const user="---\nname: foo\ndescription: USER foo\n---\nUser instructions\n";
 mkdirSync(dirname(listed),{recursive:true});writeFileSync(listed,user);
 mkdirSync(dirname(local),{recursive:true});
 if(kind==="symlink")symlinkSync(listed,local);else writeFileSync(local,kind==="identical"?user:"---\nname: foo\ndescription: PROJECT foo override\n---\nProject instructions\n");
 const hooks=new Map<string,Function[]>();
 registry({on(n:string,h:Function){hooks.set(n,[...hooks.get(n)??[],h]);},registerFlag(){},registerCommand(){},getFlag(){return false}} as unknown as ExtensionAPI);
 const ctx:any={cwd,sessionManager:{getSessionId:()=>root}};
 const event:any={systemPromptOptions:{skills:[{name:"foo",filePath:listed,description:"USER foo",sourceInfo:{scope:"user"}}],appendSystemPrompt:""}};
 for(const h of hooks.get("before_agent_start")??[])await h(event,ctx);
 if(kind==="different"){
  assert.ok(event.systemPromptOptions.appendSystemPrompt.includes(`| \`foo\` | PROJECT foo override | \`${local}\` |`));
  assert.ok(isIndexedSkillTarget(ctx,realpathSync(local)),"consent uses the project winner");
  assert.equal(isIndexedSkillTarget(ctx,realpathSync(listed)),false);
 }else{
  assert.equal(event.systemPromptOptions.appendSystemPrompt,"");
  assert.equal(isIndexedSkillTarget(ctx,realpathSync(local)),false);
 }
});

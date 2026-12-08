import { matchesKey } from "@earendil-works/pi-tui";
import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { parseLog, layoutGraph, readRepository, readDetail, filterCommits, cycleBranch, runCommand, type Commit } from "../lib/qs-git/graph.ts";
import { parseCalendar, contributionLevel, loadContributions } from "../lib/qs-git/contributions.ts";
import { openGit, renderGit, renderCalendar, renderSidebar, renderCommit, commitBody } from "../lib/qs-git/view.ts";
import { parsePatchCap, type CommitDetail } from "../lib/qs-git/graph.ts";
import gitExtension from "../extensions/qs-git.ts";
import { effectiveKey, keymapOwner, KEYMAP_ACTIONS, normalizeKeyId } from "../lib/keymaps.ts";
import { KeybindingsManager, TUI_KEYBINDINGS, visibleWidth } from "@earendil-works/pi-tui";

const commit = (hash: string, parents: string[] = []): Commit => ({ hash, parents, author: "Ada Lovelace", email: "ada@example.test", timestamp: 1700000000, refs: "", subject: hash });
const shape = (commits: Commit[]) => layoutGraph(commits).map(row => [row.cells.map(c => c.text).join(""), row.connections.map(c => c.text).join("")]);
const calendarJSON = (counts = [0, 1, 2, 4, 8]) => JSON.stringify({ data: { viewer: { contributionsCollection: { contributionCalendar: { totalContributions: counts.reduce((a,b) => a+b,0), weeks: Array.from({length:53}, (_, w) => ({ contributionDays: Array.from({length:7}, (_, d) => ({date: new Date(Date.UTC(2025,0,5+w*7+d)).toISOString().slice(0,10), contributionCount: counts[(w*7+d)%counts.length]})) })) } } } } });
function scratch(t: any) { const dir = mkdtempSync(join(tmpdir(), "qs-git-test-")); t.after(() => rmSync(dir,{recursive:true,force:true})); return dir; }

test("NUL framing preserves separators and Unicode subjects", () => {
 const raw = ["abc", "def ghi", "Áda", "a@b", "123", "HEAD -> main", "hello\x1f世界"].join("\0") + "\0";
 assert.deepEqual(parseLog(raw), [{ hash:"abc",parents:["def","ghi"],author:"Áda",email:"a@b",timestamp:123,refs:"HEAD -> main",subject:"hello\x1f世界" }]);
 assert.deepEqual(parseLog("broken\0"), []);
});
test("exact linear, branch/merge and independent branch lanes", () => {
 assert.deepEqual(shape([commit("c",["b"]),commit("b",["a"]),commit("a")]), [["●","│"],["●","│"],["●",""]]);
 assert.deepEqual(shape([commit("m",["a","b"]),commit("b",["r"]),commit("a",["r"]),commit("r")]), [["●","├─┐"],["│ ●","│ │"],["● │","├─┘"],["●",""]]);
 assert.deepEqual(shape([commit("a",["r"]),commit("b",["r"]),commit("c",["r"]),commit("r")]), [["●","│"],["│ ●","├─┘"],["│ ●","├─┘"],["●",""]]);
 const overflow = layoutGraph(Array.from({length:12},(_,i)=>commit(`c${i}`,[`p${i}`])),8).at(-1)!;
 assert.ok(overflow.overflow > 0); assert.ok(overflow.cells.length <= 15);
});
test("repository count, load-more, branches, filtering, detail through real git", async t => {
 const dir=scratch(t); const git=(...args:string[])=>execFileSync("git",args,{cwd:dir,encoding:"utf8"});
 git("init","-b","main"); git("config","user.name","Ada");git("config","user.email","ada@example.test");
 const add=(name:string)=>{writeFileSync(join(dir,name),name);git("add",name);git("commit","-m",`add ${name}`);};
 add("base"); git("checkout","-b","topic");add("topic");git("checkout","main");add("main");git("merge","--no-ff","topic","-m","Merge topic");
 const first=await readRepository(dir,{limit:2}); assert.equal(first.total,4);assert.equal(first.commits.length,2);assert.equal(first.branch,"main");
 const all=await readRepository(dir,{limit:200}); assert.equal(all.commits.length,4);assert.deepEqual(all.branches,["main","topic"]);
 assert.equal(filterCommits(all.commits,"ADA").length,4);assert.equal(filterCommits(all.commits,"Merge").length,1);assert.equal(filterCommits(all.commits,"missing").length,0);
 assert.equal(cycleBranch(null,all.branches),"main");assert.equal(cycleBranch("main",all.branches),"topic");assert.equal(cycleBranch("topic",all.branches),null);
 const topic=await readRepository(dir,{branch:"topic"});assert.equal(topic.total,2);assert.equal(topic.commits.length,2);
 const detail=await readDetail(dir,all.commits.find(c=>c.subject==="add topic")!.hash);
 assert.equal(detail.author,"Ada");assert.equal(detail.email,"ada@example.test");assert.equal(detail.subject,"add topic");assert.equal(detail.truncated,false);
 assert.deepEqual(detail.files,[{path:"topic",added:1,removed:0,binary:false}]);
 assert.ok(detail.patch.includes("+topic"),detail.patch.join("\n"));assert.ok(detail.patch.some(l=>l.startsWith("@@")));
 writeFileSync(join(dir,"base"),"changed");git("commit","-am","edit base\n\nWhy it changed.");
 const edit=await readDetail(dir,git("rev-parse","HEAD").trim());
 assert.equal(edit.body,"Why it changed.");assert.ok(edit.patch.includes("-base")&&edit.patch.includes("+changed"));assert.deepEqual(edit.files[0],{path:"base",added:1,removed:1,binary:false});
 const empty=await readRepository(scratch(t));assert.equal(empty.isRepository,false);
});
test("bounded async process runner rejects missing executable, timeout and output cap", async () => {
 await assert.rejects(runCommand("qs-git-no-such-command",[],"/tmp"));
 await assert.rejects(runCommand(process.execPath,["-e","setTimeout(()=>{},10000)"],"/tmp",{timeout:20}));
 await assert.rejects(runCommand(process.execPath,["-e","console.log('a'.repeat(10000))"],"/tmp",{maxBuffer:100}));
});
test("calendar parses five levels and rejects malformed responses", () => {
 const c=parseCalendar(calendarJSON());assert.equal(c.weeks.length,53);assert.equal(c.total,15);
 assert.deepEqual([0,1,2,4,8].map(n=>contributionLevel(n,c)),[0,1,2,3,4]);
 assert.throws(()=>parseCalendar('{}'));assert.throws(()=>parseCalendar('{"errors":[]}'));
});
test("calendar cache TTL, offline fallback with age, missing gh hint, refresh", async t => {
 const dir=scratch(t);let calls=0;const runner=async()=>{calls++;return calendarJSON();};
 const first=await loadContributions(dir,runner,10000000);assert.ok(first.calendar);assert.equal(calls,1);assert.equal(first.cached,false);
 const second=await loadContributions(dir,runner,10000001);assert.equal(calls,1);assert.equal(second.cached,false);
 const before=readFileSync(join(dir,"qs-git/contributions.json"),"utf8");
 const offline=async()=>{throw Error("offline");};
 const stale=await loadContributions(dir,offline,13660000);assert.equal(stale.cached,true);assert.equal(stale.age,3660000);assert.deepEqual(stale.calendar,first.calendar);assert.equal(readFileSync(join(dir,"qs-git/contributions.json"),"utf8"),before);
 const missing=await loadContributions(scratch(t),offline);assert.match(missing.hint!,/gh auth login/);assert.equal(missing.calendar,undefined);
 await loadContributions(dir,runner,10000002,true);assert.equal(calls,2);
});
for(const width of [160,100,60]) test(`calendar and full view fit ${width} columns`,()=>{
 const calendar=parseCalendar(calendarJSON());const grid=renderCalendar({calendar,cached:true,age:720000},width);
 assert.equal(grid.weeks,Math.min(53,Math.floor((width-4)/2)));assert.ok(grid.lines.every(s=>visibleWidth(s)<=width));
 assert.match(grid.lines.join("\n"),/Mon/);assert.match(grid.lines.join("\n"),/cached 12m/);
 const lines=renderGit({repo:"example",branch:"main",total:300,commits:[commit("a")],isRepository:true,branches:["main"],contributions:{calendar,cached:false,age:0},cursor:0,filter:"",selectedBranch:null},width,32);
 assert.equal(lines.length,32);assert.ok(lines.every(s=>visibleWidth(s)<=width));assert.match(lines.join("\n"),/Showing 1 of 300 commits/);assert.match(lines.join("\n"),/enter open/);
});
const DETAIL:CommitDetail={hash:"8feb8c8b09ee657e27c10ebf1efa605eba54ac8c",author:"Ada Lovelace",email:"ada@example.test",date:"2026-12-07T20:32:12-05:00",timestamp:1796693532,subject:"feat: graph",body:"Line one of the body.",
 files:[{path:"src/a.ts",added:2,removed:1,binary:false},{path:"img.png",added:0,removed:0,binary:true}],
 patch:["diff --git a/src/a.ts b/src/a.ts","index 1..2 100644","--- a/src/a.ts","+++ b/src/a.ts","@@ -10,3 +10,4 @@ function x()"," keep","-gone","+added one","+added\ttwo"," tail","diff --git a/img.png b/img.png","Binary files a/img.png and b/img.png differ"],truncated:false};
test("commit view: GitHub-style diff with red removals, green additions, line numbers and file anchors",()=>{
 const tagged={fg:(role:string,s:string)=>`<${role}>${s}</${role}>`,bold:(s:string)=>s};
 const body=commitBody(DETAIL,90,tagged,1796693532000+43*60000);const text=body.lines.join("\n");
 assert.match(text,/feat: graph/);assert.match(text,/8feb8c8/);assert.match(text,/Ada Lovelace/);assert.match(text,/2026-12-07 20:32/);assert.match(text,/43m ago/);assert.match(text,/Line one of the body\./);
 assert.match(text,/2 files changed/);assert.match(text,/<success>\+2<\/success>/);assert.match(text,/<error>−1<\/error>/);
 assert.ok(body.lines.some(l=>/<error>.*\b11\b.*- ?gone/.test(l)),"removed line red with old number");
 assert.ok(body.lines.some(l=>/<success>.*\b11\b.*\+ ?added one/.test(l)),"added line green with new number");
 assert.ok(body.lines.some(l=>/<muted>.*@@ -10,3 \+10,4 @@/.test(l)),"hunk header dimmed");
 assert.ok(body.lines.some(l=>/added  two/.test(l)),"tabs expanded");
 assert.ok(!/index 1\.\.2|^\+\+\+|^---/.test(text.replace(/<[^>]+>/g,"")),"git plumbing lines hidden");
 assert.match(text,/Binary file/);
 assert.equal(body.files.length,2);assert.match(body.lines[body.files[0]],/src\/a\.ts/);assert.match(body.lines[body.files[1]],/img\.png/);
 for(const width of [60,100,160]){const out=renderCommit(DETAIL,width,30,0);assert.equal(out.length,30);assert.ok(out.every(l=>visibleWidth(l)<=width));assert.match(out.join("\n"),/n\/p file/);}
 const long=renderCommit({...DETAIL,patch:["diff --git a/x b/x","@@ -1 +1 @@","+"+"y".repeat(500)]},80,30,0);assert.ok(long.every(l=>visibleWidth(l)<=80),"long code lines are cut, never wrapped mid-token");
 assert.match(renderCommit("Loading commit…",80,20,0).join("\n"),/Loading commit/);
});
test("a character wider than the row never stalls wrapping (one-column commit view)",()=>{
 const body=commitBody({...DETAIL,subject:"世界 feat",body:"漢字"},1),text=body.lines.join("");
 assert.ok(body.lines.length>0&&body.lines.length<50);
 for(const char of "世界漢字feat")assert.ok(text.includes(char),`${char} kept, never dropped`);
 assert.ok(!body.lines.includes("\x1b[0m"),"no empty reset-only rows");
 assert.ok(renderCommit({...DETAIL,subject:"世界"},5,12,0).length===12);
});
test("commit view keys: n/p jump between files, pgdn/pgup scroll and clamp at both ends",async()=>{
 const many:CommitDetail={...DETAIL,files:[0,1,2].map(i=>({path:`f${i}.ts`,added:40,removed:0,binary:false})),
  patch:[0,1,2].flatMap(i=>[`diff --git a/f${i}.ts b/f${i}.ts`,"@@ -0,0 +1,40 @@",...Array.from({length:40},(_,l)=>`+file ${i} line ${l}`)])};
 let component:any;const theme={fg:(_:string,s:string)=>s,bold:(s:string)=>s};
 const repo={repo:"fixture",branch:"main",branches:["main"],commits:[commit("a".repeat(40))],total:1,isRepository:true};
 const deps:any={readRepository:async()=>repo,readDetail:async()=>many,loadContributions:()=>new Promise(()=>{})};
 const ctx:any={cwd:"/tmp",ui:{custom:(factory:any)=>new Promise<void>(resolve=>{component=factory({terminal:{rows:30,columns:100},requestRender(){},getFocusedComponent:()=>null},theme,{},resolve);})}};
 const running=openGit(ctx,"/tmp",deps)!;const flush=()=>new Promise<void>(r=>setImmediate(r));await flush();
 const key=async(s:string)=>{component.handleInput(s);await flush();};
 const top=()=>component.render(100)[1] as string, position=()=>/(\d+)–(\d+) of (\d+)/.exec(component.render(100).join("\n"))!;
 await key("\r");assert.match(top(),/feat: graph/);
 await key("n");assert.match(top(),/▌ f0\.ts/);await key("n");assert.match(top(),/▌ f1\.ts/);
 await key("p");assert.match(top(),/▌ f0\.ts/);await key("p");assert.match(top(),/feat: graph/);
 await key("\x1b[6~");const paged=Number(position()[1]);assert.ok(paged>1,"pgdn scrolls");
 for(let i=0;i<20;i++)await key("\x1b[6~");const end=position();assert.equal(end[2],end[3],"pgdn stops on the last line");
 await key("n");assert.equal(position()[2],end[3],"n past the last file stays at the end");
 for(let i=0;i<20;i++)await key("\x1b[5~");assert.equal(position()[1],"1","pgup stops at the top");
 await key("\x1b[B");assert.equal(position()[1],"2");await key("\x1b[A");await key("\x1b[A");assert.equal(position()[1],"1");
 await key("\x1b");await key("\x1b");await running;
});
test("large diffs are capped with a visible notice",()=>{
 const {lines,truncated}=parsePatchCap(Array.from({length:6000},(_,i)=>`+l${i}`).join("\n"));assert.equal(truncated,true);assert.ok(lines.length<=4000);
 assert.match(commitBody({...DETAIL,truncated:true},80).lines.join("\n"),/Diff truncated/);
});
test("public overlay input filters, branches, pages, details, refreshes without waiting on GitHub", async () => {
 const repo={repo:"fixture",branch:"main",branches:["main","topic"],commits:Array.from({length:200},(_,i)=>({...commit(String(i).padStart(40,"a")),subject:`commit ${i}`})),total:400,isRepository:true};
 let component:any,finish:any,options:any;let reads=0,details=0,fetches=0;const requests:any[]=[];
 const theme={fg:(_:string,s:string)=>s,bold:(s:string)=>s};
 const deps:any={readRepository:async(_cwd:string,opts:any)=>{reads++;requests.push(opts);return {...repo,commits:opts.limit>200?[...repo.commits,commit("extra")]:repo.commits};},readDetail:async()=>{details++;return {...DETAIL,subject:"DETAIL"};},loadContributions:()=>{fetches++;return new Promise(()=>{});}};
 const ctx:any={cwd:"/tmp",ui:{custom:(factory:any,config:any)=>new Promise<void>(resolve=>{options=config;finish=resolve;component=factory({terminal:{rows:32,columns:100},requestRender(){},isOverlayFocused:()=>false,getFocusedComponent:()=>null},theme,{},resolve);})}};
 const running=openGit(ctx,"/tmp",deps)!;const flush=async()=>{await new Promise<void>(resolve=>setImmediate(resolve));};
 assert.match(component.render(100).join("\n"),/Loading/);await flush();
 assert.equal(fetches,1);assert.match(component.render(100).join("\n"),/commit 0/);
 const key=async(s:string)=>{component.handleInput(s);await flush();};
 await key("/");for(const c of "commit 199")await key(c);await key("\r");
 assert.match(component.render(100).join("\n"),/▸.*commit 199/);
 await key("\r");assert.equal(details,1);assert.match(component.render(100).join("\n"),/DETAIL/);await key("\x1b");
 await key("b");assert.equal(requests.at(-1).branch,"main");await key("b");assert.equal(requests.at(-1).branch,"topic");await key("b");assert.equal(requests.at(-1).branch,null);
 await key("/");for(let i=0;i<10;i++)await key("\x7f");await key("\r");
 for(let i=0;i<60;i++)await key("\x1b[6~");assert.ok(requests.some(r=>r.limit===400));
 await key("r");assert.equal(fetches,2);assert.ok(reads>=5);
 await key("\x1b");await running;
 const resolved=options.overlayOptions();assert.equal(options.overlay,true);
 assert.deepEqual({anchor:resolved.anchor,width:resolved.width,maxHeight:resolved.maxHeight,margin:resolved.margin},{anchor:"center",width:"100%",maxHeight:"100%",margin:0});
 void finish;
});

test("non-git empty state retains contribution grid and all detail message text is reachable",()=>{
 const base={repo:"empty",branch:"",branches:[],commits:[],total:0,isRepository:false,contributions:{calendar:parseCalendar(calendarJSON()),cached:false,age:0},cursor:0,filter:"",selectedBranch:null};
 const lines=renderGit(base,80,32);assert.match(lines.join("\n"),/Not a git repository/);assert.match(lines.join("\n"),/contributions in the last year/);
 const detail=renderGit({...base,detail:"x".repeat(100)+" TAIL"},60,32);
 assert.match(detail.join("\n"),/TAIL/);
});

test("git default is collision-free with package and Pi defaults",()=>{
 assert.equal(effectiveKey("git",{},{}),"ctrl+\\");assert.equal(keymapOwner("ctrl+\\",{}, {},"git"),undefined);
 const builtin=new KeybindingsManager(TUI_KEYBINDINGS);assert.ok(!Object.values(builtin.getResolvedBindings()).flat().some(k=>normalizeKeyId(k as string)===normalizeKeyId("ctrl+\\")));
 assert.equal(KEYMAP_ACTIONS.find(a=>a.id==="git")?.command,"qs:git");
});
test("primary command opens immediately while busy; child registers nothing; shortcut dispatch", async t=>{
 const dir=scratch(t), commands=new Map<string,any>(), shortcuts=new Map<string,any>(), sent:any[]=[];
 const pi:any={registerCommand:(n:string,c:any)=>commands.set(n,c),registerShortcut:(k:string,c:any)=>shortcuts.set(k,c),sendUserMessage:(...args:any[])=>sent.push(args)};
 gitExtension(pi,{PI_CODING_AGENT_DIR:dir,GENTLE_PI_CONFIG_HOME:dir,GENTLE_PI_AGENTS_CHILD:"1"});assert.equal(commands.size,0);assert.equal(shortcuts.size,0);
 gitExtension(pi,{PI_CODING_AGENT_DIR:dir,GENTLE_PI_CONFIG_HOME:dir});assert.equal(commands.size,1);assert.equal(shortcuts.size,1);
 assert.ok(matchesKey("\x1c","ctrl+\\"),"legacy byte 0x1c is ctrl+\\");assert.ok(matchesKey("\x1b[92;5u","ctrl+\\"));
 let opened=false;const ctx:any={cwd:dir,hasUI:true,mode:"tui",isIdle:()=>false,ui:{custom:async()=>{opened=true;},notify:()=>assert.fail("unexpected notification")}};
 await commands.get("qs:git").handler("",ctx);assert.equal(opened,true);
 opened=false;await shortcuts.get("ctrl+\\").handler(ctx);assert.equal(opened,true,"the key opens the view directly");assert.deepEqual(sent,[]);
});

test("unborn repository: branch name kept, 'No commits yet' replaces counters and 'unborn'",async()=>{
 const runner=async(_c:string,args:string[])=>{
  if(args[0]==="rev-parse"&&args[1]==="--show-toplevel")return "/x/fresh\n";
  if(args[0]==="for-each-ref")return "";
  if(args[0]==="log")return "";
  if(args[0]==="rev-list")return "0\n";
  if(args[0]==="rev-parse")throw Error("ambiguous HEAD");
  if(args[0]==="symbolic-ref")return "trunk\n";
  throw Error(args.join(" "));
 };
 const repo=await readRepository("/x/fresh",{},runner as any);
 assert.equal(repo.branch,"trunk");assert.equal(repo.total,0);
 const st:any={...repo,contributions:{cached:false,age:0},cursor:0,filter:"",selectedBranch:null};
 for(const lines of [renderSidebar(st,50,20,false),renderGit(st,100,24)]){
  const text=lines.join("\n");
  assert.match(text,/⎇ trunk/);assert.match(text,/No commits yet/);
  assert.ok(!/unborn|0 commits|Showing 0|No commits\s/.test(text.replace(/No commits yet/g,"")),text);
 }
});

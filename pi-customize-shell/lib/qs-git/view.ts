import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { Input, isKeyRelease, matchesKey, type OverlayHandle, truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import { createNativeFullscreenInteraction } from "../native-fullscreen-interaction.ts";
import { panelFooterGap } from "../panel-footer.ts";
import { sanitizeTerminalText } from "../terminal-theme.ts";
import { cycleBranch, filterCommits, layoutGraph, readDetail, readRepository, type Repository } from "./graph.ts";
import { contributionLevel, loadContributions, type Contributions } from "./contributions.ts";

type Role = "text" | "accent" | "dim" | "muted" | "border" | "success" | "warning" | "error";
export interface Paint { fg(role: Role, text: string): string; bold(text: string): string; }
const plain: Paint = { fg: (_role, text) => text, bold: text => text };
const clean = (text: string) => sanitizeTerminalText(text).replace(/[\r\n\t]/g, " ");
const fit = (text: string, width: number) => truncateToWidth(text, Math.max(0,width), "…");
const pad = (text: string, width: number) => fit(text,width) + " ".repeat(Math.max(0,width-visibleWidth(fit(text,width))));
function sides(left: string, right: string, width: number): string[] {
 return visibleWidth(left)+visibleWidth(right)+2 <= width ? [left+" ".repeat(width-visibleWidth(left)-visibleWidth(right))+right] : [fit(left,width)," ".repeat(Math.max(0,width-visibleWidth(right)))+fit(right,width)];
}
function wrap(text: string, width: number): string[] {
 const rows: string[] = []; let row="";
 for(const word of text.split("  ")) { if(row && visibleWidth(`${row}  ${word}`)>width){rows.push(fit(row,width));row="";} row+=(row?"  ":"")+word; }
 return [...rows,fit(row,width)];
}
function detailLines(detail: string, width: number): string[] {
 const result: string[] = [];
 for (const line of detail.split("\n")) {
  let row = "";
  for (const char of clean(line)) {
   if (row && visibleWidth(row + char) > Math.max(1, width)) { result.push(row); row = ""; }
   row += char;
  }
  result.push(row);
 }
 return result;
}
export function ageLabel(timestamp: number, now = Date.now()): string {
 const seconds = Math.max(0,Math.floor(now/1000-timestamp));
 return seconds<60 ? `${seconds}s` : seconds<3600 ? `${Math.floor(seconds/60)}m` : seconds<86400 ? `${Math.floor(seconds/3600)}h` : seconds<86400*365 ? `${Math.floor(seconds/86400)}d` : `${Math.floor(seconds/(86400*365))}y`;
}
export function renderCalendar(state: Contributions, width: number, theme: Paint = plain, compact = false): { lines: string[]; weeks: number } {
 if(!state.calendar) return {lines:[fit(theme.fg("muted",state.hint ?? "Loading GitHub activity…"),width)],weeks:0};
 const weeks = state.calendar.weeks.slice(-Math.min(53,Math.max(0,Math.floor((width-4)/2))));
 let months="    ",previous="";
 for(const week of weeks) {
  const month=week[0]?.date.slice(0,7) ?? "";
  const label=month!==previous ? new Date(`${week[0]?.date}T12:00:00Z`).toLocaleString("en",{month:"short",timeZone:"UTC"}) : "";
  const position=4+(weeks.indexOf(week)*2);
  if(label && months.length<=position) months=months.padEnd(position)+label;
  previous=month;
 }
 const lines=[fit(theme.fg("muted",months),width)];
 const glyphs=["□","▪","▪","▪","■"],roles:Role[]=["dim","border","muted","accent","accent"];
 for(let day=0;day<7;day++) {
  let row=theme.fg("dim",day===1?"Mon ":day===3?"Wed ":day===5?"Fri ":"    ");
  for(const week of weeks) {
   const entry=week.find(d=>new Date(`${d.date}T12:00:00Z`).getUTCDay()===day);
   const level=entry?contributionLevel(entry.count,state.calendar):0;
   row+=(entry?theme.fg(roles[level],glyphs[level]):" ")+" ";
  }
  lines.push(fit(row,width));
 }
 const legend=theme.fg("dim","Less ")+glyphs.map((g,i)=>theme.fg(roles[i],g)).join(" ")+theme.fg("dim"," More");
 if(compact) {
  const label=`${state.calendar.total} contributions`;
  lines.push(fit(visibleWidth(label)+2+visibleWidth("Less □ ▪ ▪ ▪ ■ More")<=width ? theme.fg("muted",label)+" ".repeat(width-visibleWidth(label)-visibleWidth("Less □ ▪ ▪ ▪ ■ More"))+legend : theme.fg("muted",label),width));
  return {lines,weeks:weeks.length};
 }
 const total=theme.fg("muted",`${state.calendar.total} contributions in the last year${state.cached?` · cached ${Math.max(1,Math.floor(state.age/60000))}m`:""}`);
 lines.push(...sides(total,legend,width));
 return {lines,weeks:weeks.length};
}
export interface GitState extends Repository { contributions: Contributions; cursor: number; filter: string; selectedBranch: string | null; loading?: boolean; detail?: string; detailOffset?: number; searching?: boolean; }
/** A repository without commits (unborn branch): nothing to count, nothing to list. */
const noCommits=(state:GitState)=>state.isRepository&&!state.loading&&!state.error&&state.total===0&&state.commits.length===0;
const HINTS="↑↓ commit  pgup/pgdn page  / filter  b branch  enter details  r refresh  esc close";
export function renderGit(state: GitState, width: number, height: number, theme: Paint = plain, now = Date.now()): string[] {
 const inner=Math.max(0,width-4), available=Math.max(0,height-2);
 const text=(s:string,role:Role="text")=>theme.fg(role,clean(s));
 const rows=layoutGraph(state.commits), filtered=filterCommits(state.commits,state.filter), selected=filtered[state.cursor];
 const lines=sides(text(`${state.repo}  ⎇ ${state.branch || "—"}`,"accent"),text(noCommits(state)?"No commits yet":`Showing ${state.commits.length} of ${state.total} commits`,"muted"),inner);
 lines.push(text(state.searching?`Filter: ${state.filter}▏`:`Full Graph · ${state.selectedBranch ?? "All branches"}${state.filter?` · / ${state.filter}`:""}${state.loading?" · Loading…":""}`,"dim"));
 const hints=wrap(state.detail!==undefined?"↑↓ scroll  pgup/pgdn page  esc back":HINTS,inner).map(s=>text(s,"dim"));
 const actions=sides(text(state.detail!==undefined?"[ esc · Back ]":"[ enter · Details ]  [ b · Branch ]  [ r · Refresh ]","accent"),text(state.loading?"Loading":"Read only","muted"),inner);
 const footer=[...actions,...(panelFooterGap(available,lines.length+10,actions.length+hints.length)?[""]:[]),...hints];
 const grid=state.detail!==undefined?[]:renderCalendar(state.contributions,inner,theme).lines;
 const graphRoom=Math.max(1,available-lines.length-grid.length-footer.length-2);
 const graph:string[]=[];
 if(state.detail!==undefined) graph.push(...detailLines(state.detail,inner).slice(state.detailOffset ?? 0,(state.detailOffset ?? 0)+graphRoom+grid.length).map(s=>text(s)));
 else if(!state.isRepository) graph.push(text(state.loading?"Loading Git history…":"Not a git repository","muted"));
 else if(state.error) graph.push(text(state.error,"warning"));
 else if(!filtered.length) graph.push(text(state.filter?"No matching commits":"Make a first commit to see history here.","muted"));
 else {
  const start=Math.max(0,state.cursor-Math.floor(graphRoom/4));
  const laneRoles:Role[]=["accent","success","warning","muted","error"];
  for(const commit of filtered.slice(start)) {
   if(graph.length>=graphRoom) break;
   const row=rows.find(r=>r.commit===commit)!;
   const lanes=row.cells.map(c=>theme.fg(laneRoles[c.lane%laneRoles.length],c.text)).join("")+(row.overflow?` +${row.overflow}`:"");
   const initials=commit.author.split(/\s+/).slice(0,2).map(s=>Array.from(s)[0]??"").join("").toUpperCase();
   const metadata=`${initials}  ${ageLabel(commit.timestamp,now)}`;
   const prefix=`${commit===selected?"▸":" "} ${lanes}  `;
   const subject=clean(`${commit.refs?`[${commit.refs}] `:""}${commit.subject}`);
   const subjectWidth=Math.max(0,inner-visibleWidth(prefix)-visibleWidth(metadata)-2);
   const line=prefix+pad(text(subject,commit===selected?"accent":"text"),subjectWidth)+"  "+text(metadata,"muted");
   graph.push(fit(commit===selected?theme.bold(line):line,inner));
   if(row.connections.length && graph.length<graphRoom) graph.push("  "+row.connections.map(c=>theme.fg(laneRoles[c.lane%laneRoles.length],c.text)).join(""));
  }
 }
 lines.push(...graph);
 if(grid.length) lines.push("",...grid);
 while(lines.length+footer.length+1<available) lines.push("");
 if(panelFooterGap(available,lines.length,footer.length)) lines.push("");
 lines.push(...footer);
 while(lines.length<available) lines.push("");
 const border=(s:string)=>theme.fg("border",s);
 return [border(`╭${"─".repeat(Math.max(0,width-2))}╮`),...lines.slice(0,available).map(s=>border("│ ")+pad(s,inner)+border(" │")),border(`╰${"─".repeat(Math.max(0,width-2))}╯`)].slice(0,height).map(s=>fit(s,width));
}


export const SIDEBAR_MIN_COLUMNS = 110;
const SIDEBAR_RESERVED_ROWS = 8; // editor + footer area Pi keeps below the transcript
export interface GitLayout { mode: "sidebar" | "full"; width: number; height: number; }
/** Sidebar from 110 columns up (40% of the width, 44..60); otherwise the full-screen view. */
export function gitLayout(columns: number, rows: number): GitLayout {
 if (columns < SIDEBAR_MIN_COLUMNS) return { mode: "full", width: columns, height: rows };
 return { mode: "sidebar", width: Math.min(60, Math.max(44, Math.round(columns * 0.4))), height: Math.max(10, rows - SIDEBAR_RESERVED_ROWS) };
}
const hintLabel = (key: string) => key.replace(/\+/g, "+");
/** Compact right-hand panel: lanes + subject + age, contribution grid, hint row. Selection shows only while focused. */
export function renderSidebar(state: GitState, width: number, height: number, focused: boolean, theme: Paint = plain, now = Date.now(), key = "ctrl+\\"): string[] {
 const inner=Math.max(0,width-4), available=Math.max(0,height-2);
 const text=(s:string,role:Role="text")=>theme.fg(role,clean(s));
 const rows=layoutGraph(state.commits), filtered=filterCommits(state.commits,state.filter), selected=focused?filtered[state.cursor]:undefined;
 const lines=sides(text(`⎇ ${state.branch || "—"}`,"accent"),text(noCommits(state)?"No commits yet":`${state.total} commits`,"muted"),inner);
 if(state.searching||state.filter) lines.push(text(state.searching?`/ ${state.filter}▏`:`/ ${state.filter}${state.selectedBranch?` · ${state.selectedBranch}`:""}`,"dim"));
 else if(state.selectedBranch) lines.push(text(`branch ${state.selectedBranch}`,"dim"));
 const hint=text(state.detail!==undefined?"↑↓ scroll · esc back":focused?"↑↓ enter / b r · esc close":`${hintLabel(key)} focus · esc close`,"dim");
 const grid=state.detail!==undefined?[]:renderCalendar(state.contributions,inner,theme,true).lines;
 let room=available-lines.length-1-1; // hint row and the gap above it
 const showGrid=grid.length>0&&room-grid.length-1>=4;
 if(showGrid) room-=grid.length+1;
 room=Math.max(1,room);
 const body:string[]=[];
 if(state.detail!==undefined) body.push(...detailLines(state.detail,inner).slice(state.detailOffset ?? 0,(state.detailOffset ?? 0)+room).map(s=>text(s)));
 else if(!state.isRepository) body.push(text(state.loading?"Loading Git history…":"Not a git repository","muted"));
 else if(state.error) body.push(text(state.error,"warning"));
 else if(!filtered.length) body.push(text(state.filter?"No matching commits":"Make a first commit to see history here.","muted"));
 else {
  const start=Math.max(0,state.cursor-Math.floor(room/2));
  const laneRoles:Role[]=["accent","success","warning","muted","error"];
  for(const commit of filtered.slice(start)) {
   if(body.length>=room) break;
   const row=rows.find(r=>r.commit===commit)!;
   const lanes=row.cells.map(c=>theme.fg(laneRoles[c.lane%laneRoles.length],c.text)).join("")+(row.overflow?` +${row.overflow}`:"");
   const age=ageLabel(commit.timestamp,now), prefix=`${commit===selected?"▸":" "}${lanes} `;
   const subjectWidth=Math.max(0,inner-visibleWidth(prefix)-visibleWidth(age)-1);
   const line=prefix+pad(text(clean(commit.subject),commit===selected?"accent":"text"),subjectWidth)+" "+text(age,"muted");
   body.push(fit(commit===selected?theme.bold(line):line,inner));
  }
 }
 lines.push(...body);
 while(lines.length<available-1-(showGrid?grid.length+1:0)-1) lines.push("");
 if(showGrid) lines.push("",...grid);
 lines.push("",hint);
 const border=(s:string)=>theme.fg("border",s);
 const body2=lines.slice(0,available);while(body2.length<available)body2.push("");
 return [border(`╭${"─".repeat(Math.max(0,width-2))}╮`),...body2.map(s=>border("│ ")+pad(s,inner)+border(" │")),border(`╰${"─".repeat(Math.max(0,width-2))}╯`)].slice(0,height).map(s=>fit(s,width));
}

export interface GitDependencies { readRepository: typeof readRepository; readDetail: typeof readDetail; loadContributions: typeof loadContributions; }
const defaults: GitDependencies = { readRepository, readDetail, loadContributions };
export interface GitController { isOpen(): boolean; press(ctx: ExtensionContext): Promise<void> | undefined; }
/**
 * One controller per extension instance. press() cycles closed → sidebar open (editor keeps input)
 * → focused → closed; below 110 columns the view is full-screen and focused from the start.
 */
export function createGitController(agentDir: string, key = "ctrl+\\", dependencies: GitDependencies = defaults): GitController {
 let session: { isFocused(): boolean; focus(): void; close(): void } | undefined;
 let running: Promise<void> | undefined;
 return {
  isOpen: () => !!session,
  press(ctx) {
   if (session) { if (session.isFocused()) session.close(); else session.focus(); return running; }
   running = openView(ctx, agentDir, key, dependencies, s => { session = s; }).finally(() => { session = undefined; });
   return running;
  },
 };
}
export function openGit(ctx: ExtensionContext, agentDir: string, dependencies: GitDependencies = defaults, key = "ctrl+\\"): Promise<void> | undefined {
 return createGitController(agentDir, key, dependencies).press(ctx);
}

async function openView(ctx: ExtensionContext, agentDir: string, key: string, dependencies: GitDependencies, register: (session: { isFocused(): boolean; focus(): void; close(): void } | undefined) => void): Promise<void> {
 let closed=false,disposeEsc=()=>{},handle:OverlayHandle|undefined,size:{columns?:number;rows:number}={rows:24},layoutOf=()=>gitLayout(size.columns ?? 80,size.rows);
 // Options are read on every render (getters), so a live resize re-lays the overlay out immediately.
 const overlayOptions={
  nonCapturing:true,
  get anchor(){return layoutOf().mode==="sidebar"?"top-right" as const:"center" as const;},
  get width(){const l=layoutOf();return l.mode==="sidebar"?l.width:"100%";},
  get maxHeight(){const l=layoutOf();return l.mode==="sidebar"?l.height:"100%";},
  get margin(){const l=layoutOf();return l.mode==="sidebar"?{top:0,right:0,left:0,bottom:Math.max(0,size.rows-l.height)}:0;},
 };
 try { await ctx.ui.custom<void>((tui,theme,_keys,done)=>{
  size=tui.terminal as typeof size;
  // Remember the editor's identity before our non-capturing overlay is installed.
  // The TUI type handed to extensions omits getFocusedComponent; without it esc is never claimed.
  const focusedNow=():unknown=>(tui as unknown as {getFocusedComponent?:()=>unknown}).getFocusedComponent?.()??null;
  const editorFocus=focusedNow();
  const state:GitState={repo:ctx.cwd.split(/[\\/]/).at(-1)??"",branch:"",branches:[],commits:[],total:0,isRepository:false,cursor:0,filter:"",selectedBranch:null,contributions:{cached:false,age:0},loading:true};
  const search=new Input();let limit=200,generation=0,detailGeneration=0,lastWidth=80,focused=false,mode:GitLayout["mode"]|undefined,restoreUnfocused=false;
  const redraw=()=>{if(!closed)tui.requestRender();};
  const layout=layoutOf;
  const close=()=>{closed=true;disposeEsc();register(undefined);done();};
  const focusView=(forced=false)=>{restoreUnfocused=forced;handle?.focus();};
  const releaseFocus=()=>{restoreUnfocused=false;handle?.unfocus();};
  async function refresh() {
   const token=++generation;state.loading=true;redraw();
   const repo=await dependencies.readRepository(ctx.cwd,{limit,branch:state.selectedBranch});
   if(closed||token!==generation)return;
   Object.assign(state,repo,{loading:false});state.cursor=Math.min(state.cursor,Math.max(0,filterCommits(state.commits,state.filter).length-1));redraw();
  }
  async function contributions(force=false) {
   const result=await dependencies.loadContributions(agentDir,undefined,Date.now(),force);
   if(!closed){state.contributions=result;redraw();}
  }
  void refresh();void contributions();
  // Input listeners run before focus routing. Claim esc only for the editor we left focused,
  // never for a newer overlay or an editor-replacing dialog. The focused panel handles esc itself.
  const stopEsc=ctx.ui.onTerminalInput?.(data=>{
   if(closed||focused||!editorFocus||focusedNow()!==editorFocus||!matchesKey(data,"escape")||isKeyRelease(data))return undefined;
   close();return {consume:true};
  });
  disposeEsc=()=>{stopEsc?.();};
  // Layout follows the live terminal size; a resize never leaves the view without an owner of input.
  const reconcile=()=>{
   const next=layout().mode;if(next===mode)return;const previous=mode;mode=next;
   if(!previous)return;
   if(next==="full"&&!focused) queueMicrotask(()=>{if(!closed&&mode==="full"&&!focused)focusView(true);});
   else if(next==="sidebar"&&focused&&restoreUnfocused) queueMicrotask(()=>{if(!closed&&mode==="sidebar"&&focused&&restoreUnfocused)releaseFocus();});
  };
  const panel={
   get focused(){return focused;},
   set focused(value:boolean){focused=value;search.focused=value&&!!state.searching;},
   render:(width:number)=>{
    lastWidth=width;reconcile();const current=layout();
    if(current.mode==="full") return renderGit(state,width,tui.terminal.rows,theme);
    return renderSidebar(state,width,current.height,focused,theme,Date.now(),key);
   },
   invalidate(){search.invalidate();},
   handleInput(data:string) {
    if(isKeyRelease(data))return;
    if(matchesKey(data,key as never)){close();return;}
    if(state.searching){
     if(matchesKey(data,"escape")||matchesKey(data,"return")){state.searching=false;search.focused=false;}
     else {search.handleInput(data);state.filter=search.getValue();state.cursor=0;}
     return;
    }
    if(matchesKey(data,"escape")) {
     if(state.detail!==undefined){state.detail=undefined;detailGeneration++;}
     else close();
     return;
    }
    const page=Math.max(1,Math.floor((layout().mode==="sidebar"?layout().height-12:tui.terminal.rows-18)/2));
    const delta=matchesKey(data,"down")?1:matchesKey(data,"up")?-1:matchesKey(data,"pageDown")?page:matchesKey(data,"pageUp")?-page:0;
    if(state.detail!==undefined){if(delta)state.detailOffset=Math.max(0,Math.min(Math.max(0,detailLines(state.detail,Math.max(1,lastWidth-4)).length-1),(state.detailOffset??0)+delta));return;}
    if(delta){
     const filtered=filterCommits(state.commits,state.filter);
     state.cursor=Math.max(0,Math.min(filtered.length-1,state.cursor+delta));
     if(delta>0&&state.cursor>=filtered.length-1&&state.commits.length<state.total&&!state.loading){limit+=200;void refresh();}
    }
    else if(data==="/"){state.searching=true;search.setValue(state.filter);search.focused=true;}
    else if(data==="b"){state.selectedBranch=cycleBranch(state.selectedBranch,state.branches);state.cursor=0;limit=200;void refresh();}
    else if(data==="r"){void refresh();void contributions(true);}
    else if(matchesKey(data,"return")){
     const commit=filterCommits(state.commits,state.filter)[state.cursor];if(!commit)return;
     const token=++detailGeneration;state.detail="Loading commit…";state.detailOffset=0;
     void dependencies.readDetail(ctx.cwd,commit.hash).then(detail=>{if(!closed&&token===detailGeneration){state.detail=detail;redraw();}},()=>{if(!closed&&token===detailGeneration){state.detail="Commit detail unavailable; esc back.";redraw();}});
    }
   },
  };
  const container=createNativeFullscreenInteraction({keyboardTarget:panel,requestRender:redraw});container.addChild(panel);
  Object.defineProperty(container,"focused",{get:()=>panel.focused,set:(value:boolean)=>{panel.focused=value;}});
  register({isFocused:()=>focused,focus:()=>focusView(false),close});
  mode=layout().mode;
  return container;
 },{overlay:true,overlayOptions:()=>overlayOptions,onHandle:h=>{handle=h;if(!closed&&layoutOf().mode==='full')h.focus();}});
 } finally {closed=true;disposeEsc();register(undefined);}
}

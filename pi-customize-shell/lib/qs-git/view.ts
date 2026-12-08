import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { Input, isKeyRelease, matchesKey, type OverlayHandle, truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import { createNativeFullscreenInteraction } from "../native-fullscreen-interaction.ts";
import { panelFooterGap } from "../panel-footer.ts";
import { sanitizeTerminalText } from "../terminal-theme.ts";
import { cycleBranch, filterCommits, layoutGraph, MAX_PATCH_LINES, readDetail, readRepository, type Commit, type CommitDetail, type GraphRow, type Repository } from "./graph.ts";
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
const tabs = (text: string) => text.replace(/\t/g, "  ");
/** Word wrap; only a word wider than the row is split. */
function wrapWords(text: string, width: number): string[] {
 const out: string[] = [], size = Math.max(1, width);
 for (const paragraph of text.split("\n")) {
  let row = "";
  for (let word of clean(tabs(paragraph)).split(" ")) {
   if (visibleWidth(word) > size) {
    // Split by characters, never by truncateToWidth (it returns a bare reset for a too-wide head).
    // A character wider than the row still gets its own row, so every step consumes input.
    if (row) { out.push(row); row = ""; }
    let head = "";
    for (const char of Array.from(word)) {
     if (head && visibleWidth(head + char) > size) { out.push(head); head = ""; }
     head += char;
    }
    word = head;
   }
   const next = row ? `${row} ${word}` : word;
   if (row && visibleWidth(next) > size) { out.push(row); row = word; } else row = next;
  }
  out.push(row);
 }
 return out;
}
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;
/** GitHub's five-square change bar: green share of the changed lines, then red. */
function changeBar(added: number, removed: number, theme: Paint): string {
 const total = added + removed, green = total ? Math.round((added / total) * 5) : 0, red = total ? Math.min(5 - green, Math.max(removed ? 1 : 0, Math.round((removed / total) * 5))) : 0;
 return theme.fg("success", "■".repeat(green)) + theme.fg("error", "■".repeat(red)) + theme.fg("dim", "□".repeat(5 - green - red));
}
const counts = (added: number, removed: number, theme: Paint) => theme.fg("success", `+${added}`) + " " + theme.fg("error", `−${removed}`);
/**
 * The scrollable body of the full-screen commit view: header, file list, then the unified diff with
 * GitHub colors (removed lines red, added lines green, hunk headers muted) and old/new line numbers.
 * `files` holds the line index of each file header for n/p jumps.
 */
export function commitBody(detail: CommitDetail | string, width: number, theme: Paint = plain, now = Date.now()): { lines: string[]; files: number[] } {
 const inner = Math.max(1, width);
 if (typeof detail === "string") return { lines: wrapWords(detail, inner).map(s => theme.fg("muted", s)), files: [] };
 const lines: string[] = [], files: number[] = [];
 const row = (s: string, role: Role = "text") => theme.fg(role, fit(s, inner));
 lines.push(...wrapWords(detail.subject, inner).map(s => theme.bold(theme.fg("accent", s))));
 lines.push(row(`${detail.hash.slice(0, 7)} · ${clean(detail.author)} · ${detail.date.slice(0, 16).replace("T", " ")} (${ageLabel(detail.timestamp, now)} ago)`, "muted"));
 if (detail.body) lines.push("", ...wrapWords(detail.body, inner).map(s => theme.fg("text", s)));
 const added = detail.files.reduce((sum, f) => sum + f.added, 0), removed = detail.files.reduce((sum, f) => sum + f.removed, 0);
 lines.push("", theme.fg("text", `${plural(detail.files.length, "file")} changed  `) + counts(added, removed, theme));
 const statWidth = Math.max(...detail.files.map(f => f.binary ? 6 : `+${f.added} −${f.removed}`.length), 6);
 for (const file of detail.files) {
  const stat = file.binary ? theme.fg("muted", "binary".padStart(statWidth)) : " ".repeat(statWidth - `+${file.added} −${file.removed}`.length) + counts(file.added, file.removed, theme);
  const right = `${stat} ${file.binary ? theme.fg("dim", "□□□□□") : changeBar(file.added, file.removed, theme)}`;
  // Width from the plain text: the theme's escape codes must never eat into the path column.
  const pathWidth = Math.max(1, inner - 2 - (statWidth + 6) - 2), path = clean(file.path);
  lines.push("  " + theme.fg("text", fit(path, pathWidth)) + " ".repeat(Math.max(0, pathWidth - visibleWidth(fit(path, pathWidth)))) + "  " + right);
 }
 let oldLine = 0, newLine = 0, header = false;
 const gutter = (a: number | "", b: number | "") => `${String(a).padStart(5)} ${String(b).padStart(5)} `;
 for (const raw of detail.patch) {
  const file = /^diff --git a\/.* b\/(.*)$/.exec(raw);
  if (file) {
   const change = detail.files.find(f => f.path === file[1]);
   lines.push(""); files.push(lines.length);
   const left = theme.bold(theme.fg("accent", `▌ ${clean(file[1])}`)), right = change && !change.binary ? counts(change.added, change.removed, theme) : "";
   lines.push(sides(left, right, inner)[0], theme.fg("border", "─".repeat(inner)));
   header = true; continue;
  }
  const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(raw);
  if (hunk) { oldLine = Number(hunk[1]); newLine = Number(hunk[2]); header = false; lines.push(row(gutter("", "") + clean(raw), "muted")); continue; }
  if (header) {
   if (/^new file mode/.test(raw)) lines.push(row("  new file", "muted"));
   else if (/^deleted file mode/.test(raw)) lines.push(row("  deleted file", "muted"));
   else if (/^Binary files /.test(raw)) lines.push(row("  Binary file not shown", "muted"));
   continue; // index, ---/+++ and mode lines are git plumbing
  }
  const sign = raw[0], code = sanitizeTerminalText(tabs(raw.slice(1))).replace(/[\r\n]/g, " ");
  if (sign === "-") lines.push(row(`${gutter(oldLine++, "")}- ${code}`, "error"));
  else if (sign === "+") lines.push(row(`${gutter("", newLine++)}+ ${code}`, "success"));
  else if (sign === " ") lines.push(row(`${gutter(oldLine++, newLine++)}  ${code}`));
  else lines.push(row(gutter("", "") + clean(raw), "muted")); // "\ No newline at end of file"
 }
 if (!detail.patch.length && !detail.truncated) lines.push("", row("No textual changes.", "muted"));
 if (detail.truncated) lines.push("", row(`Diff truncated (over ${MAX_PATCH_LINES} lines or too large); run git show ${detail.hash.slice(0, 7)} for the rest.`, "warning"));
 return { lines, files };
}
/** Rows of diff that fit between the frame and the one-line footer (with its gap). */
export const commitRoom = (height: number) => Math.max(1, height - 4);
export function renderCommit(detail: CommitDetail | string, width: number, height: number, offset: number, theme: Paint = plain, now = Date.now()): string[] {
 const inner = Math.max(0, width - 4), body = commitBody(detail, inner, theme, now), room = commitRoom(height);
 const start = Math.max(0, Math.min(offset, body.lines.length - room)), visible = body.lines.slice(start, start + room);
 while (visible.length < room) visible.push("");
 const hint = theme.fg("dim", "↑↓ scroll  pgup/pgdn page  n/p file  esc back");
 const position = body.lines.length > room ? theme.fg("muted", `${start + 1}–${Math.min(body.lines.length, start + room)} of ${body.lines.length}`) : "";
 const footer = position && visibleWidth(hint) + visibleWidth(position) + 2 <= inner ? sides(hint, position, inner)[0] : fit(hint, inner);
 return frame([...visible, "", footer], width, height, theme);
}
function frame(lines: string[], width: number, height: number, theme: Paint): string[] {
 const inner = Math.max(0, width - 4), available = Math.max(0, height - 2), body = lines.slice(0, available);
 while (body.length < available) body.push("");
 const border = (s: string) => theme.fg("border", s);
 return [border(`╭${"─".repeat(Math.max(0, width - 2))}╮`), ...body.map(s => border("│ ") + pad(s, inner) + border(" │")), border(`╰${"─".repeat(Math.max(0, width - 2))}╯`)].slice(0, height).map(s => fit(s, width));
}
const LANE_ROLES: Role[] = ["accent", "success", "warning", "muted", "error"];
/** Lane cells padded to the widest row on screen, so subjects always start in one column. */
function laneColumn(rows: readonly GraphRow[], theme: Paint): (row: GraphRow) => string {
 const plainLanes = (row: GraphRow) => row.cells.map(c => c.text).join("") + (row.overflow ? ` +${row.overflow}` : "");
 const width = Math.max(1, ...rows.map(r => visibleWidth(plainLanes(r))));
 return row => row.cells.map(c => theme.fg(LANE_ROLES[c.lane % LANE_ROLES.length], c.text)).join("") + (row.overflow ? ` +${row.overflow}` : "") + " ".repeat(width - visibleWidth(plainLanes(row)));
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
export interface GitState extends Repository { contributions: Contributions; cursor: number; filter: string; selectedBranch: string | null; loading?: boolean; detail?: CommitDetail | string; detailOffset?: number; searching?: boolean; }
/** A repository without commits (unborn branch): nothing to count, nothing to list. */
const noCommits=(state:GitState)=>state.isRepository&&!state.loading&&!state.error&&state.total===0&&state.commits.length===0;
const HINTS="↑↓ move  pgup/pgdn page  / filter  b branch  enter open  r refresh  esc close";
/** Commit rows: marker, lanes padded to one width, subject, right-aligned metadata. */
function commitRows(state: GitState, inner: number, room: number, selected: Commit | undefined, theme: Paint, now: number, compact: boolean): string[] {
 const text=(s:string,role:Role="text")=>theme.fg(role,clean(s));
 const rows=layoutGraph(state.commits), filtered=filterCommits(state.commits,state.filter);
 const start=Math.max(0,state.cursor-Math.floor(room/(compact?2:4)));
 const visible=filtered.slice(start,start+room).map(commit=>rows.find(r=>r.commit===commit)!);
 const lanes=laneColumn(visible,theme), out:string[]=[];
 for(const row of visible) {
  if(out.length>=room) break;
  const {commit}=row, chosen=commit===selected, age=ageLabel(commit.timestamp,now);
  const metadata=compact?age:`${commit.author.split(/\s+/).slice(0,2).map(s=>Array.from(s)[0]??"").join("").toUpperCase().padEnd(2)}  ${age.padStart(3)}`;
  const prefix=`${chosen?theme.fg("accent","▸"):" "} ${lanes(row)} `;
  const subject=clean(`${!compact&&commit.refs?`[${commit.refs}] `:""}${commit.subject}`);
  const subjectWidth=Math.max(0,inner-visibleWidth(prefix)-visibleWidth(metadata)-2);
  const line=prefix+pad(text(subject,chosen?"accent":"text"),subjectWidth)+"  "+text(metadata,"muted");
  out.push(fit(chosen?theme.bold(line):line,inner));
  if(!compact&&row.connections.length&&out.length<room) out.push("  "+row.connections.map(c=>theme.fg(LANE_ROLES[c.lane%LANE_ROLES.length],c.text)).join(""));
 }
 return out;
}
function emptyState(state: GitState, theme: Paint): string|undefined {
 const filtered=filterCommits(state.commits,state.filter);
 if(!state.isRepository) return theme.fg("muted",state.loading?"Loading Git history…":"Not a git repository");
 if(state.error) return theme.fg("warning",clean(state.error));
 if(!filtered.length) return theme.fg("muted",state.loading?"Loading Git history…":state.filter?"No matching commits":"Make a first commit to see history here.");
 return undefined;
}
export function renderGit(state: GitState, width: number, height: number, theme: Paint = plain, now = Date.now()): string[] {
 if(state.detail!==undefined) return renderCommit(state.detail,width,height,state.detailOffset??0,theme,now);
 const inner=Math.max(0,width-4), available=Math.max(0,height-2);
 const text=(s:string,role:Role="text")=>theme.fg(role,clean(s));
 const filtered=filterCommits(state.commits,state.filter), selected=filtered[state.cursor];
 const lines=sides(text(`${state.repo}  ⎇ ${state.branch || "—"}`,"accent"),text(noCommits(state)?"No commits yet":`Showing ${state.commits.length} of ${state.total} commits`,"muted"),inner);
 lines.push(text(state.searching?`Filter: ${state.filter}▏`:`Full Graph · ${state.selectedBranch ?? "All branches"}${state.filter?` · / ${state.filter}`:""}${state.loading?" · Loading…":""}`,"dim"),theme.fg("border","─".repeat(inner)));
 const hints=wrap(HINTS,inner).map(s=>text(s,"dim"));
 const actions=sides(text("[ enter · Open commit ]  [ b · Branch ]  [ r · Refresh ]","accent"),text(state.loading?"Loading":"Read only","muted"),inner);
 const footer=[...actions,...(panelFooterGap(available,lines.length+10,actions.length+hints.length)?[""]:[]),...hints];
 const grid=renderCalendar(state.contributions,inner,theme).lines;
 const graphRoom=Math.max(1,available-lines.length-grid.length-footer.length-2);
 const empty=emptyState(state,theme);
 lines.push(...(empty?[empty]:commitRows(state,inner,graphRoom,selected,theme,now,false)));
 if(grid.length) lines.push("",...grid);
 while(lines.length+footer.length+1<available) lines.push("");
 if(panelFooterGap(available,lines.length,footer.length)) lines.push("");
 lines.push(...footer);
 return frame(lines,width,height,theme);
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
 if(state.detail!==undefined) return renderCommit(state.detail,width,height,state.detailOffset??0,theme,now);
 const inner=Math.max(0,width-4), available=Math.max(0,height-2);
 const text=(s:string,role:Role="text")=>theme.fg(role,clean(s));
 const selected=focused?filterCommits(state.commits,state.filter)[state.cursor]:undefined;
 const lines=sides(text(`⎇ ${state.branch || "—"}`,"accent"),text(noCommits(state)?"No commits yet":`${state.total} commits`,"muted"),inner);
 if(state.searching||state.filter) lines.push(text(state.searching?`/ ${state.filter}▏`:`/ ${state.filter}${state.selectedBranch?` · ${state.selectedBranch}`:""}`,"dim"));
 else if(state.selectedBranch) lines.push(text(`branch ${state.selectedBranch}`,"dim"));
 lines.push(theme.fg("border","─".repeat(inner)));
 const hint=wrap(focused?"↑↓ move  enter open  / filter  b branch  r refresh  esc close":`${hintLabel(key)} focus  esc close`,inner).map(s=>text(s,"dim"));
 const grid=renderCalendar(state.contributions,inner,theme,true).lines;
 let room=available-lines.length-hint.length-1; // hint rows and the gap above them
 const showGrid=grid.length>0&&room-grid.length-1>=4;
 if(showGrid) room-=grid.length+1;
 room=Math.max(1,room);
 const empty=emptyState(state,theme);
 lines.push(...(empty?[empty]:commitRows(state,inner,room,selected,theme,now,true)));
 while(lines.length<available-hint.length-(showGrid?grid.length+1:0)-1) lines.push("");
 if(showGrid) lines.push("",...grid);
 lines.push("",...hint);
 return frame(lines,width,height,theme);
}

export interface GitDependencies { readRepository: typeof readRepository; readDetail: typeof readDetail; loadContributions: typeof loadContributions; }
const defaults: GitDependencies = { readRepository, readDetail, loadContributions };
export interface GitController { isOpen(): boolean; press(ctx: ExtensionContext): Promise<void> | undefined; }
/**
 * One controller per extension instance. press() opens the view already focused (sidebar from 110
 * columns, full-screen below) and closes it when pressed again; if focus moved back to the editor
 * meanwhile, a press focuses the view again instead.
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
 let closed=false,commitOpen=false,disposeEsc=()=>{},handle:OverlayHandle|undefined,size:{columns?:number;rows:number}={rows:24};
 // An open commit always uses the whole screen; the list follows the terminal width.
 const layoutOf=():GitLayout=>commitOpen?{mode:"full",width:size.columns ?? 80,height:size.rows}:gitLayout(size.columns ?? 80,size.rows);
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
  const search=new Input();let limit=200,generation=0,detailGeneration=0,lastWidth=80,focused=false,mode:GitLayout["mode"]|undefined;
  const redraw=()=>{if(!closed)tui.requestRender();};
  const layout=layoutOf;
  const close=()=>{closed=true;disposeEsc();register(undefined);done();};
  const focusView=()=>{handle?.focus();};
  // Key handling needs the body's length and file anchors; build it once per commit and width.
  let cachedBody:{detail:GitState["detail"];width:number;body:ReturnType<typeof commitBody>}|undefined;
  const bodyFor=(detail:CommitDetail|string,width:number)=>{
   if(cachedBody?.detail!==detail||cachedBody.width!==width) cachedBody={detail,width,body:commitBody(detail,width)};
   return cachedBody.body;
  };
  const setDetail=(detail:GitState["detail"])=>{state.detail=detail;state.detailOffset=0;commitOpen=detail!==undefined;};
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
  // Layout follows the live terminal size; full-screen always owns input, so a resize never leaves
  // the view without an owner of input. Widening back keeps whatever focus the view has.
  const reconcile=()=>{
   const next=layout().mode;if(next===mode)return;const previous=mode;mode=next;
   if(previous&&next==="full"&&!focused) queueMicrotask(()=>{if(!closed&&mode==="full"&&!focused)focusView();});
  };
  const panel={
   get focused(){return focused;},
   set focused(value:boolean){focused=value;search.focused=value&&!!state.searching;},
   render:(width:number)=>{
    lastWidth=width;reconcile();const current=layout();
    if(current.mode==="full") return renderGit(state,width,tui.terminal.rows,theme,Date.now());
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
     if(state.detail!==undefined){setDetail(undefined);detailGeneration++;}
     else close();
     return;
    }
    const page=Math.max(1,Math.floor((layout().mode==="sidebar"?layout().height-12:tui.terminal.rows-18)/2));
    const delta=matchesKey(data,"down")?1:matchesKey(data,"up")?-1:matchesKey(data,"pageDown")?page:matchesKey(data,"pageUp")?-page:0;
    if(state.detail!==undefined){
     const body=bodyFor(state.detail,Math.max(1,lastWidth-4)),room=commitRoom(tui.terminal.rows),offset=state.detailOffset??0;
     const last=Math.max(0,body.lines.length-room),commitPage=Math.max(1,room-2);
     const move=matchesKey(data,"pageDown")?commitPage:matchesKey(data,"pageUp")?-commitPage:delta;
     if(move) state.detailOffset=Math.max(0,Math.min(last,offset+move));
     else if(data==="n") state.detailOffset=Math.min(last,body.files.find(i=>i>offset)??offset);
     else if(data==="p") state.detailOffset=[...body.files].reverse().find(i=>i<offset)??0;
     return;
    }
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
     const token=++detailGeneration;setDetail("Loading commit…");
     void dependencies.readDetail(ctx.cwd,commit.hash).then(detail=>{if(!closed&&token===detailGeneration){setDetail(detail);redraw();}},()=>{if(!closed&&token===detailGeneration){setDetail("Commit detail unavailable; esc back.");redraw();}});
    }
   },
  };
  const container=createNativeFullscreenInteraction({keyboardTarget:panel,requestRender:redraw});container.addChild(panel);
  Object.defineProperty(container,"focused",{get:()=>panel.focused,set:(value:boolean)=>{panel.focused=value;}});
  register({isFocused:()=>focused,focus:focusView,close});
  mode=layout().mode;
  return container;
 },{overlay:true,overlayOptions:()=>overlayOptions,onHandle:h=>{handle=h;if(!closed)h.focus();}});
 } finally {closed=true;disposeEsc();register(undefined);}
}

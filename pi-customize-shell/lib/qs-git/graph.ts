import { execFile } from "node:child_process";
import { basename } from "node:path";

export interface Commit { hash: string; parents: string[]; author: string; email: string; timestamp: number; refs: string; subject: string; }
export interface Cell { text: string; lane: number; }
export interface GraphRow { commit: Commit; cells: Cell[]; connections: Cell[]; overflow: number; }
export interface Repository { repo: string; branch: string; branches: string[]; commits: Commit[]; total: number; isRepository: boolean; error?: string; }
export type Runner = (file: string, args: string[], cwd: string) => Promise<string>;

/** No shell, bounded bytes and time. SIGKILL also bounds misbehaving credential helpers. */
export function runCommand(file: string, args: string[], cwd: string, options: { timeout?: number; maxBuffer?: number } = {}): Promise<string> {
 return new Promise((resolve, reject) => {
  execFile(file, args, { cwd, encoding: "utf8", timeout: options.timeout ?? 8000, maxBuffer: options.maxBuffer ?? 4 * 1024 * 1024, killSignal: "SIGKILL", windowsHide: true }, (error, stdout) => error ? reject(error) : resolve(stdout));
 });
}

// Git cannot store NULs in these fields. -z supplies the final field terminator;
// unlike line/US splitting this preserves Unicode and literal unit separators.
export const LOG_FORMAT = "%H%x00%P%x00%an%x00%ae%x00%at%x00%D%x00%s";
export function parseLog(raw: string): Commit[] {
 const fields = raw.split("\0"), result: Commit[] = [];
 for (let i = 0; i + 6 < fields.length; i += 7) {
  const [hash, parents, author, email, time, refs, subject] = fields.slice(i, i + 7);
  if (!hash || !Number.isFinite(Number(time))) continue;
  result.push({ hash, parents: parents.split(" ").filter(Boolean), author, email, timestamp: Number(time), refs, subject });
 }
 return result;
}

/** Stable parent slots: holes are reused but live lanes never shift sideways.
 * Connection rows make both merges and converging branch histories explicit.
 */
export function layoutGraph(commits: readonly Commit[], cap = 8): GraphRow[] {
 const lanes: (string | null)[] = [];
 const rows: GraphRow[] = [];
 const free = () => { const i = lanes.indexOf(null); return i < 0 ? lanes.length : i; };
 const cells = (size: number) => Array.from({ length: Math.max(0, size * 2 - 1) }, (_, i) => ({ text: i % 2 === 0 && lanes[i / 2] ? "│" : " ", lane: Math.floor(i / 2) }));
 for (const commit of commits) {
  let lane = lanes.indexOf(commit.hash);
  if (lane < 0) { lane = free(); lanes[lane] = commit.hash; }
  const before = cells(Math.min(cap, lanes.length));
  if (lane < cap) before[lane * 2] = { text: "●", lane };
  lanes[lane] = null;
  const targets: number[] = [];
  for (const [index, parent] of commit.parents.entries()) {
   let target = lanes.indexOf(parent);
   if (target < 0) { target = index === 0 ? lane : free(); lanes[target] = parent; }
   targets.push(target);
   // Prefer the first child's left slot when histories converge. The join
   // row closes the old right slot; subsequent ancestors continue at left.
   if (index === 0 && target > lane) { lanes[lane] = parent; lanes[target] = null; }
  }
  while (lanes.length && lanes.at(-1) === null) lanes.pop();
  const next = cells(Math.min(cap, Math.max(lanes.length, targets.length ? Math.max(lane, ...targets) + 1 : 0)));
  for (const target of targets) {
   if (target === lane) continue;
   const left = Math.min(lane, target), right = Math.max(lane, target);
   for (let x = left * 2; x <= right * 2 && x < next.length; x++) {
    next[x] = { text: x === lane * 2 ? "├" : x === target * 2 ? (target > lane && commit.parents.length > 1 ? "┐" : target > lane ? "┘" : "├") : "─", lane };
   }
   // A commit in a right-hand slot joining an existing left lane closes it.
   if (lane > target && lane < cap) next[lane * 2] = { text: "┘", lane };
  }
  // Trim spaces, retaining lane colors independently from the rendered cap.
  while (before.at(-1)?.text === " ") before.pop();
  while (next.at(-1)?.text === " ") next.pop();
  rows.push({ commit, cells: before, connections: next, overflow: Math.max(0, Math.max(lanes.length, lane + 1) - cap) });
 }
 return rows;
}
export function filterCommits(commits: readonly Commit[], query: string): Commit[] {
 const q = query.toLocaleLowerCase();
 return commits.filter(c => `${c.subject} ${c.author}`.toLocaleLowerCase().includes(q));
}
export function cycleBranch(current: string | null, branches: readonly string[]): string | null {
 const choices = [null, ...branches]; return choices[(choices.indexOf(current) + 1) % choices.length];
}
export async function readRepository(cwd: string, options: { limit?: number; branch?: string | null } = {}, runner: Runner = runCommand): Promise<Repository> {
 const empty: Repository = { repo: basename(cwd), branch: "", branches: [], commits: [], total: 0, isRepository: false };
 let root: string;
 try { root = (await runner("git", ["rev-parse", "--show-toplevel"], cwd)).trim(); }
 catch { return empty; }
 try {
  const branches = (await runner("git", ["for-each-ref", "--format=%(refname:short)", "refs/heads/"], cwd)).trim().split("\n").filter(Boolean);
  if (options.branch && !branches.includes(options.branch)) throw Error("Branch no longer exists; press r to refresh.");
  const scope = options.branch ? [`refs/heads/${options.branch}`] : ["--all"];
  const limit = Math.max(1, Math.floor(options.limit ?? 200));
  const [raw, count, branch] = await Promise.all([
   runner("git", ["log", ...scope, "--topo-order", "-n", String(limit), "-z", `--format=${LOG_FORMAT}`, "--"], cwd),
   runner("git", ["rev-list", ...scope, "--count"], cwd),
   runner("git", ["rev-parse", "--abbrev-ref", "HEAD"], cwd).catch(() => runner("git", ["symbolic-ref", "--short", "HEAD"], cwd).catch(() => "")),
  ]);
  return { repo: basename(root), branch: branch.trim(), branches, commits: parseLog(raw), total: Number(count.trim()) || 0, isRepository: true };
 } catch { return { ...empty, repo: basename(root), isRepository: true, error: "Git history unavailable; press r to refresh." }; }
}
export interface FileChange { path: string; added: number; removed: number; binary: boolean; }
export interface CommitDetail { hash: string; author: string; email: string; date: string; timestamp: number; subject: string; body: string; files: FileChange[]; patch: string[]; truncated: boolean; }
/** Patches are shown line by line; beyond this the view says the diff was truncated. */
export const MAX_PATCH_LINES = 4000;
export function parsePatchCap(raw: string, cap = MAX_PATCH_LINES): { lines: string[]; truncated: boolean } {
 const lines = raw.replace(/\n$/, "").split("\n");
 return lines.length > cap ? { lines: lines.slice(0, cap), truncated: true } : { lines: raw ? lines : [], truncated: false };
}
/** --numstat -z: "added\tremoved\tpath\0" ("-\t-" for binary files; renames are disabled). */
export function parseNumstat(raw: string): FileChange[] {
 return raw.split("\0").filter(Boolean).map(entry => {
  const [added, removed, ...path] = entry.replace(/^\n+/, "").split("\t");
  const binary = added === "-" && removed === "-";
  return { path: path.join("\t"), added: binary ? 0 : Number(added) || 0, removed: binary ? 0 : Number(removed) || 0, binary };
 }).filter(file => file.path);
}
export async function readDetail(cwd: string, hash: string, runner: Runner = runCommand): Promise<CommitDetail> {
 if (!/^[a-f0-9]{40,64}$/.test(hash)) throw Error("Invalid commit hash");
 const show = ["show", "--no-ext-diff", "--no-renames", "--no-color"];
 const [message, numstat, patch] = await Promise.all([
  runner("git", ["show", "-s", "-z", "--format=%H%x00%an%x00%ae%x00%aI%x00%at%x00%s%x00%b", hash, "--"], cwd),
  runner("git", [...show, "--numstat", "-z", "--format=", hash, "--"], cwd),
  // A diff over the runner's byte cap is reported as truncated instead of failing the whole view.
  runner("git", [...show, "--patch", "--format=", hash, "--"], cwd).then(raw => parsePatchCap(raw), () => ({ lines: [] as string[], truncated: true })),
 ]);
 const [full, author, email, date, time, subject, body = ""] = message.split("\0");
 return { hash: full, author, email, date, timestamp: Number(time) || 0, subject, body: body.trim(), files: parseNumstat(numstat), patch: patch.lines, truncated: patch.truncated };
}

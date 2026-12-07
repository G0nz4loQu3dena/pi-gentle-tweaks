import { stat } from "node:fs/promises";

interface Scan<T> { paths: string[]; value: T }
async function stamp(paths: string[]): Promise<string> {
 return JSON.stringify(await Promise.all(paths.map(async path => {
  try { const s = await stat(path); return [path, s.mtimeMs, s.ctimeMs, s.size, s.ino]; }
  catch (error) { return [path, (error as NodeJS.ErrnoException).code]; }
 })));
}

/** Session-local memo: stat directories (including absent roots) and skill
 * files, but avoid readdir/readFile/frontmatter parsing on unchanged turns. */
export function createSkillScanMemo<T>(scan: (cwd: string) => Promise<Scan<T>>) {
 let cached: { cwd: string; scan: Scan<T>; stamp: string } | undefined;
 let generation = 0;
 return {
  clear() { generation++; cached = undefined; },
  async read(cwd: string): Promise<T> {
   if (cached?.cwd === cwd && await stamp(cached.scan.paths) === cached.stamp) return cached.scan.value;
   const epoch = generation;
   const result = await scan(cwd);
   const signature = await stamp(result.paths);
   if (generation === epoch) cached = { cwd, scan: result, stamp: signature };
   return result.value;
  },
 };
}

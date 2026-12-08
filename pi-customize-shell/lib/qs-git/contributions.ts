import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { writeJsonAtomic } from "../../extensions/history/atomic-write.ts";
import { runCommand, type Runner } from "./graph.ts";

export interface Day { date: string; count: number; }
export interface Calendar { total: number; weeks: Day[][]; }
export interface Contributions { calendar?: Calendar; cached: boolean; age: number; hint?: string; }
export const CACHE_TTL = 60 * 60 * 1000;
const QUERY = "query { viewer { contributionsCollection { contributionCalendar { totalContributions weeks { contributionDays { date contributionCount } } } } } }";
function validateCalendar(value: unknown): Calendar {
 const c = value as Calendar;
 if (!c || !Number.isInteger(c.total) || c.total < 0 || !Array.isArray(c.weeks) || c.weeks.length > 54 || !c.weeks.every(week => Array.isArray(week) && week.length <= 7 && week.every(day => day && /^\d{4}-\d{2}-\d{2}$/.test(day.date) && Number.isInteger(day.count) && day.count >= 0))) throw Error("Invalid contribution calendar");
 return c;
}
export function parseCalendar(raw: string): Calendar {
 const data = JSON.parse(raw)?.data?.viewer?.contributionsCollection?.contributionCalendar;
 if (!data || !Array.isArray(data.weeks)) throw Error("GitHub calendar unavailable");
 return validateCalendar({ total: data.totalContributions, weeks: data.weeks.map((week: { contributionDays: { date: string; contributionCount: number }[] }) => week.contributionDays.map(day => ({ date: day.date, count: day.contributionCount }))) });
}
/** Positive-day quartiles; empty days are always level zero. */
export function contributionLevel(count: number, calendar: Calendar): number {
 if (count <= 0) return 0;
 const values = calendar.weeks.flat().map(d => d.count).filter(n => n > 0).sort((a,b) => a-b);
 if (!values.length) return 1;
 for (let level = 1; level < 4; level++) if (count <= values[Math.max(0, Math.ceil(values.length * level / 4) - 1)]) return level;
 return 4;
}
export async function loadContributions(agentDir: string, runner: Runner = runCommand, now = Date.now(), force = false): Promise<Contributions> {
 const path = join(agentDir, "qs-git", "contributions.json");
 let saved: { fetchedAt: number; calendar: Calendar } | undefined;
 try {
  const data = JSON.parse(await readFile(path, "utf8"));
  if (data.schema === 1 && Number.isFinite(data.fetchedAt) && data.fetchedAt <= now) saved = { fetchedAt: data.fetchedAt, calendar: validateCalendar(data.calendar) };
 } catch { /* Derived cache is optional, including corrupt or old schemas. */ }
 const age = saved ? now - saved.fetchedAt : 0;
 if (saved && age < CACHE_TTL && !force) return { calendar: saved.calendar, cached: false, age };
 try {
  const calendar = parseCalendar(await runner("gh", ["api", "graphql", "-f", `query=${QUERY}`], agentDir));
  writeJsonAtomic(path, { schema: 1, fetchedAt: now, calendar });
  return { calendar, cached: false, age: 0 };
 } catch {
  return saved ? { calendar: saved.calendar, cached: true, age } : { cached: false, age: 0, hint: "GitHub activity unavailable · install gh and run gh auth login" };
 }
}

import { isAbsolute } from "node:path";
import { CustomTabStore } from "../custom-tabs/store.ts";
import { SETTINGS_REGISTRY } from "../custom-tabs/registry.ts";

interface Preference { label: string; value: string; skill?: string }
interface Skill { name: string; filePath: string }
const HEADING = "## Owner preferences (from /qs:settings)";
const TRUNCATED = "[Owner preferences truncated]";
const MAX_BYTES = 2048;
const singleLine = (value: string) => value.replace(/[\s\u0000-\u001f\u007f]+/gu, " ").trim();

/** Reuse the validated store, admitting historical skill names only for this read-only snapshot. */
export function readPreferences(agentDir: string): Preference[] {
	const store = new CustomTabStore(agentDir, { registry: SETTINGS_REGISTRY, installedSkills: [], allowHistoricalSkills: true });
	const preferences: Preference[] = [];
	for (const tab of store.listTabs()) {
		if (tab.status !== "saved") continue;
		const state = store.readTab(tab.slug);
		if (!state.ok || state.value.draft || state.value.spec?.kind !== "preferences") continue;
		const values = store.readValues(tab.slug);
		if (!values.ok) continue;
		for (const field of state.value.spec.fields) {
			const value = values.value[field.id] ?? field.default;
			if (typeof value !== "string" || !singleLine(value)) continue;
			preferences.push({ label: singleLine(field.label), value: singleLine(value), skill: field.skill });
		}
	}
	return preferences;
}

/** Pi's public before_agent_start options.skills is the resolved, installed skill list
 * also consumed by skill-registry.ts. No scans, registry writes, or skill loading. */
export function renderPreferences(preferences: readonly Preference[], skills: readonly Skill[]): string {
	if (!preferences.length) return "";
	const paths = new Map(skills.filter(skill => isAbsolute(skill.filePath)).map(skill => [skill.name, skill.filePath]));
	const lines = [HEADING];
	for (const preference of preferences) {
		let line = `- ${preference.label}: ${preference.value}`;
		if (preference.skill) {
			const path = paths.get(preference.skill);
			const name = singleLine(preference.skill);
			line += path ? ` — skill: ${name} (load ${singleLine(path)} before this kind of work)` : ` (skill ${name} not installed)`;
		}
		// Reserve space for the marker before accepting each complete line. Never
		// split a Unicode code point, value, or skill path at the byte boundary.
		if (Buffer.byteLength([...lines, line, TRUNCATED].join("\n"), "utf8") > MAX_BYTES) {
			lines.push(TRUNCATED); break;
		}
		lines.push(line);
	}
	return lines.join("\n");
}

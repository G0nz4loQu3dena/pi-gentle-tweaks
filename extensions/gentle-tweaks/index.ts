// gentle-tweaks: local adjustments on top of gentle-pi that survive its updates.
// Configured by `<agentDir>/gentle-tweaks.json` (see config.ts for the schema and defaults).
//  1. statusLine: every extension status (permissions, Engram, YOLO…) goes on one line BELOW the
//     editor, above the footer. It also absorbs the "gentle:yolo" widget (otherwise above the editor).
//  2. settings: restores the configured values/lists in settings.json (gentle-pi's postinstall, for
//     example, sets tuiMode back to "fullscreen") and applies package filters to packages that are
//     already installed. It never adds or installs packages.
//  3. projectWarnings: warns when a trusted project's .pi/settings.json overrides those settings
//     (warning only, the project file is never edited).
//  4. gentleShell: "off" sets GENTLE_PI_SHELL=off for this process when it is not already set.
// If Pi changes its internals the status-line patch is skipped and gentle-pi's layout stays as is.
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { DefaultPackageManager, InteractiveMode, SettingsManager, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Text } from "@earendil-works/pi-tui";
import { loadConfig, resolveAgentDir, type GentleTweaksConfig } from "./config.ts";
import { buildTargets, newlyEnabled, scalarOverrides, type Resolved } from "./project-guard.ts";
import { enforceSettingsFile } from "./settings.ts";

const MODE_KEY = "gentle:mode";
const YOLO_KEY = "gentle:yolo";
const LINE_KEY = "gentle-tweaks:statuses";
const PATCHED = Symbol.for("gentle-tweaks.patched.v2");
const STATE = Symbol.for("gentle-tweaks.state.v2");

type Proto = {
	setExtensionStatus?: (this: unknown, key: string, text: string | undefined) => void;
	setExtensionWidget?: (this: unknown, key: string, content: unknown, options?: { placement?: string }) => void;
	resetExtensionUI?: (this: unknown) => void;
	[PATCHED]?: boolean;
};

const g = globalThis as typeof globalThis & { [STATE]?: Map<string, string> };
const statuses: Map<string, string> = (g[STATE] ??= new Map());

// Order: permissions first, YOLO last; everything else in arrival order (like the footer).
function ordered(): [string, string][] {
	const rest = [...statuses].filter(([k]) => k !== MODE_KEY && k !== YOLO_KEY);
	const mode = statuses.get(MODE_KEY), yolo = statuses.get(YOLO_KEY);
	return [...(mode ? [[MODE_KEY, mode] as [string, string]] : []), ...rest, ...(yolo ? [[YOLO_KEY, yolo] as [string, string]] : [])];
}

function lineContent() {
	if (statuses.size === 0) return undefined;
	return (_tui: unknown, theme: { fg: (c: string, s: string) => string }) => {
		const sep = theme.fg("dim", "  ·  ");
		const text = ordered().map(([k, v]) => (k === YOLO_KEY ? theme.fg("warning", v) : k === MODE_KEY ? theme.fg("dim", v) : v)).join(sep);
		return new Text(text, 0, 0); // no padding: aligns with the footer's column 0
	};
}

function patchInteractiveMode(): boolean {
	const proto = (InteractiveMode as unknown as { prototype: Proto })?.prototype;
	if (!proto || typeof proto.setExtensionStatus !== "function" || typeof proto.setExtensionWidget !== "function" ||
		typeof proto.resetExtensionUI !== "function") return false;
	if (proto[PATCHED]) return true;
	const origStatus = proto.setExtensionStatus;
	const origWidget = proto.setExtensionWidget;
	const origReset = proto.resetExtensionUI;
	const repaint = (self: unknown) => origWidget.call(self, LINE_KEY, lineContent(), { placement: "belowEditor" });
	// Every extension status leaves the footer and goes to one line below the editor.
	proto.setExtensionStatus = function (key, text) {
		const clean = typeof text === "string" && text.trim() ? text : undefined;
		if (clean === undefined) statuses.delete(key); else statuses.set(key, clean);
		origStatus.call(this, key, undefined);
		repaint(this);
	};
	proto.setExtensionWidget = function (key, content, options) {
		if (key === YOLO_KEY) return; // the YOLO banner is already on our line
		origWidget.call(this, key, content, options);
	};
	proto.resetExtensionUI = function () {
		statuses.clear(); // reload / session switch: extensions publish their statuses again
		origReset.call(this);
	};
	proto[PATCHED] = true;
	return true;
}

// Effective result from Pi's own resolver, without (trusted=false) or with the project. Installs nothing.
async function resolveEffective(cwd: string, agentDir: string, trusted: boolean): Promise<Resolved> {
	const settingsManager = SettingsManager.create(cwd, agentDir, { projectTrusted: trusted });
	const pm = new DefaultPackageManager({ cwd, agentDir, settingsManager, builtinExtensions: ["codemode"], commandOutput: "ignore" });
	const r = await pm.resolve(async () => "skip");
	return { extensions: r.extensions ?? [], skills: r.skills ?? [] };
}

async function projectWarnings(cwd: string, agentDir: string, config: GentleTweaksConfig): Promise<string[]> {
	const project = JSON.parse(readFileSync(join(cwd, ".pi", "settings.json"), "utf8"));
	const [base, withProject] = await Promise.all([resolveEffective(cwd, agentDir, false), resolveEffective(cwd, agentDir, true)]);
	return [
		...scalarOverrides(project, config.settings.values),
		...newlyEnabled(base, withProject, buildTargets(config.settings, homedir())),
	];
}

export default function (pi: ExtensionAPI) {
	const agentDir = resolveAgentDir();
	const loaded = loadConfig(agentDir);
	const config = loaded.config;
	let warning = loaded.warning; // shown once per load, not on every session switch
	// gentle-shell reads GENTLE_PI_SHELL when it loads; setting it here also covers /reload in this
	// process when the shell rc did not export it. An explicit user value always wins.
	if (config.gentleShell === "off" && !process.env.GENTLE_PI_SHELL) process.env.GENTLE_PI_SHELL = "off";
	const patched = config.statusLine ? patchInteractiveMode() : true;
	const fixed = enforceSettingsFile(agentDir, config.settings);
	pi.on("session_start", async (_event, ctx) => {
		if (ctx.mode !== "tui") return;
		if (warning) {
			ctx.ui.notify(warning, "warning");
			warning = undefined;
		}
		if (fixed.length) ctx.ui.notify(`gentle-tweaks: restored in settings.json: ${fixed.join(", ")}. Restart pi to apply.`, "warning");
		if (!patched) ctx.ui.notify("gentle-tweaks: could not move the status line (Pi's internal API changed).", "warning");
		if (!config.projectWarnings) return;
		// Pi only applies a project's .pi/settings.json when the project is trusted; otherwise there is nothing to warn about.
		try {
			if (!ctx.isProjectTrusted()) return;
			const found = await projectWarnings(ctx.cwd, agentDir, config);
			if (found.length) ctx.ui.notify(`gentle-tweaks: this project's .pi/settings.json overrides your configuration:\n- ${found.join("\n- ")}`, "warning");
		} catch {
			// no .pi/settings.json, unreadable, or trust API missing: do not warn
		}
	});
}

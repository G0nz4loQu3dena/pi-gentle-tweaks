// gentle-tweaks: ajustes locales sobre gentle-pi que sobreviven a sus actualizaciones.
//  1. Todos los status de extensiones (permisos, Engram 🧠, YOLO…) en una línea DEBAJO de la caja,
//     encima del footer. Absorbe también el widget "gentle:yolo" (antes encima de la caja).
//  2. Restaura en settings.json los ajustes de WANTED_VALUES/WANTED_LISTS/WANTED_PACKAGES
//     (el postinstall de gentle-pi, por ejemplo, vuelve tuiMode a "fullscreen").
//  3. Avisa si el .pi/settings.json de un proyecto confiable pisa esos ajustes (solo avisa, no lo edita).
// Si Pi cambia sus internos, el parche no se aplica y todo queda como gentle-pi lo dibuja (sin romper).
import { readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { DefaultPackageManager, InteractiveMode, SettingsManager, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Text } from "@earendil-works/pi-tui";
import { newlyEnabled, packageName, scalarOverrides, type Resolved, type Target } from "./project-guard.ts";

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

// Orden: permisos primero, YOLO al final; el resto en orden de llegada (como el footer).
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
		return new Text(text, 0, 0); // sin padding: alinea con la columna 0 del footer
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
	// Todos los status de extensiones salen del footer y van a una línea debajo de la caja.
	proto.setExtensionStatus = function (key, text) {
		const clean = typeof text === "string" && text.trim() ? text : undefined;
		if (clean === undefined) statuses.delete(key); else statuses.set(key, clean);
		origStatus.call(this, key, undefined);
		repaint(this);
	};
	proto.setExtensionWidget = function (key, content, options) {
		if (key === YOLO_KEY) return; // el banner YOLO ya va en nuestra línea
		origWidget.call(this, key, content, options);
	};
	proto.resetExtensionUI = function () {
		statuses.clear(); // reload / cambio de sesión: las extensiones vuelven a publicar
		origReset.call(this);
	};
	proto[PATCHED] = true;
	return true;
}

// Ajustes de settings.json que deben sobrevivir a una actualización. Las listas solo agregan lo que falta.
const WANTED_LISTS: Record<string, string[]> = {
	extensions: ["-builtin:codemode"],
	skills: ["-~/.agents/skills/_shared/provider-defect-report.md"],
};

// Valores simples que se restauran si una actualización los cambia o los borra.
const WANTED_VALUES: Record<string, unknown> = {
	tuiMode: "regular",
	quietStartup: "header", // oculta el listado [Skills]/[Prompts]/[Extensions] al iniciar
};

// Paquetes requeridos y, opcionalmente, extensiones suyas que no deben cargarse.
// Una entrada puede ser texto ("npm:x") u objeto ({ source, extensions }); ver docs/packages.md de Pi.
// Un filtro solo con exclusiones ("-ruta") carga todo el paquete menos esa ruta exacta.
const WANTED_PACKAGES: { source: string; exclude?: string[] }[] = [
	{ source: "npm:gentle-pi", exclude: ["-extensions/startup-banner.ts"] }, // banner rosa + tabla al iniciar
	{ source: "npm:gentle-engram" },
];

type PackageEntry = string | { source?: unknown; extensions?: unknown; [k: string]: unknown };

export function enforcePackages(settings: { packages?: unknown }): boolean {
	if (settings.packages !== undefined && !Array.isArray(settings.packages)) return false; // forma desconocida: no tocar
	const list: PackageEntry[] = Array.isArray(settings.packages) ? [...settings.packages] : [];
	let changed = false;
	for (const want of WANTED_PACKAGES) {
		const idx = list.findIndex((e) => packageName(typeof e === "string" ? e : e?.source) === packageName(want.source));
		const exclude = want.exclude ?? [];
		if (idx === -1) {
			list.push(exclude.length ? { source: want.source, extensions: [...exclude] } : want.source);
			changed = true;
			continue;
		}
		if (!exclude.length) continue;
		const entry = list[idx];
		if (typeof entry === "string") {
			list[idx] = { source: entry, extensions: [...exclude] }; // conserva la versión fijada, si la hay
			changed = true;
			continue;
		}
		// Objeto: si ya tiene un filtro propio, solo se agregan las exclusiones que falten.
		if (entry.extensions !== undefined && !Array.isArray(entry.extensions)) continue; // forma desconocida
		// extensions: [] significa "ninguna extensión de este paquete": es una decisión del usuario, no se toca.
		if (Array.isArray(entry.extensions) && entry.extensions.length === 0) continue;
		const current = Array.isArray(entry.extensions) ? (entry.extensions as unknown[]) : [];
		const missing = exclude.filter((x) => !current.includes(x));
		if (!missing.length) continue;
		list[idx] = { ...entry, extensions: [...current, ...missing] };
		changed = true;
	}
	if (changed) settings.packages = list;
	return changed;
}

const agentDir = () => process.env.PI_CODING_AGENT_DIR || join(homedir(), ".pi", "agent");

// Recursos que tenés desactivados y que un proyecto podría reactivar (derivados de la config de arriba).
const TARGETS: Target[] = [
	...WANTED_PACKAGES.flatMap((p) =>
		(p.exclude ?? []).map((x) => {
			const path = x.replace(/^[-!]/, "");
			return { kind: "extensions" as const, pathSuffix: `${packageName(p.source)!.slice(4)}/${path}`, label: path };
		}),
	),
	...(WANTED_LISTS.extensions ?? []).filter((x) => x.startsWith("-")).map((x) => ({ kind: "extensions" as const, pathSuffix: x.slice(1), label: x.slice(1) })),
	...(WANTED_LISTS.skills ?? []).filter((x) => x.startsWith("-")).map((x) => {
		const raw = x.slice(1);
		return { kind: "skills" as const, pathSuffix: raw.startsWith("~/") ? join(homedir(), raw.slice(2)) : raw, label: raw };
	}),
];

// Resultado efectivo según el propio resolver de Pi, sin (trusted=false) o con el proyecto. No instala nada.
async function resolveEffective(cwd: string, trusted: boolean): Promise<Resolved> {
	const settingsManager = SettingsManager.create(cwd, agentDir(), { projectTrusted: trusted });
	const pm = new DefaultPackageManager({ cwd, agentDir: agentDir(), settingsManager, builtinExtensions: ["codemode"], commandOutput: "ignore" });
	const r = await pm.resolve(async () => "skip");
	return { extensions: r.extensions ?? [], skills: r.skills ?? [] };
}

async function projectWarnings(cwd: string): Promise<string[]> {
	const project = JSON.parse(readFileSync(join(cwd, ".pi", "settings.json"), "utf8"));
	const [base, withProject] = await Promise.all([resolveEffective(cwd, false), resolveEffective(cwd, true)]);
	return [...scalarOverrides(project, WANTED_VALUES), ...newlyEnabled(base, withProject, TARGETS)];
}

function enforceRegularTui(): string[] {
	const dir = agentDir();
	const file = join(dir, "settings.json");
	try {
		const raw = readFileSync(file, "utf8");
		const settings = JSON.parse(raw);
		const fixed: string[] = [];
		for (const [key, value] of Object.entries(WANTED_VALUES)) {
			if (settings[key] === value) continue;
			settings[key] = value;
			fixed.push(key);
		}
		if (enforcePackages(settings)) fixed.push("packages");
		for (const [key, wanted] of Object.entries(WANTED_LISTS)) {
			const current: string[] = Array.isArray(settings[key]) ? settings[key] : [];
			const missing = wanted.filter((w) => !current.includes(w));
			if (missing.length === 0) continue;
			settings[key] = [...current, ...missing];
			fixed.push(key);
		}
		if (fixed.length) writeFileSync(file, JSON.stringify(settings, null, 2) + "\n");
		return fixed;
	} catch {
		return []; // settings ilegible: no tocar
	}
}

export default function (pi: ExtensionAPI) {
	// Respaldo de ~/.zshrc: gentle-shell lee GENTLE_PI_SHELL al cargar; queda fijado para los /reload
	// de este proceso aunque la terminal no haya cargado la variable.
	if (!process.env.GENTLE_PI_SHELL) process.env.GENTLE_PI_SHELL = "off";
	const patched = patchInteractiveMode();
	const fixedTui = enforceRegularTui();
	pi.on("session_start", async (_event, ctx) => {
		if (ctx.mode !== "tui") return;
		if (fixedTui.length) ctx.ui.notify(`gentle-tweaks: restaurado en settings.json: ${fixedTui.join(", ")}. Reinicia pi para aplicarlo.`, "warning");
		if (!patched) ctx.ui.notify("gentle-tweaks: no se pudo mover la línea de estados (cambió la API interna de Pi).", "warning");
		// Pi solo aplica el .pi/settings.json del proyecto si es confiable; si no, no hay nada que avisar.
		try {
			if (!ctx.isProjectTrusted()) return;
			const found = await projectWarnings(ctx.cwd);
			if (found.length) ctx.ui.notify(`gentle-tweaks: el .pi/settings.json de este proyecto pisa tu configuración:\n- ${found.join("\n- ")}`, "warning");
		} catch {
			// sin .pi/settings.json, ilegible o API de confianza ausente: no avisar
		}
	});
}

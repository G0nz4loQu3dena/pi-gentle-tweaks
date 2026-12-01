// Lógica pura (sin imports de Pi) para detectar cuándo el .pi/settings.json de un proyecto
// pisa la configuración personal que gentle-tweaks protege. Solo detecta: nunca escribe
// archivos del proyecto, que pertenecen al repositorio.
//
// Las reglas de paquetes/extensiones/skills de Pi (filtros, deltas autoload:false, built-ins)
// NO se reimplementan aquí: index.ts le pide al propio resolver de Pi el resultado efectivo
// sin y con el proyecto, y esta función solo compara ambos resultados.

// "npm:gentle-pi@5.1.0" y "npm:gentle-pi" son el mismo paquete: se compara sin la versión.
export function packageName(source: unknown): string | undefined {
	if (typeof source !== "string") return undefined;
	if (!source.startsWith("npm:")) return source;
	const spec = source.slice(4);
	const at = spec.lastIndexOf("@");
	return "npm:" + (at > 0 ? spec.slice(0, at) : spec); // at === 0 es un scope (@org/pkg)
}

// Valores simples: en Pi el valor del proyecto reemplaza al personal (deep merge).
export function scalarOverrides(project: unknown, wanted: Record<string, unknown>): string[] {
	if (typeof project !== "object" || project === null || Array.isArray(project)) return [];
	const p = project as Record<string, unknown>;
	return Object.entries(wanted)
		.filter(([key, value]) => key in p && p[key] !== value)
		.map(([key, value]) => `${key}=${JSON.stringify(p[key])} (tuyo: ${JSON.stringify(value)})`);
}

export type Resource = { path: string; enabled: boolean };
export type Resolved = { extensions: Resource[]; skills: Resource[] };
// Un recurso que tenés desactivado: se reconoce por el final de su ruta resuelta.
export type Target = { kind: keyof Resolved; pathSuffix: string; label: string };

const isOn = (list: Resource[] | undefined, suffix: string) =>
	(list ?? []).some((r) => r.enabled && (r.path === suffix || r.path.endsWith("/" + suffix)));

// Avisa por cada recurso apagado sin el proyecto y encendido con el proyecto.
export function newlyEnabled(base: Resolved, withProject: Resolved, targets: Target[]): string[] {
	return targets
		.filter((t) => !isOn(base[t.kind], t.pathSuffix) && isOn(withProject[t.kind], t.pathSuffix))
		.map((t) => `${t.kind}: reactiva ${t.label}`);
}

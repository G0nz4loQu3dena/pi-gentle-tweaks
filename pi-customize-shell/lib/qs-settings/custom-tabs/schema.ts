/** Pure declarative boundary. No filesystem, Pi imports, or executable model output. */
export type FieldType = "toggle" | "select" | "text" | "number";
export type Value = string | number | boolean;
export type Result<T> = { ok: true; value: T } | { ok: false; errors: string[] };
export interface RegistryTarget { readonly id: string; readonly type: FieldType; readonly options?: readonly string[] }
interface FieldBase { id: string; label: string; help?: string }
export interface SettingsField extends FieldBase { type: FieldType; target: string }
export type PreferenceField = FieldBase & { skill?: string; default?: string } & ({ type: "text" } | { type: "select"; options: string[] });
interface TabBase { version: 1; name: string; slug: string; description: string }
export type TabSpec = TabBase & ({ kind: "settings"; fields: SettingsField[] } | { kind: "preferences"; fields: PreferenceField[] });
export interface ValidationContext {
	registry: readonly RegistryTarget[];
	installedSkills: readonly string[];
	/** Read-only consumers may retain saved links after a skill is uninstalled. Never enable for authoring. */
	allowHistoricalSkills?: boolean;
}
export const success = <T>(value: T): Result<T> => ({ ok: true, value });
export const failure = <T = never>(...errors: string[]): Result<T> => ({ ok: false, errors });
export const isRecord = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
export const isSlug = (value: unknown): value is string => typeof value === "string" && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value) && value.length <= 32;
export function slugFromName(name: string): string {
	return name.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}
function stringError(value: unknown, max: number, nonempty = false): string | undefined {
	return typeof value !== "string" || [...value].length > max || (nonempty && !value.trim())
		? `must be a ${nonempty ? "non-empty " : ""}string of at most ${max} characters` : undefined;
}
export function valueError(type: FieldType, value: unknown, options?: readonly string[]): string | undefined {
	if (type === "text") return stringError(value, 500);
	if (type === "toggle") return typeof value === "boolean" ? undefined : "must be a boolean";
	if (type === "number") return typeof value === "number" && Number.isFinite(value) ? undefined : "must be a finite number";
	return typeof value === "string" && options?.includes(value) ? undefined : "must be one of the options";
}
/** Errors are stable path + reason strings, in input/schema order. Invalid data is never normalized silently. */
export function validateTabSpec(input: unknown, context: ValidationContext): Result<TabSpec> {
	if (!isRecord(input)) return failure("spec: must be an object");
	const errors: string[] = [];
	const unknown = (obj: Record<string, unknown>, keys: string[], prefix = "") => {
		for (const key of Object.keys(obj)) if (!keys.includes(key)) errors.push(`${prefix}${key}: unknown key`);
	};
	const text = (value: unknown, path: string, max: number, nonempty = false) => { const reason = stringError(value, max, nonempty); if (reason) errors.push(`${path}: ${reason}`); };
	unknown(input, ["version", "name", "slug", "description", "kind", "fields"]);
	if (input.version !== 1) errors.push("version: must be 1");
	text(input.name, "name", 32, true); text(input.description, "description", 500, true);
	if (typeof input.name === "string" && !stringError(input.name, 32, true)) {
		const slug = slugFromName(input.name);
		if (!isSlug(slug) || input.slug !== slug) errors.push(`slug: must equal name-derived slug ${slug || "(name must contain letters or digits)"}`);
	} else if (!isSlug(input.slug)) errors.push("slug: must be kebab-case");
	if (input.kind !== "settings" && input.kind !== "preferences") errors.push("kind: must be settings or preferences");
	if (!Array.isArray(input.fields)) errors.push("fields: must be an array");
	else if (input.fields.length > 20) errors.push("fields: must contain at most 20 fields");
	else {
		const ids = new Set<string>();
		input.fields.forEach((field: unknown, index: number) => {
			const path = `fields[${index}]`;
			if (!isRecord(field)) { errors.push(`${path}: must be an object`); return; }
			unknown(field, ["type", "id", "label", "help", ...(input.kind === "settings" ? ["target"] : ["default", "skill", ...(field.type === "select" ? ["options"] : [])])], `${path}.`);
			if (typeof field.id !== "string" || !/^[a-z][a-z0-9_-]{0,39}$/.test(field.id)) errors.push(`${path}.id: must match [a-z][a-z0-9_-]{0,39}`);
			else { if (ids.has(field.id)) errors.push(`${path}.id: duplicate id`); ids.add(field.id); }
			text(field.label, `${path}.label`, 40, true);
			if (Object.hasOwn(field, "help")) text(field.help, `${path}.help`, 120);
			if (input.kind === "settings") {
				const target = context.registry.find(entry => entry.id === field.target);
				if (!target) errors.push(`${path}.target: unknown setting`);
				else if (field.type !== target.type) errors.push(`${path}.type: must match target type ${target.type}`);
			} else {
				if (field.type !== "text" && field.type !== "select") errors.push(`${path}.type: must be text or select`);
				let options: string[] | undefined;
				if (field.type === "select") {
					if (!Array.isArray(field.options) || !field.options.length) errors.push(`${path}.options: must be a non-empty array`);
					else {
						const seen = new Set<string>();
						field.options.forEach((option: unknown, i: number) => {
							text(option, `${path}.options[${i}]`, 500, true);
							if (typeof option === "string") { if (seen.has(option)) errors.push(`${path}.options[${i}]: duplicate option`); seen.add(option); }
						});
						options = field.options as string[];
					}
				}
				if (Object.hasOwn(field, "default")) {
					const reason = valueError(field.type === "select" ? "select" : "text", field.default, options);
					if (reason) errors.push(`${path}.default: ${reason}`);
				}
				if (Object.hasOwn(field, "skill") && (typeof field.skill !== "string" || !field.skill.trim() || (context.allowHistoricalSkills !== true && !context.installedSkills.includes(field.skill)))) errors.push(`${path}.skill: unknown installed skill`);
			}
		});
	}
	return errors.length ? failure(...errors) : success(structuredClone(input) as unknown as TabSpec);
}
/** Partial values are allowed: unset fields use defaults in the consumer. Unknown ids are never persisted. */
export function validateValues(spec: TabSpec, input: unknown, registry: readonly RegistryTarget[]): Result<Record<string, Value>> {
	if (!isRecord(input)) return failure("values: must be an object");
	const errors: string[] = [];
	for (const [id, value] of Object.entries(input)) {
		const field = spec.fields.find(field => field.id === id);
		if (!field) { errors.push(`values.${id}: unknown field`); continue; }
		const options = "target" in field ? registry.find(entry => entry.id === field.target)?.options : field.type === "select" ? field.options : undefined;
		const reason = valueError(field.type, value, options);
		if (reason) errors.push(`values.${id}: ${reason}`);
	}
	return errors.length ? failure(...errors) : success(structuredClone(input) as Record<string, Value>);
}

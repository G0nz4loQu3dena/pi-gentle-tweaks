import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const ROOT = join(import.meta.dirname, "..");
const read = (name: string) => JSON.parse(readFileSync(join(ROOT, "themes", name), "utf8"));

test("Quedena-Dark covers every color role the bundled Gentle theme defines", () => {
	const quedena = read("Quedena-Dark.json");
	const gentle = read("Gentle.json");
	assert.equal(quedena.name, "Quedena-Dark");
	assert.equal(quedena.$schema, gentle.$schema);
	assert.deepEqual(Object.keys(quedena.colors).sort(), Object.keys(gentle.colors).sort());
	for (const [role, ref] of Object.entries<string>(quedena.colors)) {
		assert.ok(ref.startsWith("#") || ref in quedena.vars, `${role} -> ${ref} must resolve`);
	}
	for (const ref of Object.values<string>(quedena.export)) assert.ok(ref in quedena.vars, `export ${ref} must resolve`);
});

test("Quedena-Dark uses the Figma Brand-Identity dark-mode tokens", () => {
	const { vars, colors } = read("Quedena-Dark.json");
	const resolve = (role: string) => vars[colors[role]] ?? colors[role];
	assert.equal(vars.bg, "#0F172A"); // surface/page dark -> brand/navy
	assert.equal(resolve("text"), "#F8FAFC"); // text/primary dark -> brand/background
	assert.equal(resolve("muted"), "#94A3B8"); // text/muted dark -> brand/slate-light
	assert.equal(resolve("border"), "#475569"); // border/default dark -> brand/slate
	assert.equal(resolve("accent"), "#60A5FA"); // edge/emphasis dark -> brand/primary-light
	assert.equal(resolve("borderAccent"), "#2563EB"); // action/primary -> brand/primary
});

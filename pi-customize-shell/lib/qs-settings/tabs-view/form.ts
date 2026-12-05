import { Input, matchesKey, truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import { sanitizeTerminalText } from "../../terminal-theme.ts";
import { panelFooterGap } from "../../panel-footer.ts";
import { SETTINGS_REGISTRY, readSetting, writeSettings, type SettingsLocation } from "../custom-tabs/registry.ts";
import { validateValues, valueError, type TabSpec, type Value } from "../custom-tabs/schema.ts";
import { CustomTabStore } from "../custom-tabs/store.ts";

type Theme = { fg(role: any, text: string): string };
/** One form owns its input mode; tab navigation never steals keys from an editor. */
export class TabForm {
 private cursor = 0;
 private stored: Record<string, Value> = {};
 private values: Record<string, Value> = {};
 private input = new Input();
 private editing: "text" | "select" | null = null;
 private option = 0;
 private notice = "";
 private loadError = "";
 private saveFailed = false;
 readonly spec: TabSpec;
 private store: CustomTabStore;
 private location: SettingsLocation;
 private report: (s: string, level: "error" | "info") => void;
 private draft: boolean;
 constructor(spec: TabSpec, store: CustomTabStore, location: SettingsLocation, report: (s: string, level: "error" | "info") => void, draft = false) {
  this.spec = spec; this.store = store; this.location = location; this.report = report; this.draft = draft;
  this.load();
 }
 private load() {
  const values: Record<string, Value> = {};
  this.loadError = ""; this.saveFailed = false;
  if (this.spec.kind === "settings") {
   for (const field of this.spec.fields) {
    const result = readSetting(field.target, this.location);
    if (result.ok === false) { this.loadError = result.errors.join("; "); break; }
    values[field.id] = result.value;
   }
  } else {
   const result = this.store.readValues(this.spec.slug);
   if (result.ok === false) this.loadError = result.errors.join("; ");
   else for (const field of this.spec.fields) values[field.id] = result.value[field.id] ?? field.default ?? (field.type === "select" ? field.options[0] : "");
  }
  this.stored = values; this.values = { ...values };
 }
 get insideField() { return this.editing !== null; }
 get focused() { return this.input.focused; }
 set focused(value: boolean) { this.input.focused = value && this.editing === "text"; }
 private field() { return this.spec.fields[this.cursor]; }
 private options(): readonly string[] {
  const field = this.field();
  return field && "target" in field ? SETTINGS_REGISTRY.find(e => e.id === field.target)?.options ?? [] : field?.type === "select" && "options" in field ? field.options : [];
 }
 private dirty() { return this.draft || this.saveFailed || !!this.loadError || Object.keys(this.values).some(id => this.values[id] !== this.stored[id]); }
 private error(message: string) { this.notice = message; this.report(message, "error"); }
 handleInput(data: string) {
  const field = this.field();
  if (this.editing) {
   if (matchesKey(data, "escape")) { this.editing = null; this.input.focused = false; return; }
   if (this.editing === "select") {
    if (matchesKey(data, "up")) this.option = Math.max(0, this.option - 1);
    else if (matchesKey(data, "down")) this.option = Math.min(this.options().length - 1, this.option + 1);
    else if (matchesKey(data, "return")) { this.values[field.id] = this.options()[this.option]; this.editing = null; this.notice = ""; }
   } else if (matchesKey(data, "return")) {
    const raw = this.input.getValue();
    const value = field.type === "number" ? raw.trim() ? Number(raw) : NaN : raw;
    const reason = valueError(field.type, value, this.options());
    if (reason) { this.error(`${field.label}: ${reason}`); return; }
    this.values[field.id] = value; this.editing = null; this.input.focused = false; this.notice = "";
   } else this.input.handleInput(data);
   return;
  }
  if (matchesKey(data, "up")) this.cursor = Math.max(0, this.cursor - 1);
  else if (matchesKey(data, "down")) this.cursor = Math.min(Math.max(0, this.spec.fields.length - 1), this.cursor + 1);
  else if ((matchesKey(data, "return") || data === " ") && field && !this.loadError) {
   if (field.type === "toggle") this.values[field.id] = !this.values[field.id];
   else if (matchesKey(data, "return")) {
    if (field.type === "select") { this.editing = "select"; this.option = Math.max(0, this.options().indexOf(String(this.values[field.id]))); }
    else { this.editing = "text"; this.input.setValue(String(this.values[field.id] ?? "")); this.input.focused = true; }
   }
  } else if (data === "r") { this.load(); this.notice = "Values reset."; }
  else if (data === "s") this.save();
 }
 private save() {
  this.saveFailed = true;
  if (this.loadError) { this.error(this.loadError); return; }
  const checked = validateValues(this.spec, this.values, SETTINGS_REGISTRY);
  if (checked.ok === false) { this.error(checked.errors.join("; ")); return; }
  // T4 owns spec/history lifecycle. A pending spec must be accepted before values
  // can be applied; never write preferences against a different saved schema.
  if (this.draft) { this.error("Draft: save the tab definition before applying values."); return; }
  const result = this.spec.kind === "settings"
   ? writeSettings(Object.fromEntries(this.spec.fields.map(field => [field.target, this.values[field.id]])), this.location)
   : this.store.writeValues(this.spec.slug, checked.value);
  if (result.ok === false) { this.error(result.errors.join("; ")); return; }
  this.stored = { ...this.values }; this.saveFailed = false;
  this.notice = this.spec.kind === "settings" && "needsReload" in result.value && result.value.needsReload ? "Run /reload to apply" : "Preferences saved.";
  this.report(this.notice, "info");
 }
 render(width: number, height: number, theme: Theme, versionActions?: string[], versionNotice = ""): string[] {
  const text = (s: string, role = "text") => theme.fg(role, sanitizeTerminalText(s));
  const clip = (s: string) => truncateToWidth(s, width, "…");
  const wrap = (s: string, role = "dim", separator = " ") => {
   const result: string[] = [];
   let line = "";
   for (const word of sanitizeTerminalText(s).split(separator)) {
    if (line && visibleWidth(`${line}${separator}${word}`) > width) { result.push(text(clip(line), role)); line = ""; }
    line += (line ? separator : "") + word;
   }
   result.push(text(clip(line), role)); return result;
  };
  const status = text(`${this.draft ? "Draft · " : ""}${this.dirty() ? "Unsaved" : "Saved"}`, this.dirty() ? "warning" : "success");
  const actionRows: string[] = [];
  let buttons = "";
  for (const button of versionActions ?? ["[ s · Save ]", "[ r · Reset ]"]) {
   if (buttons && visibleWidth(`${buttons}  ${button}`) > width) { actionRows.push(text(buttons, "accent")); buttons = ""; }
   buttons += (buttons ? "  " : "") + button;
  }
  if (buttons && visibleWidth(buttons) + visibleWidth(status) + 1 > width) { actionRows.push(text(buttons, "accent")); buttons = ""; }
  actionRows.push(text(buttons, "accent") + " ".repeat(Math.max(0, width - visibleWidth(buttons) - visibleWidth(status))) + status);
  const footerGroups = [actionRows,
   wrap(`↑↓ field  enter edit  space toggle  s save  r reset${versionActions ? "  del delete" : ""}  tab/←→ tabs  n new tab  esc close`, "dim", "  "),
   wrap(this.loadError || versionNotice || this.notice || (this.draft ? "Draft: s saves the definition; x discards. Esc closes without discarding this draft." : "Esc closes and discards unsaved changes."), this.loadError || versionNotice ? "warning" : "muted")];
  const rows: { lines: string[]; selected: boolean }[] = this.spec.fields.map((field, i) => {
   const active = i === this.cursor;
   const skill = "skill" in field && field.skill ? ` · ${field.skill}` : "";
   const label = `${active ? "▸ " : "  "}${field.label}${skill}`;
   const value = field.type === "toggle" ? (this.values[field.id] ? "On" : "Off") : String(this.values[field.id] ?? "");
   const labelWidth = Math.min(Math.max(...this.spec.fields.map(f => visibleWidth(f.label) + ("skill" in f && f.skill ? visibleWidth(f.skill) + 3 : 0))) + 4, Math.floor(width / 2));
   const rendered = active && this.editing === "text" ? this.input.render(Math.max(1, width - labelWidth))[0] : text(value, active ? "accent" : "text");
   const lines = width < 50 ? [text(clip(label), active ? "accent" : "text"), `  ${rendered}`] : [text(truncateToWidth(label, labelWidth - 1, "…"), active ? "accent" : "text") + " ".repeat(Math.max(1, labelWidth - visibleWidth(truncateToWidth(label, labelWidth - 1, "…")))) + rendered];
   if (field.help) lines.push(...wrap(`  ${field.help}`));
   if (active && this.editing === "select") this.options().forEach((option, index) => lines.push(text(`    ${index === this.option ? "▸" : " "} ${option}`, index === this.option ? "accent" : "dim")));
   return { lines: [...lines, ""], selected: active };
  });
  const header = [...wrap(this.spec.description, "muted"), ""];
  const all = rows.flatMap(row => row.lines);
  if (all.at(-1) === "") all.pop();
  const footerRows = footerGroups.reduce((sum, group) => sum + group.length, 0);
  let reserved = header.length + all.length;
  const footer = footerGroups.flatMap(group => {
   const gap = panelFooterGap(height, reserved, footerRows);
   reserved += gap;
   return [...(gap ? [""] : []), ...group];
  });
  const room = Math.max(1, height - header.length - footer.length);
  const focus = rows.slice(0, this.cursor).reduce((sum, row) => sum + row.lines.length, 0);
  const start = Math.max(0, Math.min(focus, all.length - room));
  const lines = [...header, ...all.slice(start, start + room)];
  while (lines.length < height - footer.length) lines.push("");
  return [...lines, ...footer].slice(0, height).map(clip);
 }
 invalidate() { this.input.invalidate(); }
}

import { matchesKey, truncateToWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { sanitizeTerminalText } from "../../terminal-theme.ts";
import { CustomTabStore, type HistoryEntry } from "../custom-tabs/store.ts";
import { TabForm } from "./form.ts";
type Theme = { fg(role: any, text: string): string };
/** Version actions are separate from value editing; all mutations use the store. */
export class CustomTabView {
 private store: CustomTabStore;
 private slug: string;
 private form: TabForm;
 private report: (s: string, type: "info" | "error") => void;
 private refresh: () => void;
 private change: (name: string, slug: string) => void;
 private draft: boolean;
 private mode: "form" | "history" | "delete" = "form";
 private versions: HistoryEntry[] = [];
 private cursor = 0;
 private notice = "";
 constructor(form: TabForm, store: CustomTabStore, draft: boolean, report: (s: string, type: "info" | "error") => void, refresh: () => void, change: (name: string, slug: string) => void) {
  this.form = form; this.store = store; this.slug = form.spec.slug; this.draft = draft; this.report = report; this.refresh = refresh; this.change = change;
 }
 get insideField() { return this.mode !== "form" || this.form.insideField; }
 get focused() { return this.form.focused; }
 set focused(value: boolean) { this.form.focused = value && this.mode === "form"; }
 private result(result: { ok: boolean; errors?: string[] }) {
  if (!result.ok) { this.notice = result.errors!.join("; "); this.report(this.notice, "error"); }
  else this.refresh();
 }
 handleInput(data: string) {
  if (this.form.insideField) { this.form.handleInput(data); return; }
  if (this.mode !== "form") {
   if (matchesKey(data, "escape")) { this.mode = "form"; return; }
   if (this.mode === "delete") { if (matchesKey(data, "return")) this.result(this.store.deleteTab(this.slug)); return; }
   if (matchesKey(data, "up")) this.cursor = Math.max(0, this.cursor - 1);
   else if (matchesKey(data, "down")) this.cursor = Math.min(this.versions.length - 1, this.cursor + 1);
   else if (matchesKey(data, "return") && this.versions[this.cursor]) this.result(this.store.jumpTo(this.slug, this.versions[this.cursor].version));
   return;
  }
  if (data === "e") {
   if (this.draft) { this.notice = "Draft: save or discard before requesting a change."; this.report(this.notice, "error"); }
   else this.change(this.form.spec.name, this.slug);
  } else if (data === "u") this.result(this.store.undo(this.slug));
  else if (data === "h") {
   const history = this.store.history(this.slug);
   if (!history.ok) this.result(history);
   else { this.versions = history.value; this.cursor = 0; this.mode = "history"; }
  } else if (data === "s" && this.draft) this.result(this.store.saveDraft(this.slug));
  else if (data === "x" && this.draft) this.result(this.store.discardDraft(this.slug));
  else if (matchesKey(data, "delete")) this.mode = "delete";
  else this.form.handleInput(data);
 }
 render(width: number, height: number, theme: Theme): string[] {
  const text = (s: string, role = "text") => theme.fg(role, sanitizeTerminalText(s));
  if (this.mode === "delete") return [text(`Delete ${this.form.spec.name}?`, "warning"), "", text("enter delete · esc cancel", "dim")].map(s => truncateToWidth(s, width));
  if (this.mode === "history") {
   const room = Math.max(1, height - 4), start = Math.max(0, this.cursor - room + 1);
   return [text("History", "accent"), "", ...this.versions.slice(start, start + room).map((v, i) => text(`${start + i === this.cursor ? "▸" : " "} v${v.version} · ${v.request}`, start + i === this.cursor ? "accent" : "text")), "", text("↑↓ version · enter jump · esc back", "dim")].slice(0, height).map(s => truncateToWidth(s, width));
  }
  const groups = [["[ e · Change ]", "[ u · Undo ]", "[ h · History ]"], ["[ s · Save ]", ...(this.draft ? ["[ x · Discard ]"] : []), "[ r · Reset ]"]];
  const actions = groups.flatMap(group => group.join("  ").length <= width ? [group.join("  ")] : group);
  actions.push("Del delete (confirmation required)");
  if (this.notice) actions.push(...wrapTextWithAnsi(sanitizeTerminalText(this.notice), Math.max(1, width)));
  return this.form.render(width, height, theme, actions);
 }
 invalidate() { this.form.invalidate(); }
}

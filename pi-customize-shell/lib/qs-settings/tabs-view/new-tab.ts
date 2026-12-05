import { Editor, Input, matchesKey, truncateToWidth, wrapTextWithAnsi, type TUI } from "@earendil-works/pi-tui";
import { sanitizeTerminalText } from "../../terminal-theme.ts";
import { slugFromName } from "../custom-tabs/schema.ts";
import { TabBuilder, type BuildRequest } from "../builder/builder.ts";
type Theme = { fg(role: any, text: string): string };
export interface WizardOptions {
 tui: TUI; theme: Theme; builder: TabBuilder;
 modelLabel: () => string;
 onBuild: (request: BuildRequest) => void;
 onCancel: () => void;
}
/** Embedded editor owns every wizard key, including tab/arrows and escape. */
export function createNewTabView(options: WizardOptions) {
 const { tui, theme, builder } = options;
 const accent = (s: string) => theme.fg("accent", s), dim = (s: string) => theme.fg("dim", s);
 const editor = new Editor(tui, { borderColor: dim, selectList: { selectedPrefix: accent, selectedText: accent, description: dim, scrollInfo: dim, noMatch: dim } });
 const name = new Input();
 let step: "description" | "name" | "confirm" = "description", change: { name: string; slug: string } | undefined;
 let description = "", suggestions: string[] = [], selected = 0, error = "", pending = false, generation = 0, model = "";
 function reset(existing?: { name: string; slug: string }) {
  generation++; change = existing; step = "description"; description = ""; suggestions = []; error = ""; pending = false;
  editor.setText(""); name.setValue(existing?.name ?? ""); editor.focused = true; name.focused = false;
 }
 function confirm() { step = "confirm"; editor.focused = false; name.focused = false; model = options.modelLabel(); }
 function next(submitted: string) {
  description = submitted.trim();
  if (!description || [...description].length > 500) { error = "Description: must be non-empty and at most 500 characters"; return; }
  error = ""; editor.focused = false;
  if (change) confirm(); else { step = "name"; name.focused = true; }
 }
 editor.onSubmit = submitted => { editor.setText(submitted); next(submitted); };
 reset();
 return {
  get insideField() { return true; },
  get focused() { return step === "description" ? editor.focused : name.focused; },
  set focused(value: boolean) { editor.focused = value && step === "description"; name.focused = value && step === "name"; },
  reset,
  render(width: number, height: number, currentTheme: Theme): string[] {
   const text = (s: string, role = "text") => currentTheme.fg(role, sanitizeTerminalText(s));
   let lines: string[];
   if (step === "description") lines = [text(change ? "What should change?" : "What should this tab do?", "accent"), "", ...editor.render(Math.max(1, width)), "", text("enter next · shift+enter newline · esc cancel", "dim"), "", ...(!change ? [text("A tab for appearance: theme, fullscreen, banner", "muted"), text("My working preferences: commits, response detail", "muted")] : [])];
   else if (step === "name") lines = [text("Name", "accent"), "", ...name.render(Math.max(1, width)), "", text("Type a name · r for 3 suggestions · ↑↓ pick · enter next · esc back", "dim"), "", ...(pending ? [text("Suggesting…", "muted")] : suggestions.map((s, i) => text(`${i === selected ? "▸" : " "} ${s}`, i === selected ? "accent" : "text")))];
   else lines = [text("Confirm", "accent"), "", text(`Model: inherit → ${model} (session model)`), text(`Scope: only qs-settings/tabs/${change?.slug ?? slugFromName(name.getValue())} · nothing outside /qs:settings`), "", text("enter build · esc back", "dim")];
   if (error) lines.push("", ...wrapTextWithAnsi(text(error, "warning"), Math.max(1, width)));
   return lines.slice(0, height).map(s => truncateToWidth(s, width, "…"));
  },
  handleInput(data: string): void {
   if (matchesKey(data, "escape")) {
    generation++; pending = false; error = ""; suggestions = [];
    if (step === "description") options.onCancel();
    else if (step === "confirm" && !change) { step = "name"; name.focused = true; }
    else { step = "description"; editor.focused = true; name.focused = false; }
    return;
   }
   if (step === "description") {
    if (matchesKey(data, "shift+return")) editor.insertTextAtCursor("\n");
    else if (matchesKey(data, "return")) next(editor.getExpandedText());
    else editor.handleInput(data);
   } else if (step === "name") {
    if (pending) return;
    if (data === "r" && !name.getValue()) {
     const token = ++generation; pending = true; error = "";
     builder.suggest(description).then(names => { if (generation === token) { suggestions = names; selected = 0; } }).catch(reason => { if (generation === token) error = reason instanceof Error ? reason.message : String(reason); }).finally(() => { if (generation === token) { pending = false; tui.requestRender(); } });
    } else if (suggestions.length && (matchesKey(data, "up") || matchesKey(data, "down"))) selected = (selected + (matchesKey(data, "up") ? 2 : 1)) % 3;
    else if (matchesKey(data, "return")) {
     if (suggestions.length) { name.setValue(suggestions[selected]); suggestions = []; }
     error = builder.nameError(name.getValue()) ?? "";
     if (!error) confirm();
    } else { suggestions = []; name.handleInput(data); }
   } else if (matchesKey(data, "return")) {
    const request = { name: change?.name ?? name.getValue(), description, ...(change ? { slug: change.slug } : {}) };
    options.onBuild(request);
   }
  },
  invalidate() { editor.invalidate(); name.invalidate(); },
 };
}

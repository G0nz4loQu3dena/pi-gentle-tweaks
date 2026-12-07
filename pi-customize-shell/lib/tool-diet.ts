import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

/** Withdraw only this policy's tools; restore only tools this policy removed.
 * Other extensions and user-selected inactive tools retain their loadout. */
export function toolDiet(pi: Pick<ExtensionAPI, "getActiveTools" | "setActiveTools" | "getAllTools">, matches: (name: string) => boolean): (restricted: boolean) => void {
 const removed = new Set<string>();
 return restricted => {
  // Older host adapters and registration-only recorders may lack these APIs.
  if (typeof pi.getActiveTools !== "function" || typeof pi.setActiveTools !== "function") return;
  const active = pi.getActiveTools();
  if (restricted) {
   const next = active.filter(name => { if (!matches(name)) return true; removed.add(name); return false; });
   if (next.length !== active.length) pi.setActiveTools(next);
  } else if (removed.size) {
   const wanted = new Set([...active, ...removed]);
   const registered = typeof pi.getAllTools === "function" ? pi.getAllTools().map(tool => tool.name) : [...wanted];
   pi.setActiveTools(registered.filter(name => wanted.has(name)));
   removed.clear();
  }
 };
}

export const COMMON_ENGRAM_TOOLS = new Set([
 "mem_search", "mem_save", "mem_update", "mem_get_observation", "mem_context", "mem_session_summary",
]);

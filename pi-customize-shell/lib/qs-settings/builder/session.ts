import { randomUUID } from "node:crypto";
import type { ExtensionAPI, ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { TabBuilder, type ModelCall } from "./builder.ts";
import { CustomTabStore } from "../custom-tabs/store.ts";
import type { ValidationContext } from "../custom-tabs/schema.ts";
const builders = new WeakMap<ExtensionAPI, { agentDir: string; builder: TabBuilder }>();
/** Capture the resolved session model/thinking, never a configured default or child model. */
export function sessionModelCall(ctx: ExtensionCommandContext): ModelCall {
 const model = ctx.model, thinking = ctx.thinkingLevel;
 return async prompt => {
  if (!model) throw new Error("No session model selected.");
  // Same provider-aware one-shot path as the SDK qna example, using streamSimple
  // to preserve provider-neutral reasoning and extension-registered providers.
  const response = await ctx.modelRegistry.streamSimple(model, { messages: [{ role: "user", content: [{ type: "text", text: prompt }], timestamp: Date.now() }] }, {
   ...(thinking && thinking !== "off" ? { reasoning: thinking } : {}),
   sessionId: `qs-settings-${randomUUID()}`, signal: AbortSignal.timeout(120_000),
  }).result();
  if (response.stopReason === "error" || response.stopReason === "aborted") throw new Error(response.errorMessage ?? `Model call ${response.stopReason}`);
  if (response.content.some(part => part.type === "toolCall")) throw new Error("Model attempted a tool call; only JSON is allowed.");
  return response.content.filter(part => part.type === "text").map(part => part.text).join("\n");
 };
}
export function settingsBuilder(pi: ExtensionAPI, ctx: ExtensionCommandContext, agentDir: string, store: CustomTabStore, context: ValidationContext): TabBuilder {
 const previous = builders.get(pi);
 if (previous?.agentDir === agentDir) {
  previous.builder.setModelCall(sessionModelCall(ctx));
  return previous.builder;
 }
 const builder = new TabBuilder(store, context, sessionModelCall(ctx), message => ctx.ui.notify(message, "info"));
 builders.set(pi, { agentDir, builder });
 return builder;
}

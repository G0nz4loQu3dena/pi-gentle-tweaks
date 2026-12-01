import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
// Public named helpers only: do NOT activate the package's extension, Fast mode, or reset commands.
import { adapterForProvider, normalizeAnthropicUsagePayload, queryProviderUsage, resolveUsageAuth, resolveUsageTarget } from "@narumitw/pi-usage/dist/index.ts";
import type { UsageProviderAdapter } from "@narumitw/pi-usage/src/types.ts";
import { withAnthropicPlan, type Snapshot, type UsageReport } from "./data.ts";

/** Fixed read-only endpoint. Redirects, excessive bodies and unbounded waits are rejected. */
export async function readAnthropicJson(headers: Record<string, string>, signal: AbortSignal): Promise<unknown> {
  // Node's default User-Agent is permanently rate-limited (429) by this endpoint; use the Claude Code client's.
  const response = await fetch("https://api.anthropic.com/api/oauth/usage", {
    headers: { ...headers, "User-Agent": "claude-code/2.1.332" }, signal, redirect: "error",
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`Usage endpoint HTTP ${response.status}`);
  }
  const reader = response.body?.getReader();
  if (!reader) throw new Error("Empty usage response");
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      signal.throwIfAborted();
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.length;
      if (size > 65536) throw new Error("Usage response too large");
      chunks.push(chunk.value);
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } finally {
    await reader.cancel().catch(() => {});
  }
}

export async function readUsage(ctx: ExtensionContext, signal: AbortSignal): Promise<Snapshot> {
  const provider = ctx.model?.provider;
  const adapter = adapterForProvider(provider) as UsageProviderAdapter | undefined;
  const unavailable = (state: string): Snapshot => ({ state, checkedAt: Date.now() });
  if (!adapter) return unavailable("Cuota no disponible · proveedor sin fuente compatible");
  const sessionId = ctx.sessionManager.getSessionId();
  const model = ctx.model;
  const checkCurrent = () => {
    signal.throwIfAborted();
    if (ctx.sessionManager.getSessionId() !== sessionId || ctx.model !== model) throw new Error("Stale model");
  };
  const resolve = () => resolveUsageAuth(ctx, adapter, undefined, undefined, undefined, undefined, { signal, checkCurrent });
  const auth = await resolve();
  if (!auth) return unavailable("Cuota no disponible · autenticación no compatible");
  const guard = async () => {
    checkCurrent();
    const current = await resolve();
    checkCurrent();
    if (current?.fingerprint !== auth.fingerprint) throw new Error("Account changed");
  };
  let targetId: string | undefined;
  if (adapter.targets) {
    const target = await resolveUsageTarget(adapter, auth, undefined, signal, 12000, guard);
    if (target.kind === "selection-required") return unavailable("Cuota no disponible · requiere elegir cuenta de facturación");
    targetId = target.targetId;
  }
  // Reuse the library's credential matching/origin checks, extending only Anthropic's read normalizer.
  const effective: UsageProviderAdapter = adapter.id !== "anthropic" ? adapter : {
    ...adapter,
    async query(resolved, requestSignal, _timeout, revalidate) {
      if (!revalidate) throw new Error("Missing auth guard");
      await revalidate();
      const raw = await readAnthropicJson(resolved.headers, requestSignal);
      await revalidate();
      return withAnthropicPlan(normalizeAnthropicUsagePayload(raw as any, Date.now()) as UsageReport, raw);
    },
  };
  await guard();
  const report = await queryProviderUsage(effective, auth, signal, 12000, guard, targetId) as UsageReport;
  await guard();
  return { report, state: "ready", checkedAt: Date.now() };
}

# Usage footer

A compact footer for the Pi interactive TUI that shows session token usage, the selected provider's account quotas and context usage. It ships inside the `pi-gentle-tweaks` package (`extensions/usage-footer/`) and is loaded automatically when the package is installed. It does not modify Pi itself or `settings.json`; it takes effect after `/reload` or in a new session.

## What it shows

- One metrics row **above** the identity row (path, git branch, session name, model, provider and thinking level).
- The metrics row has no section labels: cumulative input/output tokens, quota windows with a countdown to their reset, and context usage with the auto-compaction marker.
- Example: `↑ 6 ↓ 851 │ 5h 78% ↻3h7m │ 7d 90% ↻2d2h │ Ctx 2.8% / 500.0k auto`.
- Cache (R/W/CH), costs, Extra usage, credits, credit resets, plan and refresh age are not shown. Account quotas are account-wide, not exclusive to Pi.
- The metrics row is truncated and never wraps. When path and model cannot share a row, the right-aligned model gets its own row followed by the path/branch row; each is truncated without wrapping. Semantic colors and other extensions' statuses are preserved.
- Configured right-routed statuses (by default `ODD` / `ODD lite`) sit on the metrics row, aligned with the model's right edge, and disappear before metrics are truncated. ANSI sequences in these labels are stripped before layout.
- Shared side margins default to 2 columns, shrink to at most 1 below 60 columns and 0 below 40, and are capped to leave at least 20 content columns when the terminal permits, even with an oversized margin setting.
- Paths under your home directory (`$HOME`) are displayed as `~/…`; long paths are shortened in the middle.

Window percentages show **used** quota (green < 70 %, yellow ≥ 70 %, red ≥ 90 %), not the remaining balance. For Anthropic, the 5h, weekly and model-specific weekly windows are added when present.

## Refresh and commands

Only the selected provider is queried: once at start and on every model change, then every 60 seconds, with a local repaint every 15 seconds. Each query has an overall 15-second limit. A failure is shown as unavailable; it never blocks the agent and never reuses percentages from another account.

- `/usage-footer refresh` (or `/usage-footer`): force a read-only query.
- `/usage-footer off`: restore Pi's native footer and stop querying.
- `/usage-footer on`: enable it again.

Nothing runs in print/JSON/RPC modes. Reload, shutdown and model changes cancel pending queries. Quotas and secrets are never persisted.

## Providers

Only the **helpers** of [`@narumitw/pi-usage`](https://www.npmjs.com/package/@narumitw/pi-usage) (MIT, pinned to `0.70.4` as a dependency of `pi-gentle-tweaks`) are reused to authenticate, verify official origins and query/normalize usage data. Its own extension is not activated: no Fast mode, reset redemption or account-changing commands are registered.

The library includes adapters for Anthropic, OpenAI, Codex, Copilot, Kimi, Moonshot, MiniMax, OpenRouter, DeepSeek, Fireworks, Vercel AI Gateway, Baseten, OpenCode Go, Command Code, Mistral, xAI and Z.AI. Real availability depends on each account's authentication mode and permissions. Providers that require choosing a billing target are shown as unavailable; the footer never chooses one on your behalf.

A new login or model needs no footer change when its adapter already exists. An unknown provider keeps the model, tokens and context, and shows the quota as unavailable.

## Limits

- **There is no universal quota API.** New providers need a newer `@narumitw/pi-usage` adapter; the version is pinned deliberately.
- Native OpenAI may return only the authentication state; quotas from a separate Codex login are never assumed.
- Anthropic windows are read from the undocumented OAuth endpoint `https://api.anthropic.com/api/oauth/usage`, with the library's credential matching, no redirects and a 64 KiB response limit. Anthropic may change or remove it at any time.
- Reading quotas does not guarantee future availability, nor that inference is billed within your plan.

## Development

From the repository root, after `npm install` (installs `@narumitw/pi-usage` and the Pi peer packages):

```sh
node --experimental-strip-types --test extensions/usage-footer/test/*.test.ts
```

`test/data.test.ts` needs no dependencies. `test/runtime.test.ts` loads the extension through Pi's own modules, located in this order: `$PI_INSTALL_DIR` (a Pi install directory, a directory containing `node_modules`, or a `node_modules` directory), the default Pi install directory `${PI_CODING_AGENT_DIR:-~/.pi/agent}/install`, then the repository's `node_modules`. If Pi is not found, those tests are skipped with a reason. The tests cover narrow/wide rendering, data preservation, units, missing values, cancellation, late results, restoring the native footer and transport limits. They never run inference or authenticated queries.

Type checking, after `npm install` (requires a TypeScript compiler, which is not a package dependency; `@types/node` is installed transitively by the Pi peer packages):

```sh
npx tsc -p extensions/usage-footer/tsconfig.json
```

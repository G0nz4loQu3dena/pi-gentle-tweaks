# Performance: prompts, tools and cache

## Long scripts and documents

Both ODD `on` and `lite` inject this rule:

> For long generated scripts or documents (more than ~150 lines), write them to a file once, then use targeted edits; never regenerate the whole file to change a part. Run long scripts from the file.

The on-mode rule lives in the package-owned harness, outside the byte-budgeted orchestrator core; lite carries it in its compact asset. No digest-pinned provider contract is edited.

## One-hour Anthropic prompt cache

Pi supports long retention via an environment variable, **not a `settings.json` key**. To enable it for the primary Pi process, add this exact line to your shell startup file (for zsh, `~/.zshrc`), then open a new terminal and restart Pi:

```sh
export PI_CACHE_RETENTION=long
```

For one launch only, use `PI_CACHE_RETENTION=long pi`. This also reaches child processes that inherit the environment; it is not a primary-only isolation control. Neither the installer nor this change edits your real shell startup file or Pi settings. No installer default was added because retention is not a settings key. Remove the export and restart Pi to return to the default short retention.

Installed Pi evidence (paths relative to `node_modules/@earendil-works/`):

- `pi-coding-agent/docs/environment-variables.md:88` documents `PI_CACHE_RETENTION=long`; `docs/settings.md` and `dist/core/settings-schema.js` expose cache *warming*, not cache retention. Warming is a separate feature and was not changed.
- `pi-ai/dist/api/anthropic-messages.js:25–47` resolves the environment default to `long` and emits `cache_control: { type: "ephemeral", ttl: "1h" }` when supported; `:147–154` defaults Anthropic long-cache compatibility to true. An explicit request retention overrides the environment; a provider/model with `supportsLongCacheRetention: false` does not get the one-hour TTL. Compatible gateways must actually support it.
- `pi-ai/dist/providers/data/anthropic.json:1` lists Claude Sonnet 4.6 short/long lifetimes as 300/3600 seconds and USD/MTok rates: input $3, short cache write $3.75, cache read $0.30. `pi-ai/dist/models.js:701–712` prices one-hour writes at **2× base input**, i.e. $6/MTok here, versus **1.25×** ($3.75) for five-minute writes: **60% more per cache-write token**. One-hour retention can avoid expensive rewrites after idle gaps over five minutes, but costs more for cold or seldom-reused prefixes; hits remain cheaper. Provider-reported costs may override these estimates.
- `pi-coding-agent/docs/message-types.md:90` defines `cacheWrite1h` as the subset of `cacheWrite` written with one-hour retention. This documents support, not evidence of a live paid cache hit; no provider request was made for this change.

## Session policy

`/qs:odd` and its shortcut ask for confirmation of the approximate one-time uncached context resend cost before changing mode in interactive UI when the conversation in context (after compaction; chars/4 estimate) holds ≥20k tokens — the fixed prompt and tools never count, so a fresh session never asks — and the last model response is younger than 5 minutes (1 hour with `PI_CACHE_RETENTION=long`); cancel leaves the mode, file and status unchanged.

- The primary session withdraws all `gentle_review*` tools when RDD is off or ODD is lite, using Pi's `setActiveTools`. They remain registered, not uninstalled. A following message with ODD on and RDD on restores only the tools this policy withdrew, in original registration order; user-deactivated tools stay inactive. In lite, review tools are unavailable: switch with `/qs:odd on` (alt+o) before requesting a review. Unknown RDD status retains the existing review loadout. Busy ODD changes apply at the next message boundary; children/named agents retain their existing policy.
- Engram's default model declarations are `mem_search`, `mem_save`, `mem_update`, `mem_get_observation`, `mem_context`, and `mem_session_summary`. Set `QS_ENGRAM_ALL_TOOLS=1` before starting/reloading Pi to retain Engram's full upstream loadout. This does not activate tools Engram itself registers as deferred, nor change memory persistence or uninstall any tool. The filter also runs before each message to catch startup registration.
- The effective-skills supplement excludes only the same canonical (realpath) file or byte-identical SKILL.md content already advertised by Pi, not merely matching names. A different project/scope winner is still advertised with its winning path, including for path consent. Disk-only skills still appear, and when Pi renders no `<available_skills>` the supplement still supplies the full effective view.
- Per-message scans reuse session-local results while directory/file metadata stays unchanged. Existing and absent roots, shallow category directories, symlink targets, and skill files are checked; unchanged turns do not reread/parse skill bodies. `/reload`, session replacement/shutdown, and `/skill-registry:refresh` invalidate the memo. Shared disk-registry regeneration retains its existing content-hash checks and CLI parity.

## Measurement

Measured with a throwaway OS-temp recorder: package extension discovery supplies definitions; real extension factories supply harness/todo/diet message hooks. The same recorder runs previous `HEAD` extension sources and working-tree sources. No tools execute; no Engram server or native review process is started. Engram definitions are loaded read-only from the installed npm adapter. Default registration/exposure is respected; codemode is inactive in this loadout. These are reproducible loadout measurements, not provider billing-token counts or a complete conversation benchmark.

Tool bytes are the sum of UTF-8 JSON `{description, parameters}` sizes. This excludes names, snippets/guidelines and provider serialization overhead. Prompt bytes below are package harness/todo injection plus the independently measured 707-byte effective-skills supplement; they exclude Pi's invariant base prompt, its `<available_skills>` listing, Engram's invariant protocol, and conversation history. Approximate tokens use bytes / 4, not a model tokenizer.

| ODD | RDD | Tool bytes before → after | ≈ tool tokens before → after | Injected prompt + supplement before → after | Combined bytes before → after | ≈ combined tokens before → after |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| on | on | 45,062 → 38,804 | 11,266 → 9,701 | 37,927 → 37,927 | 82,989 → 76,731 | 20,747 → 19,183 |
| on | off | 45,062 → 30,069 | 11,266 → 7,517 | 25,266 → 25,504 | 70,328 → 55,573 | 17,582 → 13,893 |
| lite | on | 45,062 → 30,069 | 11,266 → 7,517 | 3,793 → 3,893 | 48,855 → 33,962 | 12,214 → 8,491 |
| lite | off | 45,062 → 30,069 | 11,266 → 7,517 | 3,793 → 3,893 | 48,855 → 33,962 | 12,214 → 8,491 |

RDD-off injection grows by 238 bytes intentionally: withdrawing review tool guidelines must not withdraw independent functional-check/high-risk-verifier obligations.

Qualifier-restoration measurement: current registered definitions for the five changed tools were compared with HEAD 0073edf descriptions using UTF-8 JSON bytes. Deltas: `orchestrator_session_id` +66, `orchestrator_list` +18, `ask_user_choice` +22, `gentle_design` +16, `gentle_review.input` +136. Total +258 bytes with review active; +122 with review withdrawn. The table recomputes the earlier full-loadout totals from those deltas, not a new full extension-discovery run. Prompt columns retain the earlier checkpoint (before the later scripts-rule addition), plus the 100-byte lite review-switch instruction; current focused-hook lite injection is 3,385 bytes without the skills supplement. Combined columns are checkpoint estimates, not a fresh current-prompt measurement.

Package-only registered definition bytes: **37,345 → 34,840 (6.7%)**. Package-only active bytes with on/RDD on: **35,776 → 33,271 (7.0%)**. The requested ≥40% package-definition reduction was **not achieved**; this is not a claim of meeting that target. Schemas/validation remain unchanged. Most review guidance is authority/consent contract text; built-in renderer definitions and other out-of-scope registrations also remain. There is no evidence here for a 10–15k-token per-turn saving.

Engram: 23 registered definitions total 15,028 bytes unchanged; active definitions fall from 14 / 9,286 bytes to 6 / 5,533 bytes. Upstream already defers nine tools. Opt-out preserves that upstream behavior.

### Largest baseline definitions

| Tool | Bytes |
| --- | ---: |
| gentle_review | 4,161 |
| orchestrator_session_id | 3,684 |
| gentle_design | 2,575 |
| subagent_run | 2,163 |
| gentle_review_run | 1,854 |
| orchestrator_list | 1,692 |
| todo | 1,666 |
| codemode (inactive) | 1,569 |
| bash_background | 1,420 |
| gentle_review_capture | 1,348 |
| mem_consolidate (inactive) | 1,288 |
| ask_user_question | 1,283 |
| mem_save | 1,181 |
| mem_search | 1,177 |
| monitor | 1,144 |
| edit | 1,134 |
| mem_update | 1,070 |
| grep | 1,062 |
| gentle_review_capture_group | 1,058 |
| ask_user_choice | 1,043 |

### Owner-layout skill validation

The preliminary hand-built 53-skill list produced a zero-byte supplement; it was not an accurate Pi skill-loader fixture. Repeating with Pi's public `loadSkills`, explicit read-only `~/.agents/skills` and `~/.claude/skills` roots, and defaults disabled resolves **67 skills**, in either root order. The supplement is **707 bytes before and after**, containing only `qspr`, a disk-only effective entry. The original zero is therefore superseded, not a measured saving.

Many apparent owner duplicates are symlinks: for example `.claude/skills/caveman` points to `.agents/skills/caveman`. Pi canonicalizes/deduplicates these paths already. No additional duplicate-list saving is claimed for that owner layout. Deterministic public-hook tests verify that byte-identical and symlinked copies are excluded, while distinct same-name project overrides and their consent paths survive.

### Regression-restoration checkpoint

The full-suite regression pass restores the base `orchestrator_session_id` description, `subagent_run` admission sentence, review-input escalation guidance, both digest-pinned ask declarations, and the todo blocked-note requirement. The measurement table above predates these restorations; its tool-byte totals are historical checkpoints, not current totals. Contract preservation takes precedence over the provisional description-length limits. The on-mode prompt budget allows only the exact S4 script bullet beyond its prior limits.

Validation copies must have a no-space path and run package tests from the package's Git root (several fixtures use `process.cwd()`). Clear inherited child-session routing with `GENTLE_PI_AGENTS_CHILD=0` for primary-session tests; otherwise child suppression hides tools and bypasses primary profile/skill setup.

### Text retained because contracted

- `ask_user_choice`: `"Type your answer" free-text entry is shown unless allowCustomResponse is false`.
- `ask_user_question`: `one to four structured questions`; its guidelines retain exact consent routing, label/header limits, previews, multiSelect and the free-text escape.
- `gentle_design`: `Call list before designing`, lowercase action names, `<slug>/<artboard>`, `in_progress`, `implemented` and `previewUrl`; comments retain `comments.json` and the resolution note.
- `subagent_run.repository_root`: `interactive session-scoped consent`; orchestrator schema shapes remain unchanged.
- Review-run outcome names, correction-plan/non-blocking-findings parenthetical, stopped/escalated parenthetical, `resume_input`, cancellation semantics, forecasts and finding-claim relay guidelines remain intact.
- Review controller authority, ambiguous-result reconciliation, host-owned consent, destructive recovery, diff/logical correction units and the exact high-risk verifier sentence remain intact. The legacy recovery prose-contract comment remains intact.
- `bash_background` prose and schema were retained: `short-check-routing-contract.test.ts` pins nearly the entire description and exact parameter descriptions, including inclusive 30s limits, timeout diagnosis, explicit limits, RED/GREEN evidence, Engram and RDD boundaries.
- No `contracts/` file or digest was changed. The tools/skills diet left the on-mode primary-session golden unchanged; the subsequent scripts rule adds only its one intended harness bullet.

Runtime-module verification requires no regeneration: the changed modules are loaded directly as TypeScript and are not generated-runtime sources.

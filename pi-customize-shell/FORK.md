# pi-customize-shell: owner's guide

This is G0nz4loQu3dena's copy of [gentle-shell](https://github.com/Gentleman-Programming/gentle-shell) (the `gentle-pi` Pi package), maintained inside `pi-gentle-tweaks`. It is unofficial, not sponsored or endorsed by upstream. The internal package id remains `gentle-pi`; see [TRADEMARKS.md](TRADEMARKS.md) and [LICENSE](LICENSE) (MIT).

**Start here:** [command reference](docs/qs-commands.md) · [settings and shortcuts](docs/qs-settings.md) · [permission modes](docs/permission-modes.md).

## What to open in Pi

| Need | Command / action |
| --- | --- |
| Assign a key to a command | `/qs:settings` → Shortcuts → search a command → press a combination → `/reload` |
| See activity and review status | `/qs:panel` |
| Inspect an agent | Select it in Panel and press Enter or click; `/qs:agents` opens focused on that agent |
| Set models and fallback chains | `/qs:profiles` → select an agent → Enter for model, `f` for fallbacks |
| Choose permissions | `/qs:mode` (normal, auto, yolo, super-yolo) |
| Choose the fork's theme | Set `"theme": "Quedena-Dark"` in Pi settings |

## How the live copy is loaded

Use the root [Install section and literal agent instructions](../README.md#install):

```sh
curl -fsSL https://raw.githubusercontent.com/G0nz4loQu3dena/pi-gentle-tweaks/main/install.sh | bash
```

The installer maintains a stable checkout, installs real npm dependencies and downloads the integrity-checked package-local Gentle AI binary through postinstall. It replaces the active npm:gentle-pi declaration with the absolute local `pi-customize-shell` path, preserving other packages/resource filters and the installed npm package. It also installs the root tweaks through `setup.sh`, backs up configuration, and prints an exact rollback command. Run its `--verify` after installation, then restart Pi and check `/qs:settings`. `uninstall` restores the previous configuration; see the root README for backup warnings and overrides.

The historical owner activation used a dependency symlink farm and a copied `.gentle-ai` directory (L2 in the task log). That is **not** the portable installation method. Do not reproduce it on a new machine. Documentation edits alone do not require running the installer.

**Unavailable checkout:** Pi loads local packages in place. If the directory is missing/unmounted, its extensions cannot load; restore it or run the saved rollback command. Do not use `pi remove npm:gentle-pi` to switch sources: that uninstalls the retained npm package. A separate user-installed Quedena banner is not automatically disabled; check for duplicates after restart without deleting user extensions.

## Differences from upstream

### Branding and UI

- **Quedena Studio startup lockup**, without a tagline: left-to-right Q reveal and letter-by-letter text, with a roughly one-second intro. Stats use the `quedena` palette, align under the lockup and adapt their columns to terminal width. Unchanged startup asset refreshes preserve saved routing and avoid redundant writes/notices.
- **Quedena-Dark theme:** navy surfaces, slate text and blue accents; success/warning/error use Tailwind 400 green/amber/red because those colors are not specified by the brand.
- **Neutral visible wording:** startup/profile notices and empty states no longer present the app as Gentle Shell or el Gentleman. Internal identifiers, upstream attribution, agent names, tool names and `GENTLE_PI_*` variables remain for compatibility.
- **Removed:** the GitHub star prompt and Gentle Tower, including `/qs:tower`, its web app, runtime modules and Tower-only dependencies. There is no Tower build step.
- Panels have height-aware spacing between body, actions and hints; extra gaps yield before content is cut.

Banner controls: `showTextLogo` toggles the lockup; `showRose` is a compatibility setting with no visual effect; `color` tints stats, not the art. The art follows terminal background detection (`COLORFGBG`); override with `QS_BANNER_THEME=light|dark`. For a logo change, regenerate with `python3 scripts/quedena-banner/gen.py lib/quedena-lockup.ts /path/to/Inter[opsz,wght].ttf` using the Inter variable font, then inspect the generated header.

### Commands and shortcuts

Slash commands use **`/qs:*`**, not the former `/gentle:*` namespace; old names are not aliases. See the complete [command table](docs/qs-commands.md).

- **`/qs:git` · Ctrl+\\:** focused right sidebar (full screen below 110 columns) with the local branch/commit graph, a full-screen GitHub-style colored diff per commit, plus GitHub profile contributions through the existing `gh` login, with a one-hour cache and offline fallback. Read-only, busy-safe, primary sessions only; reassign in Shortcuts. See the [Git history guide](docs/qs-git.md).
- **`/qs:settings`: Shortcuts + custom tabs.** Assign command keys in responsive columns; conflicts are refused, assignments persist and apply after `/reload` or restart. **+** turns a description into an allowlisted settings form or session preferences with optional installed-skill links: name → inherited-model confirmation → background build → validated JSON Draft. Save, request changes on top, undo or revisit history; no generated code or run-command buttons. Preferences enter primary sessions only. See the [settings guide](docs/qs-settings.md) for keys, storage, safety and reload behavior.

### ODD lite for quick tasks

`/qs:odd` or **Alt+O** cycles `on` ↔ `lite`; `/qs:odd lite|on|status` sets or shows it. The choice persists in `odd-mode.json` beside the other Gentle config (`GENTLE_PI_CONFIG_HOME` when set); default is `on`. Busy toggles apply from the next message, never rewrite the current run. The model/status line shows **ODD** or **ODD lite**. With interactive UI, switching confirms the approximate one-time prompt-cache rewrite cost when the conversation in context (fixed prompt and tools excluded) holds ≥20k tokens and the last model response is under 5 minutes old (1 hour with `PI_CACHE_RETENTION=long`); cancel keeps the mode unchanged.

Lite keeps identity, persona, reply-language rules and safety guards, but works inline: understand, do the work, run the relevant check once, report concisely. It creates no feature documents or Engram task mirrors, launches no automatic explore/worker/verify agents, makes no automatic commits, and runs no review lifecycle unless asked. Delegation, verifier, commit-slice, context-backstop and todo nags are suppressed; the todo tool remains available. Child and named-agent instructions are unchanged. `on` retains the full workflow. Both modes instruct long generated scripts/documents (>~150 lines) to be written once, patched with targeted edits rather than regenerated, and long scripts to be run from their file.

Reassign `/qs:odd` in `/qs:settings` → Shortcuts, then `/reload`. Removing its saved assignment restores Alt+O. `GENTLE_PI_ODD_KEY=off` disables the default key; a custom value overrides its shared keymap default. A saved Shortcuts assignment takes precedence over that default registration.

### One-hour Anthropic prompt cache

Pi supports one-hour retention through the environment, not a `settings.json` key. Add this exact line to your shell startup file (`~/.zshrc` for zsh), then start a new terminal and restart Pi:

```sh
export PI_CACHE_RETENTION=long
```

For one launch: `PI_CACHE_RETENTION=long pi`. This enables supported provider requests from the primary session and environment-inheriting children; explicit request options or provider compatibility can override it. Installers and this change do not modify your real Pi settings or shell startup file. Remove the export and restart to restore short retention.

One-hour Anthropic writes cost **2× base input** versus **1.25× for five-minute writes** (60% more per write token); longer reuse can avoid rewrites after idle gaps. Pi's Sonnet 4.6 catalog gives $6 versus $3.75 per million write tokens; reads are $0.30. See [performance evidence and caveats](docs/performance.md#one-hour-anthropic-prompt-cache), including installed Pi source paths. Cache warming is separate and unchanged.

### Panel and agents

`/qs:panel` works with `GENTLE_PI_SHELL=off` without enabling the rest of the Shell UI. It separates **ACTIVITY** (Todos, Jobs, Agents) from **STATUS** (Changes, Review, Integrations), with height-aware gaps.

- Tab switches Agents/Review; ↑↓ selects. Enter or a click on an agent closes Panel and opens `/qs:agents` focused on that exact agent. There is no duplicate Panel live view; Esc then behaves as it normally does in Agents.
- Review is read-only: automatic-review status, in-progress/recent local reviews and retained findings/advisories. Opening details neither starts a review nor changes ODD, consent or review lifecycle; the display makes no model calls.
- With Shell off, Changes and Integrations are unavailable; Todos, Jobs, Agents and Review use available session feeds. Empty/unavailable data uses neutral wording.

### Profiles, fallbacks and approval

`/qs:profiles` is a **master-detail** screen: grouped agents on the left, selected agent's model, effort, tier and fallback chain on the right. Groups are Orchestrator, Core, Review, Judgment Day and Other. Narrow terminals stack the detail below the list. Profile tabs and Use/Default/Save remain; `a` sets All Fast where supported.

Enter selects a model; `e` effort; `t` tier; `w` orchestrator workflow mode. `f` opens a **full-screen fallback editor** to add, reorder or remove secondary models; Esc returns. Adding a fallback saves the profile automatically; the primary model is not offered as its own fallback. Unpinned orchestrators explicitly show the current Pi session model; inherited agent models show their resolved model when available.

**Every automatic fallback needs approval**, for subagents (launch-time and mid-run) and the main session. The dialog identifies agent, failed model/category, proposed model and thinking level. Reject, dismiss or no interactive approval capability means no switch; the agent stops rather than silently continuing. This gate also applies in SUPER YOLO. The launch-time error wording caveat is recorded below.

### SUPER YOLO and private paths

SUPER YOLO displays exactly `💥 SUPER YOLO ON`. Non-sensitive reads, listings and searches outside the workspace do not ask for approval, including delegated workers while their parent session is in SUPER YOLO. The parent decides each child waiver from its live mode; it is not durable outside-path consent. Outside writes keep their existing rules; other modes retain their own policies.

**Private paths still stay blocked in every mode.** The guard checks lexical and canonical paths (including symlinks), covering `.env` files, credential stores and common private-key names/extensions. This is a path-based guard, not a guarantee that ordinary files contain no secrets: a search of an ordinary directory can encounter private content nested within it. See [permission modes](docs/permission-modes.md) and [sensitive-path policy](lib/sensitive-paths.ts).

### Persona

The `gentleman` persona uses Peruvian Spanish with **tú**, without voseo or Argentine slang, without meaningfully growing the prompt. `neutral` is unchanged. Select with `/qs:persona`.

## Native review advisories

The fallback approval work was accepted with these non-blocking advisories; do not mistake them for permission to bypass approval:

| Advisory | Remaining caveat |
| --- | --- |
| R3-001 | `awaitingFallback` is not cleared on an exhausted chain. |
| R3-002 | Launch-time rejection reports the cooldown category rather than the original provider error text. |
| R4-001 | A rejected fallback remains in the episode's tried set, so a retry does not offer it again. |

A pending approval dialog is not closed when its task is cancelled; a late answer has no effect.

## Test and rebuild

Run from `pi-customize-shell/` with the existing dependencies available. Unset `GENTLE_PI_AGENTS_CHILD`: inherited worker identity suppresses UI registrations and can invalidate UI test results.

```sh
# Focused docs/package checks (expand only globs that exist in your checkout)
env -u GENTLE_PI_AGENTS_CHILD node --experimental-strip-types --test tests/*docs*.test.ts tests/package-manifest*.test.ts
# Runtime integration harness
env -u GENTLE_PI_AGENTS_CHILD node --experimental-strip-types tests/runtime-harness.mjs
# Full package suite: unit tests, provider contract and runtime harness
env -u GENTLE_PI_AGENTS_CHILD pnpm test
```

From the repository root, `npm test` checks the separate root tweaks package, not the fork suite.

**Compare failures, not just totals.** Paths containing spaces (such as `40.- workshop`) have caused URL/path-encoding failures in theme/customize tests; long temp paths can also affect Unix sockets, and timing checks can be load-sensitive. For a baseline comparison, have the orchestrator materialize the chosen base and candidate in separate fresh `/tmp` directories with no spaces, provide the same dependencies, and run the same command/environment in each. Compare exact failed test names and errors. Historical base failures are not proof that a new failure is harmless; Tower-only tests no longer belong in the current comparison.

After changing TypeScript sources used by generated runtime modules:

```sh
node scripts/build-runtime-modules.mjs --write
node scripts/build-runtime-modules.mjs --check
node scripts/verify-package-files.mjs
```

The generator owns `runtime/*.mjs`; do not edit generated files directly. The package verifier checks required resources, generated-runtime consistency and pinned contract/binary metadata; it does not run the test suite. `docs/` is included by the package manifest. Restart Pi or `/reload` after source changes as appropriate.

## Sync upstream deliberately

The upstream base is `a71b949` (`gentle-pi` 5.1.0), imported with `git subtree --squash`. From the repository root:

```sh
# Once, if the remote is missing:
git remote add upstream-gentle-shell https://github.com/Gentleman-Programming/gentle-shell.git
git fetch upstream-gentle-shell main
git subtree pull --prefix=pi-customize-shell upstream-gentle-shell main --squash
```

Expect conflicts where upstream still uses `/gentle:*`: preserve `/qs:*` registrations, callers, hints, prompt assets, docs and tests consistently, without renaming unrelated internal keys. Keep Tower and the star prompt removed. Recheck permission guards, fallback approval, local loading and the command table; rebuild generated runtime modules and compare tests against the selected base before delivery. Internal package/launcher naming is still upstream-compatible, not a completed package-id rename.

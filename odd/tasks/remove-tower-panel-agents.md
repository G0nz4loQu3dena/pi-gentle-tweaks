# remove-tower-panel-agents

Remove Gentle Tower completely from `pi-customize-shell/`, and make the AGENTS section of `/qs:panel` navigable so each agent can be opened to see what it is doing.
Branch: `feat/customize-shell`.

## Specs

- **S1** "Quiero desactivar por completo y quitar toda dependencia de qs:tower". Remove the `/qs:tower` command and everything that only exists for Tower: extensions/gentle-tower.ts (incl. the per-session snapshot publisher and the "web app is not built" startup warning), lib/tower-*.ts and their generated runtime/tower-*.mjs (keep scripts/build-runtime-modules.mjs consistent and `--check` green), web/tower/ (sources, lockfiles, workspace files), the `gentle-shell tower` CLI subcommand and launcher/desktop-RPC hooks that open or report Tower, package.json scripts/files entries (build:tower, web/tower/dist), verify-package-files / main-channel references, tests that only cover Tower, and docs mentions (README, docs/*.md, FORK.md Tower section). Nothing else must break: shared code that Tower also used stays if other features use it.
- **S2** "al dar qs:panel, si bien veo los agentes, no puedo ver que es lo que hace cada uno, no hay forma de navegar sobre ellos y darles clic de tal forma que pueda ver que hace, si existe la capacidad de lograrlo, realizarlo". In `/qs:panel` (Shell off and on) the AGENTS rows are selectable with ↑↓ (and mouse click), and enter/click opens that agent's live view (what it is doing: its transcript/activity, reusing the existing `/qs:agents` view — follow/open behavior), esc returns to the panel with the same selection. Show per row the agent name, model and current activity/status when available.

## Tasks

- T1 · S1 · worker A · remove Tower and all its dependencies; tests/docs · commit: 915ff84 (done)
- T2 · S2 · worker B · navigable AGENTS in /qs:panel opening the agent view; tests · commit: pending
- T3 · S1, S2 · parent · delete local web/tower build artifacts, full suite vs base (drop Tower-only base failures from the comparison), live check, push · commit: this docs commit (done)

## Log

- L1 (user, verbatim): "Quiero desactivar por completo y quitar toda dependencia de qs:tower, posteriormente observo que al dar qs:panel, si bien veo los agentes, no puedo ver que es lo que hace cada uno, no hay forma de navegar sobre ellos y darles clic de tal forma que pueda ver que hace, si existe la capacidad de lograrlo, realizarlo"
- L2 files mentioning tower (grep): extensions/gentle-tower.ts; lib/tower-{presence,open,hub,server,snapshot,actions,launch}.ts; lib/gentle-shell-launcher.ts; lib/desktop-command-rpc.ts; bin/gentle-shell.mjs; scripts/{verify-package-files,build-runtime-modules,main-channel}.mjs; runtime/tower-*.mjs, runtime/gentle-shell-launcher.mjs; package.json; docs/gentle-shell.md, docs/install-wizard.md; README.md; FORK.md. extensions/gentle-shell.ts does not mention tower.
- L3 test lessons: run WHOLE affected files with env -u GENTLE_PI_AGENTS_CHILD and --test-timeout=60000 plus runtime-harness.mjs; never install; the parent runs the full suite.
- L4 evidence: parent git-rm'd Tower-only files (42 tracked + 11 Tower tests + built-web-guard + gentle-tower.png + design tower pages); worker removed Tower branches from launcher/desktop RPC/bin/scripts/package.json/docs, regenerated 21 runtime modules (--check ok), verify-package-files ok (297 files), provider contract ok. Panel agents: Tab switches Agents/Review, ↑↓ select, Enter/click opens the agent live view, Esc returns. Live pty with Shell off: no Tower warning, panel shows AGENTS/REVIEW, no 'Gentle Shell is off'/'idle'. Full suite 12,218 / 35 fail vs base 40; HEAD-only after the channel-pin fix = 2 path-with-space environmental tests (Tower pack tests no longer exist).

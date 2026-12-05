# qs-commands-orchestrator-model

Rename the slash-command namespace from `gentle:` to `qs:` and make the effective orchestrator (and inherited/default) model explicit in `/qs:profiles`.
Branch: `feat/customize-shell`, inside `pi-customize-shell/`.

## Specs

- **S1** "necesito que en vez de gentle, para los comandos, sea qs, como por ejemplo /qs:profiles.., etc." Every slash command registered by the package as `gentle:<name>` becomes `qs:<name>` (e.g. `/qs:profiles`, `/qs:mode`, `/qs:yolo`, `/qs:guide`, `/qs:banner`, `/qs:persona`, `/qs:review-mode`, `/qs:rdd`, `/qs:background-subagents`, `/qs:usage`, …). The old `gentle:*` names are removed (no duplicates in the command palette). Every user-facing reference to those commands is updated: startup tip ("Tip: run /qs:guide …"), notices, hints, error/usage strings, help text, docs (README, docs/*.md, FORK.md), prompt text and assets that tell the model or the user to run a command, Desktop/herdr RPC mappings that invoke commands by name. Non-command identifiers stay unchanged (agent names like `gentle-ai-worker`, package id `gentle-pi`, config file names, tool names like `gentle_review`, env vars `GENTLE_PI_*`).
- **S2** "qusiera que sea un poco más explícito con respecto a saber que modelo es el que se usa para orquestar, ya que no me aparece o es que no entiendo quizás como funciona." Screenshot: Orchestrator detail shows "Model leave untouched", Effort "—". Required: the detail panel states the effective model, e.g. "Model  leave untouched → current session model: anthropic/claude-opus-5-5 · medium" (resolved from the live session model and thinking level), with one muted explanation line ("The profile does not pin an orchestrator model; this session keeps the model selected in Pi (ctrl+l / model selector). Press enter to pin one."). Likewise agents showing `inherit` / `Pi default` show what they resolve to ("inherit → anthropic/claude-opus-5-5"), when resolvable. The startup notice 'profile "main" has no orchestrator model; this session keeps its current model.' names that model.

## Tasks

- T1 · S2 · worker · effective model display in the profiles detail panel and startup notice; tests · commit: pending
- T2 · S1 · worker · command namespace rename gentle: → qs: across registrations, callers, strings, docs, tests · commit: pending
- T3 · S1, S2 · parent · full suite vs base, live check, docs, push · commit: pending

## Log

- L1 (user, verbatim): "ahora, necesito que en vez de gentle, para los comandos, sea qs, como por ejemplo /qs:profiles.., etc. '/var/folders/hd/lm9d_m5n56s2_z1lfm360ljr0000gn/T/herdr-drops/1796479744954-Screenshot 2026-12-05 at 9.09.02 AM.png', posteriormente qusiera que sea un poco más explícito con respecto a saber que modelo es el que se usa para orquestar, ya que no me aparece o es que no entiendo quizás como funciona."
- L2 context: the owner's profile "main" has no orchestrator model; the session model is anthropic/claude-opus-5-5 (medium) chosen in Pi.
- L3 test lessons: run WHOLE affected files with env -u GENTLE_PI_AGENTS_CHILD and --test-timeout=60000; runtime-harness.mjs too; known pre-existing failures: session-profile-extension "A3 foreign launch" x2, rdd-mode-control "global change invalidates a direct ASSESS read…"; prompt byte budget tests (orchestrator-prompt-budget ≤16,859 B) — renaming "/gentle:" to "/qs:" in prompt text shrinks bytes, fine.

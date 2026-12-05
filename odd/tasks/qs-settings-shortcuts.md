# qs-settings-shortcuts

New `/qs:settings` command with a Shortcuts section, a shorter SUPER YOLO status, documentation refresh, and delivery to `main`.
Branch: `feat/customize-shell` (base 00252d1). Package: `pi-customize-shell/`.

## Specs

- **S1** "quisiera un comando qs:settings, donde tenga una seccion de shortcouts, por ejemplo, poder establecer con un shortcut el abrir qs:panel automaticamente, o qs:agents..." Decisions (owner, ask_user_question): any `/qs:*` command can get a shortcut, chosen from a searchable list of commands; the key is set by **pressing the combination** (e.g. Alt+P), and the UI warns when it collides with a Pi built-in binding or another command's shortcut. Shortcuts persist across restarts and can be changed or removed from the same section. Pressing a saved shortcut runs that command (e.g. opens `/qs:panel` or `/qs:agents`).
- **S2** "si SUPER YOLO ON, ahora si tiene acceso a poder leer otros directorios, pues del mensaje: 💥 SUPER YOLO ON — no permission prompts; private paths stay blocked ... desaparecer eso:private paths stay blocked". Private paths ARE still blocked at runtime (told to the owner); owner chose: the status text becomes exactly `💥 SUPER YOLO ON`. Runtime guard behavior unchanged.
- **S3** "actualizar la documentacion de acuerdo a lo que tenemos de forma ordenada, legible y efectiva." Owner-facing docs (root README section, `pi-customize-shell/FORK.md`, a command/settings reference) describe the current state: `/qs:*` commands, `/qs:settings` shortcuts, `/qs:panel`, `/qs:profiles` with fallbacks and approval gate, Quedena theme/banner, SUPER YOLO, unbranded wording, removed Tower and star prompt, how to run tests and rebuild.
- **S4** "haz commit a todo lo que ya encuentres funcional ... de ser posible pasarlo al main o si hay algo que malogre todo indicarmelo." Owner chose: one fast-forward of `feat/customize-shell` into `main` and push at the end, after S1–S3 are committed and verified. Known non-breaking effects reported: root package unchanged except README/.gitignore (root tests 102/102); repo clone grows (~31 MB .git).

- **S5** "en SUPER YOLO ON, me sigues pidiendo autorizacion de lectura, te he dicho que no me pidas". The prompt "Allow access outside the session worktree? read: ~/.pi/agent/install/.../docs/extensions.md" came from a delegated worker: SUPER YOLO is not inherited by children. Required: while the parent session is in SUPER YOLO, non-sensitive outside reads/listings/searches by its subagents never prompt the human; private paths stay blocked; writes outside stay governed as today; YOLO-off behavior unchanged.

- **S6** "si doy desde panel clic a un agente, este me redireccione a agents a ese agente especificamente, porque pues.. al final, vería lo mismo no?" Required: selecting an agent in `/qs:panel` (Enter or click) closes the panel and opens `/qs:agents` focused on that exact agent, instead of the panel's own live view; the duplicate panel live view is removed. Esc in /qs:agents behaves as /qs:agents normally does.

## Tasks

- T0 · — · parent · commit functional unbranding work · commit: 00252d1 (done)
- T1 · S2 · parent inline · SUPER YOLO status text + test · commit: see git log (done)
- T2 · S1 · worker · `/qs:settings` with Shortcuts section, persistence, collision warnings, tests, help text · commit: see git log (done)
- T3 · S3 · worker · documentation refresh · commit: pending
- T5 · S5 · worker + independent verify (Risk item 2: permissions) · children inherit SUPER YOLO outside-read waiver · commit: see git log (verify pending)
- T6 · S6 · worker · panel agent selection opens /qs:agents focused on it · commit: pending
- T4 · S4 · parent · full suite vs base in /tmp copies, live check, ff main, push · commit: pending

## Log

- L1 (user, verbatim): "quisiera un comando qs:settings, donde tenga una seccion de shortcouts, por ejemplo, poder establecer con un shortcut el abrir qs:panel automaticamente, o qs:agents... Y si, haz commit a todo lo que ya encuentres funcional, es más, actualizar la documentacion de acuerdo a lo que tenemos de forma ordenada, legible y efectiva. Y de ser posible pasarlo al main o si hay algo que malogre todo indicarmelo. Ademas, una observacion que veo es que si SUPER YOLO ON, ahora si tiene acceso a poder leer otros directorios, pues del mensaje: 💥 SUPER YOLO ON — no permission prompts; private paths stay blocked, '…Screenshot 2026-12-05 at 1.59.20 PM.png' , desaparecer eso:private paths stay blocked , porque ya no estaría aplicando"
- L2 (owner decisions): status text "💥 SUPER YOLO ON"; shortcuts for any /qs:* command; assign by pressing the combination; merge to main at the end with settings and docs.
- L3 evidence: main..HEAD is a fast-forward (0 behind, 42 ahead); diff outside pi-customize-shell/odd = README.md +4, .gitignore +1; root npm test 102/102.
- L4 (user, verbatim): "'…Screenshot 2026-12-05 at 2.09.07 PM.png' en SUPER YOLO ON, me sigues pidiendo autorizacion de lectura, te he dicho que no me pidas, o que es en realidad lo que pides" — screenshot: "Allow access outside the session worktree? read: /Users/gonzaloquedena/.pi/agent/install/releases/1.8.0/node_modules/@earendil-works/pi-coding-agent/docs/extensions.md (approval covers this exact path for every tool, and everything under it for read-only tools here and in subagents, for the rest of the session)", raised while the T2 worker ran.
- L5 evidence T2: worker RED 8/10 → GREEN 10/10; parent rerun qs-settings + command-palette + child-ui 66/66; verify-package-files ok; runtime modules match. Shortcuts apply after /reload or restart (UI says so). Alt+P needs Kitty keyboard reporting (legacy Esc+P reads as Alt+Up) — documented.
- L6 evidence T5: root cause child admissions default to normal (extensions/gentle-ai.ts:13683) and the parent relay forwarded confirmations without live mode (extensions/gentle-agents.ts:2140). Fix decides in the parent with its live mode; one-read waiver, no durable consent, private paths and writes unchanged. RED 2 fails → GREEN 43/43; preserve yolo/prompt/gentle-agents 475/475. Wider 179-file run: 32 failures not yet compared with base (T4 compares).
- L7 (user, verbatim): "Algo que quisiera modficiar para no ser tan redundante es que si bien te pedi que en qs:panel pueda seleccionar un agente y al dar clic ver lo que trabaja, que es lo mismo (O ESO CREO) que hace en qs:agents, pues sería que si doy desde panel clic a un agente, este me redireccione a agents a ese agente especificamente, porque pues.. al final, vería lo mismo no?"

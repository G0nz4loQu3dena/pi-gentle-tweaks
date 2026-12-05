# qs-settings-shortcuts

New `/qs:settings` command with a Shortcuts section, a shorter SUPER YOLO status, documentation refresh, and delivery to `main`.
Branch: `feat/customize-shell` (base 00252d1). Package: `pi-customize-shell/`.

## Specs

- **S1** "quisiera un comando qs:settings, donde tenga una seccion de shortcouts, por ejemplo, poder establecer con un shortcut el abrir qs:panel automaticamente, o qs:agents..." Decisions (owner, ask_user_question): any `/qs:*` command can get a shortcut, chosen from a searchable list of commands; the key is set by **pressing the combination** (e.g. Alt+P), and the UI warns when it collides with a Pi built-in binding or another command's shortcut. Shortcuts persist across restarts and can be changed or removed from the same section. Pressing a saved shortcut runs that command (e.g. opens `/qs:panel` or `/qs:agents`).
- **S2** "si SUPER YOLO ON, ahora si tiene acceso a poder leer otros directorios, pues del mensaje: 💥 SUPER YOLO ON — no permission prompts; private paths stay blocked ... desaparecer eso:private paths stay blocked". Private paths ARE still blocked at runtime (told to the owner); owner chose: the status text becomes exactly `💥 SUPER YOLO ON`. Runtime guard behavior unchanged.
- **S3** "actualizar la documentacion de acuerdo a lo que tenemos de forma ordenada, legible y efectiva." Owner-facing docs (root README section, `pi-customize-shell/FORK.md`, a command/settings reference) describe the current state: `/qs:*` commands, `/qs:settings` shortcuts, `/qs:panel`, `/qs:profiles` with fallbacks and approval gate, Quedena theme/banner, SUPER YOLO, unbranded wording, removed Tower and star prompt, how to run tests and rebuild.
- **S4** "haz commit a todo lo que ya encuentres funcional ... de ser posible pasarlo al main o si hay algo que malogre todo indicarmelo." Owner chose: one fast-forward of `feat/customize-shell` into `main` and push at the end, after S1–S3 are committed and verified. Known non-breaking effects reported: root package unchanged except README/.gitignore (root tests 102/102); repo clone grows (~31 MB .git).

## Tasks

- T0 · — · parent · commit functional unbranding work · commit: 00252d1 (done)
- T1 · S2 · parent inline · SUPER YOLO status text + test · commit: see git log (done)
- T2 · S1 · worker · `/qs:settings` with Shortcuts section, persistence, collision warnings, tests, help text · commit: pending
- T3 · S3 · worker · documentation refresh · commit: pending
- T4 · S4 · parent · full suite vs base in /tmp copies, live check, ff main, push · commit: pending

## Log

- L1 (user, verbatim): "quisiera un comando qs:settings, donde tenga una seccion de shortcouts, por ejemplo, poder establecer con un shortcut el abrir qs:panel automaticamente, o qs:agents... Y si, haz commit a todo lo que ya encuentres funcional, es más, actualizar la documentacion de acuerdo a lo que tenemos de forma ordenada, legible y efectiva. Y de ser posible pasarlo al main o si hay algo que malogre todo indicarmelo. Ademas, una observacion que veo es que si SUPER YOLO ON, ahora si tiene acceso a poder leer otros directorios, pues del mensaje: 💥 SUPER YOLO ON — no permission prompts; private paths stay blocked, '…Screenshot 2026-12-05 at 1.59.20 PM.png' , desaparecer eso:private paths stay blocked , porque ya no estaría aplicando"
- L2 (owner decisions): status text "💥 SUPER YOLO ON"; shortcuts for any /qs:* command; assign by pressing the combination; merge to main at the end with settings and docs.
- L3 evidence: main..HEAD is a fast-forward (0 behind, 42 ahead); diff outside pi-customize-shell/odd = README.md +4, .gitignore +1; root npm test 102/102.

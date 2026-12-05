# fallback-approval-theme

Changes to `pi-customize-shell/`: ask the human before any automatic model fallback (subagents and main session), a Quedena Studio dark theme, and switching the owner's live Pi to this copy.
Branch: `feat/customize-shell` (continues pi-customize-shell). Existing per-agent fallback chains already ship upstream (`/gentle:profiles` → `f`, `profile-fallbacks.json`); today the switch is automatic.

## Specs

- **S1** Fallback with approval: "un subagente tiene un modelo, pero este se le termina su cuota, entonces no continua, pues quisiera tener el soporte de tener un modelo secundario que se activa en caso el modelo principal se le termine su cuota, PERO (IMPORTANTE), avisar que se realizara o continuara con ese cambio de modelo y esperar aprobacion para continuar." Scope: "Subagentes y sesión principal (Recomendado)". On rejection: "Detener ese agente (Recomendado)" — it ends with the quota error and reports it; nothing continues without the human.
- **S2** Colors: "otro cambio es utilizar los colores de Quedena Studio" (Figma Brand-Identity variables: primary #2563eb, primary-dark #1d4ed8, primary-light #60a5fa, primary-soft #dbeafe, navy #0f172a, slate #475569, slate-light #94a3b8, background #f8fafc, white #ffffff; dark mode: surface navy, text #f8fafc, muted #94a3b8, border #475569, emphasis #60a5fa). Variant: "Solo oscuro". Success/warning/error are not in the brand; Tailwind 400 green/amber/red are used.
- **S3** Activation: "Copia + activarla en mi Pi (Recomendado)" — the owner's Pi uses pi-customize-shell instead of npm:gentle-pi, with a settings backup to roll back.

## Tasks

- T1 · S2 · parent · `themes/Quedena-Dark.json` (+ theme test if the suite pins bundled themes); also drop the banner's 50 ms setHeader delay (flash fix) · commit: pending
- T2 · S1 · worker · approval gate before the subagent mid-run and launch-time fallback and before the orchestrator fallback; decline stops with the quota error; tests · commit: pending
- T3 · S3 · parent · switch live Pi to the local copy (backup settings, deps, gentle-tweaks filters, remove local quedena-banner extension, theme Quedena-Dark), verify startup · commit: docs only
- T4 · S1-S3 · parent · docs (FORK.md) and push · commit: pending

## Log

- L1 (user, verbatim): "antes de implementar, algo que me gustaria agregar o mejorar es cambiar la siguiente interfaz al realizar /gentle:profiles '/var/folders/hd/lm9d_m5n56s2_z1lfm360ljr0000gn/T/herdr-drops/1796444804044-Screenshot 2026-12-04 at 11.26.42 PM.png', lo que sucede es que por ejemplo un subagente tiene un modelo, pero este se le termina su cuota, entonces no continua, pues quisiera tener el soporte de tener un modelo secundario que se activa en caso el modelo principal se le termine su cuota, PERO (IMPORTANTE), avisar que se realizara o continuara con ese cambio de modelo y esperar aprobacion para continuar. luego, otro cambio es utilizar los colores de Quedena Studio: https://www.figma.com/design/6KsreB8IixxMyDFxd79Eca/Brand-Identity?m=dev"
- L2 evidence: fallback chains exist (lib/model-fallback-store.ts profile-fallbacks.json; RoutingTablePanel `f` card in extensions/gentle-ai.ts ~4555-4898). Child switch: lib/agents-runner.ts launchRequest ~969 and fallBack ~995 (set_model + continue prompt, no confirmation). Orchestrator: lib/orchestrator-fallback.ts onSettled 32-75 (setModel + resume, notify only), wired gentle-agents.ts ~2089. Approval primitives: answerThroughUi gentle-agents.ts:741, ctx.ui.confirm precedent :2307. Profiles screen colors come from the active Pi theme (PANEL_TONE_COLOR gentle-ai.ts:4384). Owner has no profile-fallbacks.json yet.
- L3 decisions: scope subagents + main session; decline stops the agent; dark theme only; implement in the copy and activate it in the live Pi.
- L4 pending ODD toggle (/odd off|lite|on) proposal stays for after this feature.

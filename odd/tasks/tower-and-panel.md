# tower-and-panel

Make `/qs:tower` and `/qs:panel` usable in the owner's setup (Gentle Shell UI off via `GENTLE_PI_SHELL=off`).
Branch: `feat/customize-shell`, inside `pi-customize-shell/`.

## Specs

- **S1** "algunas observaciones es que tower no funciona y panel ni aparece, a que se debe" — Tower: the startup warning reads "Warning: Gentle Tower: the web app is not built (…/pi-customize-shell/web/tower/dist). Run: pnpm build:tower". Owner's choice: "Sí, compilar y documentar (Recomendado)" — build web/tower/dist with pnpm (via npx/corepack; pnpm is not installed globally) and document in FORK.md how to rebuild it after every clone (dist is gitignored).
- **S2** Panel: `/qs:panel` is not registered because extensions/gentle-shell.ts returns early when `shellEnabled(env)` is false (GENTLE_PI_SHELL=off, set by pi-gentle-tweaks in ~/.zshrc). Owner's choice: "Separarlo de Gentle Shell (Recomendado) — Cambio de código en tu copia: /qs:panel funciona aunque Gentle Shell esté apagado, sin volver a la interfaz que no te gusta." Required: with Shell off, `/qs:panel` is registered and opens the panel view (Todos, Agents, Jobs, Changes… as the Shell panel shows them) on demand; nothing else of the Shell UI (status bar replacement, auto rail, chrome, prompt label, etc.) turns on. With Shell on, behavior is unchanged.

## Tasks

- T1 · S1 · parent · build web/tower/dist, verify /qs:tower startup no longer warns, FORK.md rebuild note · commit: docs only
- T2 · S2 · worker · decouple /qs:panel registration and view from shellEnabled; tests · commit: pending
- T3 · S1, S2 · parent · whole files + full suite vs base, live check, push · commit: pending

## Log

- L1 (user, verbatim): "'/var/folders/hd/lm9d_m5n56s2_z1lfm360ljr0000gn/T/herdr-drops/1796484026844-Screenshot 2026-12-05 at 10.20.24 AM.png' '/var/folders/hd/lm9d_m5n56s2_z1lfm360ljr0000gn/T/herdr-drops/1796484042494-Screenshot 2026-12-05 at 10.20.40 AM.png' ,algunas observaciones es que tower no funciona y panel ni aparece, a que se debe"
- L2 decisions: Tower "Sí, compilar y documentar (Recomendado)"; Panel "Separarlo de Gentle Shell (Recomendado)".
- L3 evidence (explore): lib/tower-open.ts:9,17-19,28 (TowerNotBuiltError); .gitignore dist/; extensions/gentle-shell.ts:2064 early return before /qs:panel registration (:2451); lib/shell-bar.ts:129-133 shellEnabled; rail only in fullscreen (lib/shell-sidebar-layout.ts:153,433); owner now runs tuiMode fullscreen.

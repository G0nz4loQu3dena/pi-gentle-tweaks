# panel-spacing

More breathing room in the footers of `/qs:profiles` and every similar TUI panel of `pi-customize-shell/`, and a one-line orchestrator model text.
Branch: `feat/customize-shell`.

## Specs

- **S1** "quisiera un poco más de gap entre elementos como: [footer screenshot: 'a All Fast' / '[ u · Use in this session ] [ d · Make default ] [ s · Save ] Saved' / '↔ profile ↑↓ agent enter model …' on three consecutive rows right under the last list row], ya que verlos tan juntos no me agrada, y no solo aquí, sino en general en cualquier otra parte que muestre una interfaz parecida." Required: in `/qs:profiles` a blank row between the body (list/detail) and the footer, and blank rows between footer groups (secondary action like "a All Fast", the action buttons + status, the key hints). Apply the same rule to every other package panel with the same shape (body + action buttons + hint rows), e.g. other `/qs:*` panels (mode/yolo, customize, agents/jobs, review-mode, banner, usage, doctor…) — find them by their shared render helpers. Height-aware: when rows are short, drop the spacing before cutting content.
- **S2** "recortar de alguna forma el texto: [Model 'leave untouched → current session model: anthropic/claude-opus-5-5 · medium' wraps to two lines], ya que no me agrada que ocupe dos lineas." Required: the orchestrator Model value fits one line (e.g. "anthropic/claude-opus-5-5 · session model (not pinned)", effort already has its own row), and the explanation becomes one short line (e.g. "Not pinned: uses the model selected in Pi · enter to pin"). Any detail value that still overflows is truncated with "…" instead of wrapping.

## Tasks

- T1 · S1, S2 · worker · footer spacing in /qs:profiles and all similar panels; one-line model text; tests and snapshots · commit: a8201e5 (done)
- T2 · S1, S2 · parent · whole files + full suite vs base, push · commit: this docs commit (done)

## Log

- L1 (user, verbatim): "'…Screenshot 2026-12-05 at 9.39.29 AM.png', quisiera un poco más de gap entre elementos como: '…9.39.45 AM.png' , ya que verlos tan juntos no me agrada, y no solo aquí, sino en general en cualquier otra parte que muestre una interfaz parecida. Ademas, recortar de alguna forma el texto: '…9.40.21 AM.png' , ya que no me agrada que ocupe dos lineas. posteriormente, recuerdo que que esto tenia una vista para visualizar los agentes y como es que trabajan, quisiera que evalues si es posible desbloquear esto y como podriamos integrarlo."
- L2 the agents-visualization part is evaluation only (read-only), handled separately by the parent.
- L3 test lessons: run WHOLE affected files with env -u GENTLE_PI_AGENTS_CHILD and --test-timeout=60000, runtime-harness.mjs, then the parent runs the full suite vs /tmp/qsbanner/base.fail. Fixtures that read fixed rows break when spacing changes (session-profile-extension, controlled-engineering-editor, runtime-harness scroll indicator): fix the fixtures robustly, never weaken the assertion.
- L4 evidence: shared lib/panel-footer.ts spacing budget applied to /qs:profiles, profile-switch confirmation, Agents, Subscriptions and Customize views (native ui.select menus untouched); 22 whole files pass except known failures; harness exit 0. Full suite 12,309 / 36 fail vs base 40; HEAD-only = the 4 path-with-space environmental tests only.
- L5 owner request (verbatim): "Además, quisiera que sea tipo statick todo esto: '…Screenshot 2026-12-05 at 9.51.59 AM.png', ya que por ejemplo en una sesion muy larga, cuando hago scroll arriba, esto se pierde visualizacion y para escribir debo bajar completamente" → configuration only: tuiMode "fullscreen" in ~/.pi/agent/settings.json and gentle-tweaks.json values (backups *.pre-fullscreen); verified pty start uses the alternate screen, banner renders, no errors, gentle-tweaks does not revert it.

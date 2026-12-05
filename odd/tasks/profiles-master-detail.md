# profiles-master-detail

Replace the `/gentle:profiles` table with a master-detail layout (owner's choice "A · Lista + panel de detalle") and make the fallback editor a full-screen view like the model picker.
Branch: `feat/customize-shell`, inside `pi-customize-shell/` (extensions/gentle-ai.ts RoutingTablePanel).

## Specs

- **S1** "mi idea era cambiar totalmente el layout" … "la mejora total del layout no lo veo, lo sigo viendo igual." Chosen direction (verbatim option): "A · Lista + panel de detalle — Izquierda: agentes agrupados. Derecha: el agente seleccionado con modelo, effort, tier y respaldos." Preview the owner approved:
  ```
    main ★ ▾    + New

    CORE                │  gentle-ai-worker
    ▸ gentle-ai-worker  │
      gentle-ai-explore │  Model     openai-codex/gpt-6.1-sol
      gentle-ai-verify  │  Effort    medium
                        │  Tier      Standard
    REVIEW              │
      review-risk       │  Fallbacks
      review-resilience │   1. anthropic/claude-sonnet-5-5 · medium
      review-readability│   + add (f)
      review-reliability│
                        │  enter model · e effort · t tier · f fallback
    JUDGMENT DAY        │
      jd-judge-a        │
      jd-judge-b        │
      jd-fix-agent      │

    [ u Use ]  [ d Default ]  [ s Save ]
  ```
  Groups: ORCHESTRATOR (the Orchestrator row, with its workflow mode organic/full-delegation shown in its detail), CORE (gentle-ai-*), REVIEW (review-*, including review-refuter/review-validator), JUDGMENT DAY (jd-*), OTHER (anything else). ↑↓ moves through agents (skipping group headers); the detail panel always shows the selected agent: Model, Effort, Tier (Fast/Standard when supported; "—" otherwise), Fallbacks (numbered chain with effort, or "none · f to add"), and the agent's key hints. Profile tabs, "All Fast" (set every agent) and the Use/Default/Save actions stay available (All Fast as a key/footer action). Generous spacing (blank rows between groups and sections, ≥ 2 spaces of padding around the divider). Narrow terminals (< ~90 cols): stack the detail panel below the list instead of side by side. All existing keys keep working (enter model, e effort, t tier, f fallback, w mode, s/u/d, ←→ profile, m menu, esc close) and mouse regions stay correct.
- **S2** "cuando presiono f, se abre borrando por arriba y deja mostrandose lo de abajo, cosa que no me agrada … quisiera que sea como cuando doy enter a un agente y me aparece en una lista nueva pues como los modelos". Choice: "Sí, pantalla completa (Recomendado) — Reemplaza la tabla por la lista de respaldos del agente (agregar con el mismo selector de modelos, ordenar, quitar); esc vuelve." No modal card over the table anymore.

## Tasks

- T1 · S1, S2 · worker · master-detail render + full-screen fallback view, tests with ANSI-stripped snapshots at 80/120/160/200 cols · commit: 95d0a1b (done)
- T2 · S1, S2 · parent · run whole affected test files + full suite vs base, docs, push · commit: this docs commit (done)

## Log

- L1 (user, verbatim): "aun no se si los cambios estan aplicados en gentle profiles, pero 1: sigue con el mismo layout., 2: cuando presiono f, se abre borrando por arriba y deja mostrandose lo de abajo, cosa que no me agrada: '/var/folders/hd/lm9d_m5n56s2_z1lfm360ljr0000gn/T/herdr-drops/1796453028934-Screenshot 2026-12-05 at 1.43.45 AM.png', quisiera que sea como cuando doy enter a un agente y me aparece en una lista nueva pues como los modelos, comprendes? Igual osea, la mejora total del layout no lo veo, lo sigo viendo igual."
- L2 decisions: layout "A · Lista + panel de detalle"; f → "Sí, pantalla completa (Recomendado)".
- L3 lesson: previous layout work broke fixtures that read fixed rows (tests/session-profile-extension.test.ts) and hid Fast controls; run WHOLE files: tests/gentle-ai.test.ts, tests/profile-fast-tier.test.ts, tests/profiles-panel-delegation-mode.test.ts, tests/routing-table-fallbacks.test.ts, tests/session-profile-extension.test.ts, tests/controlled-engineering-editor.test.ts, tests/rdd-mode-control.test.ts (known pre-existing: session-profile-extension "A3 foreign launch" x2; rdd-mode-control "global change invalidates a direct ASSESS read…").
- L4 evidence: worker whole files pass (gentle-ai 208/208, profile-fast-tier 28/28, delegation-mode 13/13, routing-table-fallbacks 8/8, controlled-engineering 7/7; known pre-existing failures only); runtime harness found a missing down-scroll indicator in the grouped list → fixed before commit. Full suite (after also fixing two SUPER-YOLO regressions in 696820a: nonexistent path-like bash words failed closed, Safety clause exceeded the 16,859 B budget → now 16,856 B): 12297 tests / 37 fail vs base 40; HEAD-only = 4 path-encoding environmental + skill-registry watcher timing flake (passes on rerun).

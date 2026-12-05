# tui-layout-polish

Layout redesign in `pi-customize-shell/` for `/gentle:profiles` and the startup stats block under the Quedena banner, from the owner's screenshots (2026-12-05).
Branch: `feat/customize-shell`. Terminal UI skill: /Users/gonzaloquedena/.pi/agent/npm/node_modules/gentle-pi/skills/tui-design/SKILL.md.

## Specs

- **S1** /gentle:profiles: "mi idea era cambiar totalmente el layout" … "dando un poco más de gap". Observed in the screenshots: columns packed with single-space gaps (Effort values touch "— f to add"), tier chips ("Standard ▾") float after the placeholder so they never align, the "Fallback" and "All Fast / set every agent" headers drift away from their columns, "— f to add" repeated on every row is noise, and status text repeats under the hints. Required: a clean grid with generous gaps (≥ 3 spaces between columns), every column aligned with its header (Agent | Model | Effort | Tier | Fallback), tier chip in its own fixed column (blank when not applicable), "All Fast" placed in the Tier column header area, a quiet placeholder for empty fallbacks (muted "—"; the "f to add" hint only on the selected row or in the footer), and blank-line spacing between sections (tabs, profile line, orchestrator row, table, action buttons, hints, status line).
- **S2** Fallback card: "el cuadro ese también está muy pegado a lo que aparece por debajo". The modal card must keep at least one blank row of margin from the table rows above/below it (and from the footer), and must not repeat the global status message inside the card; keep one explanation line ("Used only after you approve the switch when the main model runs out of quota."), the list or empty state, and the key hints.
- **S3** Startup stats block, wide terminals: "cuando el shell es algo más extenso … aparece muy pegado al banner y se ve como desalineado". Required: at least one blank row between the lockup and the stats; the stats block aligned to the lockup (same left edge and at most the lockup width, centered as one unit), columns evenly spaced; one blank row before the tip line.
- **S4** Startup stats block, narrow terminals: "cuando está muy pequeño … no me agrada que todo se apile en una sola fila, siendo espacio desperdiciado por los lados, quizas se podría distribuir en más columnas." Required: distribute the label/value pairs into as many columns as fit the available width (2 or 3), column-major, labels aligned within each column; fall back to one column only when two cannot fit.

## Tasks

- T1 · S3, S4 · worker A · stats grid layout in extensions/startup-banner.ts with text snapshots at widths 80/100/120/160/200 · commit: pending
- T2 · S1, S2 · worker B · /gentle:profiles grid + card margins in extensions/gentle-ai.ts with text snapshots at widths 80/120/160/200 · commit: pending
- T3 · S1-S4 · parent · full suite vs base, visual check, docs, push · commit: pending

## Log

- L1 (user, verbatim): "ok, pero mi idea era cambiar totalmente el layout: -'…Screenshot 2026-12-05 at 12.41.50 AM.png' -'…12.42.10 AM.png' - etc... dando un poco más de gap, por ejemplo acá el cuadro ese también está muy pegado a lo que aparece por debajo: '…12.42.58 AM.png' luego, me desagrada cuando el shell es algo más extenso como: '…12.43.40 AM.png', igual aparece muy pegado al banner y se ve como desalineado. Y cuando está muy pequeño: '…12.44.08 AM.png', pues no me agrada que todo se apile en una sola fila, siendo espacio desperdiciado por los lados, quizas se podría distribuir en más columnas. OBJETIVO - arreglar las observaciones realizadas"
- L2 screenshot notes: wide (≈200 cols) stats split in 2 columns, left column starts left of the logo and the right column far right of center, stats start on the row right after the logo; narrow (≈160 cols) stats in a single 9-row column centered with empty sides; profiles table at ≈190 cols as described in S1; fallback card drawn directly on top of the next table row.
- L3 lesson from previous feature: run the WHOLE affected test files (tests/gentle-ai.test.ts, tests/profile-fast-tier.test.ts, tests/profiles-panel-delegation-mode.test.ts, tests/routing-table-fallbacks.test.ts, tests/startup-banner.test.ts) — focused runs missed regressions before.

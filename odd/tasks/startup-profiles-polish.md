# startup-profiles-polish

Polish of `pi-customize-shell/` after going live: Quedena colors for the startup stats table, faster perceived startup, and a clearer `/gentle:profiles` with a discoverable fallback (secondary) model per agent.
Branch: `feat/customize-shell`.

## Specs

- **S1** "me gusta, pero sucede que aparece eso rosa" — the startup stats table (GIT/PATH/MCP/PLUGINS/AGENTS/SKILLS/EXTENSIONS/VER/TOOLS) renders in the banner's default `pink` palette; it must use Quedena Studio colors (labels slate-light #94A3B8, values #F8FAFC; brand blues #2563EB/#60A5FA as accents).
- **S2** "luego que al ejecutar pi, se demoro minimo 2 segundos en abrir... quisiera que busques la forma y poder solucionarlo." Measured (pty, 2 runs each): editor visible ~0.67 s, gentle "ready" ~1.15 s, banner first paint ~1.3 s, then the intro animation (150 ms settle + ~1.9 s) ends ~3.3 s. The official npm gentle-pi shows the same editor/ready times, so the local copy is not the cause. Targets: banner fully drawn ≤ ~1 s after its first paint (shorter animation, no settle wait), and no needless per-start disk writes (asset refresh rewrites identical files and reports "10 new agent(s)" every start).
- **S3** "necesito que mejores la interfaz de /gentle:profiles, ya que ademas, no se como es que puedo asignar ese modelo alternativo." Today the fallback chain is only reachable with `f` (opens a card; adding requires the profile to be saved first), and the table shows nothing when no chain exists. Required: a visible fallback column for every agent row (placeholder when empty that says how to add one), clear hints naming the action ("f fallback model"), and adding a fallback must work without a separate save step error.

## Tasks

- T1 · S1, S2 · worker A · `quedena` banner palette as default for the stats table; shorter intro (no settle wait, ~1 s total); asset refresh writes and counts only changed files · commit: 4841526 + 2cf1bc9 (done)
- T2 · S3 · worker B · `/gentle:profiles` fallback column, hints, add-fallback flow without the save-first error; render tests for RoutingTablePanel · commit: 9c2bdca + c91b299 (done)
- T3 · S1-S3 · parent · re-measure startup, verify UI, docs (FORK.md), push · commit: this docs commit (done)

## Log

- L1 (user, verbatim): "'/var/folders/hd/lm9d_m5n56s2_z1lfm360ljr0000gn/T/herdr-drops/1796446597973-Screenshot 2026-12-04 at 11.56.36 PM.png', me gusta, pero sucede que aparece eso rosa, luego que al ejecutar pi, se demoro minimo 2 segundos en abrir... quisiera que busques la forma y poder solucionarlo. ademas, '/var/folders/hd/lm9d_m5n56s2_z1lfm360ljr0000gn/T/herdr-drops/1796446706495-Screenshot 2026-12-04 at 11.58.21 PM.png', necesito que mejores la interfaz de /gentle:profiles, ya que ademas, no se como es que puedo asignar ese modelo alternativo."
- L2 evidence (explore): stats colors from `BANNER_PALETTES[bannerConfig.color]` (extensions/startup-banner.ts:18-23, 669-673), default `color: "pink"` in lib/banner-config.ts:21, no banner.json in ~/.pi/gentle-ai. Fallback card: RoutingTablePanel openFallbacks/handleFallbacksKey (extensions/gentle-ai.ts ~4898-4963), chip only when a chain exists (row() ~5513-5534), save-first refusal in fileRoutingFallbacks.save (~4560-4582), hint `f fallbacks` dropped early on narrow terminals (ROUTING_TABLE_HINTS keep 6.5). Asset refresh: lib/agent-assets.ts copyDirectoryFiles (~468-563) rewrites identical files and counts them; manifest rewritten every start (~680).
- L3 measurement: see S2.
- L4 evidence: after T1 the pty measurement shows banner first paint ~1.2 s and intro end ~2.2 s (was ~3.3 s); stats render slate (no pink escape). Root cause of the per-start "10 new agent(s)" notice: installPackageAssets(force) reset agent files and applySavedModelConfig re-wrote 5 of them every start (gentle-ai.ts ~13204-13206); fixed in 2cf1bc9, two consecutive real starts show no notice. T2 first pass (9c2bdca) broke 9 assertions in tests/gentle-ai.test.ts (worker had not run that file); fixed in c91b299 (5 real regressions fixed in code, 4 wording assertions updated); gentle-ai.test.ts 208/208, combined focused 923/923, runtime-harness exit 0. Remaining ~0.5 s between editor and banner is the serial session_start chain of earlier extensions (gentle-ai awaits review status, asset refresh, model config) — not changed.

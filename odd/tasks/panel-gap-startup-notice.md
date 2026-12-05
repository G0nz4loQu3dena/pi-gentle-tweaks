# panel-gap-startup-notice

Spacing between the ACTIVITY/STATUS groups of `/qs:panel` and clearer, unbranded startup notices in `pi-customize-shell/`.
Branch: `feat/customize-shell`.

## Specs

- **S1** "un poco más de gap entre las secciones de ACTIVITY y STATUS, ya que está muy junto, ya van varias veces con esa observación qeu doy". Screenshot: "Panel" title row is immediately followed by "ACTIVITY"; the last AGENTS line ("none running · /qs:agents") is immediately followed by "STATUS". Required: at least one blank row between the title and the first group heading and two blank rows (or a blank row + a divider rule + a blank row) before each later group heading, in both Shell-off and Shell-on panels; height-aware (drop extra spacing before cutting content). Also remove the duplicated AGENTS empty state (right-aligned "Nothing running." next to the heading plus "none running · /qs:agents" below): keep one neutral line, e.g. "No agents running · /qs:agents".
- **S2** "aparece un aviso: el Gentleman started with profile "main". profile "main" has no orchestrator model; this session keeps its current model: anthropic/claude-opus-5-5 · medium., quisiera que se explique mejor y no menciona Gentleman." Required: startup/profile notices never mention "el Gentleman"/"Gentleman"; the orchestrator-model notice explains in plain words, e.g. 'Profile "main" is active. It does not set an orchestrator model, so this session uses the model selected in Pi: anthropic/claude-opus-5-5 (medium). To set one: /qs:profiles → Orchestrator → enter.' Apply the same unbranded wording to the other profile/model-config notices in the same area (e.g. "el Gentleman applied saved model config…", "el Gentleman skipped model config…").

## Tasks

- T1 · S1, S2 · worker · panel spacing + single AGENTS empty line; unbranded, explanatory notices; tests · commit: 3861b73 (done)
- T2 · S1, S2 · parent · full suite vs base, live check, push · commit: this docs commit (done)

## Log

- L1 (user, verbatim): "'…Screenshot 2026-12-05 at 12.01.58 PM.png', un poco más de gap entre las secciones de ACTIVITY y STATUS, ya que está muy junto, ya van varias veces con esa observación qeu doy, posteriormente, al iniciar con pi, me aparece el siguiente aviso:  Warning: Gentle Shell is running inside a Git repository rooted at your home folder (or a broad user folder). Every Git operation scans that whole tree, which makes startup and reviews very slow. Open Gentle Shell inside a project folder, or remove the stray .git if you did not create it on purpose. Además, '…12.03.44 PM.png' , aparece un aviso:  el Gentleman started with profile "main". profile "main" has no orchestrator model; this session keeps its current model: anthropic/claude-opus-5-5 · medium., quisiera que se explique mejor y no menciona Gentleman. Finalmente, la caja de texto y footer: '…12.04.25 PM.png', siguen al parecer sin ser statik que cuando hago scroll en la sesión más arriba, les pierdo visión. OBJETIVO - resolver las observaciones dadas."
- L2 parent findings (not code tasks): the home-repo warning is real — ~/.git is an empty repository (no commits, branch master) created 2026-12-05 11:50:53 by an unidentified tool, plus an engram-project-identity.json written into it at 11:58; removing it is a destructive owner decision. The non-sticky editor is the owner's current Pi process, started 2026-12-04 18:47, before tuiMode was switched to fullscreen (settings changed 2026-12-05 ~00:00); a restart applies it.
- L3 evidence: worker whole files pass (known failures only), harness exit 0; full suite 12,219 / 33 fail vs base 40, HEAD-only = 2 path-with-space environmental tests. Owner kept ~/.git ("No, déjalo").

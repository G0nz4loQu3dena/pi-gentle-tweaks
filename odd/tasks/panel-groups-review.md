# panel-groups-review

Reorganize `/qs:panel` into two groups, make REVIEW informative without Gentle Shell (read-only), and use neutral wording.
Branch: `feat/customize-shell`, inside `pi-customize-shell/` (lib/standalone-panel.ts, lib/shell-panel-view.ts, extensions/gentle-shell.ts).

## Specs

- **S1** "necesito que separes por dos secciones TODOS, JOBS y AGENSTS con REVIEW e INTEGRATIONS" + "CHANGES, REVIEW e INTEGRATIONS en una misma seccion, me olvide mencionar CHANGES". Group 1 (activity): TODOS, JOBS, AGENTS. Group 2: CHANGES, REVIEW, INTEGRATIONS. Visually separated groups (a group heading or divider plus a blank row), same in Shell-on and Shell-off panels.
- **S2** "donde hagas que REVIEW funcione sin Shell, sea facil de manejar cuando quiera realizar las revisiones o explirar sobre ellas" constrained by "no quiero que alteres nada de odd o como es que funciona" and zero extra token cost. REVIEW is read-only and works with Shell off: shows whether automatic review is on/off, the review in progress (lenses, phase) if any, recent reviews (target/commit or candidate, outcome approved/correction/stopped, time), and lets the user open one review to read its findings/advisories per lens. Data comes only from what the review system already records locally (native gentle-ai status/inventory read-only calls or files it writes) — no model calls, no changes to ODD, review lifecycle, consent, or prompts; no actions that start reviews or toggle the switch.
- **S3** "luego dejes un mensaje generico en vez de mencionar Gentle o idle". Replace "Unavailable while Gentle Shell is off." and "idle" (and similar Gentle-branded empty/unavailable states in this panel) with neutral messages, e.g. "Not available in this view." / "Nothing running." / "No agents running."

## Tasks

- T1 · S1-S3 · worker · panel groups, read-only REVIEW data + detail view, neutral messages; tests and snapshots · commit: pending
- T2 · S1-S3 · parent · full suite vs base, live check, push · commit: pending

## Log

- L1 (user, verbatim): "necesito que separes por dos secciones TODOS, JOBS y AGENSTS con REVIEW e INTEGRATIONS, donde hagas que REVIEW funcione sin Shell, sea facil de manejar cuando quiera realizar las revisiones o explirar sobre ellas, luego dejes un mensaje generico en vez de mencionar Gentle o idle"
- L2 (user, verbatim): "CHANGES, REVIEW e INTEGRATIONS en una misma seccion, me olvide mencionar CHANGES"
- L3 (user, verbatim): "Ahora, antes de continuar, seguin lo que quisiera, es mas gasto de tokens? si es así, entonces crees que serian lo justo y necesario, marcarlo commo (recomendado)" → answered: panel display costs 0 tokens; only running a review spends tokens.
- L4 (user, verbatim): "Y como estaba funcionando antes? no quiero que alteres nada de odd o como es que funciona" → decision: REVIEW stays read-only (no start/toggle actions).

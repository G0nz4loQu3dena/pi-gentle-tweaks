# pi-customize-shell

Own copy of upstream gentle-shell (gentle-pi package) inside this repo at `pi-customize-shell/`, imported with `git subtree --squash` so upstream updates can still be pulled. Carries the owner's changes: Quedena Studio startup banner and Peruvian Spanish persona.
Branch: `feat/customize-shell`. Upstream: https://github.com/Gentleman-Programming/gentle-shell (MIT; see its TRADEMARKS.md: forks must use distinct primary names and branding).

## Specs

- **S1** Fork with the latest upstream: "necesito que crees un fork con los ultimos cmabios de gentle-ai, apliques estos cambios que tenemos ahora mismo y hagas push en el repositorio para avanzar desde ahi." Scope chosen: "Solo gentle-shell (Recomendado)" — ODD, persona, banner and the gentle-pi package.
- **S2** Location and name: "podria ser en el mismo pi-gentle-tweaks? en este caso ya que avanzaremos a nuestro ritmo, pues no veo necesario tenerlo separado no" + "Meterlo dentro del repo pi-gentle-tweaks"; name: "pi-customize-shell". Import keeps the ability to pull upstream changes.
- **S3** Banner: "Reemplazar el banner de Gentle". The replacement is the Quedena Studio banner: "toma Quedena Studio + logo, conviertelo y centralo como banner para que abramos con pi, que se vea tipo animado apareciendo de izquierda a derecha logo y letra por letra, tratar de ser lo mas fiel posible." Later: "Que no se vea el "Composable by design"" and "validar que sea lo mas fluido posible, porque senti que se trabo un poco." Source of truth: `~/.pi/agent/extensions/quedena-banner/` (index.ts, lockup.ts, tools/gen.py), Figma Brand-Identity node 4:9.
- **S4** Persona: "Sí, persona en español Perú" — "editar que me hable espaniol Peru porque todo esta hablando en Argentina". Token constraint: "en caso de tema de consumo tokens ai, lo hace?" then "removerlo mejor por completo" for the external override — so the in-fork edit must not grow the prompt meaningfully.
- **S5** Push: "hagas push en el repositorio para avanzar desde ahi."

## Tasks

- T1 · S1, S2 · parent · import upstream gentle-shell main (a71b949) with `git subtree add --prefix=pi-customize-shell --squash` · commit: 0c38225 + 1ee55ac (done)
- T2 · S3 · worker · replace `pi-customize-shell/extensions/startup-banner.ts` with the Quedena banner (keep it a Pi extension, child/subcommand/reload guards, wall-clock animation, no tagline), adapt tests · commit: 93b27b7 (done)
- T3 · S4 · worker · Peruvian Spanish in the gentleman persona (same prompt size), adapt persona tests/goldens · commit: b34ce09 (done)
- T4 · S2, S3 · parent · docs: fork notice (based on gentle-shell, not official), banner/persona docs, root README section · commit: this docs commit (done)
- T5 · S5 · parent · push `feat/customize-shell` to origin · commit: n/a

Follow-ups (not in scope, owner decision): rename internal package id `gentle-pi` (used by launcher/update/review code to identify itself) and remaining "Gentle Shell" UI strings to a distinct name per upstream TRADEMARKS.md; switch the live Pi install from `npm:gentle-pi` to this copy; repo visibility (currently public).

## Log

- L1 (user, verbatim): "lo que busco es empezar a trabajar este proyecto por mi cuenta sin depender mas del creador, obvio por algo que me gusta es el uso de ODD, entonces... necesito que crees un fork con los ultimos cmabios de gentle-ai, apliques estos cambios que tenemos ahora mismo y hagas push en el repositorio para avanzar desde ahi."
- L2 decisions: repo "Solo gentle-shell (Recomendado)"; visibility "Copia privada" then placement "Meterlo dentro del repo pi-gentle-tweaks" (public repo; visibility left unchanged, flagged); banner "Reemplazar el banner de Gentle"; persona "Sí, persona en español Perú"; name "pi-customize-shell".
- L3 evidence: upstream TRADEMARKS.md requires distinct primary names/branding for forks; package name "gentle-pi" is read by lib/gentle-shell-launcher.ts and others, so renaming it is a separate follow-up.
- L4 evidence: T1 import is vendored upstream code (~487k lines) in its own commits (0c38225 squash + 1ee55ac merge), so the ~400-line slice rule applies only to the owner commits after it. T3: persona suites + approved-text + prompt-diet + primary-session-prompt 74/74 pass; runtime-harness exit 0 (needed node_modules symlink farm incl. gentle-pi deps). T2: banner-related suites 445/446 pass; the 1 failure (gentle-shell.test.ts "customize previews installed source palette without selecting until Enter") also fails on the unmodified import (pre-existing/environmental); runtime-harness exit 0. Worker note: GENTLE_PI_AGENTS_CHILD=1 inherited inside subagents suppresses banner registration; run checks from the parent shell.

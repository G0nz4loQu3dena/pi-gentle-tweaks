# one-command-install

Tab-strip polish in `/qs:settings`, a one-command installer for the whole environment (pi-gentle-tweaks + pi-customize-shell) on any machine, README instructions an agent can follow, and the full merge to `main`.
Branch: `feat/customize-shell` (base c050499).

## Specs

- **S1** "visualmente solo +" + "Y centrar la linea con el titulo, por ejemplo ahi esta [Shortcuts] muy a la derecha pasandose su linea inferior." Required: the tab strip shows only `+` for the new-tab hint (no `n` next to it; `n` stays the key and stays in the hint row); the active tab's underline spans exactly the active tab's title (same start column and width, including the brackets if shown), for every tab position.
- **S2** "merge completo al main, validando la instalación de este entorno en cualquier máquina con un solo comando o que el readme literalmente lo diga en caso de enviárselo a un agente a que me lo instale." Required: (a) one command installs the whole environment on a machine that has Pi (and Node) — the root pi-gentle-tweaks package AND pi-customize-shell as the Pi package in use, with its dependencies, the gentle-ai binary, the Quedena theme/settings defaults, replacing npm:gentle-pi without deleting user data, with backups and an uninstall/rollback path; idempotent on re-run; (b) the root README states literally, in a copy-pasteable "Install" section and an "Instructions for an AI agent" section, the prerequisites, the single command, how to verify, and how to roll back; (c) the install is validated in a clean temporary HOME; (d) then `feat/customize-shell` is merged completely into `main` and pushed, with CI green.

## Tasks

- T1 · S1 · worker · tab strip `+` only, underline aligned to active title · commit: see git log (done)
- T2 · S2a, S2b · worker · one-command installer + README install/agent sections + tests · commit: cccef18 + uninstall fix (done)
- T3 · S2c · verify (Risk item 5) · clean-HOME install validation · commit: —
- T4 · S2d · parent · full suite, ff merge main, push, CI · commit: main 7fc98db (done)

## Log

- L1 (user, verbatim): "visualmente solo +: '…Screenshot 2026-12-05 at 5.15.32 PM.png' Y centrar la linea con el titulo, por ejemplo ahi esta [Shortcuts] muy a la derecha pasandose su linea inferior. merge completo al main, validando la instalación de este entorno en cualquier máquina con un solo comando o que el readme literalmente lo diga en caso de enviárselo a un agente a que me lo instale."
- L2 context (parent, from memory): owner machine runs the local copy via settings.json packages[0] = absolute path of pi-customize-shell, theme Quedena-Dark; .gentle-ai binary copied as real files; node_modules = symlink farm into ~/.pi/agent/npm/node_modules (npm gentle-pi kept installed); ~/.pi/agent/quedena-banner moved to .disabled; backups settings.json/gentle-tweaks.json.pre-customize-shell-*. Root package installs via `pi install git:github.com/G0nz4loQu3dena/pi-gentle-tweaks` and `./setup.sh doctor|apply|verify|uninstall`. pi-customize-shell's npm postinstall downloads the gentle-ai binary.
- L3 evidence T1: '+' only; underline spans the active label for first/middle/last tabs and when clipped; RED 6 fails → GREEN 20/20; qs-settings* 107/107.
- L4 evidence T2: install.sh (prereqs, managed checkout, real npm installs incl. postinstall binary, npm:gentle-pi → local path, setup.sh --shell-source reuse, Quedena-Dark only when unset/default, timestamped backups, printed rollback, idempotent, --dry-run, uninstall byte-identical); README Install + "Instructions for an AI agent"; tests 8/8; root npm test 110/110; shellcheck unavailable locally (CI runs it). Real network/npm/binary/Pi loading only shimmed → T3.
- L5 evidence T3 (independent verify, real clean HOME, cccef18): S2a met (dry-run writes nothing; real install 28s with npm ci/npm install and gentle-ai 5.1.0 download; settings swap npm:gentle-pi → local shell, unrelated keys kept, Quedena-Dark; setup verify 10 PASS; second run "No changes"; pi list / rpc get_commands load qs:* from the checkout and usage-footer; uninstall byte-identical; missing npm/git → exit 1, nothing written). S2b partial until main has install.sh (raw URL 404). S2c met. CI on cccef18 green ubuntu+macos incl. shellcheck. Advisory fixed: uninstall without installation → clear error, nothing written (RED → GREEN, root 111/111). Other advisories (no source override flag, leftover *.pre-rollback files, codemode notice) noted, not blocking.
- L6 evidence T4: full suite main 130d1f6 vs 7fc98db: 39 vs 39 fails, 0 new, +108 tests; ff main 130d1f6..7fc98db pushed; CI main green ubuntu+macos; GitHub raw one-liner --dry-run from main: HTTP 200, PLAN printed, exit 0, sandbox unchanged.

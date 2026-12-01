# pi-gentle-tweaks — public Pi package

Turn the local `gentle-tweaks` and `usage-footer` Pi extensions into a public, generic, installable Pi package with a safe setup flow (agent-driven or manual).
Repo: `/Volumes/Workspace/40.- workshop/github/g0nz4loqu3dena/repositories/pi-gentle-tweaks`, branch `feat/generic-package`. Baseline import: commit `1732c80` on `main`.

## Specs

S1. Scope — user: "repo publico, si, incluimos tambien usage-footer". The repo is public and ships both extensions (`extensions/gentle-tweaks`, `extensions/usage-footer`).

S2. Generic — user: "la idea es volver lo más generico posible, en el sentido de que cualquier persona lo pueda instalar". No personal paths, usernames, secrets or machine-specific values in code, tests or docs. Nothing personal (e.g. `~/.agents/skills/_shared/provider-defect-report.md`) in defaults.

S3. Preflight — user: "si lo ejecuta un agente verifique primero el repo de gentle-ai si es que de algo depende cambiar la configuracion o que si debe validar la configuracion pi del sistema". A read-only `doctor` step validates the system before any change and prints a plan; it changes nothing.

S4. Manual path — user: "o igual si no ejecuta un agente, pues el paso a paso de este mismo". The docs give the same steps for a human, using the same commands as the agent path.

S5. Default preset and prerequisites — user: "Si, mi configuracion sería, la documentación en inglés total y se entiende o se supone o dar a suponer que esta configuracion ya se entiende que el usuario quiera instalar pi y gentle-pi instalados, sino, pues guiarlo o de igual forma indicar en la documentacion que se instalará." Defaults reproduce the owner's configuration (see Contract C2). The package targets users of Pi + gentle-pi; setup guides the user to install Pi if missing and installs gentle-pi if missing, and the docs say so up front.

S6. Shell variable — user: "directo off". `apply` writes `export GENTLE_PI_SHELL=off` to the user's shell rc directly (no prompt), inside a marked, idempotent block that `uninstall` removes.

S7. Language — user: "Inglés". All docs, messages, comments and identifiers in English.

S8. Gap coverage (owner-approved design constraints from the gap analysis):
 a. The extension never adds or installs packages; it only filters an existing gentle-pi entry.
 b. Personal values live in a user config file, not in code.
 c. setup detects and migrates (with backup) local copies in `<agentDir>/extensions/{gentle-tweaks,usage-footer}` to avoid double loading.
 d. Backup of `settings.json` before the first modification; `uninstall` documents and offers restore.
 e. Declared tested versions; doctor warns on mismatch, does not block.
 f. Host packages (`@earendil-works/*`) only as `peerDependencies: "*"`; runtime deps (`@narumitw/pi-usage`) in `dependencies` (Pi docs/packages.md:100-114).
 g. Shell rc: detect zsh/bash; others get printed manual instructions.
 h. `settings.json` writes are atomic (tmp + rename).
 i. macOS and Linux supported; Windows documented as unsupported.
 j. Untrusted-project behavior and project-override warnings preserved (Pi resolver based, never reimplemented rules).

## Contract (shared by all units)

C1. Layout:
```
package.json                      # T1 (parent)
extensions/gentle-tweaks/         # T2
extensions/usage-footer/          # T3
setup.sh                          # T4  (bash, macOS/Linux)
test/setup/                       # T4
README.md, LICENSE, .github/      # T5
```
Root `package.json`: `name: "pi-gentle-tweaks"`, `type: module`, `license: MIT`, `pi.extensions: ["./extensions/gentle-tweaks/index.ts", "./extensions/usage-footer/index.ts"]`, `peerDependencies` `@earendil-works/pi-coding-agent` and `@earendil-works/pi-tui` = `"*"`, `dependencies` `@narumitw/pi-usage` (version from usage-footer), script `test` running all `node --experimental-strip-types --test` suites. Sub-folder `package.json` files are removed.

C2. User config file: `<agentDir>/gentle-tweaks.json` where `agentDir = $PI_CODING_AGENT_DIR || ~/.pi/agent`. Absent file = defaults. Unknown keys ignored; invalid JSON = defaults + one warning. Schema and defaults:
```json
{
  "gentleShell": "off",
  "statusLine": true,
  "projectWarnings": true,
  "settings": {
    "values": { "tuiMode": "regular", "quietStartup": "header" },
    "lists": { "extensions": ["-builtin:codemode"] },
    "packageFilters": { "npm:gentle-pi": { "extensions": ["-extensions/startup-banner.ts"] } }
  }
}
```
`settings` replaces defaults per sub-key when present (`values`, `lists`, `packageFilters` each replace their default object). `packageFilters` only applies to entries already present in `settings.json` (matched by package name ignoring `@version`); never adds packages. `gentleShell: "off"` sets `process.env.GENTLE_PI_SHELL="off"` only if unset; `"keep"` does nothing.

C3. Settings backup: before the first write ever, copy `settings.json` to `settings.json.pi-gentle-tweaks.bak` if that file does not exist. Writes are atomic.

C4. setup.sh commands: `./setup.sh doctor|apply|verify|uninstall [--source <pi-source>] [--yes]`. Default source `git:github.com/G0nz4loQu3dena/pi-gentle-tweaks`; `--source <local path>` for development. Exit 0 ok, 1 problem found/failed, 2 usage. Shell block markers: `# >>> pi-gentle-tweaks >>>` / `# <<< pi-gentle-tweaks <<<`. Migration backup dir: `<agentDir>/pi-gentle-tweaks-migrated-<timestamp>/`.

C5. Tested versions: Pi `1.7.0`, gentle-pi `5.1.0`.

## Tasks

T1. S1, C1 — Bootstrap repo, baseline import, root package.json, spec. Route: parent inline. Commit: 1732c80, c8f43ab. Done.
T2. S2, S5, S7, S8a/b/d/h/j, C2, C3 — Generic gentle-tweaks (config file, filter-only packages, backup, atomic write, English) + tests. Route: worker. Commit: 37ec4d9. Done (37 tests).
T3. S1, S2, S7, S8f — Generic usage-footer (English, no personal paths, package integration) + tests. Route: worker. Commit: 00268f2. Done (19 tests).
T4. S3, S4, S5, S6, S8c/d/e/g/i, C4 — setup.sh doctor/apply/verify/uninstall + sandbox-HOME tests. Route: worker. Commit: 9039e0f. Done (20 tests).
T5. S4, S5, S7, S8e/i — README (agent block + manual steps + uninstall + versions), LICENSE (MIT), CI workflow. Route: worker. Commit: b9c740c. Done.
T6. S8 all — Independent verification of the whole package. Route: gentle-ai-verify. Commit: n/a.
T7. Migrate owner's machine (doctor → apply with local source → verify; owner config file keeps skills exclusion). Route: parent, needs owner confirmation (live environment). Commit: n/a.
T8. Publish public GitHub repo / push. Route: owner decision. Commit: n/a.

## Log

L1. User request (verbatim): "ok, realiza las pruebas y luego ve la viabilidad de crear un fork y si es posible ahi subir el script este que hacer que las configuraciones que hacemos puedan persistir, donde en la doc de ese fork, pues esten adicionalmente en el setup los pasos para que mediante en ese proceso por ejemplo a un agente decirle que lo ejecute y la configuracion sea automatica, pero eso mismo supongo que sería unicamente para pi, correcto? bueno... OBJETIVO - ejecuta primero las pruebas, luego brindame sobre la propuesta"
L2. Decision: separate Pi package instead of a gentle-pi fork (gentle-pi is MIT; a fork would require merging every upstream release).
L3. User (verbatim): "repo publico, si, incluimos tambien usage-footer, lo que sí es que antes, quiero verificar si hay alguna forma de validar que esto que se hará cubra cualquier brecha la cuál pueda traer error o inconsistencia, por ejemplo, en la instalación, si lo ejecuta un agente verifique primero el repo de gentle-ai si es que de algo depende cambiar la configuracion o que si debe validar la configuracion pi del sistema, o igual si no ejecuta un agente, pues el paso a paso de este mismo. creo que el repositorio se crearía en esta ruta: '/Volumes/Workspace/40.- workshop/github/g0nz4loqu3dena/repositories' de ser así. la idea es volver lo más generico posible, en el sentido de que cualquier persona lo pueda instalar"
L4. User answers: path confirmed as `pi-gentle-tweaks`; defaults = owner config, docs English, assume Pi + gentle-pi wanted, guide or state they will be installed; shell "directo off"; docs "Inglés".
L5. Evidence: GitHub account from existing repo remote = `G0nz4loQu3dena`. `gentle-ai` CLI not on PATH on the owner machine; Pi 1.7.0, gentle-pi 5.1.0 installed.
L6. Evidence: root `npm install` + `npm test` → 76/76 pass, exit 0. Slice note: branch totals ~2.7k authored lines in 5 commits (setup.sh + its tests alone 1151); exceeds the ~400-line slice — delivery shape (single PR vs chained) is decided at publish time (T8).
L7. T6 independent verify (gentle-ai-verify): 76/76 tests, doctor read-only, both extensions load once via real Pi 1.7.0 loader. Defects: B1 (high, S8c/C4) setup.sh:205-217 local `--source` not recognized after install because Pi stores local sources relative to agentDir → verify FAIL, doctor re-plans, uninstall skips `pi remove` and exits 0; B2 (high, S6 data loss) setup.sh:612-623 uninstall drops every rc line after a begin marker with no end marker; B3 (medium, S8h/C3) settings.ts:103 renameSync replaces a symlinked settings.json with a regular file. README contradictions: Pi-missing doctor behavior wording, "running again does nothing"/uninstall for local checkouts, no note on macOS bash login shells (~/.bash_profile) and ZDOTDIR. shellcheck v0.11.0 on setup.sh: exit 0, no findings.
T6a. B1, B2, B3 + README fixes with regression tests. Route: worker. Commit: d3b3ae4. Done (85/85 tests, shellcheck clean).
L8. T6a re-verify with the real Pi CLI (sandbox, PI_OFFLINE=1): B1/B2/B3 fixed, 85/85 tests, real machine hashes unchanged. Advisory fixed in 692e4b4: `uninstall --restore-settings` now writes through a symlinked settings.json (RED observed: "settings.json is still a symlink"; GREEN 86/86; shellcheck exit 0). Open low advisory: block removal adds a trailing newline to an rc whose last line had none (pre-existing, outside the block). T6 done.
L9. Native review (setup.sh + tests only, branch review/setup 7b4927c, base 00268f2) APPROVED and acknowledged; lineage review-06d960a089d4d544 burned. Reviewers: review-risk anthropic/claude-opus-5-5, review-resilience anthropic/claude-sonnet-5-5, review-reliability openai-codex/gpt-6.1-terra. Non-blocking advisory findings (verbatim claims kept in the review output):
 R1-001 setup.sh:777-790 restore uses a possibly old backup with no hint of age/loss.
 R1-002 setup.sh:781-787 symlink loop in restore has no hop limit (cyclic symlink hangs).
 R3-001 setup.sh:397-399 fresh install (no settings.json) creates no backup but verify requires one → apply OK then verify FAIL.
 R3-002 setup.sh:284-288 uninstall passes the requested source to `pi remove` instead of the configured entry (equivalent git URL/ref forms may not be removed).
 R3-003 setup.sh:651-658 apply moves local copies before installing; if the package install fails the user is left without them.
 R3-004 setup.sh:334 rc block considered present from its begin marker only; a balanced block without the export passes.
T6b. Fix R1-001..R3-004 with regression tests. Route: worker. Commit: f98712d. Done (93/93, shellcheck clean).
L10. Native review of T6b fixes (base 0d74698, lineage review-27a86dc226d8747f) APPROVED and acknowledged. Non-blocking advisories:
 R1-001 setup.sh:856-860 restore target resolved before `pi remove`; if pi replaces a symlinked settings.json, backup goes to the stale target while reporting success.
 R1-002/R4-001 setup.sh:632-640 repair_rc_block does not check mktemp/awk results before `cat "$tmp" > "$RC_FILE"`; an environmental failure can truncate the user's rc.
 R3-001 setup.sh:632-635 repairing one invalid block rewrites every balanced block, dropping user commands inside valid blocks.
 R3-002 setup.sh:813-816 reported backup time is the source mtime because apply uses `cp -p`.
T6c. Fix L10 advisories with regression tests; no further native review round (advisories are informational; owner chose review of setup.sh and its fixes). Route: worker. Commit: 39f0e66. Done (102/102, shellcheck clean).
L11. T8 published: public repo https://github.com/G0nz4loQu3dena/pi-gentle-tweaks, `main` pushed (baseline), PR #1 from feat/generic-package (https://github.com/G0nz4loQu3dena/pi-gentle-tweaks/pull/1). CI green on ubuntu-latest and macos-latest (push and PR runs). Local helper branch `review/setup` (native review candidate) is not pushed. T7 waits for the owner to merge PR #1: the default install source tracks `main`.

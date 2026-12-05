# pi-customize-shell

Personal, unofficial copy of [gentle-shell](https://github.com/Gentleman-Programming/gentle-shell) (the `gentle-pi` Pi package), maintained by G0nz4loQu3dena. It is based on gentle-shell and is not official, sponsored, or endorsed by its maintainers. See [TRADEMARKS.md](TRADEMARKS.md) and [LICENSE](LICENSE) (MIT).

## Upstream base

Imported with `git subtree --squash` from upstream `main` at `a71b949` (gentle-pi 5.1.0). To pull newer upstream changes from the repository root:

```bash
git fetch upstream-gentle-shell main
git subtree pull --prefix=pi-customize-shell upstream-gentle-shell main --squash
```

(`git remote add upstream-gentle-shell https://github.com/Gentleman-Programming/gentle-shell.git` if the remote is missing.)

## Changes from upstream

| Area | Change | Files |
| --- | --- | --- |
| Startup banner | The rose and GENTLE text logo are replaced by the Quedena Studio lockup (Figma Brand-Identity node 4:9): the Q mark sweeps in left to right, then "Quedena Studio" appears letter by letter. Wall-clock animation with a short settle delay, quantized fades and minimal color escapes for smooth rendering. The stats table and the `/qs:guide` reminder are unchanged. | `extensions/startup-banner.ts`, `lib/quedena-lockup.ts`, `scripts/quedena-banner/gen.py`, `tests/startup-banner.test.ts` |
| Model fallback approval | Every automatic fallback to a secondary model (configured per agent in `/qs:profiles` → `f`) now asks first: "Approve model fallback — {agent}: {from} failed ({category}). Continue the same task on {to} (thinking: …)? Approve to continue; reject to stop with the original error." Applies to subagents (launch-time swap and mid-run switch) and the main session. Reject, dismiss or no interactive UI → no switch, the agent stops with its original error. | `lib/agents-runner.ts`, `lib/orchestrator-fallback.ts`, `lib/model-fallback-policy.ts`, `extensions/gentle-agents.ts`, tests |
| Theme | `Quedena-Dark` theme from the Figma Brand-Identity dark-mode tokens (navy surface, slate text, blue accents; success/warning/error use Tailwind 400 green/amber/red, which the brand does not define). Select with `"theme": "Quedena-Dark"` in Pi settings. | `themes/Quedena-Dark.json`, `tests/quedena-theme.test.ts` |
| Startup | Stats table under the banner uses the new default `quedena` banner palette (slate labels, light values) instead of pink; intro is ~1 s with no settle wait; the startup asset refresh keeps saved agent routing and writes only changed files, so an unchanged start writes nothing and shows no "assets ready" notice. | `lib/banner-config.ts`, `extensions/startup-banner.ts`, `lib/agent-assets.ts`, `extensions/gentle-ai.ts` |
| /qs:profiles | Visible `Fallback` column (first fallback +N, or "— f to add"); hint "f fallback model"; adding a fallback saves the profile automatically instead of failing with "Save the profile first"; the row's own model is not offered as its fallback. | `extensions/gentle-ai.ts`, `tests/routing-table-fallbacks.test.ts` |
| Persona | The `gentleman` persona answers Spanish in Peruvian Spanish with tú, never voseo or Argentine slang (same prompt size as upstream). `neutral` is unchanged. | `extensions/gentle-ai.ts`, persona tests, golden fixture, `docs/readme-reference.md` |

### Banner settings

- `showTextLogo` toggles the Quedena lockup; `showRose` is kept for compatibility and has no effect; `color` still tints the stats table.
- Palette: dark terminals by default; light when `COLORFGBG` reports a light background. Force it with `QS_BANNER_THEME=light|dark`.
- Regenerate the lockup grid after a logo change: `python3 scripts/quedena-banner/gen.py lib/quedena-lockup.ts /path/to/Inter[opsz,wght].ttf` (Inter variable font from Google Fonts), then fix the generated header if needed.

## Pending

- Internal package id is still `gentle-pi` (the launcher, update and review code identify the package by that name). Renaming it and the remaining "Gentle Shell" UI strings to a distinct name is a follow-up.
- Fallback approval advisories from native review (non-blocking): a rejected fallback stays in the episode's tried set, so the same fallback is not offered again after a retry; launch-time rejection reports the cooldown category instead of the original provider text; a pending dialog is not closed when its task is cancelled (the answer has no effect).

## Using this copy as your Pi package

In `~/.pi/agent/settings.json`, replace the `npm:gentle-pi` entry in `packages` with the absolute path of this folder and keep the npm package installed (Pi never deletes it on a settings edit). Pi does not install dependencies for local packages: provide `node_modules` (a symlink farm to an existing Pi + gentle-pi install works) and copy, not symlink, the package-local Gentle AI binary: `cp -Rp ~/.pi/agent/npm/node_modules/gentle-pi/.gentle-ai ./`. If the folder is missing (for example an unmounted volume), Pi silently loads no gentle-pi. Rollback: restore the settings backup and restart Pi. Do not use `pi remove npm:gentle-pi` (it uninstalls the npm package).

## Development

Tests need the package dependencies. Without installing (the `postinstall` downloads the gentle-ai binary), a local `node_modules` of symlinks to an existing Pi + gentle-pi install works for focused runs:

```bash
node --experimental-strip-types --test tests/startup-banner.test.ts tests/persona-*.test.ts
node --experimental-strip-types tests/runtime-harness.mjs
```

Known upstream failure at import time: `tests/gentle-shell.test.ts` › "customize previews installed source palette without selecting until Enter" also fails on the unmodified import.

## Gentle Tower (`/qs:tower`)

`web/tower/dist` is a build artifact and is not versioned. After cloning (or after changing `web/tower/src`), build it once:

```bash
cd pi-customize-shell/web/tower
npx -y pnpm@11.1.1 install --frozen-lockfile
npx -y pnpm@11.1.1 build
```

Without it, startup warns "Gentle Tower: the web app is not built" and `/qs:tower` does nothing.

## `/qs:panel` with Gentle Shell off

`/qs:panel` is available even with `GENTLE_PI_SHELL=off`: it opens the panel overlay (Todos, Jobs, Agents, Review) without turning on the rest of the Gentle Shell UI. Changes and Integrations show as unavailable while Shell is off.

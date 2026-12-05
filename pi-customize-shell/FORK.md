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
| Startup banner | The rose and GENTLE text logo are replaced by the Quedena Studio lockup (Figma Brand-Identity node 4:9): the Q mark sweeps in left to right, then "Quedena Studio" appears letter by letter. Wall-clock animation with a short settle delay, quantized fades and minimal color escapes for smooth rendering. The stats table and the `/gentle:guide` reminder are unchanged. | `extensions/startup-banner.ts`, `lib/quedena-lockup.ts`, `scripts/quedena-banner/gen.py`, `tests/startup-banner.test.ts` |
| Persona | The `gentleman` persona answers Spanish in Peruvian Spanish with tú, never voseo or Argentine slang (same prompt size as upstream). `neutral` is unchanged. | `extensions/gentle-ai.ts`, persona tests, golden fixture, `docs/readme-reference.md` |

### Banner settings

- `showTextLogo` toggles the Quedena lockup; `showRose` is kept for compatibility and has no effect; `color` still tints the stats table.
- Palette: dark terminals by default; light when `COLORFGBG` reports a light background. Force it with `QS_BANNER_THEME=light|dark`.
- Regenerate the lockup grid after a logo change: `python3 scripts/quedena-banner/gen.py lib/quedena-lockup.ts /path/to/Inter[opsz,wght].ttf` (Inter variable font from Google Fonts), then fix the generated header if needed.

## Pending

- Internal package id is still `gentle-pi` (the launcher, update and review code identify the package by that name). Renaming it and the remaining "Gentle Shell" UI strings to a distinct name is a follow-up.
- Pi still runs `npm:gentle-pi`; switching the live install to this copy is a separate step.

## Development

Tests need the package dependencies. Without installing (the `postinstall` downloads the gentle-ai binary), a local `node_modules` of symlinks to an existing Pi + gentle-pi install works for focused runs:

```bash
node --experimental-strip-types --test tests/startup-banner.test.ts tests/persona-*.test.ts
node --experimental-strip-types tests/runtime-harness.mjs
```

Known upstream failure at import time: `tests/gentle-shell.test.ts` › "customize previews installed source palette without selecting until Enter" also fails on the unmodified import.

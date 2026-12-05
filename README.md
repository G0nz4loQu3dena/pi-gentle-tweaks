# pi-gentle-tweaks

Persistent tweaks for [Pi](https://pi.dev) + [gentle-pi](https://www.npmjs.com/package/gentle-pi) that survive gentle-pi updates. It is a Pi package with two extensions:

- **gentle-tweaks** (`extensions/gentle-tweaks/`)
  - Moves every extension status (permissions, Engram, YOLO, …) to a single **status line below the editor**, above the footer.
  - Keeps your `settings.json` preferences in place: **quiet startup** (`quietStartup: "header"`), **regular TUI** (`tuiMode: "regular"`, which gentle-pi's postinstall resets to `fullscreen`), the built-in `codemode` extension disabled, and the **gentle-pi startup banner hidden** (a package filter on the existing gentle-pi entry).
  - Sets **`GENTLE_PI_SHELL=off`** for the Pi process when it is not already set (setup also exports it from your shell rc).
  - Shows **project-override warnings** when a trusted project's `.pi/settings.json` overrides those preferences. It only warns; project files are never edited.
- **usage-footer** (`extensions/usage-footer/`): a **compact usage footer** with session tokens, the selected provider's account quotas and context usage. See [extensions/usage-footer/README.md](extensions/usage-footer/README.md).

The extensions never install or add packages. They only adjust settings you already have, and every value can be changed in a [config file](#configuration).

## Who it is for and prerequisites

This package is for people who use **Pi together with gentle-pi**. Before you start:

- **Pi**. If Pi is missing, `./setup.sh doctor` reports `[fail] Pi: not found` with install instructions, finishes its other checks and exits `1`. `./setup.sh apply` prints the install instructions and stops without changing anything. Setup never installs Pi itself. Install it with:
  ```sh
  curl -fsSL https://pi.dev/install.sh | sh
  # or: npm install -g --ignore-scripts @earendil-works/pi-coding-agent
  ```
- **gentle-pi**. If gentle-pi is missing, `./setup.sh apply` installs it for you (`pi install npm:gentle-pi`).
- **node or python3**. Setup needs one of them to read JSON files.
- **bash**, **git**, and **macOS or Linux**. **Windows is not supported.**

### Tested versions

| Component | Tested version |
| --- | --- |
| Pi | `1.7.0` |
| gentle-pi | `5.1.0` |

Other versions are not blocked. `./setup.sh doctor` prints a `[warn]` line that names the tested version and carries on. If Pi's internal API changes, the status-line patch is skipped (you get a warning and gentle-pi's layout stays as it is). The rest of the package keeps working.

## Install with an AI agent

Clone the repository, open your coding agent in it, and paste this prompt:

```text
Install pi-gentle-tweaks from this repository. Follow these steps exactly:

1. Run `./setup.sh doctor`. It is read-only. Show me its full output, including the PLAN section.
2. If doctor exits with an error, explain the [fail] lines and stop. Do not try to fix my system yourself.
3. Explain the plan in plain words and ask me to confirm. Do not change anything before I say yes.
4. Only after I confirm, run `./setup.sh apply --yes`.
5. Then run `./setup.sh verify` and show me every PASS/FAIL line.
6. Remind me to restart pi and open a new shell.

Do not edit settings.json, my shell rc files or any other file by hand. Use only these commands.
```

## Manual install

The manual path uses the same commands as the agent path.

1. Clone the repository:
   ```sh
   git clone https://github.com/G0nz4loQu3dena/pi-gentle-tweaks.git
   cd pi-gentle-tweaks
   ```
2. Run the read-only preflight. It checks your OS, the JSON reader, Pi, `settings.json`, gentle-pi, local duplicate copies, your shell and the user config, and prints a plan. It changes nothing.
   ```sh
   ./setup.sh doctor
   ```
3. Review the plan, then apply it. Without `--yes`, it asks for confirmation (and refuses when stdin is not a terminal).
   ```sh
   ./setup.sh apply          # asks [y/N]
   # or: ./setup.sh apply --yes
   ```
4. Check the result:
   ```sh
   ./setup.sh verify
   ```
5. Restart pi and open a new shell.

`apply` runs only the steps the plan lists, and running it again does nothing:

1. Backs up `settings.json` to `settings.json.pi-gentle-tweaks.bak` (only when it will install something and no backup exists yet). On a fresh install with no `settings.json`, there is nothing to back up: it creates the empty marker file `settings.json.pi-gentle-tweaks.bak.none` instead, so `verify` passes and `uninstall --restore-settings` knows there is nothing to restore.
2. Installs gentle-pi with `pi install npm:gentle-pi` if it is missing.
3. Installs this package with `pi install git:github.com/G0nz4loQu3dena/pi-gentle-tweaks`.
4. Moves local duplicate copies (`<agentDir>/extensions/gentle-tweaks` and `<agentDir>/extensions/usage-footer`) to `<agentDir>/pi-gentle-tweaks-migrated-<timestamp>/`, so the extensions are not loaded twice. This runs only after both installs succeed: if a `pi install` fails, `apply` exits `1`, prints `[fail] pi install <source> failed. Local copies in <agentDir>/extensions were not moved.`, and your local copies stay where they were.
5. Adds `export GENTLE_PI_SHELL=off` to `~/.zshrc` (zsh) or `~/.bashrc` (bash), inside a marked block. If a marked block exists but does not contain the exact line `export GENTLE_PI_SHELL=off`, it replaces that block's content with that line (blocks that already contain it are left as they are). For other shells, it prints the lines to add by hand. See [Shell rc file](#shell-rc-file) for login shells and `ZDOTDIR`.

### Shell rc file

Setup picks the file from `$SHELL` and always writes to `~/.zshrc` (zsh) or `~/.bashrc` (bash):

- **bash login shells on macOS** (the default in Terminal.app) read `~/.bash_profile`, not `~/.bashrc`. If your `~/.bash_profile` does not source `~/.bashrc`, the block has no effect in those shells.
- **zsh with `ZDOTDIR` set** reads `$ZDOTDIR/.zshrc`, not `~/.zshrc`. Copy the block there yourself.

In both cases the extension still sets `GENTLE_PI_SHELL=off` for the Pi process, so Pi behaves the same. Only your terminal sessions miss the variable.

If the rc file has a `# >>> pi-gentle-tweaks >>>` line without a matching `# <<< pi-gentle-tweaks <<<` line after it, setup never edits the file: `doctor`, `apply` and `uninstall` print `[fail] <rc file>: '# >>> pi-gentle-tweaks >>>' at line <n> has no matching '# <<< pi-gentle-tweaks <<<'; fix the file by hand.` and exit `1` (`apply` and `uninstall` change nothing), and `verify` reports `FAIL GENTLE_PI_SHELL block well-formed`. Fix or remove the marker line by hand, then run the command again.

The block counts as present only when every marked block contains the exact line `export GENTLE_PI_SHELL=off`. A complete block without that line (empty, or with another value) is reported by `doctor` as `[warn] shell: <shell>, block in <rc file> does not contain 'export GENTLE_PI_SHELL=off' (apply repairs it)`, fails `verify` with `FAIL GENTLE_PI_SHELL block contains 'export GENTLE_PI_SHELL=off'`, and `apply` replaces the content of each such block with that single line (running `apply` again changes nothing). Blocks that already contain the line, including any extra lines you added inside them, are left byte-identical.

Setup rewrites the rc file in place (a symlinked rc stays a symlink). If the rewrite cannot be prepared (for example the temporary file cannot be created or `awk` fails), `apply` and `uninstall` leave the rc file unchanged, print `[fail] <rc file>: could not rewrite the pi-gentle-tweaks block (<reason>); the file was left unchanged.` and exit `1`.

### Other ways to install

- **Package only, no setup**: `pi install git:github.com/G0nz4loQu3dena/pi-gentle-tweaks`. You skip the preflight, the gentle-pi install, the duplicate migration and the shell rc block. The extension still sets `GENTLE_PI_SHELL=off` for the Pi process.
- **Development, from a local checkout**: pass `--source <local path>` and setup installs that directory (as an absolute path) instead of the GitHub source:
  ```sh
  ./setup.sh doctor --source .
  ./setup.sh apply --source . --yes
  ./setup.sh verify --source .
  ./setup.sh uninstall --source . --yes
  ```
  Pi stores a local source in `settings.json` as a path relative to `<agentDir>`. Setup resolves each local entry from `<agentDir>` to its real path (symlinks resolved) and compares it with the real path of `--source`, so `verify` passes, running `apply` again does nothing, and `uninstall` runs `pi remove <absolute path>`. Pass the same `--source` to every command: without it, setup looks for the GitHub source, and a different checkout (even one named `pi-gentle-tweaks`) is a different package.

### setup.sh reference

```text
./setup.sh doctor|apply|verify|uninstall [--source <pi-source>] [--yes] [--restore-settings]
```

| Command / option | Meaning |
| --- | --- |
| `doctor` | Read-only preflight: checks the system and prints the apply plan. |
| `apply` | Installs gentle-pi (if missing) and this package, migrates local duplicate copies, and adds `GENTLE_PI_SHELL=off` to your shell rc. |
| `verify` | Static post-install checks (PASS/FAIL for each check). |
| `uninstall` | Removes this package and the shell rc block. Exits `1` when the source is not configured in `settings.json`. |
| `--source <pi-source>` | Package source. Default: `git:github.com/G0nz4loQu3dena/pi-gentle-tweaks`. Use a local directory path for development. |
| `--yes`, `-y` | Skips the confirmation prompt. Required when stdin is not a terminal. |
| `--restore-settings` | `uninstall` only: restores `settings.json` from `settings.json.pi-gentle-tweaks.bak`, after printing when the backup was taken and a warning that every later change is discarded. |
| `--help`, `-h` | Shows the help. |

Exit codes: `0` ok, `1` a problem was found or the command failed, `2` usage error.
Environment variables: `PI_BIN` (Pi executable), `PI_CODING_AGENT_DIR` (Pi agent directory), `HOME`, `SHELL`.

## Configuration

`<agentDir>` is `$PI_CODING_AGENT_DIR` when it is set, and `~/.pi/agent` otherwise.

The extension reads `<agentDir>/gentle-tweaks.json` when Pi loads it. Restart pi (or run `/reload`) after you edit the file. Behavior:

- **The file is missing**: the defaults apply.
- **Invalid JSON, or not a JSON object**: the defaults apply and a single warning is shown.
- **Unknown keys**: ignored.
- **Wrongly typed values**: that value falls back to its default.

Defaults (what you get without the file):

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

| Key | Type | Meaning |
| --- | --- | --- |
| `gentleShell` | `"off"` \| `"keep"` | `"off"` sets `GENTLE_PI_SHELL=off` for the Pi process when it is unset. A value you set yourself always wins. `"keep"` does nothing. |
| `statusLine` | boolean | `true` moves extension statuses to one line below the editor. |
| `projectWarnings` | boolean | `true` warns when a trusted project's `.pi/settings.json` overrides your configuration. |
| `settings.values` | object | Scalar `settings.json` keys. They are restored when they are changed or removed. |
| `settings.lists` | object of string arrays | List `settings.json` keys. Missing entries are appended. Nothing is removed. |
| `settings.packageFilters` | object | Per-package resource filters, for example `{ "extensions": [...] }`. They apply only to package entries that already exist in `settings.json`, matched by package name with any `@version` ignored. Packages are never added. A pinned version in the entry is kept. |

**Merge rules.** Top-level keys (`gentleShell`, `statusLine`, `projectWarnings`) override their default one by one. Inside `settings`, each of `values`, `lists` and `packageFilters` **replaces its default object as a whole** when present. If you set `settings.lists`, include the default `"-builtin:codemode"` entry yourself if you want to keep it.

Example: keep every default and also exclude one personal skill:

```json
{
  "settings": {
    "lists": {
      "extensions": ["-builtin:codemode"],
      "skills": ["-~/.agents/skills/my-private-skill"]
    }
  }
}
```

### Files it touches

| File | Who changes it | What changes |
| --- | --- | --- |
| `<agentDir>/settings.json` | `pi install` (run by `apply`) and the extension at load time | Package entries. The configured values, lists and package filters. The extension writes only when something changed, and writes atomically (temp file + rename). |
| `<agentDir>/settings.json.pi-gentle-tweaks.bak` | `apply` and the extension | A copy of `settings.json`, taken before the first modification. An existing backup is never overwritten. |
| `<agentDir>/settings.json.pi-gentle-tweaks.bak.none` | `apply` | Empty marker: no `settings.json` existed when `apply` first ran, so there was nothing to back up. While it exists, `--restore-settings` restores nothing (it ignores any `.bak` taken later). |
| `~/.zshrc` or `~/.bashrc` | `apply` / `uninstall` | A block between `# >>> pi-gentle-tweaks >>>` and `# <<< pi-gentle-tweaks <<<` that holds `export GENTLE_PI_SHELL=off`. `apply` adds it once and `uninstall` removes only that block. A begin marker without its end marker is never edited (see [Shell rc file](#shell-rc-file)). |
| `<agentDir>/pi-gentle-tweaks-migrated-<timestamp>/` | `apply` | Local duplicate copies that were moved out of `<agentDir>/extensions`. Never deleted. |
| `<agentDir>/gentle-tweaks.json` | You | Optional user config. Setup only reads it. |

## Uninstall and rollback

```sh
./setup.sh uninstall                       # asks [y/N]
./setup.sh uninstall --yes --restore-settings
```

`uninstall` prints its plan and asks for confirmation. Then it:

- runs `pi remove` with the matching entry exactly as it is configured in `settings.json` (for example `git:github.com/G0nz4loQu3dena/pi-gentle-tweaks@v1`, even if you pass the `https://` form to `--source`). If you installed with `--source <local path>`, pass the same `--source` to `uninstall`; the configured entry is resolved from `<agentDir>` and `pi remove` gets that directory's absolute path. If the source is not configured in `settings.json`, it prints `[fail] <source> is not configured in settings.json; nothing to remove with pi remove.`, skips `pi remove`, still does the steps below, and exits `1`.
- removes the marked block from your shell rc. If a begin marker has no end marker, it stops before changing anything and exits `1` (see [Shell rc file](#shell-rc-file)).
- with `--restore-settings`, restores `settings.json` from `settings.json.pi-gentle-tweaks.bak`. Before you confirm, the plan shows when the backup was taken and warns: `[warn] Restoring discards every change made to settings.json since <time> (by you, Pi or other packages).` A symlinked `settings.json` is written through to its target. The chain is resolved again after `pi remove`; if it changed (for example Pi replaced the symlink with a regular file), the backup is restored onto the current `settings.json` and `uninstall` prints `[warn] <settings.json> changed during pi remove: it now resolves to <path> (was <path>); restoring onto the current target.` A symlink chain that is cyclic or longer than 40 links makes `uninstall` exit `1` before changing anything. If no `settings.json` existed before `apply` (marker `settings.json.pi-gentle-tweaks.bak.none`), nothing is restored and `settings.json` is left as it is. Without the flag, it keeps the backup and tells you how to restore it.
- lists the `pi-gentle-tweaks-migrated-*` directories. They are kept, never deleted. To go back to your old local copies, move them back into `<agentDir>/extensions/` yourself.

**`settings.json` edits persist.** The values, lists and package filters the extension wrote while it ran stay in `settings.json` after uninstall. Use `--restore-settings` to roll them back, or edit `settings.json` by hand. Restoring brings back the whole file as it was before the first modification, which also reverts any later changes you made yourself. Restart pi after uninstalling.

## Troubleshooting

- **"gentle-tweaks: restored in settings.json: … Restart pi to apply."** Something (for example a gentle-pi update) changed one of your configured settings. The extension put it back, and the new value takes effect after you restart pi.
- **"this project's .pi/settings.json overrides your configuration"**. The current project changes one of your values or re-enables a resource you disabled (for example the startup banner or `codemode`). Pi applies a project's `.pi/settings.json` only when the project is **trusted**, so untrusted projects never trigger this warning. Edit the project file, leave the project untrusted, or set `"projectWarnings": false` to silence it. The extension never edits project files.
- **Extensions load twice, or there are duplicate statuses/footers.** Old local copies in `<agentDir>/extensions/gentle-tweaks` or `<agentDir>/extensions/usage-footer` are loaded next to the package. Run `./setup.sh doctor`: it reports them, and `./setup.sh apply` moves them to `<agentDir>/pi-gentle-tweaks-migrated-<timestamp>/`.
- **"could not move the status line"**. Pi's internal API changed (likely an untested Pi version). The statuses stay in gentle-pi's default layout. Everything else works.
- **Invalid `gentle-tweaks.json` warning**. Fix the JSON. Until you do, the defaults are used. `./setup.sh doctor` and `./setup.sh verify` also check the file.
- **`GENTLE_PI_SHELL` is not off in your terminal**. Open a new shell after `apply`. On shells other than zsh and bash, add the block printed by `doctor` yourself. For macOS bash login shells (`~/.bash_profile`) and zsh with `ZDOTDIR`, see [Shell rc file](#shell-rc-file).

## pi-customize-shell (owner's copy of gentle-shell)

`pi-customize-shell/` is the owner's unofficial copy of gentle-shell (`gentle-pi`), maintained here with subtree-based upstream sync. It includes Quedena branding, `/qs:*` commands, shortcuts, agent/profile panels and permission customizations.

Start with the [owner's guide](pi-customize-shell/FORK.md) for live loading, differences, rollback, tests and rebuilds; use the [command reference](pi-customize-shell/docs/qs-commands.md) for daily navigation. Installing the root repository with `pi install` still loads only the root tweak extensions, not this fork.

## Development

```sh
npm install
npm test
```

`npm test` runs every `node --experimental-strip-types --test` suite (Node 24 is used in CI). The setup tests run `setup.sh` against a sandboxed `HOME` and a stub `pi`, so they never touch your real configuration.

Layout:

```text
package.json                 # Pi package manifest (pi.extensions)
setup.sh                     # doctor | apply | verify | uninstall (bash, macOS/Linux)
extensions/gentle-tweaks/    # status line, settings enforcement, project warnings, config
extensions/usage-footer/     # compact usage footer (see its README)
test/setup/                  # setup.sh tests
.github/workflows/ci.yml     # CI: syntax check, shellcheck, tests on Ubuntu and macOS
```

## Credits

- [Pi](https://pi.dev), the coding agent these extensions run in.
- [gentle-pi](https://www.npmjs.com/package/gentle-pi) by Gentleman Programming, the setup these tweaks adjust.
- [@narumitw/pi-usage](https://www.npmjs.com/package/@narumitw/pi-usage) (MIT), whose helpers the usage footer uses to read provider quotas.

## License

[MIT](LICENSE) © 2026 Gonzalo Quedena

# /qs:* command reference

Use `/qs:settings` → **Shortcuts** to assign, change or remove a key for any registered `/qs:*` command. Press Enter to record the combination, `s` to save, then `/reload`; see [settings and shortcuts](qs-settings.md) for persistence, conflict warnings and terminal limitations. For fork setup and differences, start with the [owner's guide](../FORK.md).

This table follows registrations in `extensions/*.ts`, including their registration helpers in `lib/`. **—** means no default command-opening key; collapse/stop/push-to-talk keys are not command shortcuts. Defaults can be overridden or disabled. The `/qs:git`, `/qs:panel` and `/qs:settings` defaults are plain Ctrl keys (one legacy byte each) so they work on macOS terminals that do not send Alt for Option; `Ctrl+Q` is reserved by Pi itself on Windows and WSL (reported at startup). For Alt defaults on a Mac, enable Option as Alt (Ghostty: `macos-option-as-alt = true`). Availability depends on loaded extensions, session type and Shell mode; `/qs:settings` lists commands registered in the current session. `/qs:panel` also works with Shell off; Shell-only commands such as `/qs:commands`, `/qs:customize` and `/qs:changes` do not.

| Command | What it does | Default key |
| --- | --- | --- |
| `/qs:agents` | Inspect this session's subagents and activity; `a` lists peer orchestrators, `o` opens a local transcript in the editor. | Alt+A |
| `/qs:animations` | Choose global animation quality: quality, performance or potato; show status. | — |
| `/qs:background-subagents` | Show or set managed background-subagent policy (`status`, `enable`, `disable`); user-initiated only. | — |
| `/qs:banner` | Configure the Quedena startup banner. | — |
| `/qs:banner-color` | Set the startup stats color preset (not the Quedena art palette). | — |
| `/qs:changes` | Browse uncommitted Git changes, including untracked files and subagent worktrees; `o` opens the editor. | Alt+G |
| `/qs:commands` | Open the grouped, searchable command palette. | Alt+K |
| `/qs:customize` | Configure appearance, notifications, Vim, permissions/defaults, RDD and prompt-history capture. | — |
| `/qs:design` | Create HTML artboards from a brief or open the local design canvas and its comments. | — |
| `/qs:dev-binary` | Inspect, register or clear the persistent native dev-binary override (`status`, absolute path, `off`); unpinned field testing only. | — |
| `/qs:doctor` | Run read-only workspace diagnostics. | — |
| `/qs:double-esc-cancel` | Toggle or set the global double-Esc cancellation preference (`status`, `enable`, `disable`). | — |
| `/qs:git` | Right sidebar (full screen below 110 columns) with a local commit graph, branch/filter navigation, a full-screen colored commit diff and cached GitHub profile contributions. [Guide](qs-git.md). | Ctrl+\\ |
| `/qs:guide` | Take an agent-guided tour; `local` steps through without the agent, `stop` ends it. | — |
| `/qs:images` | List draft image disk paths; requires `GENTLE_PI_IMAGES_DISK_CACHE=session`. | — |
| `/qs:install-delegation` | Repair or refresh global delegation assets only. | — |
| `/qs:install-review` | Repair or refresh global review assets only. | — |
| `/qs:jobs` | Inspect background jobs and output; `s` stops the selected running job. | — |
| `/qs:mode` | Choose session permissions (`normal`, `auto`, `yolo`, `super-yolo`, `status`); `default <mode>` saves the primary-session default. | — |
| `/qs:odd` | Toggle ODD on/lite; `lite`, `on` set and `status` shows the persisted choice. Works while busy; applies from the next message. In interactive UI, a warm prompt cache with ≥20k tokens of conversation (fixed prompt and tools excluded) requires confirmation of the one-time uncached resend cost. Reassign in Shortcuts; removing a saved assignment restores Alt+O. | Alt+O |
| `/qs:music` | Open the optional music player; control with `next`, `pause`, `play`, `stop`, `status`. | — |
| `/qs:panel` | Open Activity/Status; select an agent to close Panel and open Agents focused on it, or inspect read-only review details. | Ctrl+Q |
| `/qs:persona` | Switch between `gentleman` (Peruvian Spanish) and `neutral`. | — |
| `/qs:profiles` | Edit model profiles, effort, tier and fallback chains; supports export/import/publish, export-routing/restore-routing and clear. | — |
| `/qs:rdd` | Open the RDD selector for this repository or an explicit machine-wide change. | — |
| `/qs:review-mode` | Show or set the receipt-driven development switch (`status`, `enable`, `disable`); user-initiated only. | — |
| `/qs:review-session-permission` | Show or revoke in-memory review permission for this exact session/repository (`status`, `revoke`). | — |
| `/qs:scratch` | List or clean the session scratch directory and recorded clones/worktrees (`list`, `clean`). | — |
| `/qs:settings` | Open Shortcuts and custom settings/preferences forms; **+** builds a validated Draft with the inherited session model. Shortcuts: Enter record, `s` save, `d` remove. Custom tabs: `e` change, `u` undo, `h` history, `s` save, `x` discard Draft, Del confirm deletion. [Guide](qs-settings.md). | Ctrl+Space |
| `/qs:stats` | Show local activity, tokens, cost and models; `r` changes range, `s` project scope. | — |
| `/qs:status` | Show package status for this project. | — |
| `/qs:status-timing` | Arm next authorized STATUS-call timing or inspect/clear it (`enable`, `disable`, `show`); never invokes STATUS itself. | — |
| `/qs:telemetry` | Show/change the native telemetry trigger (`status`, `enable`, `disable`, `preview`). | — |
| `/qs:toggle-rose` | Toggle the legacy rose setting; no visual effect in this fork. | — |
| `/qs:toggle-text-logo` | Toggle the Quedena startup lockup. | — |
| `/qs:usage` | Show connected providers' subscription usage windows; `r` refetches. | Alt+U |
| `/qs:vim` | Show/set global Vim prompt editing (`status`, `enable`, `disable`). | — |
| `/qs:voice` | Set up/use optional local Parakeet dictation; inserts text into the draft without sending it. | — |
| `/qs:yolo` | Open the session permission-mode selector; `enable`, `disable`, `status` remain explicit shortcuts. | — |

`/gentle:*` aliases and `/qs:tower` are removed. Non-`qs:` commands supplied by Pi or other extensions (for example `/reload`, `/hotkeys` and `/history`) are outside this table.

# Settings and command shortcuts

Run `/qs:settings` in Pi's interactive TUI, or choose **Settings · shortcuts** in the command palette. Settings currently contains **Shortcuts**; more sections can be added without changing the shortcut editor.

1. Open **Shortcuts** and type to search registered `/qs:*` commands, including `/qs:panel` and `/qs:agents` when available.
2. Use Up/Down and Enter to choose a command, then **Set / change shortcut**.
3. **Press** the combination (for example Alt+P), rather than typing its name. Esc cancels capture. Use Ctrl, Alt or Super combinations, or F1–F12; plain typing keys cannot be assigned.
4. Run `/reload` after saving. New assignments, changes and removals take effect after reload or restart, not live. Until then, previous bindings still apply.

Choose **Remove shortcut** on the same command to remove its saved assignment. Esc goes back or closes settings. Removing an assignment here does not remove shortcuts owned by other extensions (for example the existing Alt+A agents shortcut).

Conflicts are **refused with a warning**, without changing saved data: Pi's configured built-in keybindings, another command's saved shortcut, and this package's existing shortcuts (including keymap/environment overrides, prompt history and Todo scrolling). Choose a different key. `/hotkeys` shows Pi's active bindings. Terminal protocols can report some combinations ambiguously: Pi interprets legacy Esc+P as Alt+Up; use a terminal with Kitty keyboard support for an unambiguous Alt+P. Super combinations also require terminal support.

Assignments are saved atomically in `qs-settings-shortcuts.json` under the Pi agent directory (`PI_CODING_AGENT_DIR`, normally `~/.pi/agent`). Missing, invalid or unreadable files are treated as empty; a later successful save replaces invalid data. The file is separate from the package's existing `keymaps.json`. Existing package bindings remain managed in their original settings UI.

A shortcut dispatches the registered slash command, not a prompt to the model. Unavailable commands and shortcuts pressed while Pi is busy show a warning instead. Settings and its shortcuts register nothing in delegated child sessions (`GENTLE_PI_AGENTS_CHILD=1`).

# Settings and command shortcuts

Run `/qs:settings` in Pi's interactive TUI, or choose **Settings · shortcuts** in the command palette. It opens an independent full-screen overlay, styled like `/qs:profiles`, directly on the **Shortcuts** tab (no intermediate menu). Future settings sections can use additional tabs.

Registered `/qs:*` commands flow into one, two or three responsive columns, grouped into **VIEWS**, **MODELS & PROFILES**, **SESSION** and **OTHER**, showing each saved key. Whole groups stay together: contiguous partitions minimize the tallest column, then the height difference; groups are not split. The width budget includes the selection indent, longest command name, two-space key gap and at least `shift+super+a` (or a longer saved key), plus three spaces between columns. With the current longest command this means two columns from 99 terminal columns and three from 148; longer registered names or keys raise those thresholds. Group headings are never clipped at supported widths (60+ columns).

A compact bottom block replaces the right pane: accented command name, width-truncated description, `Current none · Pending none` (separate lines only when necessary), recording state and collision warnings. The columns scroll to keep selection visible on short terminals; details, action bar, wrapped hints and status stay pinned below them.

1. Use ↑↓ in column-major visual order (down a column, then the next), ←→ for the nearest command row in the adjacent column (ties choose the upper row), or `/` to search names and descriptions. Enter ends search; Esc leaves search without closing the view. Press `/` again to clear/edit the filter.
2. Press **Enter** to record, then **press** the combination (for example Alt+P), rather than typing its name. Esc cancels recording without changing the draft. Use Ctrl, Alt or Super combinations, or F1–F12; plain typing keys cannot be assigned.
3. The pending key and **Unsaved** status show the draft. Press **s** to save all pending assignments. **Saved** confirms persistence.
4. Press **d** to immediately remove the selected command's shortcut from disk and its draft; other commands' pending edits remain unsaved. Removing here does not remove shortcuts owned by other extensions (for example the existing Alt+A agents shortcut).
5. **Esc closes and discards all unsaved changes**, without confirmation. Already saved assignments and removals remain.
6. Run `/reload` after saving or removing. New assignments, changes and removals take effect after reload or restart, not live. Until then, previous bindings still apply.

The action bar is `[ enter · Record key ]  [ s · Save ]  [ d · Remove ]`, with **Saved**/**Unsaved** right-aligned and unavailable actions dimmed. The dim hint row reads:

```text
↑↓ command  ←→ column  / search  enter record key  s save  d remove  esc close
```

Collision warnings and the reload notice also appear inside the overlay.

Conflicts are **refused with a warning**, without changing saved data: Pi's configured built-in keybindings, another command's saved shortcut, and this package's existing shortcuts (including keymap/environment overrides, prompt history and Todo scrolling). Choose a different key. `/hotkeys` shows Pi's active bindings. Terminal protocols can report some combinations ambiguously: Pi interprets legacy Esc+P as Alt+Up; use a terminal with Kitty keyboard support for an unambiguous Alt+P. Super combinations also require terminal support.

Assignments are saved atomically in `qs-settings-shortcuts.json` under the Pi agent directory (`PI_CODING_AGENT_DIR`, normally `~/.pi/agent`). Missing, invalid or unreadable files are treated as empty; a later successful save replaces invalid data. The file is separate from the package's existing `keymaps.json`. Existing package bindings remain managed in their original settings UI.

A shortcut dispatches the registered slash command, not a prompt to the model. Unavailable commands and shortcuts pressed while Pi is busy show a warning instead. Settings and its shortcuts register nothing in delegated child sessions (`GENTLE_PI_AGENTS_CHILD=1`).

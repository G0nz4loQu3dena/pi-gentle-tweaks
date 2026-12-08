# Settings, shortcuts and custom tabs

Open `/qs:settings` in Pi's interactive TUI. The full-screen overlay starts on **Shortcuts**; **+ n** is a visual hint: press **n** to build a custom settings or preferences form. Tab/Shift+Tab cycle only real tabs, never the wizard; ←→ also switch custom tabs when you are not editing a field (in Shortcuts they move between columns).

## Shortcuts tab

Registered `/qs:*` commands appear in one, two or three responsive columns, grouped into **VIEWS**, **MODELS & PROFILES**, **SESSION** and **OTHER**. Selected-command details sit below the columns; actions, hints and notices have height-aware blank rows between them.

1. Use ↑↓ to select, ←→ to move between columns, or `/` to search names and descriptions. Enter ends search; Esc leaves search without closing.
2. Press **Enter**, then **press the combination**, rather than typing its name. Esc cancels recording. Use Ctrl, Alt or Super combinations, or F1–F12; plain typing keys cannot be assigned. **Prefer a plain Ctrl key**: `alt+shift+*`, `ctrl+shift+*` and `super+*` are accepted with a warning (“needs a terminal that reports modifiers (Kitty protocol); on macOS enable Option as Alt or prefer a Ctrl key”) because many terminals never deliver them. Ghostty users who want Alt keys set `macos-option-as-alt = true`. Defaults: `/qs:git` Ctrl+\\, `/qs:panel` Ctrl+Q, `/qs:settings` Ctrl+Space (a saved key replaces the default).
3. Press **s** to save all pending assignments. **Unsaved** becomes **Saved** at the right of the action bar.
4. Press **d** to immediately remove the selected assignment from disk and its draft. Other pending edits remain; shortcuts owned by other extensions are unaffected.
5. **Esc closes and discards unsaved shortcut edits.** Saved assignments and removals remain. Run `/reload` or restart to activate changes; previous bindings apply until then.

```text
[ enter · Record key ]  [ s · Save ]  [ d · Remove ]       Saved

↑↓ command  ←→ column  / search  enter record key  s save  d remove  n new tab  esc close
```

Conflicts with Pi bindings, another saved command shortcut or existing package shortcuts are refused without changing saved data. Choose another key; `/hotkeys` shows Pi's bindings. Alt+P needs unambiguous reporting (Kitty keyboard support): legacy Esc+P can be interpreted as Alt+Up. Super combinations also need terminal support.

A shortcut dispatches a registered command, not a model prompt. Shortcuts work while the agent is busy (streaming or running tools/subagents): Pi's supported extension-command dispatch invokes the registered handler before the streaming gate, without sending a prompt/message to the agent. Unavailable commands produce a warning. Settings and its shortcuts do not register in delegated child sessions.

## Custom tabs: two kinds of form

| Kind | What it can do |
| --- | --- |
| **Pi & shell settings** | Edit allowlisted settings through toggle, select, text or number fields, with types constrained by each registry entry. The current registry covers Pi theme/TUI mode/startup output, banner controls and shell layout/visibility. |
| **Preferences the agent reads** | Store labelled text/select values for primary-session instructions, optionally linked to one installed skill per field. For example: commit-message style linked to `qscommit`. |

These are declarative forms, not generated plugins. They cannot add executable code, run-command buttons or arbitrary setting targets. The [registry](../lib/qs-settings/custom-tabs/registry.ts) defines the available settings.

### Create with n

Press **n** outside a field editor, search, key recording or wizard input (`n new tab` in the hints). The **+ n** strip hint is not a selectable tab. Typing `n` in an input stays in that input; during key recording it is captured and validated like any other key.

1. **Describe** what the tab should do. Enter continues; Shift+Enter inserts a newline (up to 500 characters).
2. **Name** it, or press **Ctrl+R** (`ctrl+r 3 suggestions`) for three description-based suggestions. ↑↓ chooses a suggestion; Enter accepts. Names are limited to 32 characters and must produce a unique valid slug.
3. **Confirm** the resolved inherited session model and scope before spending a build call:
   ```text
   Model: inherit → provider/model · medium (session model)
   Scope: only qs-settings/tabs/my-tab · nothing outside /qs:settings
   ```
   Enter builds; Esc goes back. Esc from the description cancels the wizard.
4. The build runs **in the background**. You may close the overlay; a notification announces when the tab is ready. Open it to review the **Draft**.
5. Press **s** to accept the tab definition. Then edit and save its values separately: accepting a definition does not apply settings values.

### Edit values and iterate

↑↓ selects a field; Enter edits, Space toggles, and Esc cancels an active editor. Outside an editor:

| Key | Action |
| --- | --- |
| **e** | Request a change **on top of the current saved version**; confirm the inherited model again. Save or discard any Draft first. |
| **u** | Undo to the current version's parent; retained versions are not deleted. |
| **h** | Show versions and their requests; ↑↓ selects, Enter jumps, Esc returns. Save/discard a Draft before jumping or undoing. Continue from the selected version with **e**. |
| **s** | Save a Draft definition; on a saved tab, validate and save form values. |
| **x** | Discard the Draft definition. |
| **r** | Reset pending form values to their stored values/defaults, not factory settings. |
| **Del** | Ask to delete the tab; Enter confirms, Esc cancels. |

Actions share one row when they fit, wrap only between buttons, and show **Saved**, **Unsaved** or **Draft · Unsaved** at the right. `del delete` and `n new tab` appear once in the hint row, which wraps between whole hints.

**Esc closes without discarding a custom-tab Draft**, which persists on disk. Unsaved form-value edits are discarded when the overlay closes. Definition history does not snapshot previously applied settings values; undo/jump do not apply registry targets.

## Where files live

Under the Pi agent directory (`PI_CODING_AGENT_DIR`, normally `~/.pi/agent`):

```text
qs-settings-shortcuts.json      # command assignments; separate from keymaps.json
qs-settings/tabs/<slug>/
  draft.json                   # pending definition (null after save/discard)
  v1.json, v2.json, …           # saved definitions
  history.json                 # requests and version parents
  current                      # selected version (JSON number)
  values.json                  # saved preference values
  deleted.json                 # tombstone after confirmed deletion
qs-settings/tabs/.trash/        # deleted history archived when its slug is reused
```

Settings-form values go through existing setters to their allowlisted configuration files, not `values.json`. Pi settings update `settings.json` and, when present, `gentle-tweaks.json` → `settings.values`. Banner/layout settings use the Gentle configuration home. Writes keep two-space JSON indentation and a trailing newline. Writes are atomic per file; multi-file applies restore only files actually written, byte-for-byte, using best-effort rollback and report failures rather than claiming **Saved**.

Missing/invalid/unreadable shortcut files load as empty; a later successful save replaces invalid shortcut data. Broken custom tabs are marked `!`, not silently rebuilt.

## Safety and reload

- The builder asks the session model for **JSON only**, validates its schema, confirmed identity, allowlisted targets and installed skill names, and accepts a single surrounding JSON code fence, and offers one repair round on invalid output. Invalid definitions never reach disk. The model has no file-writing or tool access through this builder.
- “Nothing outside /qs:settings” describes the generated tab's capabilities, not a filesystem sandbox: accepting a definition writes only its tab directory; saving settings values deliberately updates the registry's known configuration files. No arbitrary paths, commands or generated code are accepted.
- Settings that require it show **Run /reload to apply** (all current registry entries do). Shortcuts also require reload/restart.
- Preferences are snapshotted at session start, or after `/reload` loads the extension afresh. Save values, then start a new primary session or reload to refresh them. Unsaved definitions, broken and deleted tabs are excluded; saved definitions and values remain active while a draft is pending; children never receive the block.

## The injected Owner preferences block

A saved preference with a linked installed skill produces a separate system-prompt block, for example:

```text
## Owner preferences (from /qs:settings)
- Commit message: Use conventional commits — skill: qscommit (load /installed/skills/qscommit/SKILL.md before this kind of work)
```

The path comes from Pi's resolved installed skills, not the generated JSON. This names the skill to load when relevant; it does not automatically execute or load it. Missing skills are marked `(skill qscommit not installed)`. Empty values are omitted; the block is capped at 2048 UTF-8 bytes with a truncation marker, without modifying digest-pinned contracts or the orchestrator prompt budget.

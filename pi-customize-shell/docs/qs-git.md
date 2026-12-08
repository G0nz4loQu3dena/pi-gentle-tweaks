# Git history and contributions

Open `/qs:git` or **Ctrl+\\** in an interactive primary session, including while Pi is busy. No model call is made. The view uses your current theme and reads the current working directory's Git repository; it never checks out branches or changes files. Outside Git, “Not a git repository” appears and GitHub activity still loads. A repository without commits shows `⎇ <branch>` with “No commits yet”.

## Sidebar and full screen

The layout follows the terminal width, live, also while the view is open:

- **110 columns or more → right sidebar** (40% of the width, at least 44 and at most 60 columns, from the top to just above the editor/footer area). It opens **focused**: ↑↓ select commits right away. The agent keeps running underneath; **Esc** closes the sidebar and returns focus to the editor.
- **Under 110 columns** (half-screen terminals, small windows) → the full-screen view, focused from the start; **Esc** closes it and returns focus to the editor.


One press of the key (or `/qs:git`) opens the view focused; pressing it again closes it. If focus was moved back to the editor meanwhile, the key focuses the view again. **Esc closes the sidebar**, and that press is consumed: it does not also abort the agent or clear the editor. If another overlay, dialog or picker owns focus, Esc goes to that layer instead and leaves the sidebar open. In the commit view (or while editing the filter) Esc first goes back one level. With the sidebar closed, Esc behaves as usual (including `/qs:double-esc-cancel`).

The sidebar is compact: `⎇ branch` and the commit count, one row per commit in fixed columns (selection marker, lanes padded to one width, subject, age — no author), the most recent contribution weeks that fit with the total and legend, and the key hints (`↑↓ move  enter open  / filter  b branch  r refresh  esc close`).

## Commit view

**Enter** opens the selected commit **full screen**, from the sidebar or the full-screen list. It shows the subject, short hash, author, date (absolute and relative) and the message body, a file list with `+added −removed` counts and a five-square change bar, then the unified diff of every file the way GitHub shows it: removed lines in red with `-` and their old line number, added lines in green with `+` and their new line number, context lines with both numbers, and muted `@@` hunk headers. Git plumbing lines (`index`, `---`/`+++`) are hidden; binary files say so. Long code lines are cut with `…`, never wrapped. ↑↓ and PgUp/PgDn scroll, **n**/**p** jump to the next/previous file, and the footer shows the visible range. **Esc** returns to the list (to the sidebar if you came from it). Diffs over 4000 lines, or over the 4 MB output cap, are truncated with a notice to run `git show` for the rest.

If the terminal is resized across 110 columns the list switches layout and keeps the selected commit, filter, branch and an open commit view. Exactly one of the editor and the view owns input: shrinking while focus is in the editor moves it to the full-screen view (it covers the editor), and widening again keeps it there.

The sidebar is drawn over the right of the transcript and reserves a fixed number of rows for the editor and footer; a very tall multi-line editor or extra widgets can still be partly covered. The default **Ctrl+\\** is one legacy byte (0x1c), so it works in every terminal, including macOS terminals that do not send Alt for Option (Ghostty/herdr) and without Kitty reporting. If you prefer Alt keys on a Mac, enable Option as Alt (Ghostty: `macos-option-as-alt = true`); `alt+shift+*`, `ctrl+shift+*` and `super+*` need a terminal that reports modifiers (Kitty protocol).

## Keys

- **↑↓** select a commit; **PgUp/PgDn** page. Reaching the loaded end requests another 200 commits (bounded process output and timeout).
- **/** filters loaded subjects/authors, case-insensitively; Enter finishes editing. Clear the input to remove the filter.
- **b** cycles All branches → local branches → All branches; this is only a history filter, not a checkout.
- **Enter** opens the full-screen commit view with the colored diff (see above); **n**/**p** jump between files, **Esc** returns.
- **r** refreshes Git and GitHub activity; **Esc** closes (from details it goes back first).

The header shows repository, current branch and loaded/total commits for the selected scope. Colored lanes join merge parents, and HEAD/ref markers appear beside subjects. At most eight lanes are drawn; `+N` reports additional lanes. Authors use initials, ages are relative. Narrow terminals truncate/stack text and show the most recent calendar weeks that fit.

The calendar is **your GitHub profile activity**, not contributions to this repository. It uses `gh api graphql` with the existing CLI login, not a package token. Install GitHub CLI and run `gh auth login` if the hint appears. No login dialog or error popup is opened. Day counts map to five theme-based intensity levels (empty + positive-day quartiles).

Calendar JSON is cached atomically in `<agentDir>/qs-git/contributions.json` for one hour. Offline, missing CLI or unauthenticated requests show the last valid calendar with `cached <minutes>m`, or a one-line login hint. Refresh bypasses the TTL. Fetching is asynchronous and does not delay opening the view.

Change the key in `/qs:settings` → Shortcuts, save and `/reload`; removing an assignment restores the default. The shared keymap action is `git`, with `GENTLE_PI_GIT_KEY` as its default override (`off` disables the default). A saved Shortcuts assignment takes precedence over default registration. Child sessions register neither the command nor its key.

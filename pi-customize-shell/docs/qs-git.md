# Git history and contributions

Open `/qs:git` or **Ctrl+\\** in an interactive primary session, including while Pi is busy. No model call is made. The view uses your current theme and reads the current working directory's Git repository; it never checks out branches or changes files. Outside Git, “Not a git repository” appears and GitHub activity still loads. A repository without commits shows `⎇ <branch>` with “No commits yet”.

## Sidebar and full screen

The layout follows the terminal width, live, also while the view is open:

- **110 columns or more → right sidebar** (40% of the width, at least 44 and at most 60 columns, from the top to just above the editor/footer area). It does **not** take input: the editor keeps focus and the agent keeps running; typing still goes to the editor.
- **Under 110 columns** (half-screen terminals, small windows) → the full-screen view, focused from the start; **Esc** closes it and returns focus to the editor.


The key (or `/qs:git`) cycles: closed → open, editor focused → sidebar focused → closed. While the sidebar is focused, ↑↓, PgUp/PgDn, Enter, `/`, `b` and `r` work. **Esc closes the sidebar** when it or the editor has focus, and that press is consumed: it does not also abort the agent or clear the editor. If another overlay, dialog or picker owns focus, Esc goes to that layer instead and leaves the sidebar open. In a focused detail view (or while editing the filter) Esc first goes back one level. With the sidebar closed, Esc behaves as usual (including `/qs:double-esc-cancel`).

The sidebar is compact: `⎇ branch` and the commit count, one row per commit (lanes, subject, age — no author; the selected row is highlighted only while focused), the most recent contribution weeks that fit with the total and legend, and a hint row (`ctrl+\ focus · esc close`, or `↑↓ enter / b r · esc close` when focused). Commit details (Enter) open inside the sidebar and Esc goes back.

If the terminal is resized across 110 columns the view switches layout and keeps the selected commit, filter, branch and details. Exactly one of the editor and the view owns input: shrinking while the sidebar is unfocused moves focus to the full-screen view (it covers the editor), and widening again returns it to the editor.

The sidebar is drawn over the right of the transcript and reserves a fixed number of rows for the editor and footer; a very tall multi-line editor or extra widgets can still be partly covered. The default **Ctrl+\\** is one legacy byte (0x1c), so it works in every terminal, including macOS terminals that do not send Alt for Option (Ghostty/herdr) and without Kitty reporting. If you prefer Alt keys on a Mac, enable Option as Alt (Ghostty: `macos-option-as-alt = true`); `alt+shift+*`, `ctrl+shift+*` and `super+*` need a terminal that reports modifiers (Kitty protocol).

## Keys

- **↑↓** select a commit; **PgUp/PgDn** page. Reaching the loaded end requests another 200 commits (bounded process output and timeout).
- **/** filters loaded subjects/authors, case-insensitively; Enter finishes editing. Clear the input to remove the filter.
- **b** cycles All branches → local branches → All branches; this is only a history filter, not a checkout.
- **Enter** opens the hash, author/email, date, full message and changed-file statistics; arrows/pages scroll, **Esc** returns.
- **r** refreshes Git and GitHub activity; **Esc** closes (from details it goes back first).

The header shows repository, current branch and loaded/total commits for the selected scope. Colored lanes join merge parents, and HEAD/ref markers appear beside subjects. At most eight lanes are drawn; `+N` reports additional lanes. Authors use initials, ages are relative. Narrow terminals truncate/stack text and show the most recent calendar weeks that fit.

The calendar is **your GitHub profile activity**, not contributions to this repository. It uses `gh api graphql` with the existing CLI login, not a package token. Install GitHub CLI and run `gh auth login` if the hint appears. No login dialog or error popup is opened. Day counts map to five theme-based intensity levels (empty + positive-day quartiles).

Calendar JSON is cached atomically in `<agentDir>/qs-git/contributions.json` for one hour. Offline, missing CLI or unauthenticated requests show the last valid calendar with `cached <minutes>m`, or a one-line login hint. Refresh bypasses the TTL. Fetching is asynchronous and does not delay opening the view.

Change the key in `/qs:settings` → Shortcuts, save and `/reload`; removing an assignment restores the default. The shared keymap action is `git`, with `GENTLE_PI_GIT_KEY` as its default override (`off` disables the default). A saved Shortcuts assignment takes precedence over default registration. Child sessions register neither the command nor its key.

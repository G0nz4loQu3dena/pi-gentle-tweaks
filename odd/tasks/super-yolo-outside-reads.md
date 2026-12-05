# super-yolo-outside-reads

Under SUPER-YOLO, reading/exploring files outside the current workspace must not ask for permission, while private/secret paths stay blocked at runtime (and the block is hardened).
Branch: `feat/customize-shell`, inside `pi-customize-shell/`.

## Specs

- **S1** "quiero editar los permisos ademas de SUPER-YOLO para que de forma automatica tenga la autorizacion de explorar archivos fuera del workspace actual, ya que me es incomodo eso". Under SUPER-YOLO the agent reads, lists and searches non-sensitive files outside the workspace without asking. Today the runtime guard already skips the outside-path dialog under SUPER-YOLO (extensions/gentle-ai.ts ~13668), but the prompt still tells the model to ask (assets/orchestrator.md:85 "Keep session work inside the project root … ask before any read or write outside it"), and SUPER_YOLO_DIRECTIVE (lib/yolo-session-policy.ts:17-21) lacks the outside-read exception YOLO already has. Writes/edits outside the workspace are not part of this request and keep today's behavior.
- **S2** "obvio nada de archivos env o cualquiera que pueda contener confidencialidad" — status text "private paths stay blocked". The runtime sensitive-path block (lib/sensitive-paths.ts, evaluateSensitivePathTool, findSensitiveCommandPath) must keep winning in every mode, and be hardened: (a) also check the canonical realpath of tool targets so symlinks to secrets are blocked; (b) add common credential files missing today: `.npmrc`, `.git-credentials`, `.docker/config.json`, `.kube/config`, `.pypirc`, `.gnupg/`, `.config/gcloud/`, `mcp-auth.json`, private key files `id_rsa`/`id_ed25519`/`id_ecdsa` (any dir), `*.keystore`, `*.jks`, `*.p8`. Applies to read/grep/find/ls/write/edit tools and the bash exposing-command check.

## Tasks

- T1 · S1, S2 · worker · prompt exception (SUPER_YOLO_DIRECTIVE + orchestrator.md line + golden), hardened sensitive paths (realpath + new patterns) with tests; docs/permission-modes.md · commit: pending
- T2 · S1, S2 · parent · independent verify (Risk item 2: security guards), native review, full suite vs base, push · commit: pending

## Log

- L1 (user, verbatim): "quiero editar los permisos ademas de SUPER-YOLO para que de forma automatica tenga la autorizacion de explorar archivos fuera del workspace actual, ya que me es incomodo eso, obvio nada de archivos env o cualquiera que pueda contener confidencialidad, en el sentido que actualmente dice: '/var/folders/hd/lm9d_m5n56s2_z1lfm360ljr0000gn/T/herdr-drops/1796449874352-Screenshot 2026-12-05 at 12.51.13 AM.png', pues 'private paths stay blocked', supongo que hace referencia a algo así"
- L2 evidence (explore): modes normal|auto|yolo|super-yolo (lib/permission-mode-policy.ts:6); status text lib/yolo-session-policy.ts:16; outside-path dialog confirmOutsidePath skipped under SUPER (gentle-ai.ts:13668); sensitive guard runs before any mode (gentle-ai.ts:13616), lexical only (normalizePolicyPath :2445, no realpath); pins: tests/path-consent-fence.test.ts:497-505, tests/sensitive-path-tools.test.ts, tests/primary-session-prompt.test.ts:123-140 + golden.

#!/usr/bin/env bash
# pi-gentle-tweaks setup: doctor | apply | verify | uninstall
#
# Supported: macOS (Darwin) and Linux. Windows is not supported.
# Requires: bash, and node or python3 (to read JSON files).
#
# Environment overrides:
#   PI_BIN               Pi executable (default: `pi` on PATH, then ~/.pi/agent/bin/pi)
#   PI_CODING_AGENT_DIR  Pi agent directory (default: ~/.pi/agent)
#   HOME                 Home directory used for shell rc files
#   SHELL                Login shell used to choose the rc file (zsh, bash)

set -euo pipefail

readonly DEFAULT_SOURCE="git:github.com/G0nz4loQu3dena/pi-gentle-tweaks"
readonly GENTLE_PI_SOURCE="npm:gentle-pi"
readonly GENTLE_ENGRAM_SOURCE="npm:gentle-engram"
readonly TESTED_PI_VERSION="1.7.0"
readonly TESTED_GENTLE_PI_VERSION="5.1.0"
readonly BLOCK_BEGIN="# >>> pi-gentle-tweaks >>>"
readonly BLOCK_END="# <<< pi-gentle-tweaks <<<"
readonly BLOCK_LINE="export GENTLE_PI_SHELL=off"
readonly DUPLICATE_NAMES="gentle-tweaks usage-footer"

usage() {
	cat <<'EOF'
Usage: ./setup.sh <command> [options]

Commands:
  doctor      Read-only preflight: check the system and print the apply plan.
  apply       Install gentle-pi (if missing) and this package, migrate local
              duplicate copies, and add GENTLE_PI_SHELL=off to your shell rc.
  verify      Static post-install checks (PASS/FAIL per check).
  uninstall   Remove this package and the shell rc block (exits 1 when the
              source is not configured in settings.json).

Options:
  --source <pi-source>   Package source (default: git:github.com/G0nz4loQu3dena/pi-gentle-tweaks).
                         Use a local directory path for development.
  --shell-source <path> Existing local gentle-pi package (whole-environment installer).
  --yes, -y              Do not ask for confirmation (required when stdin is not a terminal).
  --restore-settings     uninstall only: restore settings.json from
                         settings.json.pi-gentle-tweaks.bak (discards every
                         settings.json change made since the backup).
  --help, -h             Show this help.

Exit codes: 0 ok, 1 problem found or command failed, 2 usage error.

Environment: PI_BIN, PI_CODING_AGENT_DIR, HOME, SHELL.
Requires node or python3 to read JSON files.
EOF
}

usage_error() {
	echo "Error: $1" >&2
	echo "Run './setup.sh --help' for usage." >&2
	exit 2
}

# ---------------------------------------------------------------- arguments

COMMAND=""
SOURCE="$DEFAULT_SOURCE"
SHELL_SOURCE=""
ASSUME_YES=0
RESTORE_SETTINGS=0

while [[ $# -gt 0 ]]; do
	case "$1" in
	-h | --help)
		usage
		exit 0
		;;
	-y | --yes)
		ASSUME_YES=1
		;;
	--restore-settings)
		RESTORE_SETTINGS=1
		;;
	--shell-source)
		[[ $# -ge 2 && -n "$2" ]] || usage_error "--shell-source requires a value"
		SHELL_SOURCE="$2"
		shift
		;;
	--source)
		[[ $# -ge 2 && -n "$2" ]] || usage_error "--source requires a value"
		SOURCE="$2"
		shift
		;;
	--source=*)
		SOURCE="${1#--source=}"
		[[ -n "$SOURCE" ]] || usage_error "--source requires a value"
		;;
	doctor | apply | verify | uninstall)
		[[ -z "$COMMAND" ]] || usage_error "only one command is allowed"
		COMMAND="$1"
		;;
	-*)
		usage_error "unknown option: $1"
		;;
	*)
		usage_error "unknown command: $1"
		;;
	esac
	shift
done

[[ -n "$COMMAND" ]] || usage_error "missing command (doctor, apply, verify or uninstall)"
if [[ "$RESTORE_SETTINGS" -eq 1 && "$COMMAND" != "uninstall" ]]; then
	usage_error "--restore-settings is only valid with uninstall"
fi

# -------------------------------------------------------------------- paths

AGENT_DIR="${PI_CODING_AGENT_DIR:-$HOME/.pi/agent}"
SETTINGS_FILE="$AGENT_DIR/settings.json"
BACKUP_FILE="$SETTINGS_FILE.pi-gentle-tweaks.bak"
# Empty marker written by apply when there was no settings.json to back up.
NO_BACKUP_MARKER="$BACKUP_FILE.none"
readonly MAX_SYMLINK_HOPS=40
CONFIG_FILE="$AGENT_DIR/gentle-tweaks.json"
GENTLE_PI_DIR="$AGENT_DIR/npm/node_modules/gentle-pi"

# ------------------------------------------------------------------ helpers

say() { printf '%s\n' "$*"; }
ok() { say "[ok]   $*"; }
warn() { say "[warn] $*"; }
fail() { say "[fail] $*"; }
info() { say "[info] $*"; }

JSON_TOOL=""
if command -v node >/dev/null 2>&1; then
	JSON_TOOL="node"
elif command -v python3 >/dev/null 2>&1; then
	JSON_TOOL="python3"
fi

# json_valid FILE -> exit 0 if FILE contains valid JSON
json_valid() {
	case "$JSON_TOOL" in
	node) node -e 'JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"))' "$1" >/dev/null 2>&1 ;;
	python3) python3 -c 'import json,sys; json.load(open(sys.argv[1]))' "$1" >/dev/null 2>&1 ;;
	*) return 1 ;;
	esac
}

# json_package_sources FILE -> one package source per line (string or {source})
json_package_sources() {
	case "$JSON_TOOL" in
	node)
		node -e '
const s = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
for (const p of Array.isArray(s && s.packages) ? s.packages : []) {
  const src = typeof p === "string" ? p : p && typeof p.source === "string" ? p.source : "";
  if (src) console.log(src);
}' "$1" 2>/dev/null
		;;
	python3)
		python3 -c '
import json, sys
s = json.load(open(sys.argv[1]))
pk = s.get("packages") if isinstance(s, dict) else None
for p in pk if isinstance(pk, list) else []:
    src = p if isinstance(p, str) else (p.get("source") if isinstance(p, dict) else None)
    if isinstance(src, str) and src:
        print(src)' "$1" 2>/dev/null
		;;
	*) return 1 ;;
	esac
}

# json_version FILE -> value of "version"
json_version() {
	case "$JSON_TOOL" in
	node) node -e 'const v = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).version; if (v) console.log(v)' "$1" 2>/dev/null ;;
	python3) python3 -c 'import json,sys; v = json.load(open(sys.argv[1])).get("version"); print(v) if v else None' "$1" 2>/dev/null ;;
	*) return 1 ;;
	esac
}

# strip_ref SOURCE -> SOURCE without a trailing @version/@ref, "/" or ".git"
strip_ref() {
	local s="$1" tail
	s="${s%/}"
	tail="${s##*/}"
	if [[ "$tail" == *@* && -n "${tail%%@*}" ]]; then
		s="${s%@*}"
	fi
	s="${s%.git}"
	printf '%s' "$s"
}

PACKAGE_SOURCES=""
load_package_sources() {
	PACKAGE_SOURCES=""
	if [[ -f "$SETTINGS_FILE" ]] && json_valid "$SETTINGS_FILE"; then
		PACKAGE_SOURCES="$(json_package_sources "$SETTINGS_FILE" || true)"
	fi
}

# has_npm_package NAME-SOURCE (e.g. npm:gentle-pi), any @version
has_npm_package() {
	local want="$1" line
	while IFS= read -r line; do
		[[ -n "$line" ]] || continue
		[[ "$(strip_ref "$line")" == "$want" ]] && return 0
	done <<<"$PACKAGE_SOURCES"
	return 1
}

# is_local_source SOURCE -> 0 for a local path (Pi treats anything that is not npm/git/URL as local)
is_local_source() {
	case "$1" in
	/* | .* | \~ | \~/*) return 0 ;;
	*:*) return 1 ;;
	esac
	return 0
}

# normalize_path ABSOLUTE-PATH -> path with ".", ".." and repeated "/" resolved lexically
normalize_path() {
	local in="$1/" out="" seg
	while [[ -n "$in" ]]; do
		seg="${in%%/*}"
		in="${in#*/}"
		case "$seg" in
		"" | .) ;;
		..) out="${out%/*}" ;;
		*) out="$out/$seg" ;;
		esac
	done
	printf '%s' "${out:-/}"
}

# canonical_path PATH BASE -> absolute physical path (`pwd -P`). A relative PATH
# resolves from BASE, "~" from HOME. Components that do not exist are kept as written.
canonical_path() {
	local p="$1" tail="" dir
	case "$p" in
	\~) p="$HOME" ;;
	\~/*) p="$HOME/${p#\~/}" ;;
	/*) ;;
	*) p="$2/$p" ;;
	esac
	p="$(normalize_path "$p")"
	while [[ "$p" != "/" && ! -d "$p" ]]; do
		tail="/${p##*/}$tail"
		p="${p%/*}"
		[[ -n "$p" ]] || p="/"
	done
	dir="$(cd -P -- "$p" 2>/dev/null && pwd -P)" || dir="$p"
	[[ "$dir" == "/" ]] && dir=""
	dir="$dir$tail"
	printf '%s' "${dir:-/}"
}

# git_key SOURCE -> host/path of a git or URL source (no ref, no .git); fails for other sources
git_key() {
	local s="$1"
	case "$s" in
	https://* | http://* | ssh://* | git://*) s="${s#*://}" ;;
	git:*) s="${s#git:}" ;;
	*) return 1 ;;
	esac
	if [[ "$s" == git@* ]]; then
		s="${s#git@}"
		s="${s/://}"
	fi
	strip_ref "$s"
}

# source_key SOURCE BASE -> package identity, as Pi compares sources:
# npm:<name>, git:<host>/<path>, or local:<physical path> (relative paths resolve from BASE)
source_key() {
	local k
	if [[ "$1" == npm:* ]]; then
		strip_ref "$1"
	elif k="$(git_key "$1")"; then
		printf 'git:%s' "$k"
	elif is_local_source "$1"; then
		printf 'local:%s' "$(canonical_path "$1" "$2")"
	else
		strip_ref "$1"
	fi
}

# has_this_package: an entry with the same identity as SOURCE. Pi stores local
# sources relative to the agent dir, so entries resolve from AGENT_DIR.
# Sets CONFIGURED_SOURCE to the matching entry as written in settings.json.
CONFIGURED_SOURCE=""
has_this_package() {
	local want line
	CONFIGURED_SOURCE=""
	want="$(source_key "$SOURCE" "$PWD")"
	while IFS= read -r line; do
		[[ -n "$line" ]] || continue
		if [[ "$(source_key "$line" "$AGENT_DIR")" == "$want" ]]; then
			CONFIGURED_SOURCE="$line"
			return 0
		fi
	done <<<"$PACKAGE_SOURCES"
	return 1
}

# Explicit local-shell mode shares Pi's existing source identity checks. It never
# installs npm gentle-pi over the locally registered package.
has_gentle_pi() {
	if [[ -z "$SHELL_SOURCE" ]]; then
		has_npm_package "$GENTLE_PI_SOURCE"
		return
	fi
	local line want
	want="$(source_key "$SHELL_SOURCE" "$PWD")"
	while IFS= read -r line; do
		[[ -n "$line" ]] || continue
		[[ "$(source_key "$line" "$AGENT_DIR")" == "$want" ]] && return 0
	done <<<"$PACKAGE_SOURCES"
	return 1
}

# remove_source -> the configured entry as `pi remove` expects it; a local entry
# is resolved from the agent dir to an absolute physical path.
remove_source() {
	if is_local_source "$CONFIGURED_SOURCE"; then
		canonical_path "$CONFIGURED_SOURCE" "$AGENT_DIR"
	else
		printf '%s' "$CONFIGURED_SOURCE"
	fi
}

# A local source is passed to Pi (install and remove) as an absolute physical path.
if is_local_source "$SOURCE"; then
	SOURCE="$(canonical_path "$SOURCE" "$PWD")"
fi

PI=""
resolve_pi() {
	PI=""
	if [[ -n "${PI_BIN:-}" ]]; then
		if [[ -x "$PI_BIN" ]]; then
			PI="$PI_BIN"
		elif command -v "$PI_BIN" >/dev/null 2>&1; then
			PI="$(command -v "$PI_BIN")"
		fi
		return 0
	fi
	if command -v pi >/dev/null 2>&1; then
		PI="$(command -v pi)"
	elif [[ -x "$HOME/.pi/agent/bin/pi" ]]; then
		PI="$HOME/.pi/agent/bin/pi"
	fi
}

pi_version() {
	{ "$PI" --version 2>/dev/null || true; } | grep -Eo '[0-9]+\.[0-9]+\.[0-9]+' | head -n 1 || true
}

pi_install_guidance() {
	say "Pi was not found (checked PI_BIN, 'pi' on PATH and ~/.pi/agent/bin/pi)."
	say "Install Pi first, then run this command again:"
	say "  curl -fsSL https://pi.dev/install.sh | sh"
	say "  # or: npm install -g --ignore-scripts @earendil-works/pi-coding-agent"
	say "This setup never installs Pi itself."
}

OS_NAME="$(uname -s 2>/dev/null || echo unknown)"
os_supported() { [[ "$OS_NAME" == "Darwin" || "$OS_NAME" == "Linux" ]]; }

SHELL_NAME="$(basename "${SHELL:-unknown}")"
RC_FILE=""
case "$SHELL_NAME" in
zsh) RC_FILE="$HOME/.zshrc" ;;
bash) RC_FILE="$HOME/.bashrc" ;;
esac

rc_has_block() { [[ -n "$RC_FILE" && -f "$RC_FILE" ]] && grep -qxF "$BLOCK_BEGIN" "$RC_FILE"; }

# rc_block_valid -> 0 when the rc file has a balanced block and every balanced
# block contains the exact line BLOCK_LINE (call after rc_markers_ok).
rc_block_valid() {
	rc_has_block || return 1
	[[ "$(awk -v b="$BLOCK_BEGIN" -v e="$BLOCK_END" -v l="$BLOCK_LINE" '
		!open && $0 == b { open = 1; has = 0; n++; next }
		open && $0 == e { open = 0; if (!has) bad = 1; next }
		open && $0 == l { has = 1 }
		END { print (n > 0 && !bad) ? "valid" : "invalid" }
	' "$RC_FILE")" == "valid" ]]
}

# rc_markers_ok -> 1 (and RC_BAD_LINE set) when a begin marker has no end marker
RC_BAD_LINE=""
rc_markers_ok() {
	RC_BAD_LINE=""
	[[ -n "$RC_FILE" && -f "$RC_FILE" ]] || return 0
	RC_BAD_LINE="$(awk -v b="$BLOCK_BEGIN" -v e="$BLOCK_END" '
		open && $0 == b { bad = open; exit }
		!open && $0 == b { open = NR; next }
		open && $0 == e { open = 0 }
		END { if (bad) print bad; else if (open) print open }
	' "$RC_FILE")"
	[[ -z "$RC_BAD_LINE" ]]
}

rc_markers_error() {
	fail "$RC_FILE: '$BLOCK_BEGIN' at line $RC_BAD_LINE has no matching '$BLOCK_END'; fix the file by hand."
}

manual_shell_instructions() {
	say "Your shell ($SHELL_NAME) is not supported automatically. Add this to its startup file:"
	say "  $BLOCK_BEGIN"
	say "  $BLOCK_LINE"
	say "  $BLOCK_END"
}

DUPLICATES=()
find_duplicates() {
	DUPLICATES=()
	local name
	for name in $DUPLICATE_NAMES; do
		if [[ -e "$AGENT_DIR/extensions/$name" || -L "$AGENT_DIR/extensions/$name" ]]; then
			DUPLICATES+=("$AGENT_DIR/extensions/$name")
		fi
	done
}

# confirm PROMPT -> 0 when confirmed; refuses on non-interactive stdin without --yes
confirm() {
	[[ "$ASSUME_YES" -eq 1 ]] && return 0
	if [[ ! -t 0 ]]; then
		say "Refusing to continue: stdin is not a terminal. Re-run with --yes to confirm."
		return 1
	fi
	local answer=""
	printf '%s [y/N] ' "$1"
	read -r answer || true
	case "$answer" in
	y | Y | yes | YES | Yes) return 0 ;;
	esac
	say "Aborted; nothing was changed."
	return 1
}

# ------------------------------------------------------------- shared plan

PLAN=()
PLAN_BACKUP=0
PLAN_GENTLE_PI=0
PLAN_MIGRATE=0
PLAN_INSTALL=0
PLAN_RC=0

build_plan() {
	PLAN=()
	PLAN_BACKUP=0 PLAN_GENTLE_PI=0 PLAN_MIGRATE=0 PLAN_INSTALL=0 PLAN_RC=0
	load_package_sources
	find_duplicates
	has_gentle_pi || PLAN_GENTLE_PI=1
	has_this_package || PLAN_INSTALL=1
	[[ ${#DUPLICATES[@]} -gt 0 ]] && PLAN_MIGRATE=1
	# PLAN_RC: 1 = add the block, 2 = repair a block without BLOCK_LINE
	if [[ -n "$RC_FILE" ]]; then
		if ! rc_has_block; then
			PLAN_RC=1
		elif ! rc_block_valid; then
			PLAN_RC=2
		fi
	fi
	# PLAN_BACKUP: 1 = copy settings.json, 2 = record that there was none
	if [[ $((PLAN_GENTLE_PI + PLAN_INSTALL)) -gt 0 && ! -e "$BACKUP_FILE" && ! -e "$NO_BACKUP_MARKER" ]]; then
		if [[ -f "$SETTINGS_FILE" ]]; then
			PLAN_BACKUP=1
		elif [[ ! -e "$SETTINGS_FILE" && ! -L "$SETTINGS_FILE" ]]; then
			PLAN_BACKUP=2
		fi
	fi

	[[ "$PLAN_BACKUP" -eq 1 ]] && PLAN+=("Back up $SETTINGS_FILE to $BACKUP_FILE")
	[[ "$PLAN_BACKUP" -eq 2 ]] && PLAN+=("Record that no settings.json existed before apply: create $NO_BACKUP_MARKER")
	[[ "$PLAN_GENTLE_PI" -eq 1 ]] && PLAN+=("Install gentle-pi: pi install $GENTLE_PI_SOURCE")
	# This package is installed before local copies are moved, so a failed
	# install never leaves the user without them.
	[[ "$PLAN_INSTALL" -eq 1 ]] && PLAN+=("Install this package: pi install $SOURCE")
	if [[ "$PLAN_MIGRATE" -eq 1 ]]; then
		local d
		for d in "${DUPLICATES[@]}"; do
			PLAN+=("Move local duplicate $d to $AGENT_DIR/pi-gentle-tweaks-migrated-<timestamp>/")
		done
	fi
	[[ "$PLAN_RC" -eq 1 ]] && PLAN+=("Add '$BLOCK_LINE' block to $RC_FILE")
	[[ "$PLAN_RC" -eq 2 ]] && PLAN+=("Repair the pi-gentle-tweaks block in $RC_FILE (content: '$BLOCK_LINE')")
	if [[ ${#PLAN[@]} -gt 0 ]]; then PLAN+=("Restart pi to load the changes"); fi
	return 0
}

print_plan() {
	say ""
	say "PLAN (what ./setup.sh apply would do):"
	if [[ ${#PLAN[@]} -eq 0 ]]; then
		say "  (nothing to do - already applied)"
	else
		local i=1 step
		for step in "${PLAN[@]}"; do
			say "  $i. $step"
			i=$((i + 1))
		done
	fi
	if [[ -z "$RC_FILE" ]]; then
		say "  Manual step: add '$BLOCK_LINE' to your $SHELL_NAME startup file (shell not supported automatically)."
	fi
}

# ----------------------------------------------------------------- doctor

cmd_doctor() {
	local problems=0 v

	say "pi-gentle-tweaks doctor (read-only; nothing is changed)"
	say ""

	if os_supported; then
		ok "OS: $OS_NAME (supported)"
	else
		fail "OS: $OS_NAME is not supported (macOS and Linux only)"
		problems=1
	fi

	if [[ -n "$JSON_TOOL" ]]; then
		ok "JSON reader: $JSON_TOOL"
	else
		fail "JSON reader: neither node nor python3 found (one is required)"
		problems=1
	fi

	resolve_pi
	if [[ -n "$PI" ]]; then
		v="$(pi_version)"
		if [[ "$v" == "$TESTED_PI_VERSION" ]]; then
			ok "Pi: $PI (version $v)"
		else
			warn "Pi: $PI (version ${v:-unknown}; tested with $TESTED_PI_VERSION)"
		fi
	else
		fail "Pi: not found"
		pi_install_guidance
		problems=1
	fi

	ok "Agent dir: $AGENT_DIR"
	if [[ ! -f "$SETTINGS_FILE" ]]; then
		warn "settings.json: not found at $SETTINGS_FILE (pi install creates it)"
	elif json_valid "$SETTINGS_FILE"; then
		ok "settings.json: valid JSON"
	else
		fail "settings.json: invalid JSON at $SETTINGS_FILE (fix it before apply)"
		problems=1
	fi

	if [[ -e "$NO_BACKUP_MARKER" ]]; then
		info "settings backup: not needed, no settings.json existed before apply ($NO_BACKUP_MARKER)"
	elif [[ -e "$BACKUP_FILE" ]]; then
		info "settings backup: $BACKUP_FILE exists"
	else
		info "settings backup: none yet"
	fi

	load_package_sources
	if has_gentle_pi; then
		ok "gentle-pi: configured in settings.json"
	else
		warn "gentle-pi: not configured (apply installs $GENTLE_PI_SOURCE)"
	fi
	if [[ -f "$GENTLE_PI_DIR/package.json" ]]; then
		v="$(json_version "$GENTLE_PI_DIR/package.json" || true)"
		if [[ "$v" == "$TESTED_GENTLE_PI_VERSION" ]]; then
			ok "gentle-pi: installed (version $v)"
		else
			warn "gentle-pi: installed (version ${v:-unknown}; tested with $TESTED_GENTLE_PI_VERSION)"
		fi
	else
		info "gentle-pi: not installed under $GENTLE_PI_DIR"
	fi
	if has_npm_package "$GENTLE_ENGRAM_SOURCE"; then
		info "gentle-engram: configured"
	else
		info "gentle-engram: not configured (optional)"
	fi

	if has_this_package; then
		ok "pi-gentle-tweaks: already configured in settings.json"
	else
		info "pi-gentle-tweaks: not installed"
	fi

	find_duplicates
	if [[ ${#DUPLICATES[@]} -gt 0 ]]; then
		local d
		for d in "${DUPLICATES[@]}"; do
			warn "local duplicate copy: $d (apply moves it to a migration backup)"
		done
	else
		ok "no local duplicate copies in $AGENT_DIR/extensions"
	fi

	if [[ -n "$RC_FILE" ]]; then
		if ! rc_markers_ok; then
			rc_markers_error
			problems=1
		elif rc_block_valid; then
			ok "shell: $SHELL_NAME, block present in $RC_FILE"
		elif rc_has_block; then
			warn "shell: $SHELL_NAME, block in $RC_FILE does not contain '$BLOCK_LINE' (apply repairs it)"
		else
			info "shell: $SHELL_NAME, block missing in $RC_FILE"
		fi
	else
		warn "shell: $SHELL_NAME not supported automatically (zsh and bash only)"
		manual_shell_instructions
	fi

	if [[ ! -e "$CONFIG_FILE" ]]; then
		ok "user config: $CONFIG_FILE absent (defaults apply)"
	elif json_valid "$CONFIG_FILE"; then
		ok "user config: $CONFIG_FILE valid JSON"
	else
		warn "user config: $CONFIG_FILE is invalid JSON (defaults are used)"
	fi

	build_plan
	print_plan

	if [[ "$problems" -ne 0 ]]; then
		say ""
		say "doctor found problems; fix them before running apply."
		return 1
	fi
	return 0
}

# ------------------------------------------------------------------ apply

timestamp() { date +%Y%m%d-%H%M%S; }

append_rc_block() {
	# Appending (>>) follows symlinked rc files instead of replacing them.
	if [[ -s "$RC_FILE" ]] && [[ -n "$(tail -c 1 "$RC_FILE")" ]]; then
		printf '\n' >>"$RC_FILE"
	fi
	printf '%s\n%s\n%s\n' "$BLOCK_BEGIN" "$BLOCK_LINE" "$BLOCK_END" >>"$RC_FILE"
}

# rc_has_outside_content -> 0 when the rc file has a line outside every balanced block
rc_has_outside_content() {
	local line open=0
	while IFS= read -r line || [[ -n "$line" ]]; do
		if [[ "$open" -eq 1 ]]; then
			[[ "$line" == "$BLOCK_END" ]] && open=0
		elif [[ "$line" == "$BLOCK_BEGIN" ]]; then
			open=1
		else
			return 0
		fi
	done <"$RC_FILE"
	return 1
}

rc_rewrite_error() {
	fail "$RC_FILE: could not rewrite the pi-gentle-tweaks block ($1); the file was left unchanged."
}

# rewrite_rc MODE AWK-PROGRAM: rewrite the rc file through AWK-PROGRAM (variables
# b, e and l are the markers and BLOCK_LINE). MODE "repair" always produces output;
# MODE "remove" may produce an empty file only when the rc holds nothing but blocks.
# Every step is checked explicitly (errexit may be disabled by the caller): on any
# failure the rc file is not written, an error is printed and 1 is returned.
rewrite_rc() {
	local mode="$1" program="$2" tmp=""
	if ! tmp="$(mktemp "${TMPDIR:-/tmp}/pi-gentle-tweaks-rc.XXXXXX" 2>/dev/null)" || [[ -z "$tmp" || ! -f "$tmp" ]]; then
		rc_rewrite_error "mktemp failed"
		return 1
	fi
	if ! awk -v b="$BLOCK_BEGIN" -v e="$BLOCK_END" -v l="$BLOCK_LINE" "$program" "$RC_FILE" >"$tmp"; then
		rm -f "$tmp"
		rc_rewrite_error "awk failed"
		return 1
	fi
	if [[ ! -s "$tmp" ]] && { [[ "$mode" == "repair" ]] || rc_has_outside_content; }; then
		rm -f "$tmp"
		rc_rewrite_error "awk produced no output"
		return 1
	fi
	# Write in place so a symlinked rc file stays a symlink.
	if ! cat "$tmp" >"$RC_FILE"; then
		fail "$RC_FILE: writing the rewritten file failed; it may be incomplete. The rewritten content is kept in $tmp."
		return 1
	fi
	rm -f "$tmp"
	return 0
}

# repair_rc_block: replace the content of every balanced block that lacks the exact
# BLOCK_LINE with BLOCK_LINE; valid blocks (and any user lines in them) stay as they are.
repair_rc_block() {
	# shellcheck disable=SC2016 # awk program, expanded by awk
	rewrite_rc repair '
		!open && $0 == b { open = 1; has = 0; n = 0; buf[++n] = $0; next }
		open && $0 == e {
			open = 0
			if (has) { for (i = 1; i <= n; i++) print buf[i]; print }
			else { print b; print l; print }
			next
		}
		open { if ($0 == l) has = 1; buf[++n] = $0; next }
		{ print }
	'
}

cmd_apply() {
	if ! os_supported; then
		fail "OS $OS_NAME is not supported (macOS and Linux only)."
		return 1
	fi
	if [[ -z "$JSON_TOOL" ]]; then
		fail "node or python3 is required to read JSON files."
		return 1
	fi
	resolve_pi
	if [[ -z "$PI" ]]; then
		pi_install_guidance
		return 1
	fi
	if [[ -f "$SETTINGS_FILE" ]] && ! json_valid "$SETTINGS_FILE"; then
		fail "$SETTINGS_FILE is invalid JSON; fix it before apply."
		return 1
	fi
	if ! rc_markers_ok; then
		rc_markers_error
		return 1
	fi

	build_plan
	print_plan
	if [[ ${#PLAN[@]} -eq 0 ]]; then
		say ""
		say "Already applied; nothing to do."
		return 0
	fi
	say ""
	confirm "Apply this plan?" || return 1

	if [[ "$PLAN_BACKUP" -eq 1 ]]; then
		# Keep the mode but stamp the backup with the time it was taken.
		cp -p "$SETTINGS_FILE" "$BACKUP_FILE"
		touch "$BACKUP_FILE"
		say "Backed up settings.json to $BACKUP_FILE"
	elif [[ "$PLAN_BACKUP" -eq 2 ]]; then
		mkdir -p "$AGENT_DIR"
		: >"$NO_BACKUP_MARKER"
		say "No settings.json existed; recorded that in $NO_BACKUP_MARKER"
	fi

	local kept=""
	[[ "$PLAN_MIGRATE" -eq 1 ]] && kept=" Local copies in $AGENT_DIR/extensions were not moved."

	if [[ "$PLAN_GENTLE_PI" -eq 1 ]]; then
		say "gentle-pi is missing; running: $PI install $GENTLE_PI_SOURCE"
		if ! "$PI" install "$GENTLE_PI_SOURCE"; then
			fail "pi install $GENTLE_PI_SOURCE failed.$kept"
			return 1
		fi
	fi

	if [[ "$PLAN_INSTALL" -eq 1 ]]; then
		say "Running: $PI install $SOURCE"
		if ! "$PI" install "$SOURCE"; then
			fail "pi install $SOURCE failed.$kept"
			return 1
		fi
	fi

	if [[ "$PLAN_MIGRATE" -eq 1 ]]; then
		local dest d
		dest="$AGENT_DIR/pi-gentle-tweaks-migrated-$(timestamp)"
		[[ -e "$dest" ]] && dest="$dest-$$"
		mkdir -p "$dest"
		for d in "${DUPLICATES[@]}"; do
			mv "$d" "$dest/"
			say "Moved local duplicate $d to $dest/"
		done
	fi

	if [[ "$PLAN_RC" -eq 1 ]]; then
		append_rc_block
		say "Added '$BLOCK_LINE' block to $RC_FILE"
	elif [[ "$PLAN_RC" -eq 2 ]]; then
		repair_rc_block || return 1
		say "Repaired the pi-gentle-tweaks block in $RC_FILE"
	fi
	if [[ -z "$RC_FILE" ]]; then
		manual_shell_instructions
	fi

	say ""
	say "Done. Restart pi (and open a new shell) to load the changes."
	return 0
}

# ----------------------------------------------------------------- verify

VERIFY_FAILED=0
check() {
	if [[ "$1" -eq 0 ]]; then
		say "PASS $2"
	else
		say "FAIL $2"
		VERIFY_FAILED=1
	fi
}

cmd_verify() {
	VERIFY_FAILED=0
	local r

	resolve_pi
	[[ -n "$PI" ]] && r=0 || r=1
	check "$r" "Pi found"

	[[ -f "$SETTINGS_FILE" ]] && json_valid "$SETTINGS_FILE" && r=0 || r=1
	check "$r" "settings.json is valid JSON"

	if [[ -e "$NO_BACKUP_MARKER" ]]; then
		check 0 "settings.json backup not needed: no settings.json existed before apply ($NO_BACKUP_MARKER)"
	else
		[[ -f "$BACKUP_FILE" ]] && r=0 || r=1
		check "$r" "settings.json backup exists ($BACKUP_FILE)"
	fi

	load_package_sources
	has_gentle_pi && r=0 || r=1
	check "$r" "gentle-pi configured in settings.json"

	has_this_package && r=0 || r=1
	check "$r" "pi-gentle-tweaks configured in settings.json"

	find_duplicates
	[[ ${#DUPLICATES[@]} -eq 0 ]] && r=0 || r=1
	check "$r" "no local duplicate copies in $AGENT_DIR/extensions"

	if [[ -n "$RC_FILE" ]]; then
		rc_has_block && r=0 || r=1
		check "$r" "GENTLE_PI_SHELL block present in $RC_FILE"
		if [[ "$r" -eq 0 ]]; then
			rc_markers_ok && r=0 || r=1
			check "$r" "GENTLE_PI_SHELL block well-formed in $RC_FILE"
		fi
		if [[ "$r" -eq 0 ]]; then
			rc_block_valid && r=0 || r=1
			check "$r" "GENTLE_PI_SHELL block contains '$BLOCK_LINE' in $RC_FILE"
		fi
	else
		say "SKIP GENTLE_PI_SHELL block ($SHELL_NAME not supported automatically; check manually)"
	fi

	if [[ ! -e "$CONFIG_FILE" ]]; then
		check 0 "user config absent (defaults apply)"
	else
		json_valid "$CONFIG_FILE" && r=0 || r=1
		check "$r" "user config is valid JSON ($CONFIG_FILE)"
	fi

	return "$VERIFY_FAILED"
}

# -------------------------------------------------------------- uninstall

remove_rc_block() {
	# shellcheck disable=SC2016 # awk program, expanded by awk
	rewrite_rc remove '
		$0 == b { skip = 1; next }
		skip && $0 == e { skip = 0; next }
		!skip { print }
	'
}

# file_mtime FILE -> modification time as YYYY-MM-DD HH:MM:SS (GNU or BSD stat)
file_mtime() {
	local t
	if t="$(stat -c '%y' "$1" 2>/dev/null)"; then
		printf '%s' "${t%%.*}"
	elif t="$(stat -f '%Sm' -t '%Y-%m-%d %H:%M:%S' "$1" 2>/dev/null)"; then
		printf '%s' "$t"
	else
		printf 'unknown time'
	fi
}

# resolve_settings_target -> RESTORE_TARGET: the file settings.json finally points
# to, following at most MAX_SYMLINK_HOPS links; fails on a cycle or longer chain.
RESTORE_TARGET=""
resolve_settings_target() {
	local target="$SETTINGS_FILE" link hops=0
	while [[ -L "$target" ]]; do
		if [[ "$hops" -ge "$MAX_SYMLINK_HOPS" ]]; then
			return 1
		fi
		hops=$((hops + 1))
		link="$(readlink "$target")"
		case "$link" in
		/*) target="$link" ;;
		*) target="$(dirname "$target")/$link" ;;
		esac
	done
	RESTORE_TARGET="$target"
}

cmd_uninstall() {
	local status=0 restore="" remove="" mtime="" planned_target=""

	if ! rc_markers_ok; then
		rc_markers_error
		return 1
	fi
	# restore: "none" (no settings.json existed before apply), "backup" or "missing"
	if [[ "$RESTORE_SETTINGS" -eq 1 ]]; then
		if [[ -e "$NO_BACKUP_MARKER" ]]; then
			restore="none"
		elif [[ -f "$BACKUP_FILE" ]]; then
			restore="backup"
			if ! resolve_settings_target; then
				fail "$SETTINGS_FILE: symlink chain is cyclic or longer than $MAX_SYMLINK_HOPS links; nothing was changed."
				return 1
			fi
			planned_target="$RESTORE_TARGET"
			mtime="$(file_mtime "$BACKUP_FILE")"
		else
			restore="missing"
		fi
	fi
	resolve_pi
	load_package_sources
	say "Uninstall plan:"
	if has_this_package; then
		remove="$(remove_source)"
		say "  - Run: pi remove $remove"
	else
		say "  - $SOURCE is not configured in settings.json (pi remove is skipped; exits 1)"
	fi
	if rc_has_block; then
		say "  - Remove the pi-gentle-tweaks block from $RC_FILE"
	fi
	case "$restore" in
	none) say "  - settings.json: nothing to restore (no settings.json existed before apply)" ;;
	backup)
		say "  - Restore $SETTINGS_FILE from $BACKUP_FILE (backup taken $mtime)"
		warn "Restoring discards every change made to settings.json since $mtime (by you, Pi or other packages)."
		;;
	missing) say "  - Restore $SETTINGS_FILE from $BACKUP_FILE (no backup found)" ;;
	esac
	say ""
	confirm "Uninstall?" || return 1

	if [[ -n "$remove" ]]; then
		if [[ -z "$PI" ]]; then
			fail "Pi not found; cannot run pi remove $remove."
			status=1
		else
			say "Running: $PI remove $remove"
			if ! "$PI" remove "$remove"; then
				fail "pi remove $remove failed."
				status=1
			fi
		fi
	else
		fail "$SOURCE is not configured in settings.json; nothing to remove with pi remove."
		status=1
	fi

	if rc_has_block; then
		if remove_rc_block; then
			say "Removed the pi-gentle-tweaks block from $RC_FILE"
		else
			status=1
		fi
	elif [[ -n "$RC_FILE" ]]; then
		say "No pi-gentle-tweaks block in $RC_FILE"
	else
		say "Remove the '$BLOCK_LINE' block from your $SHELL_NAME startup file manually."
	fi

	if [[ "$restore" == "none" ]]; then
		say "No settings.json existed before apply ($NO_BACKUP_MARKER); nothing to restore, settings.json is left as it is."
	elif [[ "$restore" == "backup" ]]; then
		# pi remove may have rewritten settings.json: resolve its chain again.
		if ! resolve_settings_target; then
			fail "$SETTINGS_FILE: symlink chain is cyclic or longer than $MAX_SYMLINK_HOPS links after pi remove; settings.json was not restored."
			status=1
		else
			if [[ "$RESTORE_TARGET" != "$planned_target" ]]; then
				warn "$SETTINGS_FILE changed during pi remove: it now resolves to $RESTORE_TARGET (was $planned_target); restoring onto the current target."
			fi
			# Write through a symlinked settings.json (e.g. dotfile managers): replace the real target.
			cp -p "$BACKUP_FILE" "$RESTORE_TARGET.pi-gentle-tweaks.tmp"
			mv "$RESTORE_TARGET.pi-gentle-tweaks.tmp" "$RESTORE_TARGET"
			say "Restored $SETTINGS_FILE from $BACKUP_FILE (backup taken $mtime)"
		fi
	elif [[ "$restore" == "missing" ]]; then
		fail "No backup at $BACKUP_FILE; settings.json was not restored."
		status=1
	elif [[ -f "$BACKUP_FILE" && ! -e "$NO_BACKUP_MARKER" ]]; then
		say "settings.json backup kept at $BACKUP_FILE (restore with: ./setup.sh uninstall --restore-settings)"
	fi

	local m found=0
	for m in "$AGENT_DIR"/pi-gentle-tweaks-migrated-*; do
		[[ -e "$m" ]] || continue
		[[ "$found" -eq 0 ]] && say "Migrated backups are kept (never deleted):"
		found=1
		say "  $m"
	done

	say ""
	say "Restart pi to apply the changes."
	return "$status"
}

case "$COMMAND" in
doctor) cmd_doctor ;;
apply) cmd_apply ;;
verify) cmd_verify ;;
uninstall) cmd_uninstall ;;
esac

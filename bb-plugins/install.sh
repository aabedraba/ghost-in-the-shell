#!/usr/bin/env bash
# Install each bb plugin in this folder into the bb on this machine. On the
# Mac, the script runs again on the Unikraft Cloud machine of the Mac.
#
#   bb-plugins/install.sh                 install each plugin that bb does not load from here
#   bb-plugins/install.sh --since <rev>   also reload each plugin that changed after <rev>
#   bb-plugins/install.sh --dry-run       print what would change, touch nothing
#
# The git hooks in githooks/ run this with --since ORIG_HEAD after a pull.
# Idempotent. A failure in one plugin does not stop the others.
set -uo pipefail

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
REPO="$(dirname "$DIR")"
DRY=0
SINCE=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --dry-run) DRY=1 ;;
    --since) SINCE="${2:?--since needs a revision}"; shift ;;
    *) printf 'unknown argument: %s\n' "$1" >&2; exit 2 ;;
  esac
  shift
done

info() { printf '  %s\n' "$*"; }
run() {
  if [[ $DRY -eq 1 ]]; then
    printf '  would run: %s\n' "$*"
  else
    "$@"
  fi
}

if ! command -v bb >/dev/null 2>&1; then
  info "skip: bb is not on PATH"
  exit 0
fi

# bb loads a path plugin from its folder on each load. A linked worktree can
# go away, and then bb loses the plugin, so only the main checkout installs.
git_dir="$(git -C "$REPO" rev-parse --absolute-git-dir 2>/dev/null || true)"
common_dir="$(cd "$REPO" && cd "$(git rev-parse --git-common-dir 2>/dev/null || echo .)" && pwd -P)"
if [[ -n "$git_dir" && "$(cd "$git_dir" && pwd -P)" != "$common_dir" ]]; then
  info "skip: $REPO is a linked worktree, and only the main checkout installs bb plugins"
  exit 0
fi

# On the Mac, `bb` outside a bb thread talks to the old local server, which
# does not answer. The bb server of the Mac runs on its Unikraft Cloud machine,
# and mutagen syncs this repository, with .git, to the same path there. So the
# Mac runs this script on the machine, where `bb` answers.
on_machine() {
  local host="" session="" args=()
  read -r host session < <(
    source "$REPO/ukc/common.sh" >/dev/null 2>&1 || exit 0
    for entry in "${UKC_SYNC[@]}"; do
      read -r name _ path <<<"$entry"
      if [[ "$REPO/" == "$path/"* ]]; then
        printf '%s %s\n' "$UKC_SSH_ALIAS" "$name"
        break
      fi
    done
  )
  if [[ -z "$host" ]]; then
    info "skip: bb does not answer, and no Unikraft Cloud machine of this Mac syncs $REPO"
    return
  fi
  if ! ssh -n -o BatchMode=yes -o ConnectTimeout=10 "$host" true >/dev/null 2>&1; then
    info "skip: bb does not answer, and 'ssh $host' does not connect"
    return
  fi
  # A pull changes the files on the Mac first. The flush waits until the
  # machine has them, so that a reload there loads the new code.
  if [[ $DRY -eq 1 ]]; then
    info "would run: mutagen sync flush $session"
  elif ! mutagen sync flush "$session" >/dev/null 2>&1; then
    info "skip: 'mutagen sync flush $session' failed, so $host can have old files"
    return
  fi
  [[ $DRY -eq 1 ]] && args+=(--dry-run)
  [[ -n "$SINCE" ]] && args+=(--since "$SINCE")
  info "bb does not answer, so run on $host"
  ssh -n -o BatchMode=yes "$host" "$(printf '%q ' "$DIR/install.sh" ${args[@]+"${args[@]}"})" 2>&1 | sed 's/^/  /'
}

if ! installed="$(bb plugin list --json 2>/dev/null)"; then
  if [[ "$(uname -s)" == Darwin ]]; then
    on_machine
  else
    info "skip: bb does not answer, so start bb and run bb-plugins/install.sh"
  fi
  exit 0
fi

changed() { # changed <path>: true if <path> changed between $SINCE and HEAD
  [[ -n "$SINCE" ]] || return 1
  ! git -C "$REPO" diff --quiet "$SINCE" HEAD -- "$1" 2>/dev/null
}

for dir in "$DIR"/*/; do
  dir="${dir%/}"
  name="$(basename "$dir")"
  jq -e '.bb | type == "object"' "$dir/package.json" >/dev/null 2>&1 || continue

  if [[ ! -d "$dir/node_modules" ]] || changed "$dir/package.json" || changed "$dir/nub.lock"; then
    info "deps $name"
    if [[ $DRY -eq 1 ]]; then
      info "would run: (cd $dir && nub install)"
    else
      (cd "$dir" && nub install 2>&1 | sed 's/^/    /') || { info "fail $name: nub install"; continue; }
    fi
  fi

  id="$(jq -r --arg s "path:$dir" '.plugins[] | select(.source == $s) | .id' <<<"$installed" | head -1)"
  if [[ -z "$id" ]]; then
    info "install $name"
    run bb plugin install "$dir" --yes 2>&1 | sed 's/^/    /' || info "fail $name: bb plugin install"
  elif changed "$dir"; then
    info "reload $id"
    run bb plugin reload "$id" 2>&1 | sed 's/^/    /' || info "fail $id: bb plugin reload"
  else
    info "ok   $id"
  fi
done

# A plugin that bb loads from a folder under this one that is gone. Removal
# deletes the plugin settings, so this only reports it.
jq -r --arg d "path:$DIR/" '.plugins[] | select(.source | startswith($d)) | "\(.id)\t\(.source)"' <<<"$installed" |
  while IFS=$'\t' read -r id source; do
    [[ -d "${source#path:}" ]] || info "gone $id: its folder is deleted, so run 'bb plugin remove $id'"
  done
exit 0

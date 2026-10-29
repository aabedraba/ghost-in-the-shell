#!/usr/bin/env bash
# Start the mutagen sessions between the Mac and the trial machine:
#   remote-dev                      ~/github/unikraft-cloud, from mutagen.yml
#   remote-dev-ghost-in-the-shell   this repository, from
#                                   mutagen-ghost-in-the-shell.yml
#
#   ukc/sync.sh           create each session that does not exist
#   ukc/sync.sh status    show the sessions
#
# The owner and the modes apply to beta only. mutagen creates a file with
# mode 0600 and a directory with mode 0700 unless told otherwise, and git
# tools on the machine want the usual 0644 and 0755.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/common.sh"

if [[ "${1:-}" == status ]]; then
  exec mutagen sync list "$UKC_NAME" "$UKC_KIT_SESSION"
fi

# session <name> <configuration file> <path>
session() {
  if mutagen sync list "$1" >/dev/null 2>&1; then
    echo "session $1 exists; run 'mutagen sync monitor $1' to watch it"
    return
  fi
  mutagen sync create \
    --name "$1" \
    --configuration-file "$2" \
    --default-owner-beta agent \
    --default-group-beta agent \
    --default-file-mode-beta 0644 \
    --default-directory-mode-beta 0755 \
    "$3" "agent@$UKC_SSH_ALIAS:$3"
}

session "$UKC_NAME" "$ukc_dir/mutagen.yml" "$UKC_WORKSPACE"
session "$UKC_KIT_SESSION" "$ukc_dir/mutagen-ghost-in-the-shell.yml" "$UKC_KIT_REPO"

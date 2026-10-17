#!/usr/bin/env bash
# Start the mutagen session between the Mac folder and the trial machine.
#
#   ukc/sync.sh           create the session, or report that it exists
#   ukc/sync.sh status    show the session
#
# The owner and the modes apply to beta only. mutagen creates a file with
# mode 0600 and a directory with mode 0700 unless told otherwise, and git
# tools on the machine want the usual 0644 and 0755.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/common.sh"

if [[ "${1:-}" == status ]]; then
  exec mutagen sync list "$UKC_NAME"
fi

if mutagen sync list "$UKC_NAME" >/dev/null 2>&1; then
  echo "session $UKC_NAME exists; run 'mutagen sync monitor $UKC_NAME' to watch it"
  exit 0
fi

mutagen sync create \
  --name "$UKC_NAME" \
  --configuration-file "$ukc_dir/mutagen.yml" \
  --default-owner-beta agent \
  --default-group-beta agent \
  --default-file-mode-beta 0644 \
  --default-directory-mode-beta 0755 \
  "$UKC_WORKSPACE" "agent@$UKC_NAME:$UKC_WORKSPACE"

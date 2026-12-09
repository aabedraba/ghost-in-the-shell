#!/bin/bash
# Copy the Claude Code state out of ssh machines and the host into
# $CLAUDE_HISTORY_DIR/live/, then rebuild $CLAUDE_HISTORY_DIR/claude-history.db.
#
#   backup.sh
#
# $CLAUDE_HISTORY_SSH names the machines as ssh aliases. Set it to the empty
# string to skip them.
#
# Extraction only adds and replaces files, and never deletes one. So a
# transcript that Claude Code removes from a machine stays in live/.
set -uo pipefail
# launchd starts the job with a minimal PATH, which does not hold Homebrew.
PATH=/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:$PATH
HERE="$(cd "$(dirname "$0")" && pwd)"
DATA="${CLAUDE_HISTORY_DIR:-$HOME/backups/claude}"
# The default is the ssh alias of the Unikraft Cloud machine of this Mac.
SSH_HOSTS="${CLAUDE_HISTORY_SSH-$(source "$HERE/../../ukc/common.sh" >/dev/null 2>&1 && printf '%s' "$UKC_SSH_ALIAS")}"
OUT="$DATA/live/extracted"
mkdir -p "$OUT"
echo "== $(date '+%F %T') backup"

collect='
  cd /home/agent || exit 1
  set --
  for p in .claude/projects .claude/history.jsonl .claude/plans .claude/file-history .claude.json; do
    [ -e "$p" ] && set -- "$@" "$p"
  done
  tar -cf - "$@"'

# The Unikraft Cloud machine keeps ~/.claude on its root volume. A new image
# keeps the volume, but if someone deletes the volume, only this copy stays.
for host in $SSH_HOSTS; do
  mkdir -p "$OUT/$host"
  if ssh -o BatchMode=yes -o ConnectTimeout=20 -o Compression=yes "$host" sh -s <<<"$collect" 2>"$OUT/$host.log" |
      tar -xf - -C "$OUT/$host" 2>>"$OUT/$host.log"; then
    echo "   ok   $host (ssh)"
  else
    echo "   FAIL $host (ssh): $(tail -1 "$OUT/$host.log")"
  fi
done

mkdir -p "$OUT/host/.claude"
rsync -a "$HOME/.claude/projects" "$HOME/.claude/history.jsonl" "$OUT/host/.claude/" && echo "   ok   host"

python3 "$HERE/build-index.py" "$DATA"

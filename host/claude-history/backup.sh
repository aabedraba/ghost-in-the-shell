#!/bin/bash
# Copy the Claude Code state out of sandboxes, ssh machines, and the host into
# $CLAUDE_HISTORY_DIR/live/, then rebuild $CLAUDE_HISTORY_DIR/claude-history.db.
#
#   backup.sh              running sandboxes, plus $CLAUDE_HISTORY_SANDBOX
#   backup.sh NAME...      only the sandboxes you name
#   backup.sh --all        every sandbox, which starts each stopped one
#
# Each mode also copies the machines that $CLAUDE_HISTORY_SSH names as ssh
# aliases. Set it to the empty string to skip them.
#
# Extraction only adds and replaces files, and never deletes one. So a
# transcript that Claude Code removes from a sandbox stays in live/.
set -uo pipefail
# launchd starts the job with a minimal PATH, which does not hold sbx.
PATH=/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:$PATH
HERE="$(cd "$(dirname "$0")" && pwd)"
DATA="${CLAUDE_HISTORY_DIR:-$HOME/backups/claude}"
ALWAYS="${CLAUDE_HISTORY_SANDBOX:-claude-unikraft-cloud}"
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

list=$(sbx ls 2>/dev/null | awk 'NR>1 {print $1, $3}')
if [[ "${1:-}" == "--all" ]]; then
  names=$(awk '{print $1}' <<<"$list")
elif (( $# )); then
  names="$*"
else
  names=$( { awk '$2=="running" {print $1}' <<<"$list"; echo "$ALWAYS"; } | sort -u)
fi

for name in $names; do
  status=$(awk -v n="$name" '$1==n {print $2}' <<<"$list")
  if [[ -z "$status" ]]; then echo "   skip $name: no such sandbox"; continue; fi
  mkdir -p "$OUT/$name"
  if sbx exec "$name" -- sh -c "$collect" </dev/null 2>"$OUT/$name.log" |
      tar -xf - -C "$OUT/$name" 2>>"$OUT/$name.log"; then
    echo "   ok   $name ($status)"
  else
    echo "   FAIL $name ($status): $(tail -1 "$OUT/$name.log")"
  fi
  if [[ "$status" == stopped ]]; then sbx stop "$name" >/dev/null 2>&1 </dev/null; fi
done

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

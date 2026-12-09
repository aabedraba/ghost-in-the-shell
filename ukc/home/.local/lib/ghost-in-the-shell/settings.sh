#!/bin/sh
# Merge the attribution and cleanupPeriodDays settings into
# ~/.claude/settings.json.
#
# The settings cannot ship as a file, because Claude Code and `claude plugin
# install` also write settings.json, and a shipped file replaces their keys.
# The merge keeps every other key, so the image build and push-home.sh can
# both run it again with no harm.
#
# `commit` and `pr` must be the empty string, not `false`. Claude Code types
# each one as the attribution text, and the managed settings schema rejects a
# boolean.
#
# Claude Code deletes transcripts after 30 days by default, and a transcript
# on the machine has no other copy until host/claude-history/backup.sh runs.
# The minimum value is 1, so 36500 days is the way to keep them.
set -e
d=/home/agent/.claude
f="$d/settings.json"
mkdir -p "$d"
[ -s "$f" ] || printf '{}' > "$f"
t="$d/.settings.json.tmp"
jq '. + {attribution: {commit: "", pr: "", sessionUrl: false}, cleanupPeriodDays: 36500}' "$f" > "$t"
mv "$t" "$f"

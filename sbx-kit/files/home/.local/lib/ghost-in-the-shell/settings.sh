#!/bin/sh
# Merge the attribution and cleanupPeriodDays settings into
# ~/.claude/settings.json.
#
# The settings cannot ship as a file. sbx owns settings.json: the claude agent
# spec rewrites the whole file at create time with the theme, the model, and
# the bypassPermissions flags, and a container start can rewrite it again. A
# kit file at that path either loses to that write or replaces those flags.
# So this merge runs at install and at every startup, and it is idempotent.
#
# `commit` and `pr` must be the empty string, not `false`. Claude Code types
# each one as the attribution text, and the managed settings schema rejects a
# boolean.
#
# Claude Code deletes transcripts after 30 days by default, and a sandbox
# transcript has no other copy. The minimum value is 1 and `0` fails
# validation, so 36500 days is the way to keep them.
set -e
d=/home/agent/.claude
f="$d/settings.json"
mkdir -p "$d"
[ -s "$f" ] || printf '{}' > "$f"
t="$d/.settings.json.kit"
jq '. + {attribution: {commit: "", pr: "", sessionUrl: false}, cleanupPeriodDays: 36500}' "$f" > "$t"
mv "$t" "$f"

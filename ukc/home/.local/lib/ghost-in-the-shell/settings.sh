#!/bin/sh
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
h=/home/agent/.local/lib/ghost-in-the-shell/hooks
jq --arg note "sh $h/artifact-pool-note.sh" --arg gate "python3 $h/plan-ref-gate.py" \
  --arg commit "python3 $h/commit-gate.py" '
  def ours: [$note, $gate, $commit];
  def without_ours: map(select(.hooks | all(.command as $c | ours | index($c) | not)));
  . + {attribution: {commit: "", pr: "", sessionUrl: false}, cleanupPeriodDays: 36500}
  | .hooks.SessionStart = ((.hooks.SessionStart // [] | without_ours)
      + [{hooks: [{type: "command", command: $note}]}])
  | .hooks.PreToolUse = ((.hooks.PreToolUse // [] | without_ours)
      + [{matcher: "Bash", hooks: [{type: "command", command: $gate},
          {type: "command", command: $commit}]}])
' "$f" > "$t"
mv "$t" "$f"

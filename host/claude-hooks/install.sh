#!/usr/bin/env bash
# Install on this Mac the Claude Code hooks of the remote dev machine.
#
#   host/claude-hooks/install.sh            apply the changes
#   host/claude-hooks/install.sh --dry-run  print each change, and change nothing
#
# The script is idempotent. A second run gives the same settings.json.
set -euo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
DRY=0
[[ "${1:-}" == "--dry-run" ]] && DRY=1

info() { printf '  %s\n' "$*"; }
run() {
  if [[ $DRY -eq 1 ]]; then
    printf '  would run: %s\n' "$*"
  else
    "$@"
  fi
}

# The scripts are copies, not links. bb removes the worktree of a thread, and
# a link into a removed worktree stops each hook.
src="$REPO/ukc/home/.local/lib/ghost-in-the-shell/hooks"
lib="$HOME/.local/lib/ghost-in-the-shell/hooks"
run mkdir -p "$lib"
for file in "$src"/*; do
  name="$(basename "$file")"
  if cmp -s "$file" "$lib/$name"; then
    info "ok   ~/.local/lib/ghost-in-the-shell/hooks/$name"
  else
    info "copy ~/.local/lib/ghost-in-the-shell/hooks/$name"
    run cp "$file" "$lib/$name"
  fi
done

private_plan_refs="$HOME/.config/ghost-in-the-shell/plan-refs.conf"
if [[ -f "$private_plan_refs" ]]; then
  info "ok   ~/.config/ghost-in-the-shell/plan-refs.conf"
else
  remote_alias="$(source "$REPO/ukc/common.sh" && printf '%s' "$UKC_SSH_ALIAS")"
  tmp="$(mktemp)"
  if ssh -n -o BatchMode=yes -o ConnectTimeout=10 "$remote_alias" \
      cat .config/ghost-in-the-shell/plan-refs.conf > "$tmp" 2>/dev/null; then
    info "copy ~/.config/ghost-in-the-shell/plan-refs.conf from $remote_alias"
    run mkdir -p "$(dirname "$private_plan_refs")"
    run cp "$tmp" "$private_plan_refs"
  else
    info "warn ~/.config/ghost-in-the-shell/plan-refs.conf is missing, and $remote_alias does not give it. plan-ref-gate.py lets each push through."
  fi
  rm -f "$tmp"
fi

settings="$HOME/.claude/settings.json"
note="sh '$lib/artifact-pool-note.sh'"
gate="python3 '$lib/plan-ref-gate.py'"
commit="python3 '$lib/commit-gate.py'"
merged="$(mktemp)"
if [[ -f "$settings" ]]; then cat "$settings"; else printf '{}'; fi \
  | jq --arg note "$note" --arg gate "$gate" --arg commit "$commit" '
    def ours: [$note, $gate, $commit];
    def without_ours: map(select(.hooks | all(.command as $c | ours | index($c) | not)));
    .hooks.SessionStart = ((.hooks.SessionStart // [] | without_ours)
        + [{hooks: [{type: "command", command: $note}]}])
    | .hooks.PreToolUse = ((.hooks.PreToolUse // [] | without_ours)
        + [{matcher: "Bash", hooks: [{type: "command", command: $gate},
            {type: "command", command: $commit}]}])
  ' > "$merged"
if [[ -f "$settings" ]] && cmp -s "$merged" "$settings"; then
  info "ok   SessionStart and PreToolUse hooks in ~/.claude/settings.json"
  rm -f "$merged"
elif [[ $DRY -eq 1 ]]; then
  info "would add the SessionStart and PreToolUse hooks to ~/.claude/settings.json"
  rm -f "$merged"
else
  if [[ -f "$settings" ]]; then
    stamp="$(date +%Y%m%d-%H%M%S)"
    cp "$settings" "$settings.bak-$stamp"
    info "backed up to ~/.claude/settings.json.bak-$stamp"
  fi
  mv "$merged" "$settings"
  info "add  SessionStart and PreToolUse hooks to ~/.claude/settings.json"
fi

#!/bin/sh
# SessionStart hook. Claude Code refuses the Artifact tool in a thread that the
# bb Account Pooler routes, and it does that before a PreToolUse or a
# PostToolUseFailure hook runs. So the agent gets the fix at the start of the
# session.
[ "${CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST:-}" = 1 ] || exit 0
[ -n "${BB_THREAD_ID:-}" ] || exit 0
cat <<NOTE
The Account Pooler routes this bb thread, so the Artifact tool refuses each call with "Artifacts need a claude.ai login". Before you publish an artifact, run \`bb pool bypass $BB_THREAD_ID\`. The bypass starts with the next turn. Finish the other work, tell the user that the page needs one more message, and publish in that turn.
NOTE

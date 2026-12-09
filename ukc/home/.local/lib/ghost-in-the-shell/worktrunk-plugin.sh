#!/bin/sh
# Register worktrunk's marketplace and install its Claude Code plugin.
#
# The plugin carries the `worktrunk` and `wt-switch-create` skills and the
# hooks that mark an active session in `wt list`. `claude plugin install`
# writes extraKnownMarketplaces and enabledPlugins into ~/.claude/settings.json.
# Both claude commands exit 0 when the work is already done, so the script can
# run again with no harm.
#
# The image build runs this script with a minimal PATH that lacks ~/.local/bin,
# where the Claude Code installer puts the claude binary.
set -e
export PATH="/home/agent/.local/bin:/home/agent/.claude/local:$PATH"
command -v claude >/dev/null 2>&1 || { echo "worktrunk: claude is not on PATH" >&2; exit 0; }
claude plugin marketplace add max-sixty/worktrunk >/dev/null || { echo "worktrunk: the marketplace is not reachable" >&2; exit 0; }
claude plugin install worktrunk@worktrunk --scope user --yes >/dev/null

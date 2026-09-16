#!/bin/sh
# Register worktrunk's marketplace and install its Claude Code plugin.
#
# The plugin carries the `worktrunk` and `wt-switch-create` skills and the
# hooks that mark an active session in `wt list`. `claude plugin install`
# writes extraKnownMarketplaces and enabledPlugins into ~/.claude/settings.json,
# a file sbx owns and can rewrite on a container start. So the kit runs this
# at install and at every startup. Both claude commands exit 0 when the work
# is already done.
#
# A startup command runs under `su -s /bin/sh` with a minimal PATH that lacks
# ~/.local/bin, where sbx puts the claude binary. The built-in claude kit
# extends PATH the same way in its own startup command.
set -e
export PATH="/home/agent/.local/bin:/home/agent/.claude/local:$PATH"
command -v claude >/dev/null 2>&1 || { echo "worktrunk: claude is not on PATH" >&2; exit 0; }
claude plugin marketplace add max-sixty/worktrunk >/dev/null || { echo "worktrunk: the marketplace is not reachable" >&2; exit 0; }
claude plugin install worktrunk@worktrunk --scope user --yes >/dev/null

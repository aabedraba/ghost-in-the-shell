---
name: claude-artifacts
description: Lists the artifacts of the user's claude.ai account and opens one in bb. Use when someone asks about their Claude artifacts, wants a link to one, asks which artifacts they have or which were shared with them, or asks about the Claude artifacts plugin, its Artifacts page, or why the list is empty or old.
---

# Claude artifacts

The plugin shows the artifacts of a claude.ai account on the **Artifacts**
page, in a grid of cards. A click on a card opens the artifact in the bb
Browser. The user must sign in to claude.ai in that browser to see it.

## How the plugin gets the list

claude.ai has no public API for artifacts. The plugin runs Claude Code on an
enrolled machine, through the plugin's host entry:

```sh
claude -p --model haiku --setting-sources "" --tools Artifact \
  --allowedTools mcp__claude-artifacts__list_artifacts ...
```

The child gets a short environment with `CLAUDE_CODE_ARTIFACT=1`, so it uses
the claude.ai login of that machine and not a gateway or an API key. It calls
the `list_artifacts` tool of the built-in `claude-artifacts` server, and the
host entry reads the JSON result from the `stream-json` output. A list takes
a few seconds and costs a fraction of a cent of Haiku tokens.

Each machine has its own Claude Code login. On the first list, the server asks
each connected machine and keeps the one with the most artifacts. The page has
a machine selector to change it.

The server keeps the last list. The page asks for a new list when it opens and
the list is older than 10 minutes, and when the user selects **Refresh**.

## Command

```sh
bb claude-artifacts list [--json] [--refresh] [--mine|--shared]
```

`list` prints one line per artifact: owner (`mine` or `shared`), type, time
since the last update, title, and link. `--refresh` lists again first.

## Limits

- The cards show a drawn stand-in, not the real content. claude.ai serves an
  artifact only to a signed-in browser and does not allow an embed.
- When the list is empty, the chosen machine has a different claude.ai login.
  Pick another machine, or run `claude` and `/login` on that machine.
- When Claude Code changes the `list_artifacts` tool or its output, the list
  fails with "claude returned no artifact listing". Check the output of the
  command above by hand.

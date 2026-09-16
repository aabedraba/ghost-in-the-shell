# skills/ holds every skill this repository distributes

Two classes of skill live here, and `skills-lock.json` in the repository root
is the only boundary between them.

**A skill the lock names is upstream's.** The `skills` CLI fetched it, and the
lock records where from and which version. Treat its `SKILL.md` as read-only,
because the next install of that skill replaces the directory. To make it
yours, delete its entry from `skills-lock.json`. After that, nothing overwrites
it, and no automatic update can reach it.

**A skill the lock does not name is mine.** This repository is its upstream.
Edit it freely. Some arrived from another project, such as the writing skills
from PostHog. A vendored skill still counts as mine, because the edit cut its
link to upstream.

## How a skill here reaches an agent

Claude Code does not read this directory. Two routes carry a skill out of it:

- `install.sh` links it into `~/.agents/skills` and `~/.claude/skills`, which
  makes it available in every project on my machines. This is also the only
  route that reaches a `sbx` sandbox.
- `.claude-plugin/plugin.json` ships it to anybody who installs the plugin.

## To add one of mine

Create `<name>/SKILL.md`, then run `./install.sh`.

The `skills` array in `plugin.json` is a separate decision. Add the path only if
somebody else would want the skill. A skill that serves one project stays out
of the array and still reaches my machines through the link.

For the rules a `SKILL.md` must obey, invoke `/writing-for-agents`.

## To add or update an upstream one

```sh
nub dlx skills add <owner>/<repo> -s <skill> -a claude-code -y
./install.sh
```

Repeat `-s` once per skill, because a comma-separated list is rejected. The agent
id is `claude-code`, not `claude`. The CLI writes the pin into `skills-lock.json`
and the files into `../.claude/skills/<name>`, because it has no flag for
another path. `install.sh` then moves the directory here. The same two commands
update a skill, and `git diff` shows what changed upstream before you commit it.

Upstream skills also ship a manifest per agent under `<skill>/agents/*.yaml`.
Claude reads the `SKILL.md` frontmatter instead, so `install.sh` prunes those
files on every run.

## The other directory

`../.claude/skills/` holds the skills about this repository itself. Claude Code
loads that path when it opens this checkout, and `install.sh` never links it
out. A skill in there is useless in any other project.

# skills

Each skill that this repository distributes. `skills-lock.json` in the repository root tells which skills are mine and which come from upstream.

- **A skill that the lock names comes from upstream.** The next `skills add` of that skill replaces its folder, so do not edit it. To make it mine, remove its entry from the lock.
- **A skill that the lock does not name is mine.** Edit it. The writing skills came from PostHog, but my changes cut them off from upstream.

## Add one of mine

Make `<name>/SKILL.md`, then run `./install.sh`. Invoke `/writing-for-agents` for the rules that a `SKILL.md` must obey.

Add the path to the `skills` array in `.claude-plugin/plugin.json` only if another person would want the skill. A skill that is not in the array still gets to my machines.

## Add or update an upstream one

```sh
nub dlx skills add <owner>/<repo> -s <skill> -a claude-code -y
./install.sh
```

The CLI writes the files into `.claude/skills/<name>`, because it has no flag for another path. `install.sh` moves them here. `git diff` shows what changed upstream before you commit it.

Upstream skills also ship a manifest for each agent under `<skill>/agents/*.yaml`. Claude reads the `SKILL.md` frontmatter, so `install.sh` deletes those files on each run.

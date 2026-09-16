# .claude/skills/ holds the skills about this repository

Claude Code reads this path when it opens this checkout, so a skill here loads
as a project skill with no link needed. `install.sh` never links a skill from
here into the global store, because a skill about this repository is useless in
any other project. The location is the whole rule. No list in `install.sh`
names these skills.

To add one, create `<name>/SKILL.md` here. For the rules a `SKILL.md` must obey,
invoke `/writing-for-agents`.

## A directory that appears here after `skills add`

The `skills` CLI writes a project-scoped install into this path, because it has
no flag for another one. `install.sh` moves every directory that
`../../skills-lock.json` names into `../../skills/`. So a third-party skill
passes through here and does not stay. If one is still here, run `./install.sh`.

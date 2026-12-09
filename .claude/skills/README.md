# .claude/skills

The skills about this repository. Claude Code loads them when it opens this checkout. `install.sh` does not link them into the global store, because they are of no use in another project.

To add one, make `<name>/SKILL.md` here.

A project-scoped `skills add` also writes into this folder. `install.sh` moves each folder that `skills-lock.json` names into `skills/`. If a third-party skill is still here, run `./install.sh`.

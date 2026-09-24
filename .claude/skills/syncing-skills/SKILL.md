---
name: syncing-skills
description: >
  Syncs the skills on this machine with this repository, which is the source. Covers the round trip: land what `skills add` wrote into `.claude/skills`, adopt a stray it left in the global store, link the repository back out, refresh the pin, and prove no stray remains.
  Use after `skills add`, after you delete a skill, when `/skills` or `sbx skills ls` lists something this checkout does not hold, when a skill exists in one place but not the other, or when asked to sync, adopt, capture, update, or remove a skill.
  For the rules a `SKILL.md` must obey use `/writing-for-agents`.
---

# Syncing skills

Four words carry the model. `install.sh` prints all four, so the same words name what you read on screen.

- The **source** is this repository. Every skill keeps its real directory in `skills/`, and `skills-lock.json` names the ones that come from upstream.
- A **link** lives in the global store and points here. Never the reverse. `skills add` and `sbx skills import` both need a real directory tree at `~/.agents/skills`, so that path must hold what they expect to find.
- A **stray** is a real directory in a global store that the source does not hold. A global `skills add` creates one. `install.sh` **adopts** it into `skills/`.
- A **landing** is a directory the `skills` CLI wrote into `.claude/skills/` in this checkout. A project-scoped `skills add` creates one, because the CLI has no flag for another path. `install.sh` **lands** it in `skills/` when the lock names it, and it replaces the copy there.

## Steps

1. Run `./install.sh --dry-run`. Read the `land` and `adopt` lines. Each one names a directory about to move into `skills/`.
2. Check each `adopt` line against `~/.agents/.skill-lock.json`. A name that lock holds came from upstream, and the run writes its pin into `skills-lock.json`. A name it does not hold is mine.
3. Run `./install.sh`.
4. Run the two checks under **Done when**. Both must print nothing.
5. For a `land` line, run `git diff HEAD --stat -- skills/<name>`. Empty output means upstream did not move, and there is nothing to read. Otherwise that diff is the upstream change, and it lands in the agent's context the next time the skill loads. Read it before you commit it.
6. For an adopted skill of mine, decide whether `.claude-plugin/plugin.json` lists it. Add the path only if somebody else would want the skill. A skill tied to one project stays out of the array and still reaches my machines through the link.
7. Commit the moved directory and `skills-lock.json` in one commit. The pin and the content it pins belong to the same change.

## Done when

Every entry in `~/.claude/skills` resolves inside this repository, neither global store holds a real directory, `.claude/skills/` holds no directory that the lock names, and the sbx store lists the same names as `skills/`.

```sh
for d in ~/.claude/skills/*; do
  real="$(readlink -f "$d")"
  [[ "$real" == "$PWD"/* ]] || echo "outside the source: $d -> $real"
done
find ~/.agents/skills ~/.claude/skills -maxdepth 1 -mindepth 1 -type d
for d in .claude/skills/*/; do
  jq -e --arg n "$(basename "$d")" '.skills | has($n)' skills-lock.json >/dev/null && echo "landing not moved: $d"
done
diff <(ls -d skills/*/ | xargs -n1 basename | sort) <(sbx skills ls --quiet | sort)
```

Silence from all four is the pass. The first prints a skill the source does not own. The second prints a stray. The third prints a landing. The fourth prints a name the sbx store and `skills/` disagree on.

## Deleting a skill

`sbx skills import` adds and replaces. It never removes. So a deleted skill stays in the sbx store until you remove it by name:

```sh
sbx skills rm --force <name>
```

`--force` is required, because the command asks for confirmation and stdin is not a terminal here. `install.sh` sweeps the dead links in the global stores on its own.

The store holds a full copy of every imported skill, under `~/Library/Application Support/com.docker.sandboxes/sandboxes/agent-skills/<name>`. An untracked skill that vanished from `skills/` can come back from there, as long as nobody ran `sbx skills rm` on it.

A `hold` line in the output is correct and needs no action. It names a skill under `.claude/skills/`, such as this one, which loads here and never enters the global store.

A `sweep` line is also correct. It names a dead link in a global store that pointed at a skill this repository no longer holds.

## To add or update an upstream skill

```sh
nub dlx skills add <owner>/<repo> -s <skill> -a claude-code -y
./install.sh
```

Repeat `-s` once per skill, because a comma-separated list is rejected. The agent id is `claude-code`, not `claude`. The same two commands update a skill that is already pinned.

## Gotchas

- A `SKILL.md` in `skills/` that the lock names belongs to upstream. The next install of that skill replaces the directory, so an edit to it is lost. To make it mine, delete its entry from `skills-lock.json`.
- `--dry-run` cannot show the link result for a directory it has not moved, because the move never happened. Run the dry run again after the apply to read the settled state.
- A second `skills add` of a pinned skill keeps the lock entry in the form it already has. An old `computedHash` entry stays a `computedHash` entry, and the CLI reads both forms, so the mix is not a fault to fix.
- `install.sh` refreshes `skills-lock.json` from the machine lock for the skills the repository lock names. An entry that the machine lock has never seen survives untouched, so a pin from an older machine does not disappear. A skill the repository lock does not name never gets a pin from the machine lock, because a vendored skill keeps its upstream name.

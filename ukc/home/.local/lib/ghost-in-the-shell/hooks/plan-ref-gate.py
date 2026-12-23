#!/usr/bin/env python3
"""PreToolUse hook on Bash: stop a git push that names a private plan.

The config file gives one line for each repository:

    <text in the remote URL> <path that can hold references> <Python regex>

A script error lets the push through, because Claude Code continues after a
hook that fails.
"""
import json
import os
import re
import sys

from pushes import deny, find_pushes, git, may_push, new_commits

CONF = os.path.expanduser("~/.config/ghost-in-the-shell/plan-refs.conf")
OVERRIDE = "PLAN_REFS_CHECKED=1"
MAX_HITS = 20


def load_rules(url):
    rules = []
    try:
        lines = open(CONF, encoding="utf-8").read().splitlines()
    except OSError:
        return rules
    for line in lines:
        parts = line.split(None, 2)
        if len(parts) == 3 and not line.startswith("#") and parts[0] in url:
            rules.append((parts[1], re.compile(parts[2])))
    return rules


def check_commit(cwd, sha, plan_path, pattern):
    files = git(cwd, "diff-tree", "--no-commit-id", "--name-only", "-r", "--root", sha).split("\n")
    files = [f for f in files if f]
    if files and all(f.startswith(plan_path) for f in files):
        return []
    hits = []
    for line in git(cwd, "log", "-1", "--format=%B", sha).split("\n"):
        if pattern.search(line):
            hits.append(f"{sha[:8]} commit message: {line.strip()[:120]}")
    name = ""
    diff = git(cwd, "show", "--format=", "--unified=0", "--no-color", "--no-ext-diff", sha,
               "--", ".", f":(exclude){plan_path}")
    for line in diff.split("\n"):
        if line.startswith("+++ "):
            name = line[6:]
        elif line.startswith("+") and pattern.search(line[1:]):
            hits.append(f"{sha[:8]} {name}: {line[1:].strip()[:120]}")
    return hits


def check_push(cwd, remote, sources):
    if not git(cwd, "rev-parse", "--git-dir"):
        return []
    url = git(cwd, "remote", "get-url", remote).strip() or remote
    hits = []
    for plan_path, pattern in load_rules(url):
        for sha in new_commits(cwd, sources):
            hits += check_commit(cwd, sha, plan_path, pattern)
    return hits


def main():
    data = json.load(sys.stdin)
    command = (data.get("tool_input") or {}).get("command") or ""
    if not may_push(command) or OVERRIDE in command:
        return
    hits = []
    for cwd, remote, sources in find_pushes(command, data.get("cwd") or os.getcwd()):
        hits += check_push(cwd, remote, sources)
    if not hits:
        return
    shown = "\n".join(hits[:MAX_HITS])
    more = f"\nand {len(hits) - MAX_HITS} more lines." if len(hits) > MAX_HITS else ""
    reason = (
        "plan-ref-gate: this push names a private plan. A reviewer cannot open the plan, "
        "so an ID or a path from it has no meaning to them.\n"
        f"{shown}{more}\n"
        "In each line, write the meaning in place of the reference. Ask the user before you "
        "rewrite a commit that is on the remote. Then push again. "
        f"If each line is a false match, put {OVERRIDE} in front of the same push command."
    )
    deny(reason)


if __name__ == "__main__":
    main()

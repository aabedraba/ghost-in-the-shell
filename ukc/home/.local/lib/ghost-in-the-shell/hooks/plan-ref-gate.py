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
import shlex
import subprocess
import sys

CONF = os.path.expanduser("~/.config/ghost-in-the-shell/plan-refs.conf")
OVERRIDE = "PLAN_REFS_CHECKED=1"
MAX_COMMITS = 200
MAX_HITS = 20
VALUE_OPTIONS = {"-o", "--push-option", "--repo", "--receive-pack", "--exec"}


def git(cwd, *args):
    r = subprocess.run(["git", *args], cwd=cwd, capture_output=True, text=True, errors="replace")
    return r.stdout if r.returncode == 0 else ""


def find_pushes(command, cwd):
    try:
        lexer = shlex.shlex(command, posix=True, punctuation_chars=True)
        lexer.whitespace_split = True
        tokens = list(lexer)
    except ValueError:
        return [(cwd, [])] if "git push" in command else []
    pushes, segment = [], []
    for tok in tokens + [";"]:
        if tok and set(tok) <= set(";&|()"):
            cwd, push = read_segment(segment, cwd)
            if push:
                pushes.append(push)
            segment = []
        else:
            segment.append(tok)
    return pushes


def read_segment(words, cwd):
    while words and re.match(r"^[A-Za-z_][A-Za-z0-9_]*=", words[0]):
        words = words[1:]
    if len(words) >= 2 and words[0] == "cd":
        return os.path.normpath(os.path.join(cwd, os.path.expanduser(words[1]))), None
    if not words or words[0] != "git":
        return cwd, None
    here, i = cwd, 1
    while i < len(words) and words[i].startswith("-"):
        if words[i] == "-C" and i + 1 < len(words):
            here = os.path.normpath(os.path.join(here, os.path.expanduser(words[i + 1])))
        i += 2 if words[i] in ("-C", "-c") else 1
    if i < len(words) and words[i] == "push":
        return cwd, (here, words[i + 1:])
    return cwd, None


def read_push(args):
    plain, i = [], 0
    while i < len(args):
        if args[i] in VALUE_OPTIONS:
            i += 2
        elif args[i].startswith("-"):
            i += 1
        else:
            plain.append(args[i])
            i += 1
    if {"--all", "--mirror", "--branches"} & set(args):
        return (plain[0] if plain else "origin"), ["--branches"]
    sources = [s.lstrip("+").split(":")[0] for s in plain[1:]]
    return (plain[0] if plain else "origin"), [s for s in sources if s] or ["HEAD"]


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


def check_push(cwd, args):
    if not git(cwd, "rev-parse", "--git-dir"):
        return []
    remote, sources = read_push(args)
    url = git(cwd, "remote", "get-url", remote).strip() or remote
    hits = []
    for plan_path, pattern in load_rules(url):
        commits = git(cwd, "rev-list", "--no-merges", f"--max-count={MAX_COMMITS}",
                      *sources, "--not", "--remotes").split()
        for sha in commits:
            hits += check_commit(cwd, sha, plan_path, pattern)
    return hits


def main():
    data = json.load(sys.stdin)
    command = (data.get("tool_input") or {}).get("command") or ""
    if "push" not in command or OVERRIDE in command:
        return
    hits = []
    for cwd, args in find_pushes(command, data.get("cwd") or os.getcwd()):
        hits += check_push(cwd, args)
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
    print(json.dumps({"hookSpecificOutput": {
        "hookEventName": "PreToolUse",
        "permissionDecision": "deny",
        "permissionDecisionReason": reason,
    }}))


if __name__ == "__main__":
    main()

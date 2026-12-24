import json
import os
import re
import shlex
import subprocess
import sys
from typing import NamedTuple

MAX_COMMITS = 200
VALUE_OPTIONS = {"-o", "--push-option", "--repo", "--receive-pack", "--exec"}
STACK_PUSHES = {"push", "submit", "sync"}


class Push(NamedTuple):
    cwd: str
    remote: str
    sources: list


def git(cwd, *args):
    r = subprocess.run(["git", *args], cwd=cwd, capture_output=True, text=True, errors="replace")
    return r.stdout if r.returncode == 0 else ""


def may_push(command):
    return "push" in command or "gh stack" in command


def find_pushes(command, cwd):
    try:
        lexer = shlex.shlex(command, posix=True, punctuation_chars=True)
        lexer.whitespace_split = True
        tokens = list(lexer)
    except ValueError:
        return [Push(cwd, *read_push([]))] if "git push" in command else []
    pushes, segment, target = [], [], False
    for tok in tokens + [";"]:
        if target:
            target = False
        elif tok and set(tok) <= set(";&|()"):
            cwd, push = read_segment(segment, cwd)
            if push:
                pushes.append(push)
            segment = []
        elif tok and set(tok) <= set(";&|()<>"):
            if segment and segment[-1].isdigit():
                segment.pop()
            target = True
        else:
            segment.append(tok)
    return pushes


def read_segment(words, cwd):
    while words and re.match(r"^[A-Za-z_][A-Za-z0-9_]*=", words[0]):
        words = words[1:]
    if len(words) >= 2 and words[0] == "cd":
        return os.path.normpath(os.path.join(cwd, os.path.expanduser(words[1]))), None
    if len(words) >= 3 and words[:2] == ["gh", "stack"] and words[2] in STACK_PUSHES:
        return cwd, Push(cwd, *read_stack(cwd, words[3:]))
    if not words or words[0] != "git":
        return cwd, None
    here, i = cwd, 1
    while i < len(words) and words[i].startswith("-"):
        if words[i] == "-C" and i + 1 < len(words):
            here = os.path.normpath(os.path.join(here, os.path.expanduser(words[i + 1])))
        i += 2 if words[i] in ("-C", "-c") else 1
    if i < len(words) and words[i] == "push":
        return cwd, Push(here, *read_push(words[i + 1:]))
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


def read_stack(cwd, args):
    remote = git(cwd, "config", "remote.pushDefault").strip() or "origin"
    if "--remote" in args[:-1]:
        remote = args[args.index("--remote") + 1]
    r = subprocess.run(["gh", "stack", "view", "--json"], cwd=cwd, capture_output=True,
                       text=True, errors="replace")
    try:
        branches = [b["name"] for b in json.loads(r.stdout)["branches"] if not b.get("isMerged")]
    except (ValueError, KeyError, TypeError):
        branches = []
    return remote, branches or ["HEAD"]


def resolve_sources(cwd, sources):
    known = []
    for source in sources:
        if source == "--branches":
            known += git(cwd, "for-each-ref", "--format=%(refname:short)", "refs/heads").split()
        elif git(cwd, "rev-parse", "--verify", "--quiet", source + "^{commit}"):
            known.append(source)
    return known or ["HEAD"]


def new_commits(cwd, sources):
    return git(cwd, "rev-list", "--no-merges", f"--max-count={MAX_COMMITS}",
               *resolve_sources(cwd, sources), "--not", "--remotes").split()


def deny(reason):
    print(json.dumps({"hookSpecificOutput": {
        "hookEventName": "PreToolUse",
        "permissionDecision": "deny",
        "permissionDecisionReason": reason,
    }}))


def run_gate(name, check):
    command = ""
    try:
        data = json.load(sys.stdin)
        command = (data.get("tool_input") or {}).get("command") or ""
        if may_push(command):
            check(data, command)
    except Exception as error:
        if may_push(command):
            deny(
                f"{name}: the gate stopped with an error, so it did not check this push.\n"
                f"{type(error).__name__}: {error}\n"
                "Do not push. Give this error to the user."
            )

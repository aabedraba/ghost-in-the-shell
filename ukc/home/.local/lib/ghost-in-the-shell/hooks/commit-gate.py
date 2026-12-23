#!/usr/bin/env python3
import hashlib
import json
import os
import re
import sys

from pushes import deny, find_pushes, git, resolve_sources, may_push, new_commits

CONF = os.path.join(os.path.dirname(os.path.abspath(__file__)), "commit-gate.conf")
SEEN = os.path.expanduser("~/.local/state/ghost-in-the-shell/no-comments")
MESSAGES_OK = "COMMIT_MESSAGES_CHECKED=1"
COMMENTS_OK = "NO_COMMENTS_CHECKED=1"
MAX_HITS = 20
EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904"
SLASH = {".go", ".templ", ".proto", ".tsp", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs",
         ".css", ".rs", ".c", ".h"}
HASH = {".py", ".sh", ".bash", ".zsh", ".yaml", ".yml", ".toml", ".tf", ".mk"}
HASH_NAMES = ("Dockerfile", "Makefile", "Taskfile", "Kraftfile")
DIRECTIVE = re.compile(
    r"//go:|//\s*nolint|//export |//line |// Code generated|// \+build"
    r"|/[/*]\s*(eslint|prettier|@ts-|istanbul )"
    r"|#!|#\s*(syntax=|shellcheck |noqa|type: |pylint: |yamllint )")
LICENSE = re.compile(r"SPDX-License-Identifier|Copyright \(c\)")


def load_limits(url):
    try:
        lines = open(CONF, encoding="utf-8").read().splitlines()
    except OSError:
        return None
    for line in lines:
        parts = line.split()
        if len(parts) == 3 and not line.startswith("#"):
            url_text, max_line, max_words = parts
            if url_text in url:
                return int(max_line), int(max_words)
    return None


def check_message(cwd, sha, max_line, max_words):
    hits = []
    message = git(cwd, "log", "-1", "--format=%B", sha).rstrip("\n").split("\n")
    for number, line in enumerate(message, 1):
        if len(line) > max_line:
            hits.append(f"{sha[:8]} line {number} has {len(line)} characters: {line[:60]}")
    trailers = set(git(cwd, "log", "-1", "--format=%(trailers:only)", sha).split("\n"))
    body = git(cwd, "log", "-1", "--format=%b", sha).split("\n")
    words = len(" ".join(line for line in body if line not in trailers).split())
    if words > max_words:
        hits.append(f"{sha[:8]} the body has {words} words: {message[0][:60]}")
    return hits


def comment_starts(path):
    name = os.path.basename(path)
    ext = os.path.splitext(name)[1]
    if ext in SLASH:
        return ("//", "/*", "* ", "*/")
    if ext in HASH or name.startswith(HASH_NAMES):
        return ("#",)
    if ext == ".sql":
        return ("--",)
    return ()


def added_comments(cwd, base, tip):
    found, run, path, starts = [], [], "", ()

    def close():
        if run and not any(LICENSE.search(text) for text in run):
            found.extend((path, text) for text in run)
        run.clear()

    diff = git(cwd, "diff", "--unified=0", "--no-color", "--no-ext-diff", base, tip)
    for line in diff.split("\n"):
        text = line[1:].strip()
        if line.startswith("+++ "):
            close()
            path = line[6:]
            starts = comment_starts(path)
        elif line.startswith("+") and starts and text.startswith(starts) and not DIRECTIVE.match(text):
            run.append(text)
        else:
            close()
    close()
    return found


def seen_file(url):
    return os.path.join(SEEN, hashlib.sha1(url.encode()).hexdigest())


def comment_key(path, text):
    return hashlib.sha1(f"{path}\0{text}".encode()).hexdigest()


def load_seen(url):
    try:
        return set(open(seen_file(url), encoding="utf-8").read().split())
    except OSError:
        return set()


def save_seen(url, keys):
    os.makedirs(SEEN, exist_ok=True)
    with open(seen_file(url), "w", encoding="utf-8") as f:
        f.write("\n".join(sorted(keys)) + "\n")


def check_push(cwd, remote, sources, command):
    if not git(cwd, "rev-parse", "--git-dir"):
        return None, [], []
    url = git(cwd, "remote", "get-url", remote).strip() or remote
    limits = load_limits(url)
    if not limits:
        return None, [], []
    messages = []
    if MESSAGES_OK not in command:
        for sha in new_commits(cwd, sources):
            messages += check_message(cwd, sha, *limits)
    found = []
    for source in resolve_sources(cwd, sources):
        commits = new_commits(cwd, [source])
        if commits:
            base = git(cwd, "rev-parse", "--verify", "--quiet", commits[-1] + "^").strip()
            found += added_comments(cwd, base or EMPTY_TREE, source)
    seen = load_seen(url)
    keys = {comment_key(path, text) for path, text in found}
    if COMMENTS_OK in command:
        if keys - seen:
            save_seen(url, seen | keys)
        return limits, messages, []
    comments = [f"{path}: {text[:100]}" for path, text in found
                if comment_key(path, text) not in seen]
    return limits, messages, list(dict.fromkeys(comments))


def shown(hits):
    more = f"\nand {len(hits) - MAX_HITS} more lines." if len(hits) > MAX_HITS else ""
    return "\n".join(hits[:MAX_HITS]) + more


def main():
    data = json.load(sys.stdin)
    command = (data.get("tool_input") or {}).get("command") or ""
    if not may_push(command):
        return
    limits, messages, comments = None, [], []
    for cwd, remote, sources in find_pushes(command, data.get("cwd") or os.getcwd()):
        found_limits, found_messages, found_comments = check_push(cwd, remote, sources, command)
        limits = limits or found_limits
        messages += found_messages
        comments += found_comments
    reasons = []
    if messages:
        max_line, max_words = limits
        reasons.append(
            f"commit-gate: these commit messages are over the limit of this repository: "
            f"{max_line} characters in a line and {max_words} words in a body.\n"
            f"{shown(messages)}\n"
            "Make each message shorter, then push again. A body says what changed and why, "
            "in one to three sentences. "
            f"If each line is a false match, put {MESSAGES_OK} in front of the same push command."
        )
    if comments:
        reasons.append(
            "commit-gate: this push adds code comments that the no-comments check did not see.\n"
            f"{shown(comments)}\n"
            "Run the check on these comments: follow ~/.agents/skills/no-comments/SKILL.md. "
            "Remove or rewrite each comment that fails, and commit. "
            f"Then put {COMMENTS_OK} in front of the same push command. "
            "The gate records the comments that stay, and does not ask about them again."
        )
    if reasons:
        deny("\n\n".join(reasons))


if __name__ == "__main__":
    main()

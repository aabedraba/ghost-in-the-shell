#!/usr/bin/env python3
"""Build claude-history.db, a SQLite full-text index of every backed-up Claude Code session.

<root> is the first argument, then $SBX_HISTORY_DIR, then ~/backups/sbx-claude.
Reads <root>/<dir>/extracted/<source>/.claude/projects/**/*.jsonl, where <dir> is
a dated snapshot such as 2026-09-30, or live/ from the daily backup. The script
rebuilds the index from scratch on each run, because the JSONL files are the
source of truth.
"""
import json
import os
import sqlite3
import sys
from pathlib import Path

ROOT = Path(sys.argv[1] if len(sys.argv) > 1 else
            os.environ.get("SBX_HISTORY_DIR", Path.home() / "backups" / "sbx-claude"))
DB = ROOT / "claude-history.db"
TOOL_RESULT_LIMIT = 4000
TOOL_INPUT_LIMIT = 20000


def latest_files():
    # One session can sit in several copies: a dated snapshot, the sandbox it
    # moved into, and live/. The path holds the session UUID, so it identifies
    # the session on its own. A transcript only grows at the end, so the
    # largest copy is the most complete one. Of two equal copies the older wins,
    # which keeps the name of the sandbox that did the work. An older backup
    # still supplies a session that cleanup removed before a later backup ran.
    files = {}
    for snapshot in sorted(p for p in ROOT.iterdir() if (p / "extracted").is_dir()):
        for source_dir in (snapshot / "extracted").iterdir():
            projects = source_dir / ".claude" / "projects"
            for f in projects.rglob("*.jsonl"):
                rel = f.relative_to(projects).as_posix()
                if rel not in files or f.stat().st_size > files[rel][1].stat().st_size:
                    files[rel] = (source_dir.name, f)
    return {(source, rel): f for rel, (source, f) in files.items()}


def block_rows(content):
    if isinstance(content, str):
        yield "text", None, content
        return
    for b in content or []:
        t = b.get("type")
        if t == "text":
            yield "text", None, b.get("text", "")
        elif t == "thinking":
            yield "thinking", None, b.get("thinking", "")
        elif t == "tool_use":
            yield "tool_use", b.get("name"), json.dumps(b.get("input"), ensure_ascii=False)[:TOOL_INPUT_LIMIT]
        elif t == "tool_result":
            c = b.get("content")
            if isinstance(c, list):
                c = "\n".join(x.get("text", "") for x in c if isinstance(x, dict))
            yield "tool_result", None, str(c or "")[:TOOL_RESULT_LIMIT]


def main():
    DB.unlink(missing_ok=True)
    db = sqlite3.connect(DB)
    db.executescript("""
        CREATE TABLE sessions (
          source TEXT, rel_path TEXT, session_id TEXT, is_subagent INTEGER,
          cwd TEXT, git_branch TEXT, title TEXT, first_ts TEXT, last_ts TEXT,
          messages INTEGER, backup_file TEXT, PRIMARY KEY (source, rel_path));
        CREATE TABLE messages (
          id INTEGER PRIMARY KEY, source TEXT, rel_path TEXT, session_id TEXT,
          ts TEXT, role TEXT, kind TEXT, tool TEXT, cwd TEXT, git_branch TEXT, text TEXT);
        CREATE VIRTUAL TABLE messages_fts USING fts5(
          text, tool, content='messages', content_rowid='id', tokenize='porter unicode61');
        CREATE INDEX messages_session ON messages (source, rel_path, ts);
    """)
    for (source, rel), path in sorted(latest_files().items()):
        meta = {"session_id": None, "cwd": None, "git_branch": None, "title": None, "ts": []}
        rows = []
        with open(path, encoding="utf-8", errors="replace") as fh:
            for line in fh:
                try:
                    e = json.loads(line)
                except json.JSONDecodeError:
                    continue
                meta["session_id"] = meta["session_id"] or e.get("sessionId")
                if e.get("type") in ("ai-title", "summary"):
                    meta["title"] = e.get("aiTitle") or e.get("summary") or meta["title"]
                if e.get("type") not in ("user", "assistant"):
                    continue
                meta["cwd"] = e.get("cwd") or meta["cwd"]
                meta["git_branch"] = e.get("gitBranch") or meta["git_branch"]
                ts = e.get("timestamp")
                if ts:
                    meta["ts"].append(ts)
                for kind, tool, text in block_rows((e.get("message") or {}).get("content")):
                    if text.strip():
                        rows.append((source, rel, e.get("sessionId"), ts, e["type"], kind, tool,
                                     e.get("cwd"), e.get("gitBranch"), text))
        db.executemany("INSERT INTO messages (source, rel_path, session_id, ts, role, kind, tool,"
                       " cwd, git_branch, text) VALUES (?,?,?,?,?,?,?,?,?,?)", rows)
        db.execute("INSERT INTO sessions VALUES (?,?,?,?,?,?,?,?,?,?,?)", (
            source, rel, meta["session_id"], int("/subagents/" in rel), meta["cwd"],
            meta["git_branch"], meta["title"], min(meta["ts"], default=None),
            max(meta["ts"], default=None), len(rows), str(path)))
    db.execute("INSERT INTO messages_fts (rowid, text, tool) SELECT id, text, tool FROM messages")
    db.commit()
    n_s, n_m = db.execute("SELECT (SELECT count(*) FROM sessions), (SELECT count(*) FROM messages)").fetchone()
    print(f"{DB}: {n_s} session files, {n_m} messages")


if __name__ == "__main__":
    main()

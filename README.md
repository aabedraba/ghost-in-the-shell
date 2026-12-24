# ghost-in-the-shell

My agent configuration and my dotfiles, in one checkout. One script links the skills, the rules, and the Claude Code settings into each place that an agent tool reads them.

The same checkout also builds my remote dev machine on Unikraft Cloud, holds my bb plugins, and keeps the shell config of the Mac.

## What is in it

| Path | What it holds |
| --- | --- |
| `AGENTS.md` | The instructions that load in every session. `CLAUDE.md` is a link to it. |
| `skills/` | Each skill that this repository distributes. [skills/README.md](skills/README.md) tells which are mine and which come from upstream. |
| `.claude/skills/` | The skills about this repository. They load only here. |
| `rules/` | Short rules with `paths:` frontmatter. Each one tells the agent to invoke a skill. |
| `bb-plugins/` | My [bb](https://getbb.app) plugins. |
| `ukc/` | The remote dev machine. See [ukc/README.md](ukc/README.md). |
| `host/` | The `~/.zshrc` and the Rex config of the Mac, and the transcript backup. |
| `shell/common.zsh` | The aliases and functions. The Mac and the remote dev machine both source it. |

## Install

```sh
./install.sh --dry-run   # print what changes
./install.sh
```

The script does these steps. A second run is safe.

1. Moves a skill that `skills add` wrote into `.claude/skills/` or into the global store into `skills/`, and copies its pin into `skills-lock.json`.
2. Links each skill in `skills/` into `~/.agents/skills` and `~/.claude/skills`.
3. Links `rules/` to `~/.claude/rules/ghost-in-the-shell`.
4. Sets these keys in `~/.claude/settings.json`. The empty attribution stops the Claude Code commit trailer and PR footer. `cleanupPeriodDays` stops Claude Code from deleting transcripts after 30 days.

   ```json
   { "attribution": { "commit": "", "pr": "", "sessionUrl": false }, "cleanupPeriodDays": 36500 }
   ```

5. Installs the Claude Code plugins in its list.
6. Shows the commit signing config of the work repositories. It writes nothing there.
7. Links `githooks/` into `.git/hooks`, and installs the bb plugins.
8. Pushes the home to the remote dev machine, and installs the bb plugins there. If `ssh remote-dev` does not connect, it skips this step.

The script moves a real directory that is in the way to `~/.agents/skills-backup-<timestamp>/`. It never deletes it. It makes a copy of `settings.json` before it changes it.

`~/.claude/CLAUDE.md` holds one line:

```markdown
@~/github/aabedraba/ghost-in-the-shell/AGENTS.md
```

## Skills

To add a skill of my own, make `skills/<name>/SKILL.md`, then run `./install.sh`.

To add or update a third-party skill:

```sh
nub dlx skills add <owner>/<repo> -s <skill> -a claude-code -y
./install.sh
```

Use one `-s` for each skill. The CLI does not accept a list with commas. The agent id is `claude-code`, not `claude`. `git diff` shows what changed upstream before you commit it.

A skill that `skills-lock.json` names belongs to upstream, and the next update replaces it. To make it mine, remove its entry from the lock.

To share the writing skills with another person, install this repository as a Claude Code plugin. Do not do this on a machine that has `install.sh`, because then each skill loads two times.

```sh
claude plugin marketplace add aabedraba/ghost-in-the-shell
claude plugin install ghost-in-the-shell@aabedraba
```

## Rules

A rule in `rules/` is short, and it points to a skill. A Claude Code plugin cannot carry a rule, so the skill holds the content.

Give each rule `paths:` frontmatter. A rule with no `paths` loads in every session of every project. Do not put an always-on rule in `rules/`. That text goes in `AGENTS.md`.

## bb plugins

`install.sh` installs each plugin. After a `git pull`, the git hooks reload each plugin that changed.

| Plugin | What it does |
| --- | --- |
| `claude-artifacts` | Lists my claude.ai artifacts and opens them in bb. |
| `copilot-reviews` | Asks GitHub Copilot to review the pull request of a thread. The thread then answers the review. |
| `excalidraw` | Lists the scenes of my Excalidraw+ workspace and opens them in bb. |
| `files-editor` | A file tree and an editor for the workspace of a thread. A fork, see [its README](bb-plugins/bb-plugin-files-editor/README.md). |
| `grafana` | Lists the Grafana dashboards that I watch and opens them in bb. |
| `html-in-browser` | Opens a local HTML file in the bb Browser, with no server. |
| `link-preview` | Shows where a link goes when the pointer is on it: the page title, the redirects, and the GitHub pull request state. |
| `my-pull-requests` | Shows my open pull requests next to the threads that work on them. |
| `open-in-app` | Opens Linear links in the Linear desktop app, or in the browser if the app is not installed. |
| `pr-title` | Puts the PR number in front of the thread title, as in `#1388 - Prepare user suspension tools`. |
| `pr-watch` | Watches the pull requests of each thread. Tells the thread about new review comments and a conflict with the base, and sends a digest on each weekday. |
| `project-tree` | Shows the files of a thread in its side panel. |
| `projects-with-threads` | Shows a project in the sidebar only when it has threads. |
| `release-runtime` | Stops the agent runtime of an idle thread from its composer. |
| `snoozer` | Hides a thread until a time that you pick. |

## Remote dev machine

`ukc/` builds an image and runs it as one Unikraft Cloud instance. The bb threads of some projects run there. mutagen keeps my repositories in sync at the same paths.

`ukc/home` is the home of the machine. `ukc/build-home.sh` adds copies of `AGENTS.md`, `rules/`, and the git config of the Mac to it. `ukc/push-home.sh` sends it to the machine after each change. [ukc/README.md](ukc/README.md) has the steps.

## The Mac

Link the shell and the Rex config into place:

```sh
ln -sf ~/github/aabedraba/ghost-in-the-shell/host/zsh/zshrc ~/.zshrc
ln -sf ~/github/aabedraba/ghost-in-the-shell/host/rex/init.lua ~/.config/rex/init.lua
```

`host/zsh/zshrc` holds the macOS paths. It sources `shell/common.zsh` last, so a change there gets to the Mac and to the remote dev machine.

## Transcript backup

The remote dev machine keeps `~/.claude` on its volume. If the volume goes, the transcripts go too. `host/claude-history/backup.sh` copies `~/.claude` from the machine and from the Mac to `~/backups/claude/live/` every day at 18:00. Then `build-index.py` builds `claude-history.db`, a SQLite full-text index of each message.

The backup adds and replaces files. It never deletes one.

To register the job, run this from the repository root:

```sh
data=~/backups/claude
mkdir -p "$data"
sed -e "s#__REPO__#$PWD#g" -e "s#__DATA__#$data#g" host/claude-history/local.claude-backup.plist \
  > ~/Library/LaunchAgents/local.claude-backup.plist
launchctl bootout gui/$(id -u)/local.claude-backup 2>/dev/null
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/local.claude-backup.plist
```

To search each conversation:

```sh
sqlite3 ~/backups/claude/claude-history.db "
SELECT m.source, m.ts, snippet(messages_fts, 0, '[', ']', '…', 12)
FROM messages_fts JOIN messages m ON m.id = messages_fts.rowid
WHERE messages_fts MATCH 'computesdk' ORDER BY rank LIMIT 10"
```

A transcript can hold a token that a tool printed. Keep the backup on this Mac.

## Third-party sources

`skills-lock.json` names each upstream skill and its source. `writing-code-comments`, `writing-tests`, and `writing-user-facing-copy` come from [PostHog](https://github.com/PostHog/posthog), with my changes, so they have no upstream now. `receiving-code-review` comes from [obra/superpowers](https://github.com/obra/superpowers), and has no upstream now for the same reason.

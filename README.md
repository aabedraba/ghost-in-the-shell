# ghost-in-the-shell

My agent configuration and my dotfiles, in one checkout. Skills I wrote or vendored, third-party skills pinned to a version, path-scoped rules, and a subagent. One script links it into every place an agent tool looks for it.
## The constraint that decides the layout

Four transports carry this content, and they carry different things:

| Transport | Skills | Agents | Hooks | Rules | `CLAUDE.md` |
| --- | --- | --- | --- | --- | --- |
| `~/.claude` on this machine | yes | yes | yes | yes | yes |
| Claude Code plugin | yes | yes | yes | **no** | no |
| `skills.sh` CLI | yes | no | no | no | no |
| `sbx skills import` | yes | no | no | **no** | no |
| `sbx` kit (`build-kit.sh`) | no | no | no | **yes** | **yes** |

**A skill is the only unit that reaches everywhere on its own.** So the content lives in skills, and a rule is a thin pointer that says "invoke skill X". A rule that carries its own content is a rule that thins out the moment it travels.

A kit covers what the skills store cannot: `CLAUDE.md`, the rules, and the `attribution` key in `~/.claude/settings.json`. It reaches a sandbox only through `sbx env`, which reads `~/.sbxenv.yaml`, or through a `--kit` flag. A plain `sbx run claude .` does not get it. That is the reason the pointer-shaped rule still matters: a skill arrives everywhere by default, and a rule only where you asked for it.

That is why `rules/writing-tests.md` is 12 lines and `skills/writing-tests/SKILL.md` is 150.

## Layout

```
ghost-in-the-shell/
├── AGENTS.md              always-on core: Simplified Technical English, commits, nub
├── CLAUDE.md              symlink to AGENTS.md, so Claude Code reads it too
├── install.sh             links this repo into ~/.claude, ~/.agents, and the sbx store
├── build-kit.sh           fills the generated half of sbx-kit/ from AGENTS.md, rules/, and the host git config
├── sbx-kit/               the sbx mixin kit: a hand-written spec.yaml, scripts under files/home/, generated copies
│
├── skills/                every skill this repo distributes. The lock says which are upstream's
│   ├── README.md          the two classes, and how a skill gets in and out
│   ├── debrief/           MINE. One report to me after threads or subagents end
│   ├── nub/               MINE. The command map for nub
│   ├── writing-simplified-technical-english/
│   ├── writing-code-comments/
│   ├── writing-tests/
│   │   ├── SKILL.md
│   │   └── references/mistakes-we-make.md
│   ├── writing-user-facing-copy/
│   ├── domain-modeling/   UPSTREAM. From here down, skills-lock.json names each one
│   ├── gh-stack/
│   ├── grill-with-docs/
│   ├── grilling/
│   ├── handoff/
│   ├── receiving-code-review/
│   ├── voice/             jedevc's VOICE.md, used for every PR
│   ├── wait-what/
│   └── writing-for-agents/
├── skills-lock.json       the pin list. A name in it is upstream's, a name not in it is mine
│
├── agents/
│   └── test-writer.md     subagent that runs the writing-tests gate before it writes
│
├── rules/                 path-scoped pointers, linked to ~/.claude/rules/ghost-in-the-shell
│   ├── javascript-tooling.md      triggers on a JS or TS file, or a package.json
│   ├── writing-code-comments.md   triggers on a source file
│   └── writing-tests.md           triggers on a test file
│
├── .claude/skills/        skills about this repository. Claude Code loads them here, nothing links them out
│   ├── README.md
│   └── syncing-skills/
│
├── templates/
│   ├── project/
│   │   ├── CLAUDE.md      starter to commit into a project, so it reaches a sandbox
│   │   └── sbxenv.yaml    starter that mounts the project, so `sbx env run` works there
│   └── multi-repo/
│       └── sbxenv.yaml    starter that mounts a folder of repositories as one sandbox
│
├── shell/
│   └── common.zsh         the portable part of ~/.zshrc. The host and every sandbox source it
│
├── bin/
│   └── pr-watch           Claude handles the review comments on a PR. every sandbox gets it in ~/.local/bin
│
├── bb-plugins/            bb plugins. install.sh, and a git hook after each pull, install each one into bb
│   ├── install.sh         installs each plugin folder that bb does not load, and reloads each one that changed
│   ├── bb-plugin-my-pull-requests/  lists my open PRs and the bb threads for each one
│   ├── bb-plugin-pr-title/          puts the PR number in front of a thread title
│   └── bb-plugin-projects-with-threads/  hides a project in the sidebar until it has a thread
│
├── githooks/              post-merge and post-rewrite. install.sh links them into .git/hooks
│
├── host/                  scripts that run on the host, not in a sandbox. install.sh registers none of them
│   ├── bb/
│   │   └── pr-reviews     the bb automation that sends new review comments to one bb thread for each PR
│   ├── claude-history/    daily transcript backup, the SQLite index, and the launchd template
│   ├── rex/
│   │   └── init.lua       the ~/.config/rex/init.lua of the Mac
│   └── zsh/
│       ├── zshrc          the ~/.zshrc of the Mac. It sources shell/common.zsh and sb.zsh
│       └── sb.zsh         `sb <repo>` starts Claude, and `sbs <repo>` a shell, in the sandbox of that folder of repositories
│
└── memory/                hand-curated notes. NOT Claude's auto-memory, see below
```

One directory holds every skill I distribute, and `skills-lock.json` is the only line through it. A skill the lock names is upstream's. The `skills` CLI fetched it, and the next install of that skill replaces the directory, so never edit it. To make it mine, delete its entry from the lock. A skill the lock does not name is mine, and this repository is its upstream.

`.claude/skills/` holds the skills about this repository itself. Claude Code loads that path when it opens this directory, which is all the reach such a skill needs, and `install.sh` never links a skill from there into the global store. The location is the whole rule.

Both directories carry a `README.md` with these rules, so the answer sits where you trip over the question rather than only here.

The `skills` CLI has no flag for an install path. A project-scoped `skills add` writes the pin into `skills-lock.json` and the files into `.claude/skills/<name>`. `install.sh` moves every directory there that the lock names into `skills/`, and it replaces the copy. An update arrives the same way, as a `git diff` I read before I commit it.

Upstream skills ship a manifest per agent under `<skill>/agents/*.yaml`, for Codex and other agents. I use Claude only, and Claude reads the `SKILL.md` frontmatter instead, so those files are inert here. `install.sh` prunes them on every run, which keeps them out after an update.

Vendoring is one-way. Once a skill in `skills/` is edited it has no upstream, so it cannot be updated automatically. `writing-code-comments`, `writing-tests`, and `writing-user-facing-copy` came from [PostHog](https://github.com/PostHog/posthog) and are edited: the Django, ClickHouse, kea, and Python parts are gone, and the test skill is retargeted to TypeScript and vitest.

## Install

```sh
./install.sh --dry-run   # see what would change
./install.sh             # apply
```

It does ten things:

1. Lands what a project-scoped `skills add` wrote. A directory in `.claude/skills/` that `skills-lock.json` names moves into `skills/` and replaces the copy there.
2. Adopts any skill that exists only on this machine. A global `skills add` writes a new skill as a real directory in `~/.agents/skills` or `~/.claude/skills`, and nothing carried it back here. This step moves such a directory into `skills/`, so a clone on a second machine gets it. It then refreshes `skills-lock.json` from `~/.agents/.skill-lock.json` for every skill the repository lock names, and for every adopted skill the machine lock knows, so the pin travels with the skill. An entry the machine lock has never seen survives untouched.
3. Links every skill in `skills/` into `~/.agents/skills/<name>`, then mirrors `~/.claude/skills/<name>` to it. `~/.agents/skills` is the first directory `sbx skills import` scans, and it follows a top-level symlink to a directory. A skill in `.claude/skills/` is held back from both stores. A dead link into this repository, left by a deleted skill, is swept.
4. Links `rules/` to `~/.claude/rules/ghost-in-the-shell`. A symlink is the only way to share rules, because a plugin cannot carry them.
5. Links each file in `agents/` into `~/.claude/agents/`, which makes the subagent available in every project.
6. Sets `attribution.commit` and `attribution.pr` to the empty string, and `attribution.sessionUrl` to `false`, in `~/.claude/settings.json`. That stops Claude Code adding its own commit trailer and PR footer. It also sets `cleanupPeriodDays` to `36500`, which stops Claude Code deleting transcripts after 30 days.
7. Reports what `~/.gitconfig-unikraft` says about commit signing. It writes nothing there, because `user.signingkey` is git identity and that stays mine.
8. Runs `build-kit.sh`, which refreshes the generated files in `sbx-kit/`, then runs `sbx skills import --force`.
9. Writes `~/.sbxenv.yaml`, which names this kit, so that `sbx env run` in any project adds it. The file declares no workspace, because sbx rejects that key in a user-level file, so each project declares its own with a copy of `templates/project/sbxenv.yaml`. A marker line on top says that `install.sh` owns the file. If you remove that line, the file is yours, and `install.sh` does not change it again.
10. Links `githooks/` into `.git/hooks`, then runs `bb-plugins/install.sh`. That script installs each plugin in `bb-plugins/` that bb does not load from this checkout, and runs `nub install` first if the plugin has no `node_modules`. After each `git pull`, the hooks run the script again, and it also reloads each plugin that the pull changed. It does nothing in a linked worktree or on a machine without `bb`. On the Mac, `bb` does not answer, so the script runs `mutagen sync flush`, then runs again on the Unikraft Cloud machine of the Mac over ssh.

It is idempotent, and it moves a conflicting real directory into `~/.agents/skills-backup-<timestamp>/` rather than deleting it. It backs `settings.json` up before it edits it.

`install.sh` does not register the transcript backup job or the `sb` shell function, because each one changes what starts on this machine. [One sandbox for many repositories](#one-sandbox-for-many-repositories) and [Transcript backup](#transcript-backup) give the steps.

`~/.claude/CLAUDE.md` already imports this repo's `AGENTS.md`:

```markdown
@~/github/aabedraba/ghost-in-the-shell/AGENTS.md
```

## The two distribution routes

**Symlink, through `install.sh`.** For me, on my machines. It is the only route that reaches `sbx`, because the sandbox store scans `~/.agents/skills` and knows nothing about plugins.

**Plugin, through `.claude-plugin/`.** For sharing with somebody else.

```sh
claude plugin marketplace add ~/github/aabedraba/ghost-in-the-shell
claude plugin install ghost-in-the-shell@aabedraba
```

Pick one per machine. Both at once loads the skills in `skills/` twice.

## Adding things

**A skill of my own.** Create `skills/<name>/SKILL.md`, then run `./install.sh`. The `skills` array in `.claude-plugin/plugin.json` is a separate decision: add the path only if the skill is worth sharing. A skill tied to one project stays out of the array and reaches my machines through the symlink alone. Write the frontmatter `description` for the model that has to decide whether to invoke it: say what it does, when to use it, and what it is not for.

**A skill about this repository.** Create `.claude/skills/<name>/SKILL.md`. Claude Code loads it when it opens this directory, and nothing links it out.

**A third-party skill.** Install it project-scoped, so `skills-lock.json` records the pin:

```sh
nub dlx skills add <owner>/<repo> -s <skill> -s <other-skill> -a claude-code -y
./install.sh
```

Repeat `-s` per skill. A comma-separated list is rejected, and the agent id is `claude-code`, not `claude`. The CLI writes the files into `.claude/skills/`, and `install.sh` moves them into `skills/`. The same two commands update a pinned skill. A fresh clone needs no restore step, because the skill directories are committed.

**A rule.** Add `rules/<topic>.md`. Give it `paths:` frontmatter unless it genuinely applies to every session, because a rule without `paths` loads at startup in every project and spends context there. Keep the content in a skill and let the rule point at it.

Do not put an always-on rule in `rules/`. `AGENTS.md` already loads every session, so a second copy in `~/.claude/rules` doubles the tokens, and Claude Code picks arbitrarily between two rules that disagree.

## Sandboxes

A `sbx` container gets the skills store and the mounted workspace. It does not get `~/.claude/rules`, `~/.claude/CLAUDE.md`, or `~/.claude/settings.json`. So the reach splits three ways:

| Content | Reaches a sandbox | How |
| --- | --- | --- |
| Skills | yes | the skills store |
| A project's own `CLAUDE.md` and `.claude/rules/` | yes | the mounted workspace |
| `~/.claude/*`, including rules, settings, and subagents | no | host only |

So `test-writer` does not exist inside a sandbox. The `writing-tests` skill it wraps does, which is why the gate lives in the skill and not in the agent. A host `~/.claude/settings.json` key does not reach a sandbox on its own either, so the kit carries the `attribution` key with a command. The commit prohibition also stays in `AGENTS.md`, because the setting only strips the trailers and the prose covers the rest.

### Closing the gap with a kit

Committing `CLAUDE.md` to a work repository needs approval. A **kit** closes the gap from outside the repository instead, so nothing is committed anywhere.

The kit is a directory. `spec.yaml` and the scripts under `sbx-kit/files/home/.local/lib/ghost-in-the-shell/` are written by hand. `build-kit.sh` writes the rest: a copy of `AGENTS.md` as `files/home/.claude/CLAUDE.md`, copies of `rules/`, and two git config files. `install.sh` runs it on every run so the copies cannot drift, and `.gitignore` keeps them out of the repository.

```sh
# in a project that holds its own sbxenv.yaml: ~/.sbxenv.yaml adds the kit
sbx env run

# or name the kit on one sandbox
sbx run --kit ~/github/aabedraba/ghost-in-the-shell/sbx-kit claude .

# or on a sandbox that already exists (this recreates the container)
sbx kit add claude-js-sdk ~/github/aabedraba/ghost-in-the-shell/sbx-kit
```

`sbx env create` and `sbx env run` with no PATH merge `~/.sbxenv.yaml` under the project, as a base layer. That file sets `schemaVersion: "1"` (not the kit schema), `agent: claude`, and this kit as an absolute path. sbx resolves a relative kit path against the file that declares it, which is `~` here. A project with its own `sbxenv.yaml` gets the base layer too. If you name a PATH, sbx skips the base layer.

The base layer declares no `workspace:`, and sbx rejects the key in a user-level file:

```
ERROR: invalid /Users/you/.sbxenv.yaml: "workspace" is not allowed in a user-level
environment file; .sbxenv.yaml is merged beneath every project, and "workspace"
identifies a single one
```

The file merges under every project, and a workspace names one directory, so the project declares it. Copy `templates/project/sbxenv.yaml` into the repository root, which sets `workspace: .`. Without that file the sandbox mounts nothing, and the agent works in the container's own filesystem.

Verified inside a fresh `claude` sandbox: `~/.claude/CLAUDE.md`, all three rules with their `paths:` frontmatter intact, and all 13 skills. That makes the table above read:

| Content | Reaches a sandbox | How |
| --- | --- | --- |
| `AGENTS.md`, as `~/.claude/CLAUDE.md` | yes | the kit |
| `rules/` | yes | the kit |
| The `attribution` and `cleanupPeriodDays` keys in `~/.claude/settings.json` | yes | the kit, with a `jq` merge |
| The commit signing rule for work repositories | yes | the kit, with a git `includeIf` |
| Worktrunk, as the `wt` binary and the Claude Code plugin | yes | the kit, with an install command |

### The attribution and retention settings

sbx owns `~/.claude/settings.json`. The `claude` agent spec writes the whole file at create time, with the theme, the model, and the `bypassPermissions` flags. A `setup.files` entry at that path either loses to that write or replaces those flags, so `settings.sh` merges two keys instead:

```json
{ "attribution": { "commit": "", "pr": "", "sessionUrl": false }, "cleanupPeriodDays": 36500 }
```

**`cleanupPeriodDays` keeps the transcripts.** The default is 30 days, and Claude Code deletes an older transcript without a message. A sandbox transcript lives only in a volume inside that sandbox, so nothing else has a copy. The minimum is `1`, and `0` fails validation, so a large number is the only way to keep them.

The merge runs twice, and it is idempotent both times. `setup.install` runs after the agent spec's write and finishes before the agent starts, which covers the first session in a new sandbox. `setup.startup` runs on every container start, in case a start re-seeds the file.

**`commit` and `pr` take a string, not a boolean.** Claude Code types each one as the attribution text, so the empty string means "no text". `false` is off-schema and it is the trap here, because a user settings file passes the boolean through and it reads as falsy, which looks like it works. Two things prove the string is the real shape. The internal test for "the user turned this off" is `commit === ""`. And `/etc/claude-code/managed-settings.json` accepts the string form and rejects the boolean form:

```
Detail: /etc/claude-code/managed-settings.json: Failed schema validation. This field was ignored.
```

That managed file is the other place the setting can live. It has the highest precedence, and sbx never writes it, so it needs no merge. It needs a root command, because a `setup.files` entry cannot own a path outside `/home/agent`. The kit uses the merge instead, to keep one copy of the setting and to leave the sandbox free to change it.

### Commit signing in a sandbox

The host signs work commits, because `~/.gitconfig-unikraft` sets `commit.gpgsign` and `tag.gpgsign`, and `~/.gitconfig` includes that file for `gitdir:~/github/unikraft*/**`. A sandbox did not sign, and the git history shows both states in one branch:

```
G  test: Add unit tests for waitUntilReady   <- committed on the host
N  feat(core): Add base64 helpers            <- committed in a sandbox
```

sbx writes the container's `~/.gitconfig` with the resolved identity for the workspace, and it writes no signing keys. Two facts make the host rule transferable:

- The ssh agent is forwarded, and it holds the key. Check with `sbx exec <name> -- ssh-add -l`.
- A bind-mounted workspace keeps its host path inside the container, so the same `includeIf` pattern still selects the work repositories.

So `build-kit.sh` reads the pattern out of `~/.gitconfig`, expands the `~` to the absolute host home, and writes two files under `files/home/`. `.gitconfig-unikraft` holds the signing config and the public key. `.gitconfig-ghost-in-the-shell` holds the `includeIf` for that pattern. One static install command registers the second file as `include.path` in the container's `~/.gitconfig`. git ignores an include whose file is absent, so the command is safe on a host with no work rule.

`user.signingkey` is a literal `key::ssh-ed25519 AAAA...`, not a path, because the container has no `~/.ssh`. git then asks the forwarded agent to sign. Verified in a sandbox: a repository under the work path resolves `commit.gpgsign=true` and the commit carries a `gpgsig` header, and a repository outside that path leaves `commit.gpgsign` unset.

The kit does not copy the work config itself. That file also sets the work email, and sbx already resolves the email per workspace.

`%G?` prints `N` for a signature it cannot verify, which reads the same as no signature at all. `gpg.ssh.allowedSignersFile` is what separates them, so `~/.gitconfig-unikraft` points it at `~/.ssh/allowed_signers`.

`templates/project/CLAUDE.md` is still there for a repository you *can* commit to, where a teammate should inherit the conventions. The kit is the route when you cannot, or when the preferences are only yours.

### Worktrunk in a sandbox

`wt` manages git worktrees, and its Claude Code plugin is what makes the agent reach for it. The kit installs both.

The sandbox image holds no `xz`, no `apt`, and no `cargo`, so worktrunk's own installer script fails: it unpacks a `.tar.xz`. Python holds the `lzma` module, so `worktrunk.sh` fetches the release asset, checks the sha256, and unpacks it without `xz`. The two binaries go to `~/.local/bin`, which is already on the sandbox PATH.

The plugin comes from worktrunk's own marketplace:

```sh
claude plugin marketplace add max-sixty/worktrunk
claude plugin install worktrunk@worktrunk --scope user --yes
```

It carries two skills, `worktrunk` and `wt-switch-create`. They route worktree creation through `wt switch --create` and not through `git worktree`. It also carries the hooks that mark an active session in `wt list`. So `AGENTS.md` needs no rule for `wt`.

`claude plugin install` declares `extraKnownMarketplaces` and `enabledPlugins` in `~/.claude/settings.json`, which sbx owns and can re-seed. So `worktrunk-plugin.sh` runs at startup as well as at install, the same as the settings merge. Both halves are idempotent, and each one exits 0 when the work is already done or when the network is not available.

`worktrunk.sh` takes the release as its one argument. The kit argument `worktrunk_version` supplies it, and it defaults to `latest`. Pin one version with `--kit-arg worktrunk_version=v0.77.0` at create. The upstream `.sha256` file checks the asset in both cases.

Verified in a fresh sandbox: `wt v0.77.0`, and `claude plugin list` shows `worktrunk@worktrunk` as enabled. `wt list` reads the mounted workspace, and all of it survives a container restart.

The statusline is the one piece the kit leaves out. `"statusLine": {"type": "command", "command": "wt list statusline --format=claude-code"}` in `~/.claude/settings.json` shows the worktree state, the model, and the context use. Add it to the same `jq` merge if you want it.

### nub in a sandbox

`AGENTS.md` tells the agent to use `nub` and never `node` or `npm`. The sandbox image has Node but no `nub`, so the kit installs it. `nub.sh` gets the release `.tar.gz`, checks the sha256, and extracts it into `~/.nub`. This is the same layout that the upstream installer writes, so `nub upgrade` still works. Then the script links `nub`, `nubx`, and `nubr` into `~/.local/bin`, which is on the sandbox PATH. The script does not use the upstream installer, because that installer edits a shell profile.

The kit argument `nub_version` sets the release, and its default is `latest`. To use one version, add `--kit-arg nub_version=v0.9.3` when you create the sandbox.

Verified in a new sandbox: `nub v0.9.3`, `nubx` runs, a `.ts` file runs on the image's Node, and all of it is still there after a container restart.

### The kit spec

`sbx kit` is experimental, and Docker documents it. The normative text is [SPEC-v2.md](https://github.com/docker/sbx-kits-contrib/blob/main/spec/SPEC-v2.md) in `docker/sbx-kits-contrib`, and that repository holds the kits to copy from.

This kit stays on `schemaVersion: "2"`. sbx 0.45 adds v3 kits, but a v3 mixin cannot combine with a v1 or a v2 kit, and the built-in `claude` kit is still v2. Do not migrate until the `claude` kit in `docker/sbx-kits-contrib` is v3. The v3-only features wait until then too: network rules by HTTP method and path, and install-phase requirements.

A kit is a directory with a `spec.yaml` and an optional `files/` directory:

| Piece | What it does |
| --- | --- |
| `files/home/<path>` | Lands in `/home/agent/<path>` at create. A later kit wins. Only `home` and `workspace` are valid targets |
| `setup.install[]` | `{command (a shell string), user, description}`. Runs once at create, after the agent spec's own install |
| `setup.startup[]` | `{command (an argv array), user, description, background}`. Runs at every container start |
| `setup.files[]` | `{path (absolute), content, mode, onlyIfMissing}`. Inline content, for a file that needs `${WORKDIR}` |
| `requires.agent` | The base agent this mixin composes onto |
| `args` | Declared arguments, each with a `default` or `required: true`. `${{ kit.args.<name> }}` substitutes before decode |
| `agentInstructions.content` | For a mixin, the spec says it lands in `kits-memory/<kit-name>.md`. This repo does not use it, see below |

Three facts shape this kit:

- A file under `files/home/` arrives with mode 0644, whatever its mode on disk. So each script runs as `sh <path>`, never as an executable.
- A symlink that resolves outside the kit directory fails validation. So `build-kit.sh` copies `AGENTS.md` and `rules/` and does not link them.
- The two command blocks take different `command` shapes. `setup.install` wants a string and rejects an array. `setup.startup` wants an array and rejects a string. A command can run as root with `user: "0"`, and a `files/home/` entry cannot leave `/home/agent`, so a file outside it needs a command.

`agentInstructions.content` is the field that looks right for `AGENTS.md`, and this repo deliberately does not use it. It left nothing visible under `/home/agent` in a probe, so it presumably reaches the agent at launch where `sbx exec` cannot observe it. A file under `files/home/.claude/` is verifiable, so `AGENTS.md` goes in that way. Both together would risk a second copy of the text.

### One sandbox for many repositories

A sandbox keeps the host path of its workspace. So a sandbox on a folder of repositories, such as `~/github/unikraft-cloud`, lets one agent change more than one repository, and it runs one VM instead of one for each repository.

`sb` gives each directory in `~/github` one sandbox, and the sandbox name is `claude-<folder name>`. So `~/github/unikraft-cloud/js-sdk` is in `claude-unikraft-cloud`, and `~/github/tatreez-io/app` is in `claude-tatreez-io`.

1. Make `host/zsh/zshrc` your `~/.zshrc`, which sources `sb.zsh`. See [The host shell](#the-host-shell). To keep your own `~/.zshrc`, add this line after `compinit`:

   ```sh
   source ~/github/aabedraba/ghost-in-the-shell/host/zsh/sb.zsh
   ```

2. Start Claude:

   | Command | Claude starts in |
   | --- | --- |
   | `sb` | the current directory if it is in a folder, subdirectories included. Else `~/github/unikraft-cloud` |
   | `sb js-sdk` | the repository `js-sdk`. `sb` looks in the folder of the current directory, then in `~/github/unikraft-cloud`. Tab completes the name |
   | `sb tatreez-io/app` | `~/github/tatreez-io/app`, from any directory |
   | `sb --resume` | the same directory as `sb`, and `claude` gets `--resume` |
   | `sb js-sdk --resume` | the same directory as `sb js-sdk`, and `claude` gets `--resume` |
   | `sbs` or `sbs js-sdk` | the same directory as `sb`, but zsh in a tmux session and not Claude. See [A shell in a sandbox](#a-shell-in-a-sandbox) |

   If the first word does not start with `-`, `sb` reads it as a repository name. A name that does not exist stops `sb` with an error.

**`sb` creates a sandbox that does not exist.** It copies `templates/multi-repo/sbxenv.yaml` into the folder, unless the folder has that file. Then it runs `sbx env run -d` in the folder with no PATH, so that `~/.sbxenv.yaml` adds the kit. sbx shows its plan and asks before it creates the sandbox. The folder must not be a git repository, so that the file does not get into a commit.

For a parent directory other than `~/github`, set `SB_GITHUB` before the `source` line. `SB_DEFAULT` names the folder that `sb` uses when the current directory is in no folder. Its default is `unikraft-cloud`.

**An old per-repository sandbox can hand its transcripts over.** Claude Code keys a transcript by the directory it starts in, as in `~/.claude/projects/-Users-me-github-unikraft-cloud-js-sdk/`. `sb js-sdk` starts in the same path that the `claude-js-sdk` sandbox used, so `/resume` lists a transcript that you copy in. Stream the files in as the `agent` user. `--skip-old-files` keeps a file that is already there, so the same command is safe to run twice:

```sh
sbx exec claude-js-sdk -- tar -C /home/agent -cf - .claude/projects .claude/file-history \
  | sbx exec -i claude-unikraft-cloud tar --skip-old-files -xf - -C /home/agent
sbx stop claude-js-sdk
```

If a sandbox has no `.claude/file-history`, tar prints `Cannot stat: No such file or directory` and copies the rest. `sbx exec` starts a stopped sandbox, so stop it again after the copy. If the workspace folder of a sandbox is gone, the sandbox does not start. Make an empty folder at that path for the copy, then remove it.

### A shell in a sandbox

The kit gives a sandbox the same shell as the host, as far as it can carry over:

| Piece | Where it comes from |
| --- | --- |
| zsh, fzf, and tmux | `shell.sh`, which runs `apt-get` as root at create |
| oh-my-zsh with the `robbyrussell` theme | `zsh.sh`, which clones it. `~/.zshrc` turns its self-update off |
| The aliases and functions | `shell/common.zsh`, which `build-kit.sh` copies to `~/.config/ghost-in-the-shell/` |
| The terminfo entry of the host terminal | `build-kit.sh` copies it with `infocmp`, and `shell.sh` compiles it with `tic` |
| tmux settings: mouse, a long history, and the clipboard | `files/home/.tmux.conf` |

There are three ways in:

| Command | What you get |
| --- | --- |
| `sbs js-sdk` | zsh in a tmux session called `js-sdk`, in that repository. If the connection drops, the session stays. `sbs js-sdk` again attaches to it |
| `ssh claude-unikraft-cloud.sbx` | a plain zsh in the workspace folder. `sbx setup ssh` writes the config for `*.sbx` |
| `sbx exec -it claude-unikraft-cloud zsh` | a plain zsh in the workspace folder |

In tmux, `Ctrl-b d` detaches and leaves the session running. `Ctrl-b c` opens a new window, and `Ctrl-b n` goes to the next one. A mouse selection copies to the clipboard of the Mac through OSC 52.

**The terminfo entry is the fix for most SSH problems.** An SSH login and `sbx exec -it` both pass the `TERM` of the host terminal into the sandbox. Ghostty sends `xterm-ghostty`, and Ubuntu has that entry only under the name `ghostty`. Without the entry, the line editor and every full-screen program must guess how the terminal works, and Backspace, colors, and `clear` break. For an SSH host outside sbx, Ghostty can copy the entry itself. Add `shell-integration-features = ssh-env,ssh-terminfo` to the Ghostty config.

**The sbx SSH server always starts bash.** It ignores the login shell in `/etc/passwd`, so `shell.sh` sets zsh there for the other tools, and `bash-to-zsh.sh` makes an interactive bash replace itself with zsh. The hand-over needs a terminal on stdin and stdout, no `bash -c` command, and no `CLAUDECODE` variable. So the Bash tool of Claude Code and the commands of a remote editor keep bash. To stay in bash for one session, set `GHOST_IN_THE_SHELL_BASH=1`. A login bash reads `~/.bash_profile` and not `~/.bashrc`, and the image has neither `~/.bash_profile` nor `~/.profile`. So `zsh.sh` writes a `~/.bash_profile` that reads `~/.bashrc`, as the Ubuntu default `~/.profile` does.

**A kit change reaches only a new sandbox.** To give a sandbox that exists already the same shell, run this after `./build-kit.sh`:

```sh
cd sbx-kit/files/home
COPYFILE_DISABLE=1 tar -cf - .zshenv .zshrc .tmux.conf .config/ghost-in-the-shell .local/share/ghost-in-the-shell .local/lib/ghost-in-the-shell \
  | sbx exec -i claude-unikraft-cloud tar -xf - -C /home/agent
sbx exec -u root claude-unikraft-cloud sh /home/agent/.local/lib/ghost-in-the-shell/shell.sh
sbx exec claude-unikraft-cloud sh /home/agent/.local/lib/ghost-in-the-shell/zsh.sh
```

tar prints a `LIBARCHIVE.xattr` warning for each file, because macOS adds file attributes that GNU tar does not know. The warnings do no harm.

### The host shell

`host/zsh/zshrc` is the `~/.zshrc` of the Mac. It holds the macOS paths and the host-only tools, and it sources `shell/common.zsh` for the aliases and functions. So a change to `shell/common.zsh` reaches the host and every sandbox. Link the file into place:

```sh
ln -sf ~/github/aabedraba/ghost-in-the-shell/host/zsh/zshrc ~/.zshrc
```

The file finds the repository from the target of the symlink, so the checkout can be in a different folder. It sources `shell/common.zsh` last, because `fzf` and `wt` must be on PATH before `shell/common.zsh` looks for them.

### The Rex config

`host/rex/init.lua` is the Rex config of the Mac. Link the file into place:

```sh
ln -sf ~/github/aabedraba/ghost-in-the-shell/host/rex/init.lua ~/.config/rex/init.lua
```

Then run `rex config check` to see what Rex loads, and `rex config reload` to apply a change. `rex hosts add` saves a new host on the home server, not in this file. To keep a host in the repository, declare it here with `rex.host{}`.

### Transcript backup

A sandbox keeps `~/.claude/projects` in a volume inside that sandbox. The host has no copy, and `sbx rm` or `sbx reset` deletes it. `cleanupPeriodDays` stops Claude Code deleting a transcript, but only a copy on the host protects it from sbx. The [remote-dev machine](ukc/README.md) has the same problem: it keeps `~/.claude` on the volume `remote-dev`, and if someone deletes the volume, the transcripts go with it. `host/claude-history/` makes a copy of both every day:

| File | What it does |
| --- | --- |
| `backup.sh` | Copies the `~/.claude` state out of each running sandbox, out of `$CLAUDE_HISTORY_SANDBOX` (default `claude-unikraft-cloud`), and out of each ssh alias in `$CLAUDE_HISTORY_SSH` (default `remote-dev`). It also copies the host `~/.claude/projects`. If an ssh alias does not connect, the log shows a `FAIL` line and the backup continues. The copy goes to `$CLAUDE_HISTORY_DIR/live/` (default `~/backups/claude`). Then it runs `build-index.py`. `backup.sh --all` also starts each stopped sandbox and copies it |
| `build-index.py` | Builds `claude-history.db`, a SQLite FTS5 index. It holds one row for each session and one row for each message block, tool calls and tool results included |
| `local.claude-backup.plist` | The launchd template. The job runs `backup.sh` every day at 18:00. If the Mac is asleep at that time, launchd runs the job when the Mac wakes |

The backup adds and replaces files, and never deletes one. The JSONL files are the source of truth, and the index script rebuilds `claude-history.db` from them on each run. If two folders hold the same session, the largest copy wins, because a transcript only grows at the end.

To register the job, run this from the repository root:

```sh
data=~/backups/claude
mkdir -p "$data"
sed -e "s#__REPO__#$PWD#g" -e "s#__DATA__#$data#g" host/claude-history/local.claude-backup.plist \
  > ~/Library/LaunchAgents/local.claude-backup.plist
launchctl bootout gui/$(id -u)/local.claude-backup 2>/dev/null
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/local.claude-backup.plist
```

The `bootout` line unloads an earlier copy of the job, so the same commands also update it. To run the job once now, use `launchctl kickstart gui/$(id -u)/local.claude-backup`, then read `~/backups/claude/backup.log`.

To search every conversation:

```sh
sqlite3 ~/backups/claude/claude-history.db "
SELECT m.source, m.ts, snippet(messages_fts, 0, '[', ']', '…', 12)
FROM messages_fts JOIN messages m ON m.id = messages_fts.rowid
WHERE messages_fts MATCH 'computesdk' ORDER BY rank LIMIT 10"
```

To list the files that the sessions of one sandbox edited:

```sh
sqlite3 ~/backups/claude/claude-history.db "
SELECT json_extract(text, '$.file_path') AS file, count(*) AS edits
FROM messages WHERE source = 'claude-js-sdk' AND tool IN ('Edit', 'Write')
GROUP BY file ORDER BY edits DESC"
```

A transcript is plain text, and it can hold a token that a tool printed. Keep the backup folder on this machine, or encrypt it before you copy it to another place.

### PR reviews in bb

`host/bb/pr-reviews` is the bb version of `pr-watch --all`. A bb script automation runs it on the Mac each minute. One GraphQL query gets all your open PRs and their comments, and the filter and the prompt are the same as in `pr-watch`. When a PR gets a new comment, the script:

1. Finds the worktree of the PR branch under `~/github/unikraft-cloud`, or makes it with `wt switch pr:N`. The sandbox mounts that folder at its host path, so the files are also on the Mac.
2. Starts one bb thread for the PR in the "PR reviews" section, on the `claude-unikraft-cloud` machine. The thread uses the worktree through the Flexible Worktrees provider. A later comment goes into the queue of the same thread, so it waits while you chat there.

Only the prompt tells Claude not to commit, push, or reply on GitHub. `pr-watch` added deny rules and a git hook, but this script adds nothing to the worktree. You commit from the bb diff panel, a terminal, or the thread.

When the PR is merged or closed, the script archives the thread. The worktree stays. The first time the script sees a PR, it marks the comments that exist as seen. The state is in `~/.local/state/pr-reviews/`.

To see what it would send, without a change:

```sh
PR_REVIEWS_DRY_RUN=1 PR_REVIEWS_BACKLOG=1 host/bb/pr-reviews
```

To register the automation, run this from the repository root on the Mac:

```sh
bb automation create --project proj_personal --name "PR reviews" --cron '* * * * *' \
  --script-file host/bb/pr-reviews --interpreter bash --timeout 5m
```

bb runs a private copy of the script. After you change the file, run the refresh command that `bb automation create` prints. Stop the `pr-watch` watchers first (`sbx exec claude-unikraft-cloud tmux kill-session -t prs`), or both handle each comment.

### PR numbers in bb thread titles

`bb-plugins/bb-plugin-pr-title` is a bb plugin. When a thread has a PR, the plugin changes the thread title to `#<number> - <title>`. For example, "Prepare user suspension tools" becomes "#1388 - Prepare user suspension tools". If the thread has no title, the plugin uses the PR title.

The plugin gets the PR of the thread environment from the built-in `bb--github-pr-status` plugin. That plugin runs `gh` for the current branch, so a thread that opens a PR gets the number at the end of that turn. The plugin examines a thread each time a turn ends, and examines all threads that are not archived when it loads. If you remove the prefix, the plugin adds it again at the end of the next turn.

`./install.sh` installs it, together with the other plugins in `bb-plugins/`. bb loads `server.ts` from this folder. After you change it, run `bb plugin reload pr-title`. A `git pull` reloads it for you.

### Other sandbox facts

- `sbx skills import` **skips a symlink inside a skill folder**, so a skill directory must hold real files. A top-level symlink to a directory *is* followed, which is what makes the `install.sh` link farm work.
- A sandbox mounts the skills store read-only at `~/.claude/skills` by default. `--skills=off|readonly|readwrite` at create, or the `skills.defaultMode` setting, changes this. The kit writes nothing into `~/.claude/skills`, so the default is correct here.
- `sbx reset` clears the skills store, so re-run `./install.sh` after one.
- `sbx skills import` adds and replaces, and never removes. After you delete a skill, `sbx skills rm --force <name>` takes it out of the store. The `syncing-skills` skill carries the checks.
- The sandbox home is `/home/agent` and the user is `agent`. `build-kit.sh` hardcodes this. Re-check with `sbx exec <name> -- sh -lc 'echo $HOME'` if a future sbx release changes it.

## Third-party sources

- [`mattpocock/skills`](https://github.com/mattpocock/skills): `grill-with-docs`, `grilling`, `domain-modeling`, `wait-what`, `handoff`, `writing-for-agents`. `grill-with-docs` is a three-line stub that calls `grilling` and `domain-modeling`, so all three have to be installed together.
- [`github/gh-stack`](https://github.com/github/gh-stack): the `gh-stack` skill.
- [`cloudflare/workerd`](https://github.com/cloudflare/workerd): the `receiving-code-review` skill.
- [`jedevc/voice.md`](https://github.com/jedevc/voice.md): the `voice` skill. Its `references/voice.md` is a copy of `VOICE.md`.
- [PostHog](https://github.com/PostHog/posthog): the four writing skills and the `test-writer` agent, all vendored and edited.

The `nub` skill is mine. The upstream one from `nubjs/nub` was long, and the short command map I kept as a note served better, so the note became the skill.

## Memory

The repository name is misleading about one thing, so be clear on it. Claude Code's **auto-memory** does not live here. It lives outside the checkout, at:

```
~/.claude/projects/<project>/memory/
    MEMORY.md        the index, first 200 lines loaded every session
    <topic>.md       one fact per file, read on demand
```

It is per-repository and machine-local. Claude writes it from your corrections, and nothing syncs it between machines or into a sandbox.

`memory/` in this checkout is therefore a **separate, hand-curated store**, and it is empty until you decide what it is for. Three options:

1. **Leave it empty and delete it.** Anything an agent must always know belongs in `AGENTS.md`, a rule, or a skill, because those are the things that actually get distributed. This is the honest default.
2. **Use it for notes you write yourself**, in the same frontmatter shape as auto-memory, and reference them from `AGENTS.md` with an `@` import when you want one loaded.
3. **Point auto-memory at it** with `autoMemoryDirectory` in `~/.claude/settings.json`. Understand the cost first: set at user scope it makes *every* project share one memory directory, so notes from unrelated repositories mix. Set it in a project's `.claude/settings.json` instead if you want it per-project.

```json
{ "autoMemoryDirectory": "~/github/aabedraba/ghost-in-the-shell/memory" }
```

The distinction that matters: auto-memory is what Claude learned on one machine. This repository is what I decided, everywhere.

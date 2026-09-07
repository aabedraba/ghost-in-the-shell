# agent-memory

My agent configuration, in one checkout. Skills I wrote or vendored, third-party skills pinned to a version, path-scoped rules, and a subagent. One script links it into every place an agent tool looks for it.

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

A kit covers what the skills store cannot: `CLAUDE.md`, the rules, and the `attribution` key in `~/.claude/settings.json`. It needs a flag at sandbox creation, so it is a deliberate step rather than something that follows you around. That is the reason the pointer-shaped rule still matters: a skill arrives everywhere by default, and a rule only where you asked for it.

That is why `rules/writing-tests.md` is 12 lines and `skills/writing-tests/SKILL.md` is 150.

## Layout

```
agent-memory/
├── AGENTS.md              always-on core: Simplified Technical English, commits, nub
├── CLAUDE.md              symlink to AGENTS.md, so Claude Code reads it too
├── install.sh             links this repo into ~/.claude, ~/.agents, and the sbx store
├── build-kit.sh           generates sbx-kit/ from AGENTS.md + rules/ + settings, for sandboxes
│
├── skills/                MINE. Authored or vendored, edited by hand, no upstream
│   ├── writing-simplified-technical-english/
│   ├── committing/
│   ├── writing-code-comments/
│   ├── writing-tests/
│   │   ├── SKILL.md
│   │   └── references/mistakes-we-make.md
│   ├── writing-user-facing-copy/
│   └── writing-pr-descriptions/
│
├── agents/
│   └── test-writer.md     subagent that runs the writing-tests gate before it writes
│
├── rules/                 path-scoped pointers, linked to ~/.claude/rules/agent-memory
│   ├── javascript-tooling.md      triggers on a JS or TS file, or a package.json
│   ├── writing-code-comments.md   triggers on a source file
│   └── writing-tests.md           triggers on a test file
│
├── .agents/skills/        THEIRS. Installed by the skills.sh CLI
├── .claude/skills/        THEIRS. Same, plus symlinks the CLI made
├── skills-lock.json       the pin list for everything under THEIRS
│
├── templates/project/
│   └── CLAUDE.md          starter to commit into a project, so it reaches a sandbox
│
├── tooling/javascript.md  my own reference note on nub
└── memory/                hand-curated notes. NOT Claude's auto-memory, see below
```

`skills/` and `.agents/skills/` hold different classes of thing. `skills/` is content I own and edit. `.agents/skills/` and `.claude/skills/` are third-party installs, restorable from `skills-lock.json`. Never edit a `SKILL.md` in that tree, because the next `skills update` overwrites the change. Fork it into `skills/` instead.

The one exception is automated. Upstream skills ship a manifest per agent under `<skill>/agents/*.yaml`, for Codex and other agents. I use Claude only, and Claude reads the `SKILL.md` frontmatter instead, so those files are inert here. `install.sh` prunes them on every run, which keeps them out after an update.

Vendoring is one-way. Once a skill in `skills/` is edited it has no upstream, so it cannot be updated automatically. `writing-code-comments`, `writing-tests`, `writing-user-facing-copy`, and `writing-pr-descriptions` came from [PostHog](https://github.com/PostHog/posthog) and are edited: the Django, ClickHouse, kea, and Python parts are gone, and the test skill is retargeted to TypeScript and vitest.

## Install

```sh
./install.sh --dry-run   # see what would change
./install.sh             # apply
```

It does six things:

1. Links every skill, mine and theirs, into `~/.agents/skills/<name>`, then mirrors `~/.claude/skills/<name>` to it. `~/.agents/skills` is the first directory `sbx skills import` scans, and it follows a top-level symlink to a directory.
2. Links `rules/` to `~/.claude/rules/agent-memory`. A symlink is the only way to share rules, because a plugin cannot carry them.
3. Links each file in `agents/` into `~/.claude/agents/`, which makes the subagent available in every project.
4. Sets `attribution.commit` and `attribution.pr` to the empty string, and `attribution.sessionUrl` to `false`, in `~/.claude/settings.json`. That stops Claude Code adding its own commit trailer and PR footer.
5. Reports what `~/.gitconfig-unikraft` says about commit signing. It writes nothing there, because `user.signingkey` is git identity and that stays mine.
6. Rebuilds `sbx-kit/` from `AGENTS.md` and `rules/`, then runs `sbx skills import --force`.

It is idempotent, and it moves a conflicting real directory into `~/.agents/skills-backup-<timestamp>/` rather than deleting it. It backs `settings.json` up before it edits it.

`~/.claude/CLAUDE.md` already imports this repo's `AGENTS.md`:

```markdown
@~/github/aabedraba/agent-memory/AGENTS.md
```

## The two distribution routes

**Symlink, through `install.sh`.** For me, on my machines. It is the only route that reaches `sbx`, because the sandbox store scans `~/.agents/skills` and knows nothing about plugins.

**Plugin, through `.claude-plugin/`.** For sharing with somebody else.

```sh
claude plugin marketplace add ~/github/aabedraba/agent-memory
claude plugin install agent-memory@aabedraba
```

Pick one per machine. Both at once loads the skills in `skills/` twice.

## Adding things

**A skill of my own.** Create `skills/<name>/SKILL.md`, add the path to the `skills` array in `.claude-plugin/plugin.json`, then run `./install.sh`. Write the frontmatter `description` for the model that has to decide whether to invoke it: say what it does, when to use it, and what it is not for.

**A third-party skill.** Install it project-scoped, so `skills-lock.json` records the pin:

```sh
nub dlx skills add <owner>/<repo> -s <skill> -s <other-skill> -a claude-code -y
./install.sh
```

Repeat `-s` per skill. A comma-separated list is rejected, and the agent id is `claude-code`, not `claude`. Restore on a new machine with `nub dlx skills experimental_install`.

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

`build-kit.sh` generates `sbx-kit/` from `AGENTS.md` and `rules/`, and `install.sh` rebuilds it on every run so it cannot drift.

```sh
sbx run --kit ~/github/aabedraba/agent-memory/sbx-kit claude .

# or on a sandbox that already exists (this recreates the container)
sbx kit add claude-js-sdk ~/github/aabedraba/agent-memory/sbx-kit
```

Verified inside a fresh `claude` sandbox: `~/.claude/CLAUDE.md`, all three rules with their `paths:` frontmatter intact, and all 13 skills. That makes the table above read:

| Content | Reaches a sandbox | How |
| --- | --- | --- |
| `AGENTS.md`, as `~/.claude/CLAUDE.md` | yes | the kit |
| `rules/` | yes | the kit |
| The `attribution` key in `~/.claude/settings.json` | yes | the kit, with a `jq` merge |
| The commit signing rule for work repositories | yes | the kit, with a git `includeIf` |

### The attribution setting

sbx owns `~/.claude/settings.json`. The `claude` agent spec writes the whole file at create time, with the theme, the model, and the `bypassPermissions` flags. A `setup.files` entry at that path either loses to that write or replaces those flags, so the kit merges one key instead:

```json
{ "attribution": { "commit": "", "pr": "", "sessionUrl": false } }
```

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

So `build-kit.sh` reads the pattern out of `~/.gitconfig`, expands the `~` to the absolute host home, and puts two things in the kit. A `setup.files` entry writes `/home/agent/.gitconfig-unikraft`, and a command registers the `includeIf` in the container's `~/.gitconfig`.

`user.signingkey` is a literal `key::ssh-ed25519 AAAA...`, not a path, because the container has no `~/.ssh`. git then asks the forwarded agent to sign. Verified in a sandbox: a repository under the work path resolves `commit.gpgsign=true` and the commit carries a `gpgsig` header, and a repository outside that path leaves `commit.gpgsign` unset.

The kit does not copy the work config itself. That file also sets the work email, and sbx already resolves the email per workspace.

`%G?` prints `N` for a signature it cannot verify, which reads the same as no signature at all. `gpg.ssh.allowedSignersFile` is what separates them, so `~/.gitconfig-unikraft` points it at `~/.ssh/allowed_signers`.

`templates/project/CLAUDE.md` is still there for a repository you *can* commit to, where a teammate should inherit the conventions. The kit is the route when you cannot, or when the preferences are only yours.

### The kit spec

`sbx kit` is experimental and undocumented. The schema below came from probing the binary's strict YAML parser, so treat it as observed rather than official. `spec.yaml` is generated as JSON, because YAML is a superset of JSON and that removes every escaping bug.

| Field | Value |
| --- | --- |
| `schemaVersion` | `"1"` or `"2"` |
| `kind` | `sandbox` or `mixin`. Use `mixin` to extend an agent |
| `name`, `version`, `description` | strings |
| `setup.files[]` | `{path (absolute, required), content, mode}`. No other field, so a file has no `user` and no append mode |
| `setup.install[]` | `{command (a shell string), user, description}`. Runs at create time, after the agent spec's own install |
| `setup.startup[]` | `{command (an argv array), user, description}`. Runs at every container start |
| `environment.variables` | a map |
| `agentInstructions.content` | a string. **Unverified**, see below |
| `credentials` | not explored |

The two command blocks take different `command` shapes, which the parser does not forgive. `setup.install` wants a string and rejects an array. `setup.startup` wants an array and rejects a string. A kit command can run as root with `user: "0"`, and a `setup.files` entry cannot, so a file outside `/home/agent` needs a command.

`agentInstructions.content` is the field that looks right for `AGENTS.md`, and this repo deliberately does not use it. It left nothing on disk in either a `shell` or a `claude` sandbox, so it presumably reaches the agent at launch where `sbx exec` cannot observe it. An injected file is verifiable, so `AGENTS.md` goes in through `setup.files`. Using both would risk loading the text twice.

### Other sandbox facts

- `sbx skills import` **skips a symlink inside a skill folder**, so a skill directory must hold real files. A top-level symlink to a directory *is* followed, which is what makes the `install.sh` link farm work.
- `sbx reset` clears the skills store, so re-run `./install.sh` after one.
- The sandbox home is `/home/agent` and the user is `agent`. `build-kit.sh` hardcodes this. Re-check with `sbx exec <name> -- sh -lc 'echo $HOME'` if a future sbx release changes it.

## Third-party sources

- [`mattpocock/skills`](https://github.com/mattpocock/skills): `grill-with-docs`, `grilling`, `domain-modeling`, `wait-what`, `handoff`. `grill-with-docs` is a three-line stub that calls `grilling` and `domain-modeling`, so all three have to be installed together.
- [`nubjs/nub`](https://github.com/nubjs/nub): the `nub` skill.
- [PostHog](https://github.com/PostHog/posthog): the four writing skills and the `test-writer` agent, all vendored and edited.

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
{ "autoMemoryDirectory": "~/github/aabedraba/agent-memory/memory" }
```

The distinction that matters: auto-memory is what Claude learned on one machine. This repository is what I decided, everywhere.

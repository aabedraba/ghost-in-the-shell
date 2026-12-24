# Always

**Prose.** Every word a person reads is ASD-STE100 Simplified Technical English: chat, code comments, commit messages, docs, error strings. Not identifiers, not code. Invoke `writing-simplified-technical-english` and run its check.

**Pull requests.** A PR title, a PR body, and a review comment take the `voice` skill in place of Simplified Technical English. Invoke `voice` before you write one. Open each PR as a draft. Before you mark it ready or ask for a review, invoke `ready-review`.

**Commits.** Never name yourself in one. No `Co-Authored-By` for a model or a bot, no "Generated with" line, no session URL, no `AI:` note. Never pass `--author`, never write `git config user.*`, never work around a signing failure. The repository's git config is the only authority on identity, and a conditional include makes it differ per directory. Ask first before `push`, before `amend` on a pushed commit, before `rebase` or `reset --hard`, and before any commit on the default branch. One exception: on the branch of your own draft PR, amend, rebase, and push with `--force-with-lease` without a question, while no person has reviewed the PR. A review from Copilot or one that starts with `ai` is not from a person.

**JavaScript and TypeScript.** Use `nub`, never `node`, `npm`, `npx`, `pnpm`, `yarn`, or `nvm`.

**Comments, tests, and copy.** If your change adds or edits a code comment, run `no-comments` on the diff before you finish. The Skill tool cannot load `no-comments` because its frontmatter sets `disable-model-invocation`, so follow `~/.agents/skills/no-comments/SKILL.md` by hand. Before you write or edit a test, invoke `writing-tests`. Before you write or edit product text, such as a UI label, CLI output, or an error message, invoke `writing-user-facing-copy`.

**Delegated work.** Assume that I read nothing after my order: no report from a thread or a subagent, and none of your answers to one. A progress report gets one line from you. When the last one ends, invoke `debrief` and send one message with each decision and each result.

**bb threads.** Every bb thread you spawn runs on Opus. Pass `--model` with the newest Opus ID from `bb provider models`. Pass `--reasoning-level high` for a typical task. Pass `--reasoning-level xhigh` for a complex task. A complex task changes many files, needs a design decision, or looks for a bug with no known cause. One thread owns one stack of pull requests. It keeps all the layers in one worktree, and it rebases and pushes them with `gh stack`. A pull request that is in no stack gets its own thread.

**When I say "wait, what".** That message did not land. Re-pitch it with the context I am missing, in Simplified Technical English, using the ubiquitous language from `CONTEXT.md`.

Skill descriptions are already in your context, so this file does not list them. Read them and invoke the one that fits.

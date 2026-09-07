---
name: committing
description: >
  Governs how an agent makes a commit: whose name goes on it, what the message says, and what the agent must never touch.
  Use ALWAYS before `git commit`, before `git commit --amend`, and when asked to write or rewrite a commit message.
  Forbids agent self-attribution of every kind (no `Co-Authored-By` trailer, no "Generated with" line, no session URL, no `--author` override, no "AI:" note in the body), because the commit records who is accountable for the change and that is the human.
  Treats the repository's own git configuration as the only authority on identity and signing, and forbids working around a signing failure.
  Carries the Conventional Commits shape, the subject rules, and the body rules, all under Simplified Technical English.
  For a PR body use `/writing-pr-descriptions`; for the prose rules themselves use `/writing-simplified-technical-english`.
---

# Committing

A commit says who is accountable for a change. That is the person who asked for it and who will answer for it in review, not the agent that typed it.

## Never attribute the commit to yourself

Do not add any of these, in the subject, the body, or a trailer:

- A `Co-Authored-By:` trailer naming Claude, an assistant, a model, or a bot.
- A `Generated with ...` or `Made with ...` line.
- A session, chat, or transcript URL.
- An `AI:`, `agent:`, or `assistant:` note anywhere in the message.
- A `Signed-off-by:` trailer that is not the human's own.

The reason is not style. A trailer that names a model puts a non-accountable party on the record, and it survives in `git log` and `git blame` for the life of the repository.

Claude Code has a settings-level switch for this:

```json
{
  "attribution": { "commit": false, "pr": false, "sessionUrl": false }
}
```

That switch is the belt. This skill is the braces, because it also covers agents that do not read that setting, and it covers the body text that the setting does not touch.

An exception exists, and it is narrow: a `Co-Authored-By:` trailer naming **another human** who worked on the change is correct. Add it when the user says so.

## Identity comes from git config, never from a flag

The repository's git configuration is the only authority. Read it, obey it, and do not set it.

```sh
git config user.name
git config user.email
git config commit.gpgsign
```

Rules:

- **Never pass `--author`.** It rewrites the author on a single commit and hides the mismatch from the person who configured the repository.
- **Never run `git config user.email` or `user.name` as a write.** If the resolved identity looks wrong, say so and stop. Do not fix it.
- **Expect the identity to differ per directory.** A conditional include (`includeIf "gitdir:..."`) resolves a different address inside a work tree than outside it, so the value you read in one repository does not predict the next one.
- **Check before the first commit in an unfamiliar repository.** One `git config user.email` costs nothing and catches a personal address on a work commit.

### A signing failure is a stop, not an obstacle

If signing is configured and the commit fails to sign, the commit does not happen. Report the error and stop.

Never do any of these to get past it:

- `--no-gpg-sign` on the commit.
- `git config commit.gpgsign false`, at any scope.
- Unsetting or repointing `user.signingkey`.
- Suggesting the user turn signing off.

An unsigned commit in a repository that requires signatures fails its branch protection later, so the workaround only moves the failure.

## The message

### Subject

Follow the repository's convention. Read the last 20 subjects before you write one:

```sh
git log --format='%s' -20
```

Where the repository uses [Conventional Commits](https://www.conventionalcommits.org), the shape is:

```
type(scope): Description
```

- **Type** from the set the repository already uses. Commonly `feat`, `fix`, `refactor`, `chore`, `build`, `ci`, `docs`, `test`, `perf`.
- **Scope** from the set the repository already uses. Take it from `git log`, do not invent one.
- **`!`** before the colon for a breaking change: `chore!: Raise the runtime floor to Node 22`. Add a `BREAKING CHANGE:` footer that says what breaks and what the caller does instead.
- **Description** in the imperative, and capitalized or lower-case to match the repository. Do not end it with a full stop.
- Keep the whole subject under 72 characters.

The description says what the commit does, in the imperative, as an instruction to the codebase: `Add a readiness waiter`, not `Added a readiness waiter` and not `Adds a readiness waiter`.

### Body

The body is optional. Write one when the subject cannot carry the reason.

- Say **why**, not what. The diff carries the what.
- Name the alternative you rejected, where a reader would question the choice.
- Reference an issue or a PR by number where one exists.
- Wrap at 72 characters.
- Do not narrate the session. `Then I ran the tests` is a fact about your work, not about the change.
- Do not list the files you touched. `git show --stat` does that better.

### The prose rules

Both the subject and the body follow Simplified Technical English: active voice, simple tenses, no `-ing` clauses, keep the articles, one topic per paragraph, no idioms, no em-dash. Use `/writing-simplified-technical-english` for the rewrite patterns and the check.

## What needs the user's word first

Ask before you do any of these, every time, even if the user allowed it earlier in the session:

- `git push`, and `git push --force` above all.
- `git commit --amend` on a commit that is already pushed.
- `git rebase`, `git reset --hard`, `git clean -f`, `git branch -D`.
- A commit directly on the default branch. Offer a branch instead.

`git add` and `git commit` on a branch are ordinary work and need no separate permission.

## Before you commit

1. `git config user.email` resolves to the address this repository should use.
2. `git diff --staged` is what you intend to commit, and nothing else.
3. No secret, token, key, `.env` file, or credential is in the staged diff.
4. The subject matches the shape in `git log --format='%s' -20`.
5. The message names no agent, model, assistant, or session.
6. The message passes the Simplified Technical English check.

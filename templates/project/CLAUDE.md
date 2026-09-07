<!--
Starter CLAUDE.md for a project checkout. Copy it to the repository root and
edit the project-specific parts.

Why this file exists, and why it repeats a few lines from ~/.claude:

  A Docker Sandboxes container gets the skills store and the mounted workspace.
  It does not get ~/.claude/rules, ~/.claude/CLAUDE.md, or ~/.claude/settings.json.
  So anything an agent must obey inside a sandbox has to live either in a skill
  or in this file, which arrives with the checkout.

Before you commit this to a shared repository, decide which lines are a project
standard and which are your personal preference. A teammate inherits all of it.
The nub section is the usual example: it is a personal toolchain choice unless
the team adopted it.
-->

# <project name>

<one paragraph: what this is, who uses it, and the one thing a newcomer gets wrong>

## Commands

| Task | Command |
| --- | --- |
| Install | `nub install` |
| Test | `nub run test` |
| Typecheck | `nub run typecheck` |
| Lint | `nub run lint` |
| Build | `nub run build` |

## Toolchain

Use `nub` for JavaScript and TypeScript. Never invoke `node`, `npm`, `npx`, `pnpm`, `yarn`, or `nvm` directly. Use `nub <file>`, `nub run <script>`, `nubx <tool>`, `nub install`, and `nub add <pkg>`. `nub --node <file>` gives strict, unaugmented Node for one run.

The `package.json` scripts still spell out `npm run` internally. That is the project's own text, so leave it alone and invoke it with `nub run`.

## Writing

Write every word a person reads in ASD-STE100 Simplified Technical English: comments, commit messages, PR bodies, docs, and the message on any error this library throws. It does not apply to identifiers.

- Active voice, with a stated subject.
- Simple tenses. No perfect and no progressive form.
- No `-ing` clause.
- Keep the articles.
- The same word for the same thing, every time.
- No em-dash. Use `because`, `so that`, `which means`, or `to avoid`.

Invoke the `writing-simplified-technical-english` skill for the full rule set.

## Commits

A commit records who is accountable, and that is the human.

- Never add a `Co-Authored-By:` trailer naming an assistant, a model, or a bot.
- Never add a "Generated with" line, a session URL, or an `AI:` note.
- Never pass `--author`, and never write `git config user.name` or `user.email`.
- Read `git config user.email` before your first commit here. A conditional include may resolve a different address in this directory than outside it.
- A signing failure is a stop. Never use `--no-gpg-sign` and never turn signing off.

This repository uses Conventional Commits, and CI validates them. Read `git log --format='%s' -20` and match the type, the scope, and the capitalization before you write one. Invoke the `committing` skill for the full rules.

Ask first before `git push`, before `git commit --amend` on a pushed commit, and before any commit on the default branch.

## Tests

Invoke the `writing-tests` skill before you add or change a test. The short version: name the regression the test catches, or do not write it. Extend the nearest existing test before you add a new one. Inject the boundary rather than mocking a global.

## Comments

Invoke the `writing-code-comments` skill before you write a comment. The default is no comment. Explain why, never what. Never record change history, a PR number, or that an agent wrote it.

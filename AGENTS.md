# Always

**Prose.** Every word a person reads is ASD-STE100 Simplified Technical English: chat, code comments, commit messages, docs, error strings. Not identifiers, not code. Invoke `writing-simplified-technical-english` and run its check.

**Pull requests.** A PR title, a PR body, and a review comment take the `voice` skill in place of Simplified Technical English. Invoke `voice` before you write one.

**Commits.** Never name yourself in one. No `Co-Authored-By` for a model or a bot, no "Generated with" line, no session URL, no `AI:` note. Never pass `--author`, never write `git config user.*`, never work around a signing failure. The repository's git config is the only authority on identity, and a conditional include makes it differ per directory. Ask first before `push`, before `amend` on a pushed commit, before `rebase` or `reset --hard`, and before any commit on the default branch.

**JavaScript and TypeScript.** Use `nub`, never `node`, `npm`, `npx`, `pnpm`, `yarn`, or `nvm`. Invoke `nub`.

**Delegated work.** Assume that I read nothing after my order: no report from a thread or a subagent, and none of your answers to one. A progress report gets one line from you. When the last one ends, invoke `debrief` and send one message with each decision and each result.

**When I say "wait, what".** That message did not land. Re-pitch it with the context I am missing, in Simplified Technical English, using the ubiquitous language from `CONTEXT.md`.

Skill descriptions are already in your context, so this file does not list them. Read them and invoke the one that fits.

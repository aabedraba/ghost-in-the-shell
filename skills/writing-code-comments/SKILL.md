---
name: writing-code-comments
description: >
  Gates whether a code comment should exist and forces the ones that stay to explain why, not what.
  Use ALWAYS before writing or editing a comment in any language (TypeScript, JavaScript, Go, Rust, Python, SQL, shell), and when reviewing a diff that adds comments.
  Removes the comment types that clutter a codebase: narration that restates the code, change-history and chat-context notes ("previously did X", "per PR #123", "AI:"), perishable measurements and current-state stamps ("~20 min build", "currently", "today"), commented-out code, and docstrings that repeat the signature.
  Keeps the ones that earn their place: a non-obvious why, a warning about a non-local consequence, a pointer to context a future reader cannot reconstruct.
  Not for user-facing copy (see `/writing-user-facing-copy`) or commit messages (see `/committing`).
---

# Writing code comments

Run this before adding or editing any comment. The default is no comment. Good code with clear names carries most of its meaning on its own. A comment earns its place only when it tells a reader something the code cannot.

## The gate: one question

Before writing a comment, answer:

> **What does this tell a future reader that the code itself does not?**

If the answer is "it restates what the code does", delete it. Rename the variable or extract a function instead.

A comment worth keeping answers a _why_ the code cannot:

- Good: `// The API returns the size in bytes; every caller below expects kilobytes.`
- Good: `// Stripe sends the amount in cents, and the rest of this module uses dollars.`
- Good: `// Kept in sync with the ErrorKind union in src/api/errors.ts. Update both.`

## Delete these

### Narration that restates the code

- Bad: `// increment the counter` above `counter += 1`
- Bad: `// loop over users` above `for (const user of users)`
- Bad: `// return the result` above `return result`

If a block needs narration to be followed, the fix is smaller functions and better names, not a comment.

### Change history and chat context

Never record how the code got here. That belongs in the commit message and the PR description, where it attaches to the diff and stays searchable. In the source it is noise, and it goes stale at once.

- Bad: `// previously used a Set here, switched to an Array for ordering`
- Bad: `// per PR #1234`, `// as discussed`, `// changed because the old way broke`
- Bad: `// AI: generated this helper`, `// agent: refactored`
- Bad: `// TODO(2024-01): remove after the migration`, left in long after the migration

### Perishable measurements and current-state stamps

Measured timings, counts, and rates rot in silence. Nothing forces them to update, and a rotted number misleads the next person who sizes a timeout or a retry budget. The same goes for a `currently` or `today` hedge, because the sentence states the same fact without it. State the durable relationship the number stood for.

- Bad: `// skip the ~20 min build`, where the durable fact is that the build is expensive
- Bad: `// the integration job runs ~28m, so 60m is about one red result`, instead of "sized past a full run of the slowest workflow"
- Bad: `// no example currently sets a custom fetch`, where the sentence drops `currently` and says the same thing
- Bad: `// ~20 seconds in June, past 25 by July`, because trend narration is change history

Numbers that stay:

- A dated snapshot: `// as of August 2026, undici ships 8.10.1` (the date makes the staleness visible)
- A restated adjacent literal: `// runs that took more than 5 minutes (300 seconds)` beside the `300` (it updates with the code)
- A platform constant: `// GitHub caps a comment at about 64KB`
- A target or a budget: `// Target: under 15 seconds per shard` (policy, not measurement)
- Cited evidence: `// 30% peak memory on 16-core runs (#468)` (the link dates it)

### Commented-out code

Delete it. The version history holds it if anyone needs it again. Commented-out code is ambiguous to the next reader, who cannot tell whether it is a note, a rollback plan, or an accident.

### Docstrings that repeat the signature

- Bad: a docstring that repeats the function name in prose, such as `/** Gets the user by id. */` on `getUserById`
- Bad: `// type: string` on a field the type system already types
- Bad: a doc comment on a test, where the test name already says it

A TSDoc block earns its place when it documents a published API: the contract, the thrown errors, the units, an `@example`. It does not earn its place by restating the types.

## Keep these

- A **why** that is not obvious from the code: a workaround, a performance trade-off, a specification quirk, an ordering constraint.
- A **warning** about a consequence that lives elsewhere: "a change here breaks the cache key", "callers depend on this staying sorted".
- A **pointer** to context a reader cannot reconstruct from the repository: a link to the specification, the issue, or the reason somebody chose a surprising value.

## Style

Write a comment the way you write technical documentation: explicit and precise. State the reasoning, so the reader does not have to infer it. Length is not a target in either direction. Do not clip a comment to look terse, and do not pad it to look thorough. Say what needs saying, then stop.

- **Be explicit and technical.** State the cause and the effect. Name the real conditions, values, and consequences. A reader should not have to reconstruct your reasoning from a hint.
- **Follow Simplified Technical English.** Active voice, simple tenses, no `-ing` clauses, keep the articles, one topic per comment, consistent terms. Use `/writing-simplified-technical-english` for the rewrite patterns.
- **Let length follow the content.** One line is fine when one line covers it. Use more when the reasoning needs more. Neither brevity nor length is the goal.
- **No em-dash.** The tell to avoid is the clipped two-part phrase joined by a dash, such as `// do the thing — it is faster`. Use a real connective instead: `because`, `so that`, `which means`, `to avoid`.
- **Explain why, not what.** The what is in the code. The why usually is not.
- **Preserve existing comments when you move or refactor code**, unless the change makes them wrong. Do not drop an existing why just because you relocate the function.
- **Match the surrounding density.** Do not add a comment to every line of a file that had none, and do not strip a well-commented module bare.

The fix for the em-dash is the connective, not more words. A short comment is fine once the dash is gone:

- Bad: `// batch here — avoids the N+1`
- Good: `// batch here to avoid one request per instance`

## When you want to comment

Try, in order: a better name, a smaller function, a type. Reach for a comment only when none of those can carry the meaning.

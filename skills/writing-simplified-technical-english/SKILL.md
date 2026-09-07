---
name: writing-simplified-technical-english
description: >
  Carries the actual rules of ASD-STE100 Simplified Technical English, so "use Simplified Technical English" stops being a label and becomes a checkable shape.
  Use ALWAYS before writing prose a person reads: a chat reply, a code comment, a commit message, a PR body, a docstring, a README, a design note, an error string.
  Holds the rules that survive into software writing (active voice, simple tenses, no -ing clauses, keep the articles, noun strings of at most three words, one instruction per sentence, 20 words procedural and 25 descriptive, one topic per paragraph, consistent terms, no idioms) and the rewrite patterns for the two that are hardest in prose about code: the passive and the -ing form.
  Also says which rules do not transfer, so nobody applies aircraft-manual rules to a variable name.
  For the gate on whether a comment should exist at all use `/writing-code-comments`; for product copy use `/writing-user-facing-copy`; for a PR body use `/writing-pr-descriptions`.
---

# Writing Simplified Technical English

ASD-STE100 is a controlled-language standard: 53 writing rules plus a dictionary of about 900 approved words, each carrying one meaning and one part of speech. It exists so that a reader who is tired, rushed, or reading in a second language gets the sentence right on the first pass.

Two things it is not. It is not brevity. A rule-following sentence is often *longer* than the clever one it replaces, because a connective costs more words than a dash. It is not a tone. Nothing here asks for a friendly or a formal voice.

## What this applies to

| Artifact | Apply the rules |
| --- | --- |
| Chat replies, design notes, handoffs | Yes, fully |
| Code comments, docstrings | Yes, after `/writing-code-comments` decides the comment should exist |
| Commit messages, PR bodies | Yes |
| READMEs, docs, ADRs | Yes |
| Error and log strings a person reads | Yes |
| Identifiers: variable, function, type, file names | **No.** Naming follows the language convention |
| Code itself, test names, fixture data | **No** |

The dictionary is licensed, so the approved-word list is not reproduced here. Vocabulary stays a judgment call. The rules below are not.

## The rules that carry

### 1. Active voice, with a stated subject

Name the thing that acts. The passive hides it, and a reader who cannot tell who acts cannot check the claim.

- Bad: `The cache is invalidated when the key changes.`
- Good: `A key change invalidates the cache.`

Keep the passive only where the actor is genuinely unknown or genuinely irrelevant: `The connection was closed before the handshake finished.`

### 2. Simple tenses only

Use the present, past, and future simple. Do not use the perfect or the progressive.

- Bad: `The client has been retrying since the pool was exhausted.`
- Good: `The client retries because the pool is empty.`

### 3. No `-ing` clauses

This is the rule that changes software prose the most, because participles are how most of us write about code. Replace the participle with a relative clause, an infinitive, or a second sentence.

| Instead of | Write |
| --- | --- |
| `the function calling the API` | `the function that calls the API` |
| `Passing a null token throws.` | `The call throws if the token is null.` |
| `After validating the body, the handler writes.` | `The handler validates the body, then writes.` |
| `a caching layer` | `a cache layer` |
| `Retrying is safe.` | `A retry is safe.` |

A noun that is an `-ing` word in name only is fine: `a string`, `a setting`, `a warning`, `logging` as the name of a subsystem.

### 4. Keep the articles

Do not drop `a`, `an`, or `the` to sound terse. Headline grammar reads as machine output.

- Bad: `Handler drops request when queue full.`
- Good: `The handler drops the request when the queue is full.`

### 5. Noun strings of at most three words

Break a longer one with a preposition. Long noun stacks force the reader to guess which word modifies which.

- Bad: `the flag evaluation column codec`
- Good: `the codec on the flag evaluation column`

### 6. One instruction per sentence

In anything procedural, one sentence carries one action. Two actions share a sentence only when they happen at the same time.

- Bad: `Run the migration and then restart the worker and check the log.`
- Good: three sentences, or a numbered list.

### 7. Length ceilings

20 words for a procedural sentence. 25 for a descriptive one. Count when a sentence looks long; split it at the ceiling rather than trimming adjectives.

### 8. One topic per paragraph, at most six sentences

If a paragraph turns to a second topic, start a new one.

### 9. The same word for the same thing, every time

Never vary a term for style. If it is a `token` in one line, it is not a `credential` in the next. Pick the term once, then repeat it. This is the rule that a thesaurus habit breaks most often.

### 10. Put the condition first

- Bad: `Close the connection if the read times out.`
- Good: `If the read times out, close the connection.`

The reader needs to know whether the instruction applies before they read what it is.

### 11. No idioms, no figurative language, no jokes

`Fall back to`, `under the hood`, `out of the box`, `bite the bullet`, `hand-wavy`, `foot-gun`. Say the literal thing. `Fall back to` becomes `use X instead`.

### 12. No em-dash

The construction to kill is the clipped two-part phrase joined by a dash: `batch here — it avoids the N+1`. Use a real connective: `because`, `so that`, `which means`, `to avoid`. A hyphen, a comma, a colon, or two sentences all work. Do not substitute an en-dash.

### 13. Say `must`, not `should` or `may`

For a requirement, write `must`. Reserve `can` for ability and `may` for genuine permission. `Should` leaves the reader guessing whether they have a choice.

### 14. Write commands as imperatives

`Open the valve.` Not `The valve should be opened.` Not `You will want to open the valve.`

### 15. Define an abbreviation on first use

Unless it is a technical name the reader certainly knows in this repo.

## What does not transfer

Be honest about the edges, so nobody applies the standard where it does not belong.

- **The safety-instruction rules.** The standard has a whole section for warnings and cautions in maintenance manuals. Software prose rarely has a hazard to place before a step.
- **The dictionary.** Licensed, and not reproduced. Technical names and technical verbs are allowed outside it in any case, which covers most identifiers we write about.
- **Identifiers and code.** Rule 3 does not rename `mapping` to `map`. Rule 4 does not put an article in a function name.
- **Quoted text.** An error string you quote, a log line, a user's words, an upstream doc: reproduce it exactly. Do not rewrite a quotation into STE.

## The check

Run this over a draft before you send it. It is faster than re-reading for feel.

1. Does any sentence hide its actor? Rewrite it in active voice.
2. Does any sentence use `has`, `have`, `had`, `is being`, or `was being` as a helper? Move it to a simple tense.
3. Search the draft for `ing`. For each hit, decide: real noun, or participle to rewrite?
4. Does any sentence start with a bare noun where an article belongs?
5. Is there a run of four or more nouns? Break it with a preposition.
6. Does any sentence carry two instructions? Split it.
7. Count the words in the longest sentence. Over 25 descriptive, or 20 procedural, split it.
8. Does any paragraph change topic halfway? Split it.
9. Did the same thing get two names? Pick one and repeat it.
10. Does a sentence put its instruction before its condition? Swap them.
11. Search for `—`. Replace each with a connective.
12. Is there an idiom, a joke, or a figure of speech? Say the literal thing.
13. Does a requirement say `should`? Change it to `must`, or admit it is optional.

## Why it holds

The scanning research behind the length and front-loading rules is in `/writing-pr-descriptions`. The standard itself is [ASD-STE100](https://www.asd-ste100.org/), Issue 9, January 2025. The 25-word ceiling is the standard's limit for descriptive text and 20 is its limit for procedural text.

Rule 9 is the one with the largest payoff per unit of effort, and the one a language model breaks most readily, because varying a word for style is a habit that reads as good writing everywhere else.

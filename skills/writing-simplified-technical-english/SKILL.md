---
name: writing-simplified-technical-english
description: >
  Carries the rules of ASD-STE100 Simplified Technical English, each with the cue that detects a breach. Makes "use Simplified Technical English" a pass you run, not a label you claim.
  Use ALWAYS before you write prose a person reads: a chat reply, a code comment, a commit message, a docstring, a README, a design note, an error string.
  Also says which rules do not transfer, so nobody applies aircraft-manual rules to a variable name.
  For the gate on whether a comment should exist at all use `/writing-code-comments`; for product copy use `/writing-user-facing-copy`.
---

# Writing Simplified Technical English

ASD-STE100 is a controlled-language standard: 53 writing rules plus a dictionary of about 900 approved words. Each word carries one meaning and one part of speech. The standard exists so that a reader who is tired, rushed, or new to English gets the sentence right on the first pass.

Two things it is not. It is not brevity. A sentence that obeys the rules is often *longer* than the clever one it replaces, because a connective costs more words than a dash. It is not a tone. Nothing here asks for a friendly or a formal voice.

Every rule below carries a **cue**: the mechanical thing you search for, or count, to find a breach. The cue is what makes the rule checkable. Feel is not a cue.

## What this applies to

| Artifact | Apply the rules |
| --- | --- |
| Chat replies, design notes, handoffs | Yes, fully |
| Code comments, docstrings | Yes, after `/writing-code-comments` decides the comment should exist |
| Commit messages, PR bodies | Yes |
| READMEs, docs, ADRs | Yes |
| Error and log strings a person reads | Yes |
| Identifiers: variable, function, type, file names | **No.** Naming follows the language convention, but rule 16 applies |
| Code itself, test names, fixture data | **No** |

The dictionary is licensed, so the approved-word list is not reproduced here. Vocabulary stays a judgment call. The rules below are not.

## The rules that carry

### 1. Name the thing that acts

Write the actor as the subject. The passive hides the actor, and a reader who cannot tell who acts cannot check the claim.

- Bad: `The cache is invalidated when the key changes.`
- Good: `A key change invalidates the cache.`

Keep the passive only where the actor is genuinely unknown or genuinely irrelevant: `The connection was closed before the handshake finished.`

**Cue:** search for `is`, `was`, `were`, and `been` in front of a past participle.

### 2. Use the simple tenses

Use the present, past, and future simple. The perfect and the progressive both blur when the thing happened.

- Bad: `The client has been retrying since the pool was exhausted.`
- Good: `The client retries because the pool is empty.`

**Cue:** search for `has`, `have`, `had`, `is being`, and `was being` as helper verbs.

### 3. Turn a participle into a relative clause

This rule changes software prose the most, because participles are how most of us write about code. Use a relative clause, an infinitive, or a second sentence instead.

| Instead of | Write |
| --- | --- |
| `the function calling the API` | `the function that calls the API` |
| `Passing a null token throws.` | `The call throws if the token is null.` |
| `After validating the body, the handler writes.` | `The handler validates the body, then writes.` |
| `a caching layer` | `a cache layer` |
| `Retrying is safe.` | `A retry is safe.` |

A noun that is an `-ing` word in name only is fine: `a string`, `a setting`, `a warning`, `logging` as the name of a subsystem.

**Cue:** search for `ing`. For each hit, decide: real noun, or participle to rewrite?

### 4. Keep the articles

Write `a`, `an`, and `the` in full. Headline grammar saves three characters and reads as machine output.

- Bad: `Handler drops request when queue full.`
- Good: `The handler drops the request when the queue is full.`

**Cue:** find a sentence that starts with a bare noun.

### 5. Hold a noun string to three words

Break a longer one with a preposition. A long noun stack forces the reader to guess which word modifies which.

- Bad: `the flag evaluation column codec`
- Good: `the codec on the flag evaluation column`

**Cue:** find a run of four or more nouns.

### 6. Put one instruction in one sentence

In anything procedural, one sentence carries one action. Two actions share a sentence only when they happen at the same time.

- Bad: `Run the migration and then restart the worker and check the log.`
- Good: three sentences, or a numbered list.

**Cue:** count the imperative verbs in the sentence. More than one, so split it.

### 7. Stop at the length ceiling

20 words for a procedural sentence. 25 for a descriptive one. Split the sentence at the ceiling rather than trim its adjectives.

**Cue:** count the words in the longest sentence.

### 8. Give a paragraph one topic and at most six sentences

If a paragraph turns to a second topic, start a new paragraph.

**Cue:** read the first and last sentence of each paragraph. If they sit on different topics, split it.

### 9. Use the same word for the same thing, every time

Pick the term once, then repeat it. If it is a `token` in one line, it stays a `token` in the next, never a `credential`. A thesaurus habit breaks this rule more often than any other.

**Cue:** list the nouns that name one thing. If the list holds two, pick one and replace the other.

### 10. Put the condition first

- Bad: `Close the connection if the read times out.`
- Good: `If the read times out, close the connection.`

The reader needs to know whether the instruction applies before they read what it is.

**Cue:** find a sentence whose `if` arrives after its instruction.

### 11. Say the literal thing

`Fall back to`, `under the hood`, `out of the box`, `bite the bullet`, `hand-wavy`, `foot-gun`: each one asks the reader to translate. `Fall back to` becomes `use X instead`. A joke and a figure of speech cost the same translation.

**Cue:** find a phrase whose words do not mean what the sentence means.

### 12. Join two clauses with a connective

The construction to replace is the clipped two-part phrase held together by a dash: `batch here — it avoids the N+1`. Write `because`, `so that`, `which means`, or `to avoid`. A hyphen, a comma, a colon, or two sentences all work. An en-dash is the same construction and fails the same way.

**Cue:** search for `—` and `–`.

### 13. Say `must` for a requirement

Reserve `can` for ability and `may` for genuine permission. `Should` does not tell the reader whether they have a choice.

**Cue:** search for `should`.

### 14. Write a command as an imperative

`Open the valve.` Not `The valve should be opened.` Not `You will want to open the valve.`

**Cue:** search for `you will`, `you want`, and `should be`.

### 15. Define an abbreviation on first use

Skip this only for a technical name the reader certainly knows in this repo.

A reference ID from a plan or a list (`U6`, `Q9`, `C3`) gets its short meaning each time, not only on first use.

**Cue:** find the first use of each short capitalized form. Then find each reference ID, and check that its meaning is next to it.

### 16. Use American spelling

Write `catalog`, not `catalogue`, in prose and in new names, as the ASD-STE100 dictionary does. If the repository already spells the word, match it.

**Cue:** search for `our`, `ogue`, and `ise`.

## What does not transfer

Be honest about the edges, so nobody applies the standard where it does not belong.

- **The safety-instruction rules.** The standard has a whole section for warnings and cautions in maintenance manuals. Software prose rarely has a hazard to place before a step.
- **The dictionary.** Licensed, and not reproduced. Technical names and technical verbs are allowed outside it in any case, which covers most identifiers we write about.
- **Identifiers and code.** Rule 3 does not rename `mapping` to `map`. Rule 4 does not put an article in a function name.
- **Quoted text.** An error string you quote, a log line, a user's words, an upstream doc: reproduce it exactly. Reproduce a quotation as it stands.

## The check

Run the 16 cues over the draft before you send it. This is faster than a re-read for feel, and it finds what a re-read misses.

Start with the five cues that are a plain text search, because they cost one pass each and need no judgment: `ing`, `—`, `should`, `has`, `you will`.

The draft is done when every one of the 16 cues comes back clean. A draft that reads well is not done.

## Why it holds

The standard is [ASD-STE100](https://www.asd-ste100.org/), Issue 9, January 2025. The 25-word ceiling is its limit for descriptive text and 20 is its limit for procedural text.

Rule 9 returns the most for the effort it costs, and a language model breaks it more readily than any other. A model varies a word for style, and that habit reads as good writing everywhere else.

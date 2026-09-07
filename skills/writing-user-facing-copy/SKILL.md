---
name: writing-user-facing-copy
description: >
  Sets the voice and the word choices for any text a person reads: UI labels, buttons, tooltips, empty and error states, notifications, onboarding, emails, docs, README text, CLI output, and the error and warning messages a library throws.
  Use ALWAYS before writing or editing user-facing copy, and whenever a code change adds or changes a string a person will see.
  Enforces a humane, neutral tone: no editorializing, no sales-y or edgy one-liners, no em-dashes, sentence case, plain language.
  Carries the rule that an error or an empty state must point to a next step, and the rules for naming a feature consistently.
  Not for internal code comments (see `/writing-code-comments`), commit messages (see `/committing`), or variable names.
---

# Writing user-facing copy

This is the operational gate for anything a person reads. Run it before you write or edit user-facing text, and whenever a code change introduces or changes a visible string.

Applies to: UI labels, buttons, form fields, tooltips, empty states, error and success messages, toasts and notifications, onboarding flows, emails, docs, README text, CLI output, and the message on any error or warning a library throws.

Does not apply to: code comments, commit messages, internal log lines, variable and function names, or other developer-only text.

In a library or an SDK, the error message **is** the product surface. A developer meets your copy at the worst moment of their day, in a stack trace, with no documentation open. Treat a thrown message with the same care as a button label.

## Voice

Write the way a person speaks. Neutral and humane.

- **Sentence case.** Capitalize only the first word and proper nouns. "Save as view", not "Save As View".
- **Be direct and friendly.** Say what happened and what to do next.
- **Plain language, no jargon.** Use the name the reader sees, not the internal one. `sandboxPopupDelaySeconds` becomes "the delay before the sandbox starts".
- **Do not editorialize.** State what is, not how exciting it is. Cut "powerful", "seamless", "effortless", "simply", "just", "easily", "supercharge", "unlock", "blazing".
- **No sales-y and no edgy copy.** No marketing hook, no clever one-liner, no hype.
- **American English spelling.** "color", "analyze", "canceled".
- **Follow Simplified Technical English.** Active voice, simple tenses, keep the articles, one topic per sentence, the same word for the same thing. Use `/writing-simplified-technical-english` for the rewrite patterns.

## Specific rules

### No em-dashes

Do not use an em-dash anywhere in user-facing copy. Do not substitute an en-dash either.

Prefer rewriting the sentence so the dash is unnecessary. If a connector is unavoidable, use a hyphen with spaces, a comma, a colon, or two sentences.

- Bad: "Save this view — you can reuse it later."
- Good: "Save this view. You can reuse it later."
- Good: "Save this view to reuse it later."

Also avoid the sentence _shapes_ that lean on that dash, because they read as machine-written:

- Bad: "This is not just a filter, it is a saved view." (the "not just X, but Y" construction)
- Bad: "It is fast, it is simple, it is yours." (rule-of-three padding)
- Bad: a hedging preamble, such as "It is worth noting that" or "Keep in mind that".

Write the plain version instead.

### No punchy or clever phrasing

This is the failure mode that slips through even when you know the rule, so check for it specifically. It applies to every string, including a heading, a section title, and a button label, and not only to body text.

The tells:

- **Antithesis** used for effect. Bad: "Errors guide, they do not dead-end." Good: "The error names the next step."
- **A heading written to sound weighty.** Bad: "The rules that are easy to break". Good: "Common mistakes".
- **A clever or dramatic closing line.** Bad: "Never leave the user staring at a failure." Good: "Say what happened and what to do next."
- **Filler that sounds like a principle but adds nothing.** Bad: "This is a tool people use to get work done." Cut it.
- **Emphasis the sentence does not need.** Bad: "This will completely transform how you work." Good: "This changes how X works."

After you draft, re-read and cut anything that is there to sound good rather than to inform. If a line would feel out of place said plainly to a colleague, rewrite it.

### An error or an empty state points to a next step

Say what happened, then give the next action. Do not stop at reporting that something failed.

- Bad: "Something went wrong."
- Good: "Could not load your instances. Refresh the page, and contact support if it keeps happening."

For a thrown error, the same rule has three parts. Name what failed, name the likely cause, and name the fix:

- Bad: `throw new Error("Invalid ref")`
- Good: `throw new AmbiguousRefError("A ref needs either a uuid or a name, and this one carries neither.")`

Include the value that caused the failure where it is safe to do so, because a developer debugging at 2am cannot guess it. Never include a token, a key, a password, or a credential in a message, not even a truncated one.

## Naming a feature

Use the name the reader sees, and stay consistent across every surface: the UI, the docs, the README, the error messages, and the API.

- Use the product name **only** as the proper name of the thing you point at.
- To explain what it does, use the words the reader already understands.
- Never vary the name for style. If it is a "metro" in the docs, it is a "metro" in the error message, and never a "region" in one and a "zone" in the other.

Where an internal name and a user-facing name differ, the user-facing name wins in every string a person reads, and the internal name stays in the code.

## When unsure

If you cannot tell whether copy reads well, or whether a term is the right user-facing name, ask a person before you ship it.

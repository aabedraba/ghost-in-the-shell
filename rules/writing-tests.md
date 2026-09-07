---
paths:
  - "**/*.{test,spec}.{ts,tsx,mts,cts,js,jsx,mjs,cjs}"
  - "**/test/**"
  - "**/tests/**"
  - "**/__tests__/**"
  - "**/test_*.py"
  - "**/*_test.py"
  - "**/*_test.go"
---

Agents keep shipping low-value test bloat: change-detector assertions, redundant near-duplicates, sleep-laden waits, and zero-assertion mock choreography.

If this change touches what a test asserts or how it sets up, you MUST invoke the `writing-tests` skill before you write it. It carries the value gate ("what realistic regression does this catch that no existing test catches?"), the "do not write it" decision tree, and the cost ladder.

There is no size threshold. One fixture and one assertion added to an existing block is in scope, and the skill tells you to extend an existing test rather than write a new one, so that is the shape most changes take.

Touching a test file for an unrelated reason, such as a rename, a formatter run, or an import sort, is exempt.

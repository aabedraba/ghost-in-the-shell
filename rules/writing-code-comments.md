---
paths:
  - "**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}"
  - "**/*.{py,go,rs,rb,java,kt,swift,c,h,cc,cpp,hpp}"
  - "**/*.{sql,sh,bash,zsh}"
---

The default is no comment. Agents keep adding narration that restates the code, change-history notes, and docstrings that repeat the signature.

If this change adds or edits a comment, you MUST invoke the `writing-code-comments` skill before you write it. It carries the gate ("what does this tell a future reader that the code does not?") and the list of comment types to delete.

Four that show up most in agent-written diffs, and that the skill rejects:

- Narration: `// increment the counter` above `counter += 1`.
- Change history: `// previously used a Set`, `// per PR #123`, `// AI: generated this helper`.
- A perishable measurement or a `currently` stamp: `// ~20 min build`.
- Commented-out code.

There is no size threshold. One comment on one line is in scope.

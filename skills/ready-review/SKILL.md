---
name: ready-review
description: Review your own draft pull request with reviewer subagents before a person or a reviewer agent sees it. Use before you run `gh pr ready` or ask for a review, and when someone asks for a review of a draft.
---

# Ready review

A defect that goes to review costs two times: one review round finds it, and the push that fixes it starts the rounds again. Find the defects while the PR is a **draft**, where a push starts nothing.

One **unit** is one run of reviewers and a refuter over the PR. Run units until one is **clean**: it returns no `blocker` and no `bug`.

## Run a unit

1. **Push the draft.** The reviewers read the diff from GitHub and the code from your worktree. Done when `gh pr view --json isDraft,headRefOid` gives `isDraft: true` and the commit that your worktree has checked out.
2. **Find the reviewers.**

   ```sh
   S=$(ls -d ~/.claude/plugins/cache/*/quota-slurper/*/skills/slurp | tail -1)
   ```

   If your agent types have no `quota-slurper:orchestrator`, run `/code-review high` on the PR, and go to step 5 with its findings.
3. **Write what the reviewers must not raise again**, in a directory `<work>` in your scratchpad.

   ```sh
   python3 "$S/scripts/post.py" existing --pr <owner>/<repo>#<n> --out <work>/existing.json
   ```

   `<work>/seen.json` holds `{"findings": []}` for the first unit. For a later unit, it holds each finding of the earlier units.
4. **Start one `quota-slurper:orchestrator` subagent.** It returns `findings` and `dropped` as JSON, and it posts nothing. Give it:
   - the PR as `<owner>/<repo>#<n>`, its URL, and its head SHA,
   - the path of your worktree,
   - the prompt file: `$S/prompts/low.md` for a diff of 300 changed lines or fewer, `$S/prompts/medium.md` for a larger one,
   - the absolute paths of `$S/references/reviewing.md`, `$S/references/prisms.md`, `$S/references/findings.md`, `<work>/existing.json`, and `<work>/seen.json`.
5. **Answer the findings** with `receiving-code-review`, as one batch from a reviewer agent: sort, sweep the class, fix, push one time. The findings are not on GitHub, so no thread needs a reply. Add each finding with its decision to `<work>/seen.json`.
6. **Run the next unit** on the new head if the unit had a `blocker` or a `bug`. Stop after three units, and tell your human partner what the third one found.

## When a unit is clean

Tell your human partner the number of units, and each finding with its decision. Then mark the PR ready if your order says so. If it does not, say that the PR is ready for review, with its head SHA.

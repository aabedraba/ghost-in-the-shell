---
name: explain-pr
description: "Explain a PR simply, as one step of the plan it belongs to: the goal first, then what the PR replaces or adds to, then one layer at a time."
disable-model-invocation: true
---

# Explain a PR

The user wants to understand a PR as one step of a larger plan. Show them the **goal** first. Then show where the PR sits in the plan. Then build the PR up one **layer** at a time. A reader who knows only the goal sentence can follow each layer.

## 1. Find the PR and its plan

Read the PR: its title, body, commits, and diff. If the user names no PR, use the PR of the current branch.

Then find the plan. Look in this order, and stop when you find it:

- the PR body, which often names the part of the plan,
- the issue that the branch name or the PR links,
- the plan files of the project (a `plans/` directory, a plan branch, a project doc),
- the memory and the thread storage of the project.

The step is done when you can say four things: the goal of the plan in one sentence, the step of the plan that this PR is, the step before it, and the step after it. If you cannot find a plan, tell the user, and explain the PR against the goal of its issue.

## 2. Explain it in chat

Write the parts in this order:

1. **The goal.** One sentence: what the plan gets for the users, in plain words.
2. **Replaces or adds to.** One sentence: does this PR replace earlier work, add to it, or start something new? Name the earlier work.
3. **Where it sits.** One short code-block diagram of the plan steps, with this PR marked and each other step's state (done, open, not started).
4. **The layers.** Start with the layer the user sees, and go one layer down each time. Each layer is one short heading that asks a question, one short code-block diagram, and at most three short lines.
5. **Still open.** The steps of the plan after this PR, and what this PR does not do.

Keep each diagram small: at most six boxes, with at most eight words in each. Write each plan ID with its meaning, for example "M1 (the Metronome catalogue)". Leave out hashes, file paths, and commands, unless the user needs one to act.

The explanation is done when each layer answers one question and uses only words that the goal or an earlier layer gave.

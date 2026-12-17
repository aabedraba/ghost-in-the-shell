---
name: debrief
description: >-
  One debrief for the user after delegated work. Use when a thread or a
  subagent that you started reports back to you: before you answer a progress
  report, and when the last one ends.
---

# Debrief

The user gave an order, and you started threads or subagents for it. They report to you, not to the user. Assume that the user read nothing after the order: no report, and none of your answers to a report.

## While the work continues

A report from a thread or a subagent is for you. Record it and act on it.

A "completed" notice means that the turn ended, not the task. Read the last message of the thread before you count the part as ended.

Write one line to the user: the part that ended, and the number of parts that continue. Keep the content of the report for the debrief.

Write more only if the user must act now:

- a decision that blocks all the work that remains,
- a failure that stops the work,
- an action that needs their approval.

Then give that one point in full, so that the user can answer from that message alone.

## When the last part ends

Send one message, the debrief. A person who has only the order and the debrief can make each decision.

Put the sections in this order:

1. **The order.** Two sentences at most: the request, and its date.
2. **Decisions for you.** A numbered list. Each item has the question, the context that the answer needs, your recommendation, and the exact word that answers it. A question goes into this list only after you looked for the answer in the repository, the tracker, and the earlier threads. A fact is yours to find.
3. **Results.** A table with one row for each part: the part, its state, its location (branch, thread, PR, or link), and its proof. A report is a claim. Check each claim that is cheap to check on the real artifact before it goes into the table. Put the others in **Not proven**.
4. **Not proven.** Each claim that no run confirmed, and the reason.
5. **Choices I made.** Each choice that you made alone and that the user can reverse.
6. **Findings.** Each problem outside the order that you found and did not change.
7. **Cost.** Each system that continues to run or to cost money.

An item about a change has three parts: what it was, what it is now, and what that changes for the user.

The debrief is complete when:

- each part of the order has a row in the table,
- each question that you asked after the order, and that has no answer, is in the decision list,
- each item reads alone, with no pointer to an earlier message and no ID without its meaning.

## After the debrief

If a late report or an answer changes the picture, send the change and then the full list of open decisions again. Write each decision in full, not as "the points from my last message".

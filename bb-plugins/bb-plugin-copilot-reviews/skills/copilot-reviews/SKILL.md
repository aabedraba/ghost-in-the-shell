---
name: copilot-reviews
description: Ask GitHub Copilot to review the pull request of a bb thread, and run the review loop with `bb copilot-reviews`. Use when a message tells you to run `bb copilot-reviews request`, when someone asks for a Copilot review of a pull request, or asks why a thread got or did not get a Copilot review.
---

# Copilot Reviews

A review loop belongs to one thread and the pull request of its branch. The
loop has a fixed number of rounds. The default is 2.

1. A request asks Copilot for a review and creates one bb automation. The
   name of the automation is `Copilot review: <repository>#<number> (round R
   of N)`. The automation runs `bb copilot-reviews check` each minute.
2. When Copilot answers, the thread gets a `/receiving-code-review` message
   with the review, and the plugin deletes the automation.
3. The thread answers the review, pushes, replies on GitHub, resolves each
   review thread, and runs `bb copilot-reviews request` for the next round.
   After the last round, the thread tells the user that the loop is done.

The message of each round carries the steps. Follow that message.

## Commands

```
bb copilot-reviews request [thread-id] [--restart] [--json]
bb copilot-reviews status [--json]
bb copilot-reviews cancel [thread-id]
```

- `request` without a thread ID uses the thread that runs the command.
- After the last round, `request` fails with `loop_complete`. Tell the user
  that the loop is done. Only the user starts a new loop, with the **Request
  Copilot reviews** row of the thread context card or with `--restart`.
- `request` fails if the branch has no open pull request, or if GitHub refuses
  Copilot as a reviewer. Give the error text to the user.
- `cancel` stops the loop and deletes its automation.

## When no review arrives

- `gh` runs on the machine of the thread, so `gh` must have a login there.
- If that machine is offline, the runs of the automation fail until it returns.
- If Copilot does not answer in the wait time, the plugin stops the request and
  deletes the automation. The default wait time is 3 hours.
- A merged or closed pull request and an archived thread also stop the request.

## Settings

Change a setting with `bb plugin config copilot-reviews set <key> <value>`.

| Key | Default | Meaning |
| --- | --- | --- |
| `rounds` | 2 | Review rounds in one loop, from 1 to 5 |
| `recall` | true | Queue `/recall` in the thread after the last round |
| `waitHours` | 3 | Hours to wait for one Copilot review |

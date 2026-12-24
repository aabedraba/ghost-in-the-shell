---
name: pr-watch
description: Watch the pull requests of a bb thread for review comments and a conflict with the base, with `bb pr-watch`. Use when a message tells you to run `bb pr-watch batch`, when a thread must answer the open review items of its pull request, or when someone asks why a thread got or did not get a review message or the pull request digest.
---

# PR Watch

A **watch** links one pull request to one thread. The plugin checks each
watch each two minutes, with `gh` on the machine of the thread.

## What the thread gets

| Event | Message |
| --- | --- |
| New items, all from a reviewer agent | `/receiving-code-review A reviewer agent commented on PR #N`, with the approval to push |
| New items, one or more from a person | `/receiving-code-review <login> reviewed PR #N`: local commits, no push, no posted reply |
| A conflict with the base branch that stays for the quiet time | The order to rebase, one time for each conflict |

The message carries the steps and the permissions. Follow that message.

An **item** is one of these:

- a review thread that is not resolved, and whose last comment is not yours,
- a review body from another account,
- a conversation comment from a person.

A **reviewer agent** is Copilot, a bot, or a comment that starts with a label
such as `ai bug medium:`. All other items come from a person.

The plugin waits for a **quiet time** before it sends a batch: 5 minutes with
no new item, and 15 minutes at most. So one message holds the comments of
each reviewer that answered the same push.

When the Copilot Reviews plugin runs a review loop for the thread, that
plugin sends the Copilot reviews, and this plugin sends all the others.

## Answer a batch

`bb pr-watch batch` lists each open item of the pull requests of the thread:
its kind, its author, the start of its text, its URL, and the node ID of its
review thread.

Reply in a thread. `COMMENT_ID` is the number after `#discussion_r` in the URL:

```
gh api repos/OWNER/NAME/pulls/NUMBER/comments/COMMENT_ID/replies -f body='<reply>'
```

Resolve the thread, also when you declined the item:

```
gh api graphql -f id=THREAD_ID -f query='mutation($id: ID!) { resolveReviewThread(input: {threadId: $id}) { thread { isResolved } } }'
```

Answer a review body or a conversation comment with `gh pr comment NUMBER --body '<reply>'`.

## Commands

```
bb pr-watch start [thread-id] [--pr <url>] [--backlog] [--json]
bb pr-watch stop [thread-id] [--pr <url>]
bb pr-watch status [--json]
bb pr-watch batch [thread-id] [--json]
bb pr-watch check [thread-id] [--all] [--now]
bb pr-watch digest [--send]
```

- A command without a thread ID uses the thread that runs it.
- `start` watches the pull request on the branch of the thread, and each other
  open pull request of the same stack. The plugin runs it when a thread
  becomes idle, so a thread seldom needs it.
- `start --pr <url>` watches one pull request that is on another branch.
- `start --backlog` also sends the review threads that are open now, as the
  first batch.
- `check --now` sends the new items at once, with no quiet time.
- `digest` prints the state of each watched pull request. `--send` also sends
  the notification.

## Which thread gets a pull request

One pull request has one watch. A thread gets a pull request in three ways,
from weak to strong: it is a layer of the stack of the thread, it is on the
branch of the thread, or `start --pr` named it. A stronger way takes the pull
request from another thread. An equal way does not.

The plugin watches only the pull requests that your GitHub login opened.

## When no message arrives

- The comments that exist when the watch starts are not news. `batch` lists
  them, and `start --backlog` sends them.
- `gh` runs on the machine of the thread, so `gh` must have a login there. If
  that machine is offline, the checks fail until it returns.
- A merged or closed pull request and an archived thread stop the watch.
- `bb pr-watch status` shows each watch with its state at the last check.

## Settings

Change a setting with `bb plugin config pr-watch set <key> <value>`.

| Key | Default | Meaning |
| --- | --- | --- |
| `auto` | true | Start the watch when a thread becomes idle |
| `quietMinutes` | 5 | Minutes with no new item before the thread gets the batch, and minutes that a conflict must stay |
| `digest` | true | Send the digest notification on each weekday |
| `digestHour` | 8 | Hour of the digest, in the time zone of the bb server |

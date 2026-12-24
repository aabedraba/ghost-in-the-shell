Watch the pull requests of each thread, and let the thread answer what happens to them.

## What you get

- **Review comments go to the thread.** The thread gets one message for each batch of new comments, with `/receiving-code-review`.
- **A reviewer agent and a person get different answers.** For Copilot and each comment with an `ai` label, the thread fixes, pushes, replies, and resolves. For a person, the thread makes local commits, writes the replies, and asks you.
- **One batch, not one message for each comment.** The plugin waits for 5 minutes with no new comment, and 15 minutes at most.
- **A conflict with the base goes to the thread.** The thread gets the order to rebase one time for each conflict that stays for the quiet time. A conflict between two pushes of a stack ends before that.
- **Stacks.** A thread also watches the other open pull requests of its stack.
- **A digest on each weekday.** One notification names the pull requests that need you. `bb pr-watch digest` prints the full list.
- **A CLI.** `bb pr-watch status`, `bb pr-watch batch`, `bb pr-watch check`, `bb pr-watch start`, and `bb pr-watch stop`.

## How it works

The watch starts when a thread with an open pull request becomes idle. The plugin watches only the pull requests that your GitHub login opened.

`gh` runs on the machine of the thread, with the GitHub login of that machine. The plugin sends nothing to another service.

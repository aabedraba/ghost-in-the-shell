See your open pull requests next to the bb threads that work on them.

## What you get

- **A Pull requests page** in the sidebar. It lists every open pull request that you wrote on GitHub, with its checks, its review state and its head branch.
- **The threads for each pull request.** A thread shows if its environment is on the head branch, or if one of its messages names the pull request. A click opens the thread.
- **A New thread button** on each pull request, also when threads for it exist. It opens the new-thread screen in the right project, with a prompt that names the pull request.
- **A command.** `bb my-pull-requests list` prints the same list in a terminal.

## Requirements

The GitHub CLI must be signed in on the bb server. Run `gh auth status` to check.

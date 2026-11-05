---
name: my-pull-requests
description: Lists the user's open GitHub pull requests with the bb threads that made them or mention them. Use when someone asks which thread worked on a pull request, which open pull requests have no thread, or about the My Pull Requests plugin and its Pull requests page.
---

# My Pull Requests

The plugin reads the open pull requests that the user wrote, with one
`gh api graphql` search (`is:pr is:open author:@me`). It runs `gh` on the bb
server, so `gh auth status` must pass there.

For each pull request, the plugin links bb threads in two ways:

- **On the branch.** The environment of the thread is on the head branch, in a
  project whose GitHub remote is the repository of the pull request. A thread
  also links if the head branch ends with its id, as in
  `bb/fix-login-thr_abc123`, because bb gives a managed worktree that name.
- **Mentions it.** `bb thread search "<owner>/<repo>/pull/<number>"` finds the
  thread, and a snippet names `/pull/<number>` or `#<number>`.

The plugin reads active and archived threads, but not hidden threads.

## Cache

The GitHub call takes almost all of the time of a refresh. The thread searches
and the thread list are local and fast, so the plugin does not cache them
apart. A read never waits for GitHub when the plugin has a result:

- A read returns the last result at once. If that result is older than 30
  seconds, the read also starts a refresh in the background.
- When the refresh ends, the plugin publishes `pull-requests-changed` and the
  page loads the new result.
- The plugin stores the last result in its kv storage, so the first read after
  a bb restart is also fast.
- If a background refresh fails, the page shows the old result with a note
  that gives its age and the error.

## The Pull requests page

- The page groups the pull requests by repository. The repository with the
  newest update is first. A row of chips at the top filters the page to one
  repository. The selected repository is in the page URL, as in
  `/plugins/my-pull-requests/pull-requests/<owner>/<repo>`.
- The server stores the last repository filter. When the sidebar link opens
  the page, the page shows that repository again. The stored filter is the same
  on every device that opens this bb.
- A click on a thread opens it. Command-click or Ctrl-click opens it in a split.
- On each pull request, **New thread** opens the new-thread screen, also when
  threads for it exist. It shows a draft prompt that names the pull request.
  The project is the bb project for that repository. The thread starts only when the user sends the prompt.
  The prompt names the pull request URL, so the new thread links as "Mentions
  it" after the next refresh.

## Command

```sh
bb my-pull-requests list [--refresh] [--json]
```

`--refresh` waits for a new result from GitHub. If the list fails, read
`bb plugin logs my-pull-requests` and run `gh auth status`.

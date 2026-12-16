Ask GitHub Copilot to review the pull request of a thread, and let the thread answer each review.

## What you get

- **Request Copilot reviews in the thread context card.** The row shows when the branch of the thread has an open pull request.
- **One automation for each request.** The Automations page lists it while Copilot has the request. The plugin deletes it when the review arrives.
- **The thread answers the review.** The thread gets the review with `/receiving-code-review`. It asks you before a redesign. In all other cases it fixes or pushes back, pushes, replies on GitHub, and resolves each review thread.
- **Two rounds.** After the push, the thread asks Copilot for a second review and answers it. Then the thread tells you that the loop is done and runs `/recall`.
- **A CLI.** `bb copilot-reviews request`, `bb copilot-reviews status`, and `bb copilot-reviews cancel`.

## How it works

`gh` runs on the machine of the thread, with the GitHub login of that machine. The plugin sends nothing to another service.

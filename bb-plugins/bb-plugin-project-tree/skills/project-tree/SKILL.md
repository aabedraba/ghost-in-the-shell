---
name: project-tree
description: Explains the Project Tree plugin, which adds a Project tree tab to the side panel of a bb thread. Use when someone asks how to browse the files of a thread from the side panel, where the Project tree tab is, or why the tree is empty, stale, or cut short.
---

# Project Tree

The plugin adds a **Project tree** action to the **New tab** menu of the side
panel of a thread. The action opens a tab that shows the files in the
environment of the thread as a tree. A click on a file opens it in the bb file
preview. A click on a directory opens or closes it.

The plugin has no CLI command and no settings.

## What the tree shows

- The tree reads `bb environment paths <environment-id> --files --directories`.
  That listing obeys the Git ignore rules of the checkout, so ignored files
  such as `node_modules` and `dist` do not show.
- Directories come first, then files, in natural name order.
- The tree reads at most 20,000 paths. If the environment has more, the tab
  shows a notice and the tree is not complete.
- A thread without an environment has no tree.

## When the tree is stale

The tab reads the tree again when the bb window comes back into view, and when
you click **Refresh**. It does not watch the file system, so a file that an
agent writes while the tab is in view shows after a refresh.

The tab keeps the open directories for each environment in the local storage
of the browser.

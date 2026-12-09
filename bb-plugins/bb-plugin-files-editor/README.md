# files-editor

A file tree and an editor for the workspace of a bb thread. You get a tree on the left, tabs across the top, and the full file in the middle, with syntax colors, edit, and search in all files.

This folder is a fork of [abdoutelb/bb-plugin-files-editor](https://github.com/abdoutelb/bb-plugin-files-editor) at v0.1.6 (`10657ef`). The fork adds **Add to chat**, git colors in the tree, and change bars next to the code. It reloads an open file when an agent changes it, and it uses Plugin SDK 0.6.79.

![Search in files, with the results grouped by file](https://raw.githubusercontent.com/abdoutelb/bb-plugin-files-editor/main/docs/preview.png)

## Where it shows

- **The Files page** in the sidebar. A picker selects the project, then its checkout or one of its worktrees.
- **The Files tab next to a thread.** Open the right panel, add a tab, and pick **Project files**. The tab shows the workspace of that thread.

## Keys

| Key | What it does |
| --- | --- |
| `⌘⇧F` | Search the text of each file in the workspace. |
| `⌘P` | Go to a file by name. |
| `⌘F` | Find in the open file. `Enter` and `⇧Enter` go to the next and the previous hit. |
| `⌘S` | Save. |
| `⌥C`, `⌥W`, `⌥R` | In search, match case, match whole words, or use a regular expression. |

Search is smart case. `discount` finds each case. `Discount` finds only that case.

## Features

- **Edit and save.** The **Read**, **Edit**, and **Preview** toggle sets the mode. **Preview** is for Markdown only. A save checks the hash that the file had when you opened it. If an agent changed the file, the save stops and asks you to reload or to overwrite.
- **Add to chat.** Select lines in the Files tab of a thread, then click **Add to chat**. The draft of that thread gets a quote as `path:start-end`, then the lines. The Files page has no button, because its chat box is for a new thread.
- **Git colors in the tree.** A changed file gets the VS Code color and letter: `M` modified, `A` added, `U` untracked, `R` renamed, `C` copied, `!` conflict. A folder gets the color of its most urgent change. A checkout with no bb environment has no colors, because bb reports git status for each environment.
- **Change bars.** In **Read**, blue marks a modified line, green an added line, and a red tick a deleted line. The bars compare the file with HEAD. bb's source viewer has no API for this, so the plugin adds a stylesheet to the shadow root of the viewer. A bb update can remove the bars, but it cannot break the view.
- **Files follow the agent.** The file in front reloads about one second after an agent changes it. When the agent stops, each open file and the tree reload. A tab with unsaved edits does not reload.
- **Dotfiles.** bb's own listing hides each name that starts with `.`. For a workspace on the bb server machine, the plugin reads the folder itself and shows them. The eye toggle hides them. A workspace on a connected machine goes through bb's listing, so it shows no dotfiles.
- **Images** render. Other binary files show a message.

## Search speed

There is no ripgrep, so the plugin has its own search. It keeps file contents in memory between searches and checks each file's size and modification time. Each new search cancels the last one. It skips binary files and files over 2 MB.

On a project with 6,176 files, the first search took about 600 ms on the server, and the same search again took about 65 ms.

A regular expression runs in a worker thread with a 3-second limit. The plugin runs inside the bb server, so a pattern with catastrophic backtracking, such as `(a+)+$`, would otherwise stop all of bb.

## CLI

```bash
bb files root                                    # the workspace path and its machine
bb files tree [--depth n] [--all] [--limit n]    # list the files
bb files find <query> [--limit n]                # find a file by name
bb files read <path>                             # print a file
```

Each command uses the workspace of the thread that runs it: its worktree, or else the default checkout of the project. It reads through bb, so it reads the right disk when the workspace is on another machine.

## Settings

**Excluded directories** holds one name per line. The default is `.git`, `node_modules`, and `vendor`. It applies to the tree, the name search, and the CLI.

## Install

The bb server builds the frontend from the source, so this folder needs `node_modules`. The sync does not copy `node_modules`, so run `nub install` first.

```sh
cd ~/github/aabedraba/ghost-in-the-shell/bb-plugins/bb-plugin-files-editor
nub install
bb plugin remove files-editor   # only when the marketplace copy is installed
bb plugin install . --yes
```

bb does not replace a git install with a path install, so remove the marketplace copy first. `bb plugin remove` deletes the settings, so set **Excluded directories** again if you changed it.

## Development

```sh
nub install
nub run test
nub run typecheck
bb plugin dev   # rebuild and reload on save
```

`lib/` holds the logic and its tests. `server.ts` connects it to bb. `components/` is the view.

## Not included

- **A code editor.** The editor is a text area with line numbers. It has no completion and no multiple cursors. Find in the open file takes plain text only, with no replace. The ↗ button opens the file in bb's built-in **File Editor** (Monaco).
- **File operations.** The tree does not create, rename, or delete files.
- **Large workspaces.** The local listing stops at 40,000 entries, bb's remote listing at 10,000, and the tree shows 600 rows at a time. Search stops at 2,000 hits, 500 files, or 10 seconds. On a connected machine, search reads the first 3,000 files. The footer tells you when a limit applies.
- **Large files.** A file over 4 MB opens read-only. Markdown over 1,048,576 characters opens as source.
- **Relative links in Preview.** Preview uses bb's chat renderer, so relative image and link paths do not resolve.
- **Large CLI output.** bb limits a command's output to 1 MB. `bb files` prints what fits and tells you how much it cut.

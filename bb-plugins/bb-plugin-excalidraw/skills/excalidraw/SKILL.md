---
name: excalidraw
description: Lists the scenes in the user's Excalidraw+ workspace and opens them in bb. Use when someone asks about their Excalidraw diagrams or scenes, wants a link to one, or asks about the Excalidraw plugin, its page, or its API key.
---

# Excalidraw

The plugin reads scenes from the Excalidraw+ REST API
(`https://api.excalidraw.com/api/v1`) with an API key. It does not read the
free excalidraw.com app, which has no account and no API.

## API key

The key is the secret setting `apiKey`. The page asks for it when it is
missing, and checks it with one API call before it saves it. To set it from a
shell:

```sh
bb plugin config excalidraw set apiKey <key>
```

Use a personal key. A personal key also reads the private collection of its
owner. A workspace key reads only the shared collections. A workspace admin
must allow personal keys before a member can make one. The key needs read
access to scenes and collections.

## The Excalidraw page

- The page shows each scene as a card with its preview image, its
  collection, and the time of its last change. Pinned scenes come first, then
  the newest change.
- A click opens the scene at `https://app.excalidraw.com/s/<workspace>/<scene>`
  through bb, so it follows the in-app Browser setting. Command-click or
  Ctrl-click opens it in a new browser tab. The user must sign in to
  Excalidraw+ in that browser to edit the scene.
- The search box filters by name on the page. The chips filter by collection.
  The browser remembers the last collection.
- The server loads previews through itself, because the browser cannot send
  the key. The server sends the key only to `api.excalidraw.com`.

## Limits

- The server keeps the scene list for 60 seconds. **Refresh** loads it again.
- The page loads at most 2,000 scenes, and shows a note when the workspace has
  more.
- The API allows 600 requests per minute for each key.

## Command

```sh
bb excalidraw list [--refresh] [--json]
```

Each line is the name, the collection, the time of the last change, and the
link. A `*` marks a pinned scene. If the list fails, read
`bb plugin logs excalidraw`.

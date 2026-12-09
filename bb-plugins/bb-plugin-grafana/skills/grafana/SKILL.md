---
name: grafana
description: Lists the Grafana dashboards that the user watches, adds or removes one from a link, and opens one in bb. Use when someone asks about their Grafana dashboards, wants a link to one, wants to add a dashboard to the Grafana page, or asks about the Grafana plugin, its page, its previews, or its token.
---

# Grafana dashboards

The plugin keeps a short list of dashboard links. The list lives in the bb
server, so each device of the user sees the same list. The page shows each
dashboard as a card, and a click opens the dashboard in the bb Browser.

A Grafana Cloud stack sends `frame-ancestors 'none'`, so a page in bb cannot
embed a dashboard. The bb Browser opens the full dashboard instead, and the
user must sign in to Grafana in that browser.

## The list

A dashboard link has the form `https://<stack>/d/<uid>/<name>?...`. The plugin
stores the link as it is, so the time range (`from`, `to`), the variables
(`var-*`), and `refresh` stay with the dashboard. Each card shows the time
range and each variable as a chip.

```sh
bb grafana list [--json]
bb grafana add <url> [--name <name>]
bb grafana remove <id|name>
```

`list` prints one line per dashboard: the id, the name, and the link. `add`
takes the name from the Grafana API when a token exists, and from the link
otherwise. The page shows a change from the command within 30 seconds.

## Previews

With a service account token the server renders each dashboard through the
Grafana image renderer (`/render/d/<uid>/<name>`) and the card shows the
image. The image uses the same time range and variables as the link. The
server keeps each image for 60 seconds, and the page asks again every 60
seconds while it is open. **Render again** renders each visible card now.

The token is the secret setting `apiToken`. The page asks for it behind
**Add a token** and checks it with one API call before it saves it. To set it
from a shell:

```sh
bb plugin config grafana set apiToken <token>
```

Create the token under Administration, then Service accounts, in Grafana. The
service account needs the Viewer role. The server sends the token only to the
stack in the setting `stackUrl`, which is `https://unikraft.grafana.net` by
default. A dashboard on another stack gets no preview.

Without a token the page shows the list, the chips, and the links only.

## Limits

- The list holds at most 100 dashboards.
- The server refuses an image larger than 8 MB.
- A render can take up to 90 seconds on a slow dashboard.
- If a preview fails, the card shows the reason. For more detail, read
  `bb plugin logs grafana`.

---
name: html-in-browser
description: Explains the HTML in Browser plugin, which opens a local .html or .htm file in the bb Browser from a file link, with no local server and no bb connect address. Use when an agent wants the user to see an HTML file it wrote, or when someone asks why an HTML link opens a Browser tab, why the link expires, or why a page does not load.
---

# HTML in Browser

The plugin is a file opener for `.html` and `.htm` files. If the user opens one
of these files from bb, the plugin opens the page in the bb Browser. It also
shows a small tab in the side panel, with **Open in browser** and **Show source**
buttons.

## Show an HTML file to the user

1. Write the file in the workspace or in `$BB_THREAD_STORAGE`.
2. Give the path as a file link in the reply. Do not start a server, and do not
   run `bb connect expose`.

A relative link to CSS, a script or an image next to the page also loads.

## Where the address comes from

The plugin builds the address on the origin of the bb window, so a local bb uses
`http://127.0.0.1:38886` and a remote bb uses its own address.

| File | Address | Expires |
| --- | --- | --- |
| Workspace file | `/api/v1/environments/<environment-id>/files/<path>` | No |
| Thread-storage file | `/api/v1/threads/<thread-id>/thread-storage/files/<path>` | No |
| Other absolute path | `/api/v1/file-previews/<id>/<name>`, from `files.createPreview` on the folder of the file | After 1 hour |

The bb server sets a maximum of 1 hour on a file preview. After that time,
click **Open in browser** to get a new address.

## Limits

- bb serves each page with `Content-Security-Policy: sandbox allow-scripts`.
  Scripts run, but the page has no cookies, no `localStorage` and no same-origin
  requests.
- The address needs a bb login, so it does not work for a person who has no bb
  access.
- To open the file as source only, use **Open with** on the file link, or set
  the opener for `.html` under Settings, File openers.

# Open in App

Click a Linear link in bb, and the page opens in the Linear desktop app. If the app is not installed, the link opens in the browser as before.

## What it does

| Click | Result |
| --- | --- |
| The first Linear link on a device | bb asks if it can open the app. Select **Always allow** to stop this question. |
| A later Linear link | The Linear app opens the page. |
| A Linear link, and the app is not installed | The link opens in the browser. |
| A click with Cmd, Ctrl, Shift, or Option | The link opens in the browser. |

The plugin changes links to issues, projects, initiatives, documents, views, and teams. Links to the Linear website, such as `linear.app/docs`, do not change. The plugin does nothing on Linux and on mobile devices, because Linear has no desktop app there.

bb keeps the **Always allow** answer for each device. To remove it, open Settings, General, Links, App links.

## How it finds a missing app

- **bb Desktop** reports an error when no app opens the link.
- **A browser** reports nothing. The plugin waits 2 seconds for the window to lose the focus. If the app needs more time to start, the link opens in both places.

Until you select **Always allow**, the plugin cannot see the result. It shows a toast with an **Open in browser** button instead.

## Add an app

Add an entry to `RULES` in `links.ts`. An entry has the name of the app, its URL scheme, its platforms, and a function that changes a web address into an app address. bb blocks some schemes, such as `vscode` and `cursor`.

## Limits

The plugin sees clicks on links in the bb page. It does not see links in the terminal, in a page in the bb Browser, or behind a button.

## Develop

```sh
nub install
nub run typecheck
nub run test
bb plugin install "$PWD" --yes
bb plugin reload open-in-app
```

# HTML in Browser

Open a local `.html` or `.htm` file in the bb Browser from a file link. The bb
server sends the file, so no local server and no `bb connect expose` are
necessary.

## Why

The bb Browser takes HTTP addresses only, so a `file://` path does not open.
The usual fix is a small server in the thread and a `bb connect` address, but
that server stops when the thread stops. The bb server already sends workspace and
thread-storage files through its own API, and it can make a short-lived preview
of any folder on a host. This plugin uses those routes.

## How it works

The plugin registers a `fileOpener` for `html` and `htm`. When bb opens one of
these files, the plugin:

1. Makes an address from the file source. See the table in
   `skills/html-in-browser/SKILL.md`.
2. Puts the address on the origin of the bb window. A local bb uses
   `127.0.0.1`, and a remote bb uses its own address.
3. Calls `useBbNavigate().openUrl`, which obeys the browser setting of the
   window.

bb can mount the opener more than once for one open request. The plugin opens
a tab only from the first mount of a file in each 5-second period.

## Develop

```sh
nub install
nub run typecheck
nub run test
bb plugin install "$PWD" --yes
bb plugin reload html-in-browser
```

The bb server builds `dist/` when it installs or reloads the plugin.
`nub run build` needs `npm` on the host.

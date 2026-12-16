# Link Preview

Move the pointer onto a link anywhere in bb, and a card shows where the link goes.

## What the card shows

| Link | Card |
| --- | --- |
| A web page | The site name, the page title, a summary, the image of the page, and the full address. |
| A GitHub pull request, issue, or repository | The title and the state from `gh api`, as in "Merged pull request by aabedraba: prod-preview16 into prod-stable16". This works for private repositories too. |
| A short link or a redirect | The address at the end of the redirects. |
| A file, such as a PDF | The file type and the size. |
| A bb thread address | The thread title and the project. |
| `mailto:` | The email address. |
| Another scheme, such as `vscode://` | The scheme and the full address. |

The card also gives a warning when:

- The link text names one site, but the link goes to a different site. For example, text that shows `github.com` on a link to `bit.ly`.
- The address uses `http`, with no encryption.
- The page answers with an error status, such as 404.

## How it works

`app.tsx` registers an `experimental_appOverlay`. The overlay listens for `pointerover` on the document, so it finds links in all of bb, also in the open shadow roots. The card opens after 450 ms and closes when the pointer goes away. It stays open while the chat scrolls under a link that is still below the pointer.

bb-internal links get a card only when their text shows an address or a path. Thus the sidebar rows, which are links too, show no card.

`server.ts` gets the page on the bb server, because the browser cannot read other sites. It:

- Follows a maximum of 5 redirects and reads a maximum of 512 KB of HTML.
- Sends the page image as a `data:` URL of 300 KB maximum.
- Does not get a local or private address, such as `localhost`, `10.x`, or `169.254.169.254`. It checks each redirect step too.
- Keeps a result for 10 minutes, and an error for 1 minute.

For a GitHub link, the server runs `gh api` with the `gh` login of the server machine. If `gh` fails, the server gets the page.

The plugin CSS applies only below the plugin scope attribute. The card is a portal into `document.body`, so it sets that attribute with `usePortalScopeProps` from `portal-scope.ts`.

## Develop

```sh
nub install
nub run typecheck
nub run test
bb plugin install "$PWD" --yes
bb plugin reload link-preview
```

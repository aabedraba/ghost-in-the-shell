---
name: headless-browser
description: >-
  Headless browser on a machine with no display, such as remote-dev: Chromium
  runs from the Playwright Docker image and a playwright-core script drives it.
  Use before you take a screenshot of a page, check what a page renders, or
  run a browser script against a local dev server.
---

# Headless browser

Run Chromium from the Playwright Docker image. The image holds the Chromium headless shell and every library it needs, and each of our machines has Docker. On remote-dev this image works, and another Chromium build that we tried hung on every page.

## Steps

1. **Install playwright-core at the version of the image.** Each Playwright release expects its own browser build, so the package version and the image tag must be equal. Work in a folder under `$HOME`, because the container mounts only `/home/agent`. A project that has Playwright already can use its own copy, with the image tag of that version.

   ```sh
   mkdir -p ~/scratch/<task> && cd ~/scratch/<task>
   printf '{"private":true,"type":"module"}\n' > package.json
   nub add playwright-core@1.56.1
   ```

   Done when `jq -r .version node_modules/playwright-core/package.json` prints the version of the image tag.

2. **Write the script** as an `.mjs` file next to `node_modules`. `chromium.launch()` needs no `executablePath`, because the image sets `PLAYWRIGHT_BROWSERS_PATH`.

   ```js
   import { chromium } from "playwright-core";

   const browser = await chromium.launch();
   const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
   await page.goto("http://localhost:3000/", { waitUntil: "networkidle" });
   await page.screenshot({ path: "shot.png" });
   await browser.close();
   ```

3. **Run the script in the image.**

   ```sh
   docker run --rm --network host -u 1000 -e HOME=/home/agent \
     -v /home/agent:/home/agent -w "$PWD" \
     mcr.microsoft.com/playwright:v1.56.1-noble node shot.mjs
   ```

   Done when the command exits with 0 and each file that the script writes exists.

4. **Show a screenshot** to the user as a Markdown image with its absolute path: `![Overview](/home/agent/scratch/<task>/shot.png)`.

## The flags

| Flag | Reason |
| --- | --- |
| `--network host` | The script reaches a dev server on `localhost` of the machine. |
| `-u 1000` | The files that the script writes belong to `agent`. |
| `-e HOME=/home/agent` | Chromium reads `~/.pki/nssdb`, where the machine distrusts the compromised eMudhra root. |
| `-v /home/agent:/home/agent` with `-w "$PWD"` | The script, `node_modules`, and the output have the same path inside and outside the container. |

## `node` in the container

The image holds no nub, so the container runs the script with its own `node`. This is the one place where `node` runs, and only inside this container.

## Another Playwright version

Change the image tag and the `playwright-core` version together. Playwright publishes one image for each release, with the tag `v<version>-noble`.

---
paths:
  - "**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}"
  - "**/package.json"
  - "**/tsconfig*.json"
  - "**/nub.jsonc"
  - "**/*.lock"
  - "**/package-lock.json"
  - "**/pnpm-lock.yaml"
  - "**/bun.lock"
---

Use `nub` for JS and TS work. Never invoke `node`, `npm`, `npx`, `pnpm`, `yarn`, or `nvm` directly.

| Instead of | Use |
| --- | --- |
| `node file.ts`, `tsx`, `ts-node` | `nub file.ts` |
| `npm run <script>` | `nub run <script>` |
| `npx <tool>`, `pnpm dlx <tool>` | `nubx <tool>` |
| `npm install` | `nub install` |
| `npm add <pkg>` | `nub add <pkg>` |
| `node --watch`, `nodemon` | `nub watch <file>` |
| `nvm use` | nothing, because nub provisions Node |

nub is not a runtime. Code runs on stock Node, so it stays plain Node code. nub reads and writes whatever lockfile the project already has, and Yarn is read-only.

`nub --node <file>` gives you strict, unaugmented Node for one run. Use it to confirm whether nub is the cause of a problem.

A `package.json` script that spells out `npm run` internally is the project's own text. Leave it alone unless the user asks, and use `nub run` to invoke it.

Invoke the `nub` skill for the full command surface, the TypeScript and `.env` behavior, and the build-script trust model.

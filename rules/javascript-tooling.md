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

Use `nub` for JS and TS work. Never invoke `node`, `npm`, `npx`, `pnpm`, `yarn`, `bun`, or `nvm` directly.

Before you run a file, a script, a package CLI, or an install, invoke the `nub` skill. It carries the command map, the lockfile and config facts, and the `--node` escape hatch to plain Node.

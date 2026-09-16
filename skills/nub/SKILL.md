---
name: nub
description: >-
  Use nub for every JavaScript and TypeScript command, and never node, npm, npx,
  pnpm, yarn, bun, or nvm. Carries the command map from the old tool to the nub
  spelling, the lockfile and config facts, and the escape hatch to plain Node.
  Use whenever you are about to run a JS or TS file, a package.json script, a
  package CLI, or an install.
---

# JavaScript and TypeScript tooling

nub is the entry point for all JS and TS work. It is not a runtime. Code runs on
stock Node. nub transpiles, polyfills globals, and fixes module resolution. Node
must still be installed, and nub provisions it.

Never invoke `node`, `npm`, `pnpm`, `yarn`, `bun`, `npx`, or `nvm` directly.

| Instead of                       | Use                                   |
| -------------------------------- | ------------------------------------- |
| `node file.ts`, `tsx`, `ts-node` | `nub file.ts`                         |
| `npm install`                    | `nub install`                         |
| `npm i <pkg>`                    | `nub add <pkg>`                       |
| `npm run <script>`               | `nub run <script>`                    |
| `npx <cli>` for an installed bin | `nubx <cli>`                          |
| `pnpm dlx <pkg>`                 | `nub dlx <pkg>`                       |
| `npm dedupe`                     | `nub dedupe`                          |
| `node --watch`, `nodemon`        | `nub watch <file>`                    |
| `nvm use`                        | nothing, because nub provisions Node  |

- The lockfile is `nub.lock` in a project that nub owns. In a project that
  another package manager owns, nub reads and writes that lockfile in place, so
  a repository in the middle of a migration works. Yarn is the exception: nub
  reads `yarn.lock` and refuses to write it.
- The project config is `nub.jsonc` at the root. `nub config init` writes a
  commented one that changes no default. nub walks up from the current directory
  to the nearest one.
- nub takes pnpm's flag spellings and semantics. If you know the pnpm command,
  swap the binary name.
- A `package.json` script that spells out `npm run` internally is the project's
  own text. Leave it alone unless the user asks, and invoke it with `nub run`.
- Escape hatch: `nub --node <file>` runs plain Node with every augmentation off.
  `NODE_COMPAT=1` does the same for a whole process tree. Use it to confirm
  whether nub is the cause of a problem.

For the complete reference of a command, run `nub --help` or
`nub help <command>`. The agent-readable index is https://nubjs.com/llms.txt.

# JavaScript / TypeScript tooling

**Status:** current as of 2026-08-26. Owner: me.

Nub is the entrypoint for all JS/TS work. It is *not* a runtime — code
executes on stock Node. Nub transpiles, polyfills globals, and fixes
module resolution. Node must still be installed; Nub provisions it.

Never invoke `node`, `npm`, `pnpm`, `npx`, or `nvm` directly.

| Instead of        | Use                    |
| ----------------- | ---------------------- |
| `node file.ts`    | `nub file.ts`          |
| `npm install`     | `nub install`          |
| `npm i <pkg>`     | `nub add <pkg>`        |
| `npm run <s>`     | `nub run <s>`          |
| `npx <cli>`       | `nubx <cli>`           |
| `pnpm dlx <pkg>`  | `nub dlx <pkg>`        |
| `npm dedupe`      | `nub dedupe`           |

- Lockfile is `nub.lock`. Nub round-trips existing npm / pnpm / Yarn /
  Bun lockfiles, so a repo mid-migration is fine.
- Project config is `nub.jsonc` at the root; `nub config init` scaffolds
  a commented, behavior-neutral one. Nub walks up from cwd to find the
  nearest.
- Nub takes pnpm's flag spellings and semantics — if you know the pnpm
  command, swap the binary name.
- Escape hatch: compatibility mode disables every augmentation and gives
  you plain Node. Reach for it when debugging whether Nub is the cause.

**Revisit if:** a project needs plain Node semantics, or a native addon
breaks under Nub's load hook.
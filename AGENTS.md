# Project agent memory

This file is the project's committed base for project-intrinsic agent knowledge: build, test, release, architecture, and sharp-edge notes that should travel with the code.

## Commands

- Full gate: `bun run typecheck && bun run lint && bun run test && bun run build`. Boundary proof alone: `bun run boundary` (`tools/boundary-check/run.sh`).
- Server tests run under Bun because the daemon database uses `bun:sqlite`. In `apps/server`, `bun run test` builds `dist/` and the fence, then checks the raw suite against the exact inherited case and missing-import identities in `tests/fixtures/s5-delivery-baseline.tsv`. Use `bun run test:raw` after those builds for the unadjusted exit code, and `scripts/s5-suite-compare.mjs` for the separate fixture-free U2 comparison. Run with scratch `HOME` and `TMPDIR` outside the checkout's path, several GB free, and no inherited `TIMON_*`. Linux CI uses `native/fence/build.mjs --ci` to record unsupported fence toolchains without relaxing the native build check.
- Suite parity with the Node baseline: `apps/server/scripts/s5-suite-compare.mjs` over a JUnit report; every difference has a row in `apps/server/tests/fixtures/bun-residue.tsv`.
- Migrations: `bun run db:migrate` in `apps/server` writes `.data/robotyard.db` at the repository root; the schema is `apps/server/src/daemon/db/schema.ts` and `bun run db:generate` regenerates SQL via drizzle-kit.

## Architecture sharp edges

- The gateway/daemon split is enforced by disjoint `composite` projects (`tsconfig.gateway.json`, `tsconfig.daemon.json`); a cross import fails with TS6307. `bun run boundary` proves both directions and also proves the gateway lint ban on `drizzle-orm`.
- The daemon owns the database under `apps/server/src/daemon/db`; the gateway must not import it. `apps/server/.oxlintrc.json` enforces the package import the file-list check cannot see.
- `apps/web` uses a code-based TanStack Router tree in `apps/web/src/router.tsx`; routes live in `apps/web/src/routes`, and the `Register` declaration makes link paths and params typechecked.
- Both design variants are resolved at load in `packages/ui/src/tokens.ts`; no runtime code reads the active theme.
- `apps/desktop` is a deliberate stub: `packageDesktop()` throws until the wrapper is decided.

## Never another product's home

- The homes `~/.timon`, `~/.pkos` and any unmarked inhabited folder are off limits to every entry point; the guards are `apps/server/src/daemon/home-identity.ts` and, for the command line, `apps/server/bin/robot-home.mjs`. A new path that opens, copies, imports or grants a folder goes through them.
- Missions call `robot` and the old `timon` from `apps/server/mission-bin/`, first on their `PATH`; `timon` refuses outside a mission. The suite's unmarked homes are accepted by the command line only under `ROBOTYARD_TEST_SEAM`.
- `tests/mission-fenced.test.ts` is the proof that missions run fenced; it must fail, not skip, if the daemon stops finding the launcher.

## Bun differences that have bitten

- `readdir` is unsorted; `os.homedir()` is fixed at process start; `node:test` mocks of `node:fs`/`node:os` are not seen by named imports; the global console bypasses a patched `stream.write`.
- A SQLite database stays open while a statement is live; spawning a script with no shebang fails; terminals need `SIGHUP`, since interactive shells ignore `SIGTERM`.
- `dist/` is one directory shallower than `src/daemon/`: resolve package files with `packageRoot()`, never by counting `..` from `import.meta.url`.

## Maintaining this file

Keep this file for knowledge useful to almost every future agent session in this project.
Do not repeat what the codebase already shows; point to the authoritative file or command instead.
Prefer rewriting or pruning existing entries over appending new ones.
When updating this file, preserve this bar for all agents and keep entries concise.

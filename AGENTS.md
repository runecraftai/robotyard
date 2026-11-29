# Project agent memory

This file is the project's committed base for project-intrinsic agent knowledge: build, test, release, architecture, and sharp-edge notes that should travel with the code.

## Commands

- Full gate: `bun run typecheck && bun run lint && bun run test && bun run build`. Boundary proof alone: `bun run boundary` (`tools/boundary-check/run.sh`).
- Server tests run under Bun because the daemon database uses `bun:sqlite`. In `apps/server`, `bun run test` builds `dist/` and the fence, then checks the raw suite against the exact inherited case and missing-import identities in `tests/fixtures/s5-delivery-baseline.tsv`. Use `bun run test:raw` after those builds for the unadjusted exit code, and `scripts/s5-suite-compare.mjs` for the separate fixture-free U2 comparison. Run with scratch `HOME` and `TMPDIR` outside the checkout's path, several GB free, and no inherited `TIMON_*`. Linux CI uses `native/fence/build.mjs --ci` to record unsupported fence toolchains without relaxing the native build check.
- Suite parity with the Node baseline: `apps/server/scripts/s5-suite-compare.mjs` over a JUnit report; every difference has a row in `apps/server/tests/fixtures/bun-residue.tsv`.
- Migrations: `bun run db:migrate` in `apps/server` writes `.data/robotyard.db` at the repository root; the schema is `apps/server/src/daemon/db/schema.ts` and `bun run db:generate` regenerates SQL via drizzle-kit.

## Architecture sharp edges

- The gateway/daemon split is enforced by disjoint `composite` projects (`tsconfig.gateway.json`, `tsconfig.daemon.json`); a cross import fails with TS6307. `bun run boundary` proves both directions and also proves the gateway lint ban on `drizzle-orm`. `tsconfig.gateway.build.json` emits the gateway JS to `dist/gateway/` for the packaged entry.
- The RobotYard composition is `apps/server/src/daemon/kernel/composition.ts`: it composes the catalogue **without** `@timon/telemetry` and `@timon/updates` (no product telemetry, no update probe — a stored setting cannot bring them back) and confines every program the daemon starts on its own (boot sign-in probe, model discovery, CLI version read, readiness check) to the one provider lane, `SELECTED_PROVIDER = 'codex'` in `packages/contracts` (the browser reads it too). The confinement of model discovery is kept, not just applied: `primeModelDiscovery(lane)` records the lane and `backendCatalog()` — reached by every catalogue and accounts read — obeys it (`apps/server/tests/catalog-lane.test.ts`); a discovery probe IS a process, so an unconfined read starts five other providers' CLIs and reaches their hosts.
- The daemon owns the database under `apps/server/src/daemon/db`; the gateway must not import it. `apps/server/.oxlintrc.json` enforces the package import the file-list check cannot see.
- `apps/web` uses a code-based TanStack Router tree in `apps/web/src/router.tsx`; the five document paths of the onboarding slice are `/`, `/onboarding`, `/login`, `/bots` and `/setup/agent`, and the `Register` declaration makes link paths and params typechecked. The entry decision is `apps/web/src/pages/session/landing.ts` (pure, tested) and the gateway 404s every other page instead of serving the shell.
- The browser's HTTP contract is a code list in `apps/server/src/gateway/main.ts` (`RELAYED`): a new browser route must be added there with its methods, the body keys and literal values it accepts, its query parameters and its documented projection, or the gateway answers a JSON `404`. Matching is by path **and** method (`findRoute`): two entries on one path are two routes, never one shadowing the other. Unlisted fields, a media type that is not exactly `application/json` (`415`) and daemon prose or parameters other than `fields` never cross: the browser reads `code`, the gateway owns the text (`errorText`). The relay checks Host/Origin/`Sec-Fetch-Site` before the route and the method, forwards only the cookie and content headers, and re-emits every distinct `Set-Cookie`.
- The packaged entry is `apps/server/bin/robotyard-serve.mjs` (`bun run serve`): the gateway serving `apps/web/dist` on the approved document paths only, relaying `/api` to the loopback daemon. It runs under Bun, shebang included — Elysia cannot listen through Node (`WebStandard does not support listen`) — and `apps/server/tests/packaged-entry.test.ts` boots the `package.json` script's own command, so the documented form is the one tested.
- Front placement is enforced by oxlint, not review: `unicorn/filename-case` plus local plugins in `tools/oxlint-rules/` (no `fetch`/aliased `fetch`/`XMLHttpRequest` outside an `api/` segment, `useQuery`/`useMutation` fed only by an imported factory that is not TanStack's own options builder, no second `EventSource` outside a `use-*-stream` hook, no import past another slice's `index.ts`). Each workspace runs `oxlint .` (not `oxlint src`) and the root runs `oxlint tools`, so `tests/`, `bin/`, `scripts/` and `tools/` are covered; the deliberate fixtures under `tools/oxlint-rules/fixtures/` are excluded there and proven by `apps/web/src/front-rules.test.ts`.
- Web data flows one way: a request function in `apps/web/src/pages/<slice>/api/`, its `queryOptions`/`mutationOptions` factory beside it with the keys, and the view calls the factory. The one exception is the mission stream, `apps/web/src/pages/bots/ui/use-mission-stream.ts`, which merges SSE frames into the query cache.
- The first RobotYard account is **local**: `BUNDLED_USER_ROUTES` mounts the users routes with `emailVerification: false`, so no code is mailed and `setupRequiresEmailCode` is false. An exposed listener still demands the one-time setup token (`users/setup-token.ts`); do not read the bundled choice as admitting anonymous exposure.
- The main seat has two separate markers: `onboarding.mainAgent.named` and `onboarding.mainAgent.configured.v1` (`apps/server/src/daemon/onboarding-main-agent.ts`). Only a `PATCH /api/agents/<main>/config` that carried at least one field writes `configured`, and `POST /api/setup/main-agent/chat` refuses with `409 config_not_saved` until then — a rename whose config failed must reopen the same seat, never a second agent. That same write **binds** the seat to the RobotYard-held account (`codex@<id>` under `backend-accounts/`): `setupLaneSignIn` is the one rule both the binding and the welcome read, and it never accepts the host's own `~/.codex/auth.json`, so a machine whose only sign-in is the owner's own login gets `503 chat_unavailable` and no mission row. The setup chat keeps the model the sheet saved: no provider fallback, no override.
- `hasUserWork()` (`apps/server/src/daemon/onboarding-team-state.ts`) reads provenance, not ids: a trigger is the build's own when it is an unowned schedule routine (`source = 'schedule'`, `created_by = 'routine'`, `owner_user_id IS NULL`), which is what `enableBackupRoutine` seeds at boot. A seeded trigger is not work the owner did: counting it makes the team step never `pending` and the welcome can never start on a fresh home (`apps/server/tests/onboarding-loop.test.ts` boots the shipped kernel to prove it).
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

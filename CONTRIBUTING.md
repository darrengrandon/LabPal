# Contributing

## Setup
Node 22 and pnpm (via corepack):

```sh
corepack enable
pnpm install
DEMO_MODE=true pnpm dev        # http://localhost:3000, seeded sample homelab
```

## Before you open a pull request
Run `./check.sh`: lint, typecheck, unit tests (Vitest), production build, and Playwright end-to-end
tests with axe accessibility audits at 1280x800 and 390x844. Install the browser once with
`pnpm exec playwright install chromium`. Full output of each step lands in `/tmp/labpal-<step>.log`.

Playwright starts three production servers from the build: the demo (:3301), a fresh install
for setup and sign-in flows (:3302), and a scale instance with 60 monitors, 1,200 incidents and
5,000 events (:3303, `DEMO_STRESS=true`). Run `node scripts/start-standalone.mjs --prepare`
after a build before running Playwright by hand, or static assets are missing.

## Ground rules
- TypeScript only. Validate every input with zod (`src/lib/schemas.ts`).
- Keep logic in pure functions with unit tests; fix a bug by writing the failing test first.
- Do not weaken lint or tsconfig settings, and do not skip or loosen tests to make them pass.
- File paths go through `src/server/files/jail.ts`, nothing else.
- New dependencies need a reason in the pull request.
- Schema changes: edit `src/server/db/schema.ts`, then `pnpm db:generate` and commit the migration.
  `heartbeat_hours` is kept by triggers in migration `0002`; tables derived like it are listed in
  `DERIVED` (`src/server/backup/sqlite.ts`) so a restore rebuilds them instead of copying.
- Every route handler goes through `api()` (`src/server/api.ts`), which checks the session and
  the origin. A public handler must be added to the allowlist in `tests/routes.test.ts`, with
  the reason; that test fails otherwise.

## UI
Follow `docs/design-standards.md`: neutral palette, colour only for status, 1px hairlines, IBM Plex
Sans + Mono with tabular numbers for metrics, no gradients, glow, emojis or exclamation marks.
Colours, spacing and radii come from tokens in `src/app/globals.css`. Every status shows an icon
and text, every control works with the keyboard, touch targets are at least 44px, and both themes
pass axe.

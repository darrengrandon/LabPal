# Development Log

Format per entry: date · commit · files · decisions · verification · issues · next.

## Known Issues
(none yet)

---

## 2026-12-23 · M0 Bootstrap
- Folder is `~/Desktop/LabPal` (brief said `LapPal`; only match on disk).
- Original `AGENTS.md` was the UI look reference → moved verbatim to `docs/design-standards.md`;
  new lean `AGENTS.md` links to it. `CLAUDE.md` = `@AGENTS.md`.
- npm not installed on dev box; using pnpm 10.34.10 via corepack (pnpm 12 fails to load under
  this corepack). Docker not installed: Dockerfile/compose verified only by CI build.
- Version pins: TypeScript ~6.0 (eslint-config-next/typescript-eslint require <6.1), ESLint 9
  (plugin ecosystem), React 19.3 (R3F 9 peer <19.4), Next 16.5, Zod 4, Vitest 5, Playwright 1.66.
- Design: IBM Plex Sans + IBM Plex Mono (design-standards §3 "modern/technical"; brief asks one
  sans + one mono). Color only from status LEDs; neutral ink buttons.
- Later briefs queued as TASKS 23–27: overnight polish pass + extra quality gates.

## 2026-12-23 · M1 Server core (tasks 1–3, 7–8; 5/9/12/13/17 logic without routes)
- Added: configs (tsconfig, next, eslint flat, vitest, drizzle), `src/app/globals.css` tokens,
  Drizzle schema + migration `drizzle/0000_*`, settings, events, auth (scrypt + HMAC session +
  guards), path jail + file ops + chunked uploads, checks (http/tcp/ping/dns/docker), retry state,
  uptime math, maintenance, runner (incidents + alerts), scheduler, notify dispatch, docker
  providers (dockerode + demo), collector, archetype detection, ingest upsert, agent loop,
  runtime bootstrap via `src/instrumentation.ts`, demo seed + sample files (PNG/PDF writers).
- Decisions: HTTP check on node:http(s) (one request → status, keyword, TLS cert expiry,
  `ignoreTls`). Uptime % excludes pending + maintenance beats. Scheduler reloads monitor list each
  1 s tick (no explicit resync), no self-overlap, concurrency cap 8. Demo alerts not sent externally.
- systeminformation 6 is a rewrite: namespace import, `time()` async, no `Systeminformation` types.
- Verification: vitest 82/82 pass, typecheck ok, lint ok.
- Fixed: demo seed took >5 s (69k Drizzle inserts) → one prepared statement, now ~0.5 s.
  Two test bugs (204 Response with body; scheduler bound off by one).

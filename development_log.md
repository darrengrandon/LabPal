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

## 2026-12-23 · M2 API + UI (tasks 4–6, 9–20)
- Added: 34 route handlers (`src/server/api.ts` wrapper = auth guard + same-origin + zod/HTTP
  error JSON), app shell (sidebar + 5-tab bottom bar), Rack 3D (R3F, demand frameloop, one
  instanced mesh for all LEDs, instanced vents/ports/bays/rail holes, thermal tint, link LED
  blink, camera focus lerp, OrbitControls touch rotate/pinch), 2D card grid + auto fallback,
  host drawer (metrics/monitors/files), Monitors (list, filters, create/edit dialog, detail,
  maintenance, alert channels + Test Alert), Files (browse, search, preview, chunked upload with
  progress/cancel/replace, rename/move/delete/mkdir), Docker (stats, SSE live logs, opt-in
  actions), Logs (events + incidents), Settings, Setup wizard, Login, public /status, PWA
  manifest + icons, standalone start script.
- UI decisions (docs/design-standards.md): color only from status; 3D scene colors are read
  from CSS tokens (`--scene-*`) so globals.css stays the single source; IBM Plex Sans/Mono;
  hairlines; status = icon + text everywhere; one action-sheet dialog per file row keeps 44 px
  targets on mobile.
- Issues fixed: Next 16.5 `next dev` rewrote AGENTS.md → kept one useful line, disabled
  `agentRules`/`agentUpgrade`. R3F 9.8 creates THREE.Clock (deprecated r183, console warning) →
  three pinned ~0.182. React Compiler lint (15 errors) fixed in code: useSyncExternalStore for
  theme/reduced-motion/WebGL/mode, derived state instead of reset effects, keyed remounts,
  OrbitControls created inside effect. Turbopack traced whole project from runtime paths →
  `turbopackIgnore` on DATA_DIR/STORAGE_ROOT. Portrait camera fit used a guessed factor →
  computed from horizontal FOV.
- Verification: lint ok, typecheck ok, vitest 87/87, build ok, standalone demo boot ok
  (health/status/hosts 200). Dev sweep: 10 routes × 2 viewports, 0 console errors, 0 overflow.
- Next: packaging (21), Playwright + axe E2E (22), then polish phase.

## 2026-12-23 · M3 Playwright E2E + axe (task 22)
- Added: `playwright.config.ts` (standalone prod server, two instances: demo :3301 and fresh
  install :3302; projects desktop 1280x800 dark, mobile 390x844 light/touch, setup), fixtures
  (fail on any console error/warning/pageerror; `allowHttp(…)` must name each 4xx a test
  provokes on purpose; axe WCAG 2.1 A/AA; overflow gate), specs: routes (every route + tab, axe,
  overflow, both themes, internal links resolve, nav, theme persist, 404), rack (3D pixels via
  screenshot colour count, canvas click picks a device, drawer tabs, 2D persist, Esc closes),
  monitors (validation, every type, create/check/pause/resume/edit/delete, filters, empty
  search, maintenance, alert channel add/test/toggle/delete), files (mkdir, 9 MiB chunked
  upload with progress, conflict → Replace, byte-exact download, rename, move, delete,
  previews, search, traversal refused), docker (filter, SSE logs, actions gated then
  restart/stop/start/prune), logs, settings, setup (wizard, empty states, auth, password).
- Bugs found by E2E, fixed in code:
  - `RealDocker.available()` built its timeout fallback with an eager `Promise.reject` →
    unhandled rejection on every Docker-less request. Failing vitest first (tests/docker.test.ts).
  - Mobile /docker widened the layout viewport to 634 px: an absolute `.sr-only` header
    escaped `.table-wrap` (not a containing block). `.table-wrap { position: relative }`.
  - The overflow gate itself was vacuous on mobile emulation (innerWidth grows with content);
    it now also asserts innerWidth == device width.
  - axe: `aria-label` on role-less skeletons → `role="status"`; scrollable tables not
    keyboard-focusable → `TableWrap` (region, tabIndex 0); `role="img"` stage contained buttons
    → role moved to a canvas wrapper.
  - Controlled checkboxes waited for the server before reflecting a click → optimistic state
    with revert + error message (alert channel enabled, Docker actions).
  - No sign-out on mobile → Account section in Settings with Sign out.
  - Empty subfolder had no "Up one level" row.
- Verification: lint ok, typecheck ok, vitest 89/89, build ok, Playwright 64 passed, 3 skipped
  (desktop-only: canvas pixel picking; two tests that flip global settings), server log clean.
- Next: packaging (21), then polish phase.

## 2026-12-23 · M4 Packaging (task 21)
- Added: multi-stage `Dockerfile` (node:22-bookworm-slim; deps with toolchain fallback for
  better-sqlite3, build, slim runner with iputils-ping + tini, non-root `labpal` user, `/data`
  volume, HEALTHCHECK on /api/health), `.dockerignore`, `docker-compose.yml` (socket mount +
  `group_add: DOCKER_GID`, `tailscale` profile with `TS_SERVE_CONFIG` → `deploy/tailscale/serve.json`
  proxying `labpal:3000`), `.github/workflows/ci.yml` (lint, typecheck, vitest, build, Playwright
  with report artifact on failure; then buildx amd64+arm64 via QEMU, not pushed), LICENSE (MIT,
  "LabPal contributors"), SECURITY.md (socket = root, auth, ingest token, jail, demo warning,
  private access), CONTRIBUTING.md, README.md.
- Decisions: run as non-root; Docker access via the socket's gid (documented). No registry name
  invented: the image is built locally as `labpal:latest`.
- Verification: Docker is not installed on this machine, so the image was NOT built here; CI
  builds it. Checked instead: compose/CI YAML and serve.json parse; the runner stage's exact
  layout (standalone + static + public + drizzle) booted from a clean dir: migrations ran,
  `/` → 307 `/setup`, manifest + icons 200, HEALTHCHECK command exits 0, no errors logged.
- Next: Phase B polish (23–27).

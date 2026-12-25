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

## 2026-12-23 · Overnight Polish Summary (tasks 23–27)
Safety point: `17be823` (clean tree after packaging). Screenshots: `/tmp/labpal-review/`
(`before-*`, `after-*`, 16 states × desktop 1280x800 dark + mobile 390x844 light), taken from
the production build in demo mode. Sweep console: 0 errors/warnings, layout width = device width.

Scores (calm / spacing / contrast / mobile), before → after:
| View | Before | After | Commit |
| --- | --- | --- | --- |
| Rack 3D | 4/4/4/3 (mobile crop) | 4/4/4/4 | `6662c35` |
| Rack drawer | 4/3/4/3 (stats clipped to 1 row, stretched axis text) | 4/4/4/4 | `6662c35` |
| Rack 2D | 2/4/4/4 (false "3D needs WebGL" after toggling) | 4/4/4/4 | `6662c35` |
| Monitors list | 4/4/4/4 | 4/4/4/4 | — |
| Monitor form | 3/4/4/4 (hints uppercased like labels) | 4/4/4/4 | `ed83b7b` |
| Monitor detail | 4/3/4/4 (axis "0.0", distorted labels) | 4/4/4/4 | `6662c35` |
| Maintenance | 4/3/4/3 (orphaned delete button) | 4/4/4/4 | `ed83b7b` |
| Alerts | 4/4/4/4 | 4/4/4/4 | — |
| Files, preview | 4/4/4/4 | 4/4/4/4 | `e1bfbc6` (icon menu, 44 px dismiss) |
| Docker | 4/4/4/3 (actions off-screen on phone) | 4/4/4/4 | `d2b9ca9` |
| Docker logs | 4/4/4/4 | 4/4/4/4 | — |
| Logs, incidents | 4/4/4/3 (message column cut off) | 4/4/4/4 | `d2b9ca9` |
| Settings | 4/4/4/4 | 4/4/4/4 | `e1bfbc6` (empty state) |
| Status | 3/4/4/4 (single blips painted red) | 4/4/4/4 | `7cfea19` |

Bugs found by the review (fixed, with tests):
- `7cfea19` /status daily bars: `ts / ?` with DAY bound as REAL grouped every heartbeat
  separately and overwrote counts → any day with one failure showed 50 % and red. Failing
  vitest first (tests/db.test.ts "daily bars").
- `6662c35` leaving 3D disposed the WebGL context and was read as "no WebGL" (E2E assertion
  added); the drawer's tabpanel now scrolls, so it is focusable (axe caught it).
Tokens gate (`e1bfbc6`): tests/tokens.test.ts fails on any hard-coded colour in src (outside
server demo assets) and on meta/manifest colours drifting from globals.css. Remaining inline
styles are dynamic values (meter widths, chart positions) or per-component flex-basis/max-width.
States: every view has loading (route skeleton + per-panel Skeleton), empty and error states;
added Settings "No hardware yet" and E2E for the missing-folder error and unknown monitor.

Verification (final): lint ok, typecheck ok, vitest 92/92, build ok, Playwright 68 passed,
3 skipped (desktop-only: canvas pixel picking; two tests that flip global settings).
Nothing reverted; no item hit the 3-attempt limit.

Notes / limits:
- A not-found page inside the app shell returns HTTP 200 with `noindex`: `(app)/loading.tsx`
  starts streaming first (documented Next 16 behaviour). Top-level unknown URLs return 404.
  Kept the loading skeleton; changing this would need a Proxy check.
- The Docker image was not built here (no Docker on this machine); CI builds amd64 + arm64.

## 2026-12-23 · Phase 2 kickoff (v1.5)
- First CI run `51394076361` (commit 64ec00c) passed: `check` 3m11s (lint, typecheck, vitest,
  build, Playwright) and `image` 7m43s (buildx amd64 + arm64). The Dockerfile needed no change.
  Only annotation: actions targeting Node 20. Fixed in `482c226` (checkout/setup-node/
  upload-artifact v7, setup-qemu/setup-buildx v4, build-push v7; all `runs.using: node24`,
  verified from each tag's action.yml).
- An untracked clone of this repo exists at `./LabPal/` (pristine, same commit). Left in place,
  listed in `.git/info/exclude` so it cannot be committed.
- Pre-audit findings from reading the code (fixed in task 32, tests first):
  - `resolveSafe`: a dangling symlink inside the root pointing outside passes the check
    (`realpath` fails, the walk falls back to the parent). The upload EXDEV `copyFile`
    fallback would write through it.
  - Login limiter keys on `x-forwarded-for`; Next fills it with `??=`, so a client can send
    its own value per request and never hit the limit. The map is also never pruned.
  - `/api/ingest` has no rate limit and no body size cap.
- Baseline `./check.sh` green before any Phase 2 change.

## 2026-12-23 · M5 Command palette (task 28)
- Added: `src/lib/palette.ts` (item model, ranker: exact > prefix > word start > substring >
  in-order letters; title full weight, keywords 0.7, sub text 0.5; groups capped at 6, the
  group holding the best hit first; `fileHref`, `stepIndex`, `isPaletteShortcut`),
  `GET /api/palette` (names, targets, status only: no heartbeats or metrics),
  `CommandPalette.tsx` (native modal dialog, combobox + listbox with groups,
  `aria-activedescendant`, arrows / Ctrl+Home / Ctrl+End / Enter / Esc, focus restore),
  `src/lib/container-status.ts` (moved out of DockerView so the shell does not bundle it).
- Triggers: Ctrl+K / Cmd+K (toggle), sidebar "Search" field with the platform's shortcut,
  44 px search button in the mobile top bar.
- Sources: static routes (with keywords: "telegram" → Alert channels, "outages" → Incident
  log), devices, monitors, containers (from `/api/docker`, loaded in parallel because the
  Docker list waits up to 3 s for stats), files (`/api/files/search`, 200 ms debounce, from
  2 characters).
- Deep links: `/?device=` (selects + opens drawer; closing clears the param so the same
  device can be picked again), `/docker?logs=`, `/files?path=&open=`, `/logs?tab=incidents`.
  Derived state during render, not effects; Docker and Logs pages wrapped in Suspense.
- Bug found by the full run (fixed in `fix: hydration-safe clock…`, test first): React #418
  on monitor detail. `useNow()` started from `Date.now()` on both sides of hydration, and SSR
  formatted timestamps in the server's zone; the Docker image runs in UTC, so every non-UTC
  browser would have hit it. The E2E servers now run in UTC with browsers in New York and
  Kolkata, which reproduced it; fixed with `useNow(interval, serverNow)`, `useHydrated`,
  `<LocalTime>` (labelled UTC until hydration). Status day bars are UTC days and were shifted
  a day west of UTC; now labelled "(UTC)".
- Verification: lint ok, typecheck ok, vitest 105/105, build ok, Playwright 80 passed /
  3 skipped (12 new palette tests: desktop keyboard, mobile tap, axe with the palette open,
  overflow); monitor-detail and dead-link tests 32/32 on `--repeat-each=8`.
  Screenshots checked: desktop dark and mobile light, matte, hairlines, status icon + text.

## 2026-12-23 · M6 Backup, import, export (task 29)
- Added `src/server/backup/`: `sqlite.ts` (online snapshot with the SQLite backup API;
  `validateBackup`: header, `quick_check`, LabPal tables, refuses newer schemas;
  `restoreInPlace`; size-capped `saveBody`; keeps the 3 newest pre-restore safety copies in
  `<DATA_DIR>/backups`), `config.ts` (config export/import, merge-only, dry run),
  `kuma.ts` (Uptime Kuma 1.x backup → config), `tabular.ts` (CSV/JSON exports).
- Routes: `GET/POST /api/backup/db`, `GET /api/backup/config`, `POST /api/backup/import`
  (`?dryRun=1`; detects Kuma vs LabPal by shape; 10 MiB cap), `GET /api/export/[kind]`
  (`monitors|incidents|events`, `?format=csv|json`). All behind the admin session; restore
  refused in demo mode. New `readTextCapped` / `bodyCapped` helpers in `src/server/api.ts`.
- Decisions:
  - Restore runs on the open connection (ATTACH the migrated upload, replace every table's rows
    in one transaction, `foreign_key_check` before commit). The scheduler, collectors and sweep
    hold the handle from startup; closing and reopening would have stranded them. An older
    snapshot is migrated first (on a temp copy); a newer one is refused.
  - Import never deletes. Monitors match on name + type, channels on name + type (reused for
    links), racks on id (updated). Host placement applies only to hosts that already exist.
    Docker-action permission is not imported (an imported file should not turn it on).
  - Kuma mapping: http/keyword → http, port → tcp, ping, dns (A/AAAA/CNAME/MX/TXT/NS), docker;
    notifications discord/slack/telegram/ntfy/webhook. Skipped with a reason: other types,
    groups, non-GET/HEAD HTTP, inverted keyword, other DNS record types, other providers.
    Interval/retries/timeout clamped to LabPal's limits; imported as non-public.
  - CSV: RFC 4180; text cells starting with = + - @ tab CR get a leading apostrophe; numbers are
    written as numbers, so negative values are not mangled.
  - Exports include alert credentials (config) or everything (snapshot); the UI says so.
- UI: Settings → "Backup and export": snapshot download/restore (confirm dialog names file and
  size), config export, import with a preview dialog (adds / updates / skipped with reasons),
  CSV/JSON per data set. Mobile: export buttons stay grouped (first screenshot split them).
- Verification: lint ok, typecheck ok, vitest 125/125 (20 new), build ok, Playwright 91 passed /
  3 skipped (5 new on demo × 2 viewports, restore flow on the password-protected instance,
  anonymous 401 on every new endpoint).

## 2026-12-23 · M7 Rack layout (task 30)
- Added `src/lib/rack-slots.ts` (pure: `placementError`, `nudge` that jumps over neighbours so
  "move up" reorders, `firstFree`, `slotRows`, `minRackUnits`) and
  `src/server/hosts/placement.ts` (`resolvePlacement`, `checkRackResize`) used by
  `PATCH /api/hosts/[id]` and `PATCH /api/racks/[id]`.
- Rules: a slot must fit the rack and not overlap a placed device (409 with the reason); a
  slot needs a rack (400); desk devices cannot be put in a rack; moving to another rack without a
  slot keeps it if it fits, else takes the lowest free one, else 409 "no free nU slot"; growing a
  device into a collision moves it to the lowest free slot; a rack cannot shrink below its top
  device. A device switched to a desk model keeps its stored slot, so switching back restores it
  (the existing settings E2E flips the first host to "tower" and back).
- Settings: each rack row has a 19″/10″ toggle and a "Slots" editor: slot map top-down, multi-U
  devices drawn with their height, move up / move down / take out per device, "Place a device"
  per empty range (lands on the range's bottom slot). The per-host Slot field now follows
  server-side moves (keyed remount) and is disabled until a rack is chosen.
  The frame toggle's label is "<rack> frame": "<rack> frame width" collided with the existing
  test's `getByLabel('Width')`, so the UI label changed, not the test.
- 3D: camera presets Front / Rear / Iso (`CAMERA_DIRS` in layout.ts); Fit view re-frames the
  active preset; `CameraRig` takes `{ preset, token }` instead of a bare fit token.
- Verification: lint ok, typecheck ok, vitest 142/142 (17 new), build ok, Playwright 95 passed /
  5 skipped (camera presets on both viewports with a front-vs-rear pixel difference; API refusals
  and the editor flow on desktop only, since they move shared demo devices and restore them).

## 2026-12-23 · M8 Hardware registry (task 35)
- `src/lib/hardware/registry.ts` (pure): `resolveProfile({ model, archetype })` → `{ profile, level }`
  with level exact → series → class. Exact: Raspberry Pi 5 / 4, PowerEdge R740(xd) / R640,
  UniFi USW-24-PoE, Synology DS923+, OptiPlex Micro. Series: Raspberry Pi, PowerEdge (any form
  factor), UniFi switch, Synology, business mini PC. Class: one per archetype, so every device
  is inspectable. Each profile lists parts (id, kind, label, published specs, count) and the
  procedural `assembly` that draws it.
- A match is only used when it agrees with the host's archetype: the user's 3D-model choice in
  Settings wins over the model string (a Pi set to "mini PC" gets the mini PC model; an R740 set
  to 1U gets the PowerEdge series in 1U form).
- Specs are model-level facts only; installed RAM, drives, load and temperatures come from
  telemetry (task 39).
- The tests found thin data: the switch series/class had only 2 parts and the Synology series had
  no CPU part. Fixed the data, not the tests.
- Test fix, logged here because it touches an existing test: `e2e/files.spec.ts` "missing folder"
  used a page-wide `getByRole('alert')`, which also matches Next's built-in route announcer
  (`#__next-route-announcer__`, role=alert, mounted in an effect after hydration). It failed 18/20
  on a build identical to task 30's (the registry is not imported yet), so this was a timing race
  in the test, not an app change. The locator now looks for the alert inside the "Folder contents"
  region: the same assertion, scoped to where the notice belongs. Then 20/20 on repeat-each=10.
- Verification: lint ok, typecheck ok, vitest 148/148 (6 new), build ok, Playwright 95 passed / 5 skipped.

## 2026-12-23 · M9 Inspector shell (task 36)
- Geometry as data (`src/lib/hardware/shapes.ts`): assemblies are boxes/cylinders in millimetres,
  each tagged with a part id (pickable) or null (structure) and a material key. `MAT_TOKENS` maps
  materials to new `--scene-hw-*` tokens (physical colours, same in both themes). `assemblies.ts`
  dispatches per profile; until tasks 37–38 every profile uses `genericAssembly` (a tray with
  one block per part).
- `src/components/inspector/Inspector.tsx`: own `frameloop="demand"` canvas. Shapes are instanced
  per part + material + primitive; picking on part meshes only (orbit drags ignored by
  pointer delta; a click on empty space clears the selection). Selection/hover is a matte
  hairline box around the part (`depthTest` off so it reads through covers), no glow. Camera
  eases in from 3.2× the fit distance (jumps with reduced motion); selecting a part zooms along
  the current view direction; orbit/pan/zoom are free; clip planes scale with the model size.
- `Parts.tsx`: parts drawer (profile name, how it matched, selected part specs, "All parts"
  list), and `PartsGrid` ("Part cards") as the 2D / no-WebGL equivalent.
- RackView: "Inspect" in the device drawer; Back to rack / Esc returns to the device drawer
  (Esc is skipped while a native dialog such as the palette is open; the listener uses
  `useEffectEvent`); Fit view; Parts list toggle (`aria-expanded`). Deep link
  `/?device=<id>&inspect=1`. While inspecting, the Devices panel steps aside and on desktop the
  canvas shrinks to the space beside the open parts drawer instead of sitting behind it.
- The parts drawer's open state is `boolean | null` (null = viewport default: open on desktop,
  closed on phones) resolved with a `useIsPhone` external store, so the deep link (which also
  runs during SSR) never reads `matchMedia` in render.
- React Compiler could not preserve three manual `useCallback`s whose deps were state setters;
  they are plain functions now (the compiler memoizes them), not lint exceptions.
- Unit tests: bounds maths, and for every profile "the assembly draws every part and only known
  parts", which tasks 37–38 must keep passing. Material tokens are checked against globals.css
  (a missing token would leave `readSceneColors` null and the 3D view waiting forever).
- Verification: lint ok, typecheck ok, vitest 172/172 (24 new), build ok, Playwright 100 passed /
  6 skipped; inspector spec 15/15 on repeat-each=3.

## 2026-12-23 · M10 Raspberry Pi 5 board (task 37)
- `src/lib/hardware/rpi5.ts`: the board from the published mechanical drawing (85 × 56 × 1.6 mm,
  M2.5 holes on 58 × 49 mm from (3.5, 3.5), header centred at x = 32.5 along the top edge).
  Parts: BCM2712 on its substrate with a nickel heatspreader, LPDDR4X, RP1, DA9091 PMIC with
  inductors, CYW43455 can, RJ45 with the BCM54213 PHY, USB 3.0 (blue inserts) and USB 2.0
  stacks, USB-C, 2× micro-HDMI, 2× MIPI FPC, PCIe FFC, 4-pin fan header, 40 gold pins at 2.54 mm,
  microSD under the board, plated holes on brass standoffs, power/activity and RJ45 LEDs.
  Structure: decoupling capacitors, UART JST, and canvas-drawn silkscreen ("Raspberry Pi 5",
  "© Raspberry Pi Ltd 2023", HDMI0/1, CAM/DISP 0/1, PCIe, FAN, UART, "RP1" on the chip).
- Profile gained the parts the request names that it lacked: USB-C input, wireless module,
  mounting holes (new `mechanical` kind).
- New shape `text`: a plane with a `CanvasTexture`, coloured from `--scene-hw-silk`. Font
  readiness is an external store (`document.fonts` `loadingdone`), so the texture is recreated
  with IBM Plex once loaded instead of being mutated (the immutability lint rule).
- Picking E2E: the pointer sweeps (hover never moves the camera) until the caption names
  "BCM2712 SoC", then clicks; a click on empty space clears the selection.
- Verification: lint ok, typecheck ok, vitest 172/172, build ok, Playwright 101 passed / 7 skipped.

## 2026-12-23 · M11 Procedural assemblies for every class (task 38)
- `kit.ts`: shared geometry (axial fan, finned heatsink, DIMM, SO-DIMM, M.2 2280, 3.5″ / 2.5″
  drive in a carrier, RJ45, SFP cage).
- `server.ts` (1U/2U/4U by archetype, lid off): front drive cage + backplane (1U: 2 × 5 flat
  2.5″; 2U: 2 × 4 flat 3.5″; 4U: 3 × 4; the bay openings were checked against the chassis
  heights), fan wall, two CPUs with heatsinks between DIMM banks (count from the profile), PSUs
  (side by side in 1U, stacked when there is room), PCIe risers, 4-port NIC, iDRAC chip + port.
- `devices.ts`: switch (24 RJ45 in 2 rows of 6-column groups, SFP, ASIC heatsink, PoE PSU,
  management display, port LEDs); mini PC (cold plate, L-shaped heat pipe to a rear fin stack,
  blower, SO-DIMMs, M.2, RJ45, barrel jack); NAS (vertical 3.5″ trays, backplane, board with
  CPU/RAM/PCIe behind it, 2 × 92 mm fans); ATX tower (board on the left wall, tower cooler,
  DIMMs, GPU, PSU under a shroud, front drive bays, fans); generic SBC on the Pi 4 layout (also
  serves the Pi 4 and the Raspberry Pi series profiles).
- Parts are drawn only when the profile lists them, so exact, series and class profiles of the
  same assembly all pass "draws every part and only known parts".
- New layout test: shapes of different parts must not interpenetrate. It found two collisions
  that looked fine at a glance (server NIC card into the iDRAC port, NAS CPU heatsink into the
  rear RJ45 jacks); both fixed in the geometry.
- Mainboards use a new dark `board` material so green modules (DIMMs, M.2) stand out; SBCs keep
  the green PCB. Assemblies may declare a default view direction: the tower and NAS look in
  through their open side instead of at a solid front panel.
- Verification: lint ok, typecheck ok, vitest 187/187 (15 new), build ok, Playwright 101 passed /
  7 skipped. Screens checked for every class (desktop dark, mobile light).

## 2026-12-23 · M12 Live telemetry per part (task 39)
- Telemetry gained an optional `hw` block (`HardwareTelemetry`): cpu (model, cores, threads,
  sockets, current / max GHz), mem (type, MT/s, modules), nic (interface, link Mbit/s), fans
  (label, rpm), watts, volts. Compatible both ways: older agents omit it; zod strips unknown
  keys, so a newer agent's extra fields never break an older server. Bounded like the rest of
  the schema (≤ 16 fans, string caps). Tests cover both directions.
- Collector: static facts once (`si.cpu`, `si.memLayout`, default interface speed), per push
  `si.cpuCurrentSpeed` and `readHwmon()` (`src/server/hosts/hwmon.ts`): fans, power and a
  labelled supply voltage from `/sys/class/hwmon`, read-only, bounded, missing files skipped (the
  Pi 5 fan shows up there). Tested against a fake sysfs tree.
- Demo hosts carry realistic hardware; clock, fan rpm and power follow load and temperature.
  The demo load average was rounded to whole numbers ("0.00"); now two decimals.
- `src/lib/hardware/live.ts` (pure): `liveRows` per part kind (CPU model/cores/clock/load/
  temperature, RAM installed/used/free/speed, NIC link/interface/address/rates, power draw and
  voltage, fan rpm, storage usage); key readings that were not reported say "Not reported".
  `partTints` tints CPU parts by host heat. `ledStates` drives every LED from status, link and
  traffic; switch port LEDs light for as many ports as there are linked hosts.
- Drawer: "Now" (tabular figures) above "Specifications"; Raspberry Pi GPIO parts show the
  40-pin pinout as a table (caption, column headers).
- `buildAssembly` caches per profile id; the React Compiler would not keep `useMemo` values
  that are later passed to plain functions, and a deterministic module cache needs no memo.
- Bug found by the new E2E on mobile: with the parts sheet open, picking a part card scrolled the
  page and the sheet covered "Back to rack". The sheet now carries its own Back to rack on phones,
  and CSS shows exactly one of the two (the hidden one is `display: none`, out of the a11y tree).
- Verification: lint ok, typecheck ok, vitest 200/200 (13 new), build ok, Playwright 101 passed /
  7 skipped; inspector spec 18/18 on repeat-each=3.

## 2026-12-23 · M13 glTF asset search (task 40)
- Searched for openly licensed models of the profiled hardware and checked each candidate's page.
  None qualified: the one CC BY "Raspberry Pi" on Sketchfab does not say which board it is
  (published before the Pi 5) and Sketchfab downloads need an account; the Sketchfab "Raspberry
  Pi 5" states no licence (NoAI notice only); the Printables Pi 5 reference model could not be
  read (HTTP 403); store listings are paid / royalty-free; Meshy's CC0 models are AI-generated
  and not depictions of a specific device.
- Recorded in `public/models/LICENSES.md` with the qualification rules and what to record when
  an asset is added. No loader was added: with no asset it would be untested dead code. All
  Inspector models stay procedural (MIT, this repo).

## 2026-12-23 · M14 Inspector verification (task 41)
- Idle check (E2E): frames are counted through `clear()` (three.js clears once per render).
  After the camera settles the Inspector draws 0 frames in a 400 ms window and at most 4 in 3 s
  (a telemetry poll may redraw); selecting a part renders again. A continuous loop would never
  reach the zero window, so the test fails on a regression.
- Review screenshots in `/tmp/labpal-review/` (new `pi5-*` files; the older v1.0 shots there were
  left as they were): `pi5-inspector-{desktop,mobile}.png` (Pi 5 zoomed in),
  `pi5-cpu-selected-{desktop,mobile}.png` (SoC clicked / tapped in the 3D view: camera zoom +
  matte outline, live CPU rows on desktop), `pi5-cpu-details-mobile.png` (the phone parts sheet
  with the SoC's live readings and specs). Captured against a fresh demo with no console errors
  or warnings; the SoC was found by its hover caption and then clicked, as in the E2E.
- Verification: lint ok, typecheck ok, vitest 200/200, build ok, Playwright 102 passed / 8 skipped.

## 2026-12-23 · M15 Drive discovery (task 42)
- `src/lib/hardware/storage.ts` (pure): `joinStorage` joins `diskLayout()` + `blockDevices()` +
  `fsSize()` + `/proc/mdstat` into drives → partitions (label, fs, mount, used/free, RAID
  member) and arrays (level, members, mount, usage, degraded). Loop/zram/dm/md devices are not
  drives, swap is not a mount, eMMC is told from SD by its boot partitions, brands come from the
  vendor or the model prefix. `partOf` maps partitions to disks without prefix accidents
  (`nvme0n10p1` is not on `nvme0n1`).
- `src/server/hosts/storage.ts`: cached five minutes, since `diskLayout()` may run smartctl per
  drive; a stale report is served while one refresh runs. Clipped to the ingest bounds. The
  collector adds `telemetry.storage`, so agents push it too; the ingest schema validates it
  (device names restricted to `[A-Za-z0-9._:-]`).
- Demo drives (`src/server/demo/storage.ts`): pi-witness microSD (boot + root) + NVMe HAT at
  `/srv/data` (added to its disks); tiny-01 one NVMe; vault 4× 12 TB WD Red Plus in RAID 1
  (system) + RAID 5 (`/volume1`); atlas 2× NVMe RAID 1 boot + 4× 4 TB Exos RAID 10 `/srv/vm`;
  edge-01 2× NVMe RAID 1. Usage comes from each host's `disks` so the two views agree.
- Tests: `tests/storage.test.ts` (10): this laptop's real shape, Pi SD + NVMe, eMMC, NAS RAID,
  USB / SATA / swap, mdstat parsing incl. degraded, schema bounds, demo consistency.
- Note for the security pass: the storage report raises the ingest payload size; the body cap
  must allow it (a 64-drive report is ~60 KB).
- Verification: lint ok, typecheck ok, vitest 210/210, build ok, Playwright 102 passed / 8 skipped.

## 2026-12-23 · M16 Folder scan (task 43)
- `src/lib/hardware/scan.ts` (pure, injected fs): largest top-level folders of a mount with sizes.
  Only `lstat` / `readdir`; symlinks never followed; one filesystem (a nested mount is not
  entered); /proc, /sys, /dev, /run never touched, not even `lstat`; pseudo filesystems (proc,
  sysfs, tmpfs, overlay, squashfs, …) and network shares (nfs, cifs, sshfs, …) are listed but
  not walked. Bounded by depth (8), entries (200k) and time (8 s); every fs call races the
  deadline, so a hung share cannot stall the server. Totals that hit a bound are `partial` and
  shown as "at least".
- First real run on `/` here showed `/home` (alphabetically first) eating the whole budget, so the
  rest got nothing. Each top-level folder now gets a fair share of the remaining time and
  entries, and lstat runs in batches of 64. Regression test: "a huge first folder does not
  starve the others".
- Categories: Docker, media, backups, OS, home, File hub (paths under / containing
  STORAGE_ROOT), other.
- `src/server/hosts/scan.ts`: background, one mount at a time, at most 8 mounts, cached 30 min;
  telemetry never waits for it. The report carries `scans` and `filesRoot` (null on agents: the
  File hub is on the server). This is metadata only and outside the File hub, so it does not go
  through `jail.ts`; it never opens a file.
- Demo: breakdowns per mount; the demo File hub is on vault (`/volume1/files`).
- Tests: `tests/scan.test.ts` (11) with an in-memory fs that records calls.
- Verification (run together with M17; an earlier run failed the build because I edited
  `smart.ts` during it): lint ok, typecheck ok, vitest ok, build ok, Playwright 102 / 8 skipped.

## 2026-12-23 · M17 S.M.A.R.T. (task 44) + scan wiring
- `src/lib/hardware/smart.ts` (pure): `parseSmartctl(json, exitCode)` → health verdict, temp,
  power-on hours, cycles, NVMe wear / spare / media errors, ATA reallocated / pending /
  uncorrectable; or `{available: false, reason}` with reason missing / permission /
  unsupported / error. Exit bit 3 (disk failing) overrides the verdict.
- `src/server/hosts/smart.ts`: `execFile('smartctl', fixed args…, device)`, no shell, 8 s timeout,
  1 MB output cap, fixed PATH; device must match `/dev/<name>` or the runner is not called.
  Never throws. `--nocheck=standby` so sleeping disks are not spun up. Drives read one at a
  time, inside the five-minute layout cache.
- The permission fixture is the real output of smartctl 7.5 here as an unprivileged user
  (exit 2, "Permission denied"), so that path is tested against reality.
- `withHealth` folds the reading into the drive (state + missing temp). Schema: discriminated
  union on `available`. The scans / `filesRoot` from M16 are wired into the report and schema
  in this commit (same files).
- Demo: health for every drive; the Pi's microSD shows "unsupported" (SD cards have no
  S.M.A.R.T.), so the unavailable state is visible in the demo.
- Tests: `tests/smart.test.ts` (13) with a mocked runner: argument vector, rejected device
  paths (traversal, options, shell metacharacters, NUL), missing tool, permission, non-JSON,
  real runner with a missing binary.
- Verification: lint ok, typecheck ok, vitest ok, build ok, Playwright 102 passed / 8 skipped.

## 2026-12-23 · M18 Drives in the Inspector + Storage panel (task 45)
- Assemblies declare drive slots (`Builder.slot`): every server / NAS / tower bay, the mini PC's
  M.2 socket, both Pis' microSD slot. Optional slots exist only when used: a Pimoroni-style
  NVMe base under the Pi 5 (the board then sits 12 mm higher on spacers, with the flat cable
  round the left edge) and a BOSS-style two-M.2 boot card in rack servers.
- `src/lib/hardware/drives.ts` (pure): `fitDrives` puts reported drives into slots by form
  factor (NVMe → M.2, then U.2 2.5″; SSD → 2.5″, then 3.5″; HDD → 3.5″, then 2.5″; SD → card
  slot; USB / eMMC / overflow → listed only). Filled slots become `drive:<name>` parts with their
  own LED; empty bays draw a blank caddy with no LED. Cached per drive set so polls keep the
  scene's identity (no instanced-mesh rebuild every 5 s).
- Storage panel (`DrivePanel`): model, kind, device, brand, interface, decimal capacity; serial
  masked to the last four (length hidden) with a Show / Hide toggle (`aria-pressed`); health
  (S.M.A.R.T. passed / failing / unavailable + reason, temperature, power-on time, cycles, NVMe
  wear / spare, ATA sector counters); space per mount (own partitions and RAID arrays, meter);
  partitions table; "What fills <mount>" with "at least" on partial totals and the skip
  reason for pseudo / network mounts; "Open in Files" when the File hub's root is on one of the
  drive's mounts (longest mount wins, `/volume10` is not under `/volume1`).
- Drive LEDs: activity like bays; a drive whose S.M.A.R.T. says failing shows the warn state.
- Parts list: profile parts first (a full bay row keeps "Drive bays" and its specs), then one
  entry per drive with its device name as a subtitle (`PartDef.sub`) so identical drives can
  be told apart; the 2D card grid shows them too.
- Bugs found on the way, each with a test first:
  - Phones, deep link `/?device=x&inspect=1`: the parts sheet was visible for 120–420 ms, then slid
    away. On the first render the phone check still reports "not a phone" (`useIsPhone`
    server snapshot). The default is now `data-open="auto"`, resolved by CSS media queries, so the
    first paint is right on both. Test: frame-by-frame visibility trace, never `visible`.
  - Phones: content behind the open parts sheet (70dvh) could not be scrolled above it; the
    stage now has that much room below while the sheet is open. Surfaced when the extra drive
    cards made the existing 2D test click a card under the sheet.
  - An earlier draft removed "Drive bays" from the list when all bays were full, losing its
    specs; the existing deep-link test caught it. Restored, and the code was fixed, not the test.
- Tests: `tests/drives.test.ts` (11): NAS / Pi / server fitting, blanks, overflow, cache identity,
  a shape-level collision check for every demo host's fitted drives, panel helpers.
  `e2e/storage.spec.ts` (4 × 2 viewports, axe + overflow): NAS drive panel end to end incl.
  serial reveal and the Files link, Pi microSD "S.M.A.R.T. unavailable" + NVMe, 2D cards,
  clicking a bay in 3D. Repeat-each 3 (6 for the hover test): green.
- Verification: lint ok, typecheck ok, vitest 252/252, build ok, Playwright 110 passed / 10
  skipped. (One earlier "failure" of the deep-link test was a stale e2e log: `check.sh` stops at
  the first failing step, and that run had stopped at vitest.)

## M19 — Task 31: public /status title, description, RSS, badges, incident notes

- `/status` shows an optional description (Settings, ≤ 280 chars, own form so the existing
  "Save title" flow is unchanged), each public incident's admin-written note, an RSS
  `<link rel="alternate">` and a footer link to `/status/rss.xml`.
- `/status/rss.xml`: RSS 2.0 of public incidents (title, start/resolve, duration, note), built
  by the pure `src/lib/rss.ts` (escaping tested). Private monitors never appear.
- `/api/badge/[monitorId]`: public SVG badge, `?style=status` or 30-day uptime (default).
  Public + enabled monitors only; private, unknown and malformed ids all get the same 404
  badge, so it is no oracle for private monitor ids. Headers: `image/svg+xml`, `nosniff`,
  `default-src 'none'` CSP, 60 s cache. Colours mirror the light-theme tokens through
  `BADGE_COLORS` in `theme-meta.ts`, with a tokens test that keeps them in step.
- Incident notes: `incidents.note` column (migration `0001_complex_turbo.sql`, default ''),
  `PATCH /api/incidents/[id]` (admin, same-origin, ≤ 1000 chars, logged); Logs → Incidents has
  a "Public note" column with in-place edit; included in the CSV/JSON incident export. The
  demo seeds one note on the latest resolved public incident.
- Monitor detail shows a "Badges" panel for public monitors with copyable Markdown.
- Tests: `tests/badge.test.ts` (4), `tests/rss.test.ts` (2), tokens badge test;
  `e2e/status.spec.ts` (6 × 2 viewports; mutating ones desktop only): page + axe + overflow,
  feed contents and privacy, badge headers and the uniform 404, note round trip from Logs to
  /status, description round trip, monitor badges panel.
- Test updates caused by the schema change, not loosened: the backup test now expects the number
  of migrations in `drizzle/meta/_journal.json` instead of a hard-coded 1; the export E2E
  expects the new `note` column in the incident CSV header.
- Found on the way: an axe `label-content-name-mismatch` on the note buttons (visible "Add note",
  name "Add public note: …"); the accessible name now starts with the visible text.

## M20 — Task 32: security audit

Findings (each reproduced by a failing test first, then fixed; details in SECURITY.md "Audit log"):
- **Jail: dangling symlink escape.** `root/dangle -> /outside/not-yet` passed `resolveSafe`
  (realpath failed, so the walk-up checked the link's parent). An upload completing by copy
  (temp dir on another filesystem) would write through it. Dangling and looping links anywhere
  in a path are now refused (`lstat` sees an entry `realpath` cannot resolve, or ELOOP).
  Names are limited to 255 bytes and paths to 4096 bytes (previously 255 UTF-16 units, so a
  128 × "é" name passed and failed later with ENAMETOOLONG).
- **Sign-in limiter was spoofable**: keyed on client-sent `X-Forwarded-For`, counted successes,
  never pruned. New `src/server/auth/limit.ts`: `Limiter` (window + doubling lockouts up to a
  cap, idle pruning, `maxKeys` bound) and `clientKey` (pinned TCP peer; with `TRUST_PROXY=N`,
  the XFF entry the outermost trusted proxy appended; IPv6 grouped by /64; junk ignored).
  Next.js only fills XFF from the socket when the client sent none, so the peer address is
  pinned by a 10-line preload, `scripts/peer.mjs` (`node --import ./peer.mjs server.js` in the
  Dockerfile, start script and Playwright servers), which overwrites `x-labpal-peer` on every
  request and sets `LABPAL_PEER_HEADER=1`; without it (`next dev`) all clients share one bucket.
- **`/api/ingest`**: no rate limit, no body cap. Now wrong tokens 10 / 5 min, pushes 240 / min,
  1 MiB cap checked while streaming (`bodyCapped`), token compared as SHA-256 digests so the
  timing does not depend on its length.
- **Password change**: unbounded current password (scrypt input) and unlimited guesses with a
  session. Now capped at 200 chars and counted as failed sign-ins.
- **CSRF**: writes with no `Origin` were accepted. `sameOrigin` (now pure, `auth/origin.ts`)
  refuses `Sec-Fetch-Site: cross-site | same-site` first; GET/HEAD stay open so the badge and
  feed embed anywhere.
- Setup (discovery + scrypt) is rate-limited too: 20 calls / 5 min.
- 429 responses carry `Retry-After` and say how long to wait.

Checked and fine: percent-encoded and double-encoded `../` are literal names after the router's
single decode; NUL bytes; backslashes; every handler guarded.

Tests: `tests/jail.test.ts` (+7, incl. a 3000-case seeded fuzz with escape and real-path
assertions, and an Uploads test against dangling links), `tests/origin.test.ts` (5),
`tests/limit.test.ts` (10), `tests/peer.test.ts` (preload in a child process: spoofed header
overwritten), `tests/routes.test.ts` (route table with an explicit public allowlist; fails on any
new public or unwrapped handler). E2E (fresh install): anonymous sweep of every guarded route
and method → 401, cross-site/same-site/foreign/`null` origin writes → 403 even on public
routes, ingest 413 over 1 MiB, sign-in lockout survives rotating XFF / X-Real-IP / a spoofed peer
header and sends Retry-After.

Not done here (needs a new dependency, so it waits for approval in Phase 3): `import
'server-only'` guards.
- Found by the full run (intermittent axe `document-title` on /login after sign-out): signing
  out did `router.replace('/login')` + `router.refresh()`, and a frame trace showed the document
  with no `<title>` for 1–3 frames in 5 of 8 sign-outs (ordinary navigation: 0 of 16). Both
  sign-out buttons now share `signOut()` in `components/client.ts`, which loads /login as a new
  document: complete on arrival, and the client router cache of signed-in pages goes with the old
  document. Test (failed before): frame-by-frame title trace across both sign-out buttons, and
  Back shows no signed-in page.

## M21 — Task 33: stress, pagination and query budgets

- **Query budget (test first).** At 60 monitors × 30 days of 60 s checks (2.6M heartbeats) the
  monitor list took 1,281 ms and the public status page 966 ms. better-sqlite3 is synchronous,
  so each such request froze the server and the scheduler, and `/status` is public. New
  `heartbeat_hours` rollup (monitor, UTC hour, status, n), kept exact by SQLite triggers on
  insert / delete / update of `heartbeats`, so the runner, the 31-day prune, monitor-delete
  cascades and imports need no changes; migration `0002` backfills existing installs.
  `countsSince` sums whole hours from the rollup and reads raw rows only for the partial first
  hour; the status page's daily bars come from the rollup (and a per-day map instead of a
  scan per monitor and day). Now 57 ms and 78 ms; budget 250 ms in `tests/heartbeats.test.ts`,
  plus an exactness test against brute-force counts through inserts, deletes, updates, the
  prune and a cascade, for unaligned windows.
- Snapshot restore copies tables one by one; copying the rollup collided with the rows its
  triggers had just built. Derived tables are now skipped and rebuilt from the restored rows
  (`DERIVED` in `backup/sqlite.ts`); the restore test checks the rollup matches the heartbeats.
- **Cursor pagination.** `src/lib/cursor.ts` (keyset on `(ts desc, id desc)`, cursor `ts.id`,
  strict parser). `/api/events` and `/api/incidents` take `limit` (1–500, default 100) and
  `before`, return `next` (null at the end); a bad cursor is a 400. New index
  `incidents_started`. Logs: `usePaged` polls the first page and loads older pages on demand
  ("Show older events/incidents"), merging by id so rows never go missing when new ones arrive
  while older pages are open; the footer counts what is shown and says when nothing older is
  left; filters start over.
- **Scale instance.** `DEMO_STRESS=true` (demo only, tests only) tops the demo up to 60
  monitors (30 days of 5-minute heartbeats), 1,200 incidents and 5,000 events. Playwright
  runs it as a third server on :3303 with `stress-desktop` / `stress-mobile` projects.
- Tests: `tests/cursor.test.ts` (3), `tests/pagination.test.ts` (3: incidents walk with ties
  and a row arriving mid-walk, events with filters, the stress seed's targets),
  `tests/heartbeats.test.ts` (2). `e2e/stress.spec.ts` (5 × 2 viewports): 60-monitor list,
  status page with 32 public monitors, API walk of every page (each row once, strictly
  ordered), the UI walking all incident pages to "no older incidents", filtered events
  paging; zero overflow and zero axe violations throughout.

## M22 — Task 34: v1.5.0 and Phase 2 summary

- `package.json` version 1.5.0. README: inspector, drives, rack editor, palette, backups,
  status extras; `TRUST_PROXY` in the configuration table. CONTRIBUTING: the three Playwright
  servers, `--prepare`, derived tables, the route allowlist. SECURITY.md updated in task 32.

## Phase 2 Summary (v1.0 → v1.5)

| Task | What | Commit |
| --- | --- | --- |
| CI | Actions on node24 majors | 482c226 |
| 28 | Command palette (Ctrl/Cmd+K, visible triggers) | 27b2e38 |
| 29 | DB snapshot + validated restore, config JSON, Uptime Kuma import, CSV/JSON exports | 2b8b69e |
| 30 | Rack slot editor with server-side fit/overlap checks, 10/19″, camera presets | 08b7d95 |
| 31 | /status description, incident notes, RSS, SVG badges | 0894097 |
| 32 | Security audit (see SECURITY.md "Audit log") | b7f0de4 |
| 33 | Heartbeat rollup, cursor pagination, scale instance | bc51dfc |
| 35–41 | Hardware Inspector: registry, shell, Pi 5 board, assemblies, live parts, asset search, review | b14246c, fd113c7, 1b54658, eb4855c, 70f9bd4, 887ad95, dbeba6e |
| 42–45 | Storage Inspector: drives, folder scan, S.M.A.R.T., drive models + Storage panel | 945912a, 1da143d, 0e7ac53, c1e6c1f |
| 34 | v1.5.0, docs | this commit |

Bugs found and fixed along the way, each with a test written first (details in M-entries):
the hydration clock (9ea0977); a phone deep link flashing the parts sheet open; content hidden
behind the phone parts sheet; the dangling-symlink jail escape; the spoofable sign-in limiter;
the unbounded ingest body and password-change input; Origin-less cross-site writes; the missing
`<title>` after sign-out; status/monitor queries at 1.3 s on 30 days of data; the restore
collision with derived tables.

Numbers at v1.5: vitest 286 tests, Playwright 135 passed / 12 skipped (skips are
viewport-specific tests: desktop-only hover, mutating tests run once) across 5 projects (demo
desktop/mobile, fresh install, scale desktop/mobile). Known issues: none.

Next: Phase 3, Security Hardening, Refactor & Edge-Case Audit (TASKS.md).

## M23 — Task 46: dependencies, pins, server-only boundary

- `corepack pnpm audit --prod`: no known vulnerabilities (2026-12-23). `next` 16.5.3 = latest
  stable (`pnpm view next dist-tags`). No dependency changes.
- Docker base was the floating `node:22-bookworm-slim`. Now `ARG NODE_IMAGE=node:22.24.0-
  bookworm-slim@sha256:c887…b31e` (digest from Docker Hub; 22.24.0 is the 2026-12-07 security
  release of the Node 22 LTS line) for every stage. `.nvmrc` = 22.24.0 and CI uses
  `node-version-file: .nvmrc`, so CI tests what ships. Node 22 is supported until 2027-04; a
  move to Node 24 LTS is a follow-up that needs its own full run.
- The dev box runs Node 22.22.1 (2026-03), seven security releases behind; not changed here
  (system install). Noted for the user.
- `import 'server-only'` first in all 58 modules under `src/server` (`db/schema.ts` exempt:
  drizzle-kit loads it). No new dependency: Next aliases the module itself; a type declaration
  (`src/types/server-only.d.ts`) and a Vitest alias to Next's empty stub cover tsc and tests.
  Verified the guard fires: a probe import of `@/server/env` from a client hook failed the build
  with Next's server-only error (reverted). `drizzle-kit generate` still works.
- No `NEXT_PUBLIC_` anywhere.
- Tests: `tests/boundaries.test.ts` (server-only first line in every server module, with an
  explicit exemption list; no `NEXT_PUBLIC_`; Dockerfile pinned by version + digest, equal to
  `.nvmrc`, CI reads `.nvmrc`).

## M24 — Task 47: sessions

- Token now `<exp>.<signedInAt>.<nonce>.<hmac>`. Sliding renewal: any authed API call on a token
  over a day old gets a fresh one (new nonce, same sign-in time) through `renewSession` in the
  API guard; the UI polls, so active sessions renew themselves. Absolute cap: 90 days after
  signing in, however active (expiry is clamped to it, and `readSessionToken` rejects older
  sign-ins). At the cap no new cookie is issued on every request. Old 3-part tokens stay valid
  until they expire (sign-in time taken as exp − 30 d), so the upgrade signs nobody out.
- MAC comparison now on fixed-length digests (no length short-circuit); tokens over 512
  characters rejected before any work.
- Cookie options in one pure function, `sessionCookieOptions` (HttpOnly, SameSite=Lax, Secure
  on HTTPS or `X-Forwarded-Proto: https`, Path=/, Max-Age 30 d). SameSite stays Lax, not Strict:
  Strict would show the login page whenever LabPal is opened from a link (chat, bookmarks
  manager); every write is also same-origin checked.
- Rate limiting and backoff on sign-in, setup and ingest: done in task 32.
- Tests: `tests/session.test.ts` (12: cookie flags, tampering with each part, garbage of any
  length never throws, legacy tokens, renewal timing, cap, no churn at the cap, invalid tokens
  never renewed); `tests/boundaries.test.ts` gains a scan for `==`/`!=` on anything named
  token / secret / hash / mac / password / signature in server code and API routes (none); E2E
  checks the real Set-Cookie attributes.

## M25 — Task 48: file hub at the route level

- `tests/files-routes.test.ts` calls every files handler (raw, list, search, op, upload
  init / chunk / complete) as Next does, in demo mode against a temp root, with 29 hostile paths
  (plain, backslash, single and double percent-encoded `../`, NUL, escaping / dangling / looping
  symlinks, absolute paths, unicode, over-long names and paths) in every position (path, name,
  dest, upload dir and name). Everything outside the root is hashed before and after: unchanged,
  and nothing created where the dangling links point. Reads never return the outside secret.
  The task 32 jail held everywhere: no new escape.
- **Bug: an upload completing across filesystems wrote through a symlink.** With the temp dir
  on another filesystem (EXDEV), `copyFile` onto an existing in-root symlink overwrote the file
  the link pointed to (test first: `original.txt` changed). **Also:** completion checked for
  the name, then renamed: a file appearing in between was clobbered. Now: no-clobber completion
  is `link()` (atomic, EEXIST → 409), overwrite is `rename()` (replaces the entry itself), and
  the EXDEV fallback removes the entry and copies with `COPYFILE_EXCL`. A folder at the name is a
  409. Tests: EXDEV through a link, a name appearing after init on both paths, racing uploads.
- **Serving policy** (`servePolicy` / `isScriptCapable` in `lib/filekind.ts`): HTML, SVG, JS, XML,
  XSL, MHTML, WASM and similar always go out as `attachment`, even for previews, with
  `sandbox; default-src 'none'`; unknown types too. Inline stays for images, media, PDF and
  plain text (text sandboxed). SVG keeps `image/svg+xml` so `<img>` previews work (no script runs
  in an image); opened directly it downloads.
- **Reads open the real file with `O_NOFOLLOW`** (`openInside` in the jail) and check the opened
  file is still what the real path names (device + inode); the route streams from that handle.
  A symlink swapped in after the check fails instead of being followed. Swapping a parent
  folder between check and open stays possible for someone with shell access to the storage
  folder (Node has no `openat2`/`RESOLVE_BENEATH`); noted in SECURITY.md.

## M26 — Task 49: SSRF guardrails, headers and CSP, container hardening

- **SSRF.** HTTP and TCP checks and every alert channel could reach link-local addresses,
  including the cloud metadata service (tests first: a webhook at 169.254.169.254 was fetched,
  an HTTP check followed a redirect there). New `src/server/net/egress.ts`: `blockedReason`
  (169.254/16, fe80::/10, fd00:ec2::254, v4-mapped forms, brackets, zone ids), a `guardedLookup`
  passed to `node:http(s)` and `node:net` so every resolved address is checked at connect time
  (DNS rebinding after save does not help), the literal-IP check on every redirect hop, and
  `assertAllowedHost` before `fetch` for alerts, which also stop following redirects. LAN,
  loopback, CGNAT/Tailscale and internet targets stay allowed; that is the product. Opt-in:
  Settings, General, "Allow checks and alerts to reach link-local addresses" (default off,
  logged as a system event). 28 unit tests plus an E2E.
- **Headers.** `src/proxy.ts` (Next 16's renamed middleware, read from the bundled docs) sets a
  per-request nonce CSP with `'strict-dynamic'`; the root layout reads the nonce for the
  theme script, which also makes `/_not-found` dynamic so it gets one too. Policies live in
  `src/lib/csp.ts`. APIs: `default-src 'none'; frame-ancestors 'none'`. `X-Frame-Options` is
  `DENY` everywhere except the file route (SAMEORIGIN: the PDF preview frames it), plus COOP and a
  wider Permissions-Policy. Chromium warns on unknown Permissions-Policy features, which the
  console fixture caught (`bluetooth`, `interest-cohort` removed). No HSTS or
  `upgrade-insecure-requests`: LAN installs use plain http. `e2e/headers.spec.ts` checks every
  served `<script>` carries the response nonce, the nonce changes per request, and walks the app
  with a `securitypolicyviolation` listener; the whole suite also fails on any CSP console error.
- **Compose.** LabPal: `cap_drop: [ALL]`, `no-new-privileges`, `read_only` with tmpfs `/tmp` and
  `.next/cache`, `pids_limit`, and `net.ipv4.ping_group_range` so ping works without NET_RAW
  (checked on this box: `setpriv --no-new-privs ping` succeeds through an ICMP datagram socket).
  Tailscale pinned to `v1.106.6@sha256:…`; it keeps its default capabilities plus `NET_ADMIN`,
  with `no-new-privileges` added, because dropping more could not be tested here.
  `deploy/socket-proxy.yml` (an override file rather than a profile: a profile cannot remove
  the base service's socket mount; `!reset` needs Compose 2.24+) adds a digest-pinned, read-only,
  unpublished `linuxserver/socket-proxy` and points LabPal at it. docker-modem only honours
  `DOCKER_HOST` when no options are passed, so `dockerTarget()` resolves it (tcp/unix, tested).
  Static tests in `tests/boundaries.test.ts`. **Not run:** Docker is not installed on the dev box,
  so the compose files were not started; worth a `docker compose up` on a real host.

## M27 — Task 50: storage hardening

- **Bug: one hung source stalled all telemetry.** Every `systeminformation` call (`fsSize` runs
  `df`, `blockDevices` runs `lsblk`, `diskLayout` may run smartctl), the hwmon read and the
  storage report were awaited with no limit; a dead NFS/SMB mount or a sensor in a bad state
  would hold the collector forever (test first, `tests/telemetry-timeouts.test.ts`: every
  source mocked to never resolve, telemetry never arrived). New `bounded(p, ms, fallback)` in
  `src/lib/timeout.ts` (never rejects, clears its timer) around each call: 5 s per telemetry
  source, 10 s for the storage report inside telemetry, 20 s for `diskLayout`, 10 s per smartctl
  run (it has its own 8 s kill, which a process stuck in the kernel can ignore). Static host
  facts that timed out are no longer cached, so a slow first read does not leave the host
  named "localhost" until restart. The Docker client's private `withTimeout` now uses the same
  helper. Limit: the hung child process itself is not killed by the timeout; systeminformation
  gives no handle to it.
- **Serials:** already masked in the drive panel with a Show serial toggle (task 45) and absent
  from public routes; now proved by `e2e/storage.spec.ts`, which collects every serial from the
  admin API and checks `/status`, the RSS feed, health and each public badge without cookies.
  (Login and setup were in the first draft; in demo mode they redirect into the signed-in app,
  which the test caught as a "leak", so they are out of the demo sweep.)
- **Scans** never entering /proc, /sys, /dev and /run were already covered by `tests/scan.test.ts`
  (task 45); nothing to change.

## M28 — Task 51: refactor

No feature, route or schema change; behaviour is covered by the existing suites.
- **Global singletons:** twelve `globalThis as unknown as {…}` casts became one typed
  `shared(key, init)` in `src/server/global.ts` (runtime, DB, Docker, demo Docker, agent,
  limiters, scans, storage, host facts, demo walk). The agent's `g.__labpalAgent!` assertion
  went with it.
- **Duplication:** the copy-to-clipboard handler (Settings agents, monitor badges) is now
  `useCopy()` in `components/client.ts`; the keyset "older than (ts, id)" condition in the events
  and incidents queries is one `olderThan()` that returns a definite `SQL` (the events copy needed
  a `!`); the Docker client's private timeout helper uses `bounded` (task 50).
- **Weak types:** channel specs in the alerts tab are a `Record<ChannelType, …>`, so the form's
  `TYPES.find(…)!` is a plain lookup and a new channel type must be added there. Two casts
  remain, each commented: Drizzle's transaction type (lacks `$client`) and Node's overloaded
  `dns.lookup` type.
- **Dead code:** `recentEvents`, `meterLevel`, `ChannelInput`, `COMPONENTS` and `memParts` had no
  callers (scripted search over src, tests, e2e); removed.
- **Long components:** `SettingsView` (429 lines) is now a 37-line page plus `HostsSection`,
  `GeneralSection`, `AgentSection` and `PasswordSection` files and a shared `Settings` type;
  `FilesView` (511) keeps the browser and moves its name, move and preview dialogs to
  `files/dialogs.tsx` and the path helpers to `files/paths.ts`. Code moved verbatim.
- Remaining `!` are index reads under `noUncheckedIndexedAccess` where the index is in range by
  construction (loops, non-empty arrays); left as they are.

## M29 — Task 52: edge cases

Bugs found, each with its test written first:
- **JSON bodies had no size limit.** `body()` used `req.json()`, so any admin route would buffer
  an endless body; malformed JSON also came back as "Expected a JSON body". Now `body()` and
  `readJsonOptional` read through the streaming cap (`JSON_MAX_BYTES`, 256 KiB; routes that take
  files keep their own caps) and answer 413 / 400 "Invalid JSON". The unused `readJson` is gone.
- **Loose ids.** `intParam` took anything `Number()` does ("1e3", "0x10", " 5", unsafe integers);
  the incident route used `z.coerce` the same way. Now only a plain positive safe integer.
- **A retried chunk could be appended twice.** Two writes at the same offset both saw the same
  received size (three concurrent copies of a 4 MiB chunk left 12 MiB). Upload operations now
  run one at a time per id, process-wide (`shared()`), since each request builds its own
  `Uploads`.
- **Agent pushes could overlap.** `setInterval` re-entered the push while a slow collection or a
  slow server (up to the 10 s timeout) was still running. `makePush` skips the tick while busy
  and records every outcome (HTTP errors, refused connections, collection failures).
- **Context loss warned at unmount.** After a WebGL context loss the rack view and inspector
  fall back to 2D as designed, but R3F's unmount called `forceContextLoss` on the dead context
  and three.js warned. The renderer's `forceContextLoss` becomes a no-op once the context is lost.
  (A context lost before the renderer exists still logs a three.js error from inside R3F; the
  fallback works, and the E2E waits for the renderer before forcing the loss.)

Covered and passing without changes: zero monitors, an empty storage root and no Docker socket
(fresh-install E2E), missing smartmontools (`tests/smart.test.ts`), unicode names (task 48),
hosts with no drives (new unit test over every profile), resuming an upload after a restart (new),
rapid 3D/2D toggling and desktop/mobile/landscape resizes on every page (`e2e/edge.spec.ts`).
`tests/edge-api.test.ts` sweeps every dynamic route with 18 hostile ids, malformed and wrongly
shaped JSON, and declared and endless oversized bodies: always 4xx, never a 500.
A slow request body on the server side is bounded by Node's own `requestTimeout`.

## M30 — Task 53: Security & Refactor Summary (Phase 3)

Final `./check.sh` on aaf8dcb: lint, typecheck, 366 Vitest tests, build, 152 Playwright tests
(14 project-specific skips) with axe, all green. `corepack pnpm audit --prod`: no known
vulnerabilities.

| Task | Commit | What changed |
|---|---|---|
| 46 Supply chain and boundaries | a9cc1ad | Node 22.24.0 pinned by digest in Docker, CI reads `.nvmrc`; `server-only` first in every server module (a client import fails the build); no `NEXT_PUBLIC_`; audit clean |
| 47 Sessions | dfbea24 | Sliding 30-day sessions renewed daily, hard 90-day cap from sign-in; MACs compared as digests; cookie flags tested end to end |
| 48 File hub | ace992a | Route-level fuzz of every files handler (29 hostile paths, every position); script-capable types always download, sandboxed; reads open the real path with `O_NOFOLLOW` and check device and inode; **bug:** EXDEV upload completion wrote through a symlink, and a name appearing mid-completion was clobbered, now `link()` / `rename()` / `COPYFILE_EXCL` |
| 49 Egress, headers, containers | c21e5c8 | **Bug:** checks and alerts reached cloud metadata (169.254.169.254, incl. via redirect), now refused at connect time unless Settings opts in; per-request nonce CSP through `proxy.ts`, `default-src 'none'` on APIs, DENY framing, COOP, Permissions-Policy; compose: no capabilities, no-new-privileges, read-only root, ping via `ping_group_range`, digest-pinned images, socket-proxy override, `DOCKER_HOST` |
| 50 Storage | 9da01ca | **Bug:** one hung `df` / `lsblk` / smartctl stalled all telemetry, now every source is bounded; serials proved absent from public routes |
| 51 Refactor | 4ba3f64 | Twelve global casts became `shared()`; `useCopy`; keyset helper; exhaustive channel specs; five dead exports removed; Settings (429 lines) and Files (511) split, code moved verbatim |
| 52 Edge cases | aaf8dcb | **Bugs:** uncapped JSON bodies, loose ids ("1e3"), a retried upload chunk appended twice, overlapping agent pushes, a three.js warning on context loss; sweeps of every dynamic route, zero-drive hosts, upload resume, 3D/2D toggling, context loss and resizes |

**Bugs fixed in Phase 3:** 8, each with a failing test first. **Known limits**, all documented in
SECURITY.md:
- A parent folder swapped for a link between check and open, by someone with shell access to
  the storage folder. Node has no `openat2`.
- A hung child process outlives its timeout; LabPal stops waiting for it.
- A WebGL context lost before the renderer exists logs one three.js error; the fallback still
  works.
- The compose files were not run, because there is no Docker on the dev box.

**Not changed:** the dev box runs Node 22.22.1, behind the pinned 22.24.0 security release;
updating the machine is the owner's call.

## M31 — Task 54: brand profiles for the inspector

- **`src/lib/hardware/branding.ts`** (pure). Each classifier reads the strings systeminformation
  reports (Linux lspci names such as `AD104 [GeForce RTX 4070 SUPER]` and `Navi 31 [Radeon RX
  7900 XT/7900 XTX/7900M]`, plus macOS names):
  - `classifyGpu` gives the vendor, line, shroud (`blower | dual-fan | triple-fan |
    founders-passthrough | passive-workstation`), fan count, length, slots, a matte colourway
    of material keys, and the silkscreen brand, model and VRAM. Founders Edition when NVIDIA
    built the card (`subVendor`), partner coolers by tier. RTX A and Ada cards are blowers;
    Tesla, A100, H100 and L4 are passive. Radeon has reference, partner, Pro and Instinct. Intel
    Arc LE is dual-fan; A3xx and Pro are small single-fan cards.
  - Integrated, BMC and virtual adapters return null (UHD/Iris/integrated Arc, Raphael and
    other APUs, Apple, VideoCore, Matrox, ASPEED, VMware, QXL), so no card is drawn.
  - `classifyCpu` gives the family, the cooler (`1u-passive | tower-air | aio-block | bare-ihs |
    sbc-soc`, from family and chassis: Ryzen 9 X, Core i9 K and Threadripper towers get an
    AIO), and the text for the heat spreader.
  - `classifyRam` tells heat-spreader kits from bare modules by part number (G.Skill F5-,
    Corsair CM…, Kingston Fury KF…; ECC and RDIMM always bare).
  - `driveBranding` gives the form and the label accent.
  - Lettering roles (`nvidia | amd | intel | mono | hairline`) are ready for task 55.
- **Telemetry:** optional `hw.gpus` (from `si.graphics()`) and memory `vendor`/`part` (from
  `memLayout`), validated in the ingest schema; older agents simply omit them. This machine reports
  `TigerLake-LP GT2 [Iris Xe Graphics]`, which correctly yields no card.
- **Assemblies:** take a `Branding`, cached per profile plus branding signature (`assemblyKey`; the
  drive fitting cache uses it too). The tower draws:
  - `gpuCard` (kit.ts): the PCB perpendicular to the vertical board, the cooler below it, fans,
    a flow-through fin stack, the blower exhaust or the passive fin channel
  - `aioCooler` (pump block, hoses, top radiator) or the air tower
  - heat-spreader or bare DIMMs
  - an M.2 socket on the board. The existing drive-placement test caught that the tower had
    none, so the new demo tower's NVMe drive could not be placed.

  Only detected parts are drawn: no card when only integrated graphics are reported, and the
  profile's generic card when an older agent reports no adapters.
- **Parts list:** `brandedParts` names the card ("NVIDIA GeForce RTX 4070 SUPER Founders
  Edition": memory, cooler, size, card count), adds the CPU cooler and the memory brand, and
  drops the graphics card when the host has none.
- **Demo:** a tower, `forge` (Ryzen 9 7950X, G.Skill DDR5, RTX 4070 SUPER FE plus the Raphael iGPU,
  WD_BLACK SN850X). `tests/db.test.ts` pins the demo archetype list, and it now includes `tower`
  on purpose.
- **Tests:** `tests/branding.test.ts` (12 classifier cases, including RTX, Radeon, Arc, EPYC,
  Xeon, Ryzen, Apple M and the Pi 5; 20 branded-tower combinations checked for collisions and
  case bounds; detected-only; parts list); an E2E for the forge inspector with axe.

## M32 — Task 55: printed lettering on the inspector models

- **`src/lib/hardware/textures.ts`**:
  - `FONT_FACES` maps each lettering role to a face:

    | Role | Face |
    | --- | --- |
    | nvidia | Chakra Petch Bold, uppercase |
    | amd | Michroma, wide, uppercase |
    | intel | Nunito Bold, mixed case |
    | mono | the app's IBM Plex Mono 500 |
    | hairline | IBM Plex Sans ExtraLight, uppercase, widely tracked |

  - `layoutLabel` (pure) lays out the label, a pixel-aligned hairline rule and a 62 % sublabel,
    at 24 px/mm capped at 2048 px.
  - `ensureFont` registers each face once through the FontFace API, then awaits
    `document.fonts.load`. Nothing is drawn before that resolves, and a failed load falls back.
  - `paintLabel` draws monochrome only.
  - `createTextureCache` is reference counted, keyed by role, label, sublabel and pixel inputs.
    A texture is disposed when its last mesh unmounts, even if that happens while it is still
    being drawn.
- **Fonts:** `public/fonts/` holds the Latin woff2 subsets, unmodified, with each OFL 1.1 licence
  and a README that maps file to licence; a test checks this.
  - The faces are registered by script only, so `globals.css`, the interface fonts and
    `tests/tokens.test.ts` are unchanged.
  - The proxy matcher already skips `/fonts/`, and the CSP allows `font-src 'self'`.
  - Text only, no logos.
- **Shapes:** text gains `face` (`up | +x | -x | +z`), `font` and `sub`; `lettering()` and
  `ink(surface)` (dark ink on light materials) are new helpers.
- **Where lettering goes:**
  - GPU: on the edge strip facing the side window: brand and model, VRAM below.
  - CPU: the reported model on the AIO pump cap, or on the air cooler's top fin.
  - Pi 5: `BCM2712` on the SoC lid; the existing board silkscreen is now in the app mono.
  - Rack servers: maker and model on the ears, in hairline.
  - Switch: model name on the bezel.
  - Drives: model and capacity on the outward face of each fitted drive. The ink follows the
    largest surface on that side; a regression test covers this after a screenshot showed dark
    ink over an M.2 stick's packages, chosen from a small metal screw.
  - The fitted-drive cache key now includes the model and size, so a relabelled drive redraws.
  - Unreported hardware is not lettered; the generic tower card is blank.
- **Inspector:** `PrintedText` acquires its texture from the cache, renders once the font is
  ready (then invalidates the demand frameloop), and releases it on unmount.
- **Tests:** `tests/textures.test.ts` (18):
  - layout and casing
  - font registration before loading, nothing drawn before load, and the fallback
  - cache sharing and disposal
  - vendored files and licences
  - lettering placement per part
  - every lettering plane lies on its part

  The tower E2E checks that both brand faces are fetched from `/fonts/` and reach `loaded`, and
  that the body font is still IBM Plex Sans. `FontFace.family` comes back quoted in Chromium,
  and `document.fonts.check` is true for a family with no face, so the test reads the face list.

## M33 — Task 56: Phase 4 audit and gaps (Kuma CSV, Atom feed, status notice)

- **Audit of the Phase 4 brief against what shipped in Phase 2:**

  | Item | State |
  | --- | --- |
  | Command palette (`/api/palette`, Ctrl K) | present |
  | Database snapshot download and restore | present |
  | Config export/import with Uptime Kuma 1.x JSON | present |
  | CSV/JSON data exports (monitors, incidents, events) | present |
  | /status title and description | present |
  | SVG badges (`/api/badge/[id]`) | present |
  | RSS at `/status/rss.xml` | present |
  | Kuma CSV import | missing, added |
  | Feed at `/api/status/feed` | missing, added |
  | Status page notes | missing, added |

- **CSV monitor lists:**
  - `src/lib/csv.ts` is a pure RFC 4180 reader: quotes, doubled quotes, embedded line breaks,
    BOM. It strips the formula-guard apostrophe that LabPal's own CSV writer adds.
  - `kumaCsvToBackup` maps headers (any case or spacing: `Friendly Name`, `Monitor Type`,
    `Heartbeat Interval`, or Kuma's field names) onto the Kuma monitor shape. The result goes
    through the existing `kumaToConfig`, so types, limits and skip reasons are identical to the
    JSON path.
  - Refused: a file without `name` and `type` columns, broken quoting, or more than 5000 rows.
  - The browser sends `{ format: 'kuma-csv', csv }` to the unchanged JSON import endpoint, which
    keeps the body cap and the dry-run preview. The dialog reads "Import monitor list".
- **Feed:** `/api/status/feed` serves RSS 2.0 by default and Atom 1.0 with `?format=atom`.
  - Atom has tag URIs per incident state, a self link, and a feed `updated` equal to the newest
    entry.
  - Both feed routes use `src/server/feed.ts`. The new route is listed in the route-table audit
    (public, read-only, public monitors only) and added to the E2E that checks no drive serial
    reaches a public route.
  - The status page links the Atom form; the RSS link is unchanged.
- **Status notice:** new `statusNotes` setting, up to 1000 characters, shown as a "Notice" panel at
  the top of /status. It is editable in Settings → General and round-trips through the config
  export and import.
- **Tests:** `tests/kuma-csv.test.ts` (6) and Atom cases in `tests/rss.test.ts`. E2E covers the CSV
  import preview, skip and import, a refused CSV, both feed formats with headers and RSS
  equality, and setting and removing the notice with axe.

## M34 — Task 57: history retention

- **`retentionDays` setting** (7 / 30 / 90 / 365, default 30, the previous behaviour). Choices live in
  `src/lib/retention.ts`, which the UI and server share.
- **`src/server/retention.ts`:**
  - `pruneHistory(db, now, days)` deletes check results (one extra day, so the longest uptime
    window is complete, as the old 31-day rule did), events, and resolved incidents older than
    the period. Ongoing incidents stay, and so do rows of monitors that no longer exist.
  - Deletes run in 5000-row batches, heartbeats per monitor along the (monitor, ts) index, so a
    year-long backlog never holds the write lock for long. The hourly rollup triggers keep
    `heartbeat_hours` exact; a test checks the sums.
  - `registerPruner` lets later tables join; the notification log uses it in task 58.
  - `runRetention` reads the setting (falls back to 30), records the last run for the Self-Check
    panel, logs what it removed, and never runs twice at once.
- **Job:** the runtime sweep runs a minute after start and then hourly. It replaces the fixed
  31 d / 30 d deletes. A PATCH that changes the period prunes right after responding.
- **UI:** Settings → General has "Keep history for". A longer period saves at once. A shorter one
  opens a confirm dialog ("Remove older history"), because the delete is permanent; it suggests
  downloading a snapshot first. Text that said "30 days" (Monitors empty state, backup and
  export notes) now refers to the retention period.
- **Config file:** `retentionDays` is exported and imported; a value that is not a choice is
  ignored.
- **Tests:** `tests/retention.test.ts` (7) covers the exact boundaries, idempotence, batched backlog
  (12,345 heartbeats, 11,000 events), pruners, the setting fallback, logging and the config
  round trip. `e2e/retention.spec.ts` covers save, confirm, cancel, a refused API value, and axe
  and overflow on both viewports. Tests that change the setting run on desktop only, in serial.

## M35 — Task 58: notification audit log

- **Bug found and fixed first:** in demo mode a monitor transition really POSTed to the seeded
  ntfy.sh channel. Only Test Alert was simulated, although "in demo mode nothing leaves the
  machine". A failing test was written first (`tests/notify-log.test.ts`, "a monitor alert never
  leaves the machine"), then fixed.
- **`src/server/notify/deliver.ts`:** `deliver()` is now the one way an alert goes out: monitor
  transitions, Test Alert for a saved channel, Test Alert for an unsaved form.
  - Demo mode simulates; otherwise it calls `sendAlert` (egress guard, no redirects, timeout).
  - It records the attempt and logs an event. `notify/test.ts` is removed.
- **Table `notifications`** (migration `0003`):
  - Columns: time, kind (`down | up | reminder | test`), monitor and channel, outcome
    (`sent | failed | simulated | suppressed`), HTTP status, error, duration.
  - Monitor and channel names are copied, and the ids are set null on delete, so the log still
    reads after a delete.
  - Indexed by time, monitor and channel.
  - `reminder` and `suppressed` are there for task 59, so it needs no second migration.
- **`notify/log.ts`:**
  - `cleanError` cuts URLs to their origin (webhook paths carry tokens), collapses whitespace and
    caps at 300 characters.
  - `listNotifications` returns keyset pages with filters.
  - `pruneNotifications` runs in batches; retention calls it and counts it in its log line.
  - `lastPerChannel` gives each channel's latest delivery.
- **API:** `GET /api/notifications` (admin session; `monitorId`, `channelId`, `outcome`, `limit`,
  `before`). `GET /api/channels` now includes each channel's `last` delivery. Test Alert returns
  the HTTP status and the log id.
- **UI:**
  - Logs has a third tab, "Notifications": time, alert, monitor link, channel, result as status
    icon plus text, response (HTTP status, cleaned error, duration). It has an outcome filter and
    "Show older".
  - The Alerts tab shows each channel's last delivery ("Last test: simulated, …"), the Test
    result with its HTTP status, and a link to the log.
  - The demo seeds the alerts its past incidents would have sent, recorded as simulated.
- **Tests:** `tests/notify-log.test.ts` (7):
  - demo never sends
  - sent with status and duration; failed with status or error, secrets stripped
  - Test Alert saved and unsaved
  - survives deletes; filters and pages
  - pruned with retention
  - `cleanError`

  E2E `e2e/notifications.spec.ts`: Test alert, then the channel line, then the log row, with axe
  and overflow on both viewports; the outcome filter and API paging.

## M36 — Task 59: alert quiet hours and re-notification

- **`src/lib/alerting.ts`** (pure, shared):
  - `inWindow` handles windows that wrap past midnight in an IANA zone (DST through `Intl`); the
    start is inside, the end is not, and equal bounds make an empty window.
  - `isQuiet` combines the global hours with each monitor's rule: inherit, `off` (always alert),
    or `custom` hours in the global zone.
  - `alertDecision` works from the last state actually alerted (`monitors.alerted_state`,
    `last_alert_at`, migration `0004`):
    - In quiet hours a down transition, or an up after a down that went out, is recorded as
      `suppressed`, not sent.
    - After quiet hours, a held change goes out late, flagged as `held`. Quiet hours delay
      alerts; they never lose them.
    - An outage that starts and ends inside quiet hours is recorded, never announced.
    - While a monitor stays down, a reminder goes out every `renotify_min` minutes (counted from
      the last alert, never in quiet hours).
- **Upgrade safety:** migration `0004` backfills `alerted_state` from the current status, so
  monitors that were already down are not announced again. The demo seed does the same.
- **Runner:** `runMonitor` asks `alertDecision` after each check. A send updates
  `alerted_state` / `last_alert_at` even when a monitor has no channels, so a held alert is never
  retried every check. `deliver(…, { suppressed })` records `suppressed` and sends nothing.
- **Alert text:** reminders are titled `[STILL DOWN]`; held alerts say "Held during quiet hours."
  The webhook payload gains `reminder` / `held` only when set, so existing payloads are unchanged.
- **UI:**
  - Settings → "Alert quiet hours": on/off, from/until (`type=time`), time zone (the browser's
    suggested first; a datalist of IANA zones), and whether quiet hours are on right now.
  - A refused value shows the field reason ("Unknown time zone"), not "Invalid input".
  - The monitor form gains "Repeat while down" (off, 15 min … 24 h) and "Quiet hours" (global,
    never, own: from/until).
- **Config and import:** the global quiet hours and each monitor's rule and reminder interval are
  exported and imported. Kuma's `resendInterval` (heartbeats) becomes minutes, from JSON and CSV.
- **Tests:** `tests/alerting.test.ts` (13):
  - zones, DST, wrap and bounds; validation
  - every decision branch
  - alert text
  - the runner end to end: a night outage is held and sent at 07:00, then the recovery; an
    outage inside quiet hours is never announced; opt-out plus reminders
  - config round trip; the Kuma mapping

  E2E `e2e/quiet-hours.spec.ts`: global save and off with axe, an unknown zone refused with its
  reason, and a monitor's own hours and reminder persisting across edits. Tests that change the
  setting run on desktop only, in serial.

## M37 — Task 60: System Self-Check and the opt-in release check

- **Panel:** Settings → "System self-check" runs on request (`GET /api/selfcheck`; admin only, like
  every route). Each check reports OK, Warning, Problem or Info, with an icon and text, plus a
  summary and a fix hint. A check that throws is reported as a problem; it never fails the report.
  - **Database:** a real write and read-back (`selfCheckAt`), the data directory writable, the
    journal mode, and free space (a warning under 1 GB). A read-only database is a problem.
  - **Monitor scheduler:** `Scheduler.lastTickAt` (new). A scheduler that is not running, or whose
    last tick is older than 30 ticks (and at least 30 s), is a problem.
  - **smartmontools:** `smartctl --version` through the existing shell-free runner, with a 5 s
    bound. Missing means a warning, with the install hint.
  - **Docker:** the provider's 2 s ping, naming the socket or proxy it tried, and whether container
    actions are on.
  - **History retention:** the last prune from task 57, and what it removed. A warning if it is
    older than 3 h.
  - **Demo mode:** reports the hardware checks as simulated (Info), not as missing.
- **Release check** (`GET /api/selfcheck/update`):
  - Off by default. The `updateCheck` setting is turned on with a checkbox that says exactly what
    is sent. Demo mode never asks.
  - Asks `api.github.com/repos/darrengrandon/LabPal/releases/latest` through the egress guard: 5 s
    timeout, no redirects, only the required user agent. At most once per 6 h (`?force=1` for
    "Check now").
  - Runs from the browser after the page renders, so it never blocks the page or the server
    start. Failures become a status ("no published release yet", HTTP code, DNS error).
  - `src/lib/version.ts` compares versions (a pre-release sorts before its release). A release
    link outside the project repository falls back to its releases page.
- **Tests:**
  - `tests/selfcheck.test.ts` (7): version order; every check, including low disk, a missing
    smartctl, a read-only database and demo mode; the release check (off, demo, newer, same,
    cached, forced, 404, a bad tag, a network error, a foreign link).
  - E2E `e2e/selfcheck.spec.ts`: the 5 checks and their summary with axe and overflow checks.
    Turning the release check on in demo mode makes no request to github.com, persists across a
    reload, and is turned off again.

## M38 — Task 61: bare-metal install.sh and labpal.service

- **`install.sh`** (Linux x86_64 or aarch64 with systemd; Raspberry Pi OS 64-bit):
  - Validates every option before it touches anything: absolute, plain paths only, port range,
    and `--purge` only with `--uninstall`.
  - Checks for Node 22 or newer, and says how when sudo dropped an nvm Node from PATH.
  - Builds the checkout as the user who ran sudo (`pnpm install --frozen-lockfile`, `pnpm build`),
    never as root.
  - Stages the release next to `/opt/labpal` (standalone server, static files, public, drizzle,
    `peer.mjs`; never `data/` or `.env*`), then swaps it in. The old copy stays in
    `/opt/labpal.previous`.
  - Writes `/etc/labpal/labpal.env` (mode 0640, group labpal) only once; later runs change just the
    options given. Creates the `labpal` system user and `/var/lib/labpal` (0750).
  - Writes the unit with the real Node path, plus a drop-in for `--storage` (ReadWritePaths) and
    `--docker` (SupplementaryGroups, root-equivalent, opt-in) that upgrades keep.
  - Starts the service and waits for `/api/health`, printing the address; on failure it prints
    the last 40 journal lines.
  - Warns when `ping_group_range` excludes the service group, with the fix. Refuses a Node binary
    the service user cannot run (nvm under a home directory).
  - `--uninstall` keeps data and settings; `--purge` removes them. `--destdir` stages without
    root, for packagers and the tests. `--no-service` and `--skip-build` are also available.
- **`deploy/labpal.service`:** no Linux capabilities (ping uses unprivileged ICMP sockets, as in
  the image), `NoNewPrivileges`, `ProtectSystem=strict`, `StateDirectory`,
  `ProtectHome=read-only`, `PrivateTmp`, kernel/namespace/address-family restrictions. Not
  `MemoryDenyWriteExecute` (it breaks V8's JIT). Passes `systemd-analyze verify`.
- **Bug found while verifying (failing test first):** Next's file tracing shipped the whole
  checkout in the standalone server — 138 MB, including `src/`, tests, `test-results/` test
  databases, the local `.env` and any untracked folder. Docker builds hid it with
  `.dockerignore`; a bare-metal build from a working tree would have shipped it.
  - **Test:** `e2e/build.spec.ts` lists the standalone output and allows only the server files.
    It failed with 31 stray entries.
  - **Causes:** runtime paths that tracing turned into globs:
    - hwmon's `/sys` reads (the whole project)
    - `path.join(dataDir, 'labpal.db')` (every `labpal.db`, test data included)
    - the migrations `meta/_journal.json` checks
    - upload `${id}.json` (every project JSON)
    - `resolveSafe`'s `path.resolve` (the `files/` folder)
  - **Fix:** `/*turbopackIgnore: true*/` on those paths. Behaviour is unchanged; the `jail.ts` change
    is that marker alone, and the jail and file tests pass.
  - **Backstop:** `outputFileTracingExcludes` for `src`, `data` and `test-results`. Turbopack
    applies it to routes, not instrumentation.
  - **Result:** the output is 59 MB with only `.next`, `drizzle`, `node_modules`, `package.json`
    and `server.js`. The quirk is noted in AGENTS.md.
- **Verified:** a real `--destdir` install of this build served health 200, the setup page and
  static CSS, refused `/api/selfcheck` without a session (401), migrated a fresh database, and
  completed a chunked upload.
- **Tests:**
  - `tests/install.test.ts` (7) runs the installer for real in a temp destdir: help; 8
    refusals that leave nothing behind; the staged layout, settings, modes, unit and drop-in; the
    build machine's data and `.env` never shipped; an upgrade that keeps settings and the
    drop-in, changes only the port and keeps the previous version; uninstall versus purge.
  - Plus the unit's hardening lines and `systemd-analyze verify` (when available).

## M39 — Task 62: README launch polish

- **Quickstart in 60 seconds:** clone, `docker compose up -d`, open port 3000, set a password,
  with demo mode as the no-hardware option. The first steps after that are a monitor, an alert
  channel, and the Uptime Kuma import.
- **Features:** rewritten as one list. The Phase 4 work is now included:
  - alerts (quiet hours, reminders, notification log)
  - the status page notice and Atom feed
  - retention, the self-check and the opt-in release check
  - towers and GPU, and lettering in the inspector
- **Security in one minute:**
  - Tailscale first, instead of a forwarded port.
  - The Docker socket is root on the host: actions are off by default, there is a socket proxy
    command, and the socket mount can be removed.
  - The hardening defaults.
  - An exact statement of outbound traffic (monitors, alert channels, the opt-in release check).
  - A link to SECURITY.md.
- **Install without Docker:** `sudo ./install.sh`, what it puts where, how to upgrade, the main
  options, logs, and the smartmontools note. The configuration table lists the bare-metal
  `DATA_DIR`.
- **Screenshot placeholders:** in `docs/screenshots/`, matte neutral SVGs at the real capture sizes
  (desktop 1280×800, mobile 390×844, Raspberry Pi 5 inspector 1280×800), each with alt text. The
  README says to replace them with captures under the same names before a release.
- **Tests:** `tests/readme.test.ts` (3):
  - Every local link and image in the README exists.
  - The files it names exist.
  - Every `--option` it mentions is one `install.sh` accepts.
  - Every image has alt text, and the placeholders keep their sizes.

  Writing it caught a missing link to `deploy/labpal.service`.

## Phase 4 Summary — Adoption Essentials & Launch Polish

All of Phase 4 (tasks 56–63) is done. Every task passed `./check.sh` (lint, typecheck, Vitest,
build, Playwright with axe) before its commit.

| Task | Commit | What |
| --- | --- | --- |
| 56 | `014b9e2` | Audit of palette, backup and restore, Kuma import, exports, /status and the badge. Gaps filled: Kuma CSV import, the `/api/status/feed` RSS and Atom feed, and a status page notice. |
| 57 | `778d9cc` | History retention of 7, 30, 90 or 365 days. Batched prune job, hourly and after a change, with a confirmation before shortening. |
| 58 | `04fffed` | Notification audit log: every alert and Test Alert with its outcome, HTTP status, error and duration. Fixed: demo mode sent real monitor alerts. |
| 59 | `cf1b6e6` | Quiet hours, global and per monitor, with time zones and DST; held alerts are sent when they end. Reminders while a monitor stays down. |
| 60 | `89b06f2` | System self-check (database write, scheduler tick, smartmontools, Docker, retention) and an opt-in, non-blocking GitHub release check. |
| 61 | `996ef6c` | `install.sh` and a hardened `labpal.service`. Fixed: file tracing shipped the whole checkout, including test databases and `.env`, in the standalone build (138 MB down to 59 MB). |
| 62 | `13a5668` | README: quickstart, features, security in one minute, bare-metal install, screenshot placeholders. |
| 63 | this commit | Final check and this summary. |

- **Tests:** 470 Vitest tests and 178 Playwright passes, desktop and mobile with axe (20 skipped
  by design: tests that change shared settings run on desktop only, plus device-specific
  cases). `tests/tokens.test.ts` stayed green throughout; Phase 4 added no colours outside
  `globals.css`.
- **Bugs fixed, each with a failing test first:**
  - Demo-mode alerts went out to real services (58).
  - The standalone build shipped the source tree, local data and `.env` files (61).
- **Known issues:** none.
- **Still open for a release:** replace the screenshot placeholders in `docs/screenshots/` with
  real captures; publish the first GitHub release, which the opt-in release check reports as
  "no published release yet" until then.

## M40 — Task 64: hardware registry expansion

- **Profiles** move into `src/lib/hardware/catalog/` (`sbc`, `minipc`, `servers`, `network`,
  `nas`), each a list of exact-model rules, family rules and a class archetype; `registry.ts`
  only orders them (exact → series → class) and checks the archetype agrees with the host's.
  Shared types and layouts live in `profile.ts`. A profile carries a `layout` (board footprint
  and components, chassis size and cooler, bay count / form, port counts) that the assembly
  builders in `devices.ts` / `server.ts` read, so a new model is data, not code.
- **Coverage**: Raspberry Pi 5 / 4B / 3B+ / Zero 2 W, Orange Pi 5, Rock 5B, Jetson Orin Nano,
  ODROID-N2+; ThinkCentre M720q / M920q / M75q, OptiPlex Micro 3070 / 5070 / 7090 / 7010, HP
  800 G4–G6 Mini, NUC 8–14 (Intel and ASUS), Beelink SER / EQ, Minisforum UM790 / MS-01, Mac
  mini M1 / M2 / M2 Pro / M4; PowerEdge R630–R650 and R720–R750, ProLiant DL360 / DL380 Gen9 /
  Gen10, Supermicro by SuperServer / CSE number, whitebox chassis; UniFi USW-16/24/48-PoE,
  Aggregation, UDM-Pro / SE, MikroTik CRS305–328, TP-Link Omada and Netgear managed (parsed from
  the model number); Synology DS220+ – DS1821+, QNAP TS-x53 / x64, TrueNAS Mini X / XL, Fractal
  Node 304 / 804.
- **Detection**: the collector now sends the DMI product version when it is meaningful (Lenovo
  keeps "ThinkCentre M720q" there), and `archetype.ts` learns the new vendors. Expansion cards
  come from `src/server/hosts/pci.ts` (read-only sysfs, virtual functions skipped, slot
  membership from `/sys/bus/pci/slots`) and USB ids; `cards.ts` names ConnectX-3 – 6, Intel
  X520 / X540 / X710, LSI SAS2008 – SAS3816 HBAs and Coral TPUs.
- **Strictly conditional**: a card is drawn only when reported (tower slots below the GPU,
  server risers, where empty risers stay closed cages); mini PCs and NAS list them. GPUs gain
  single-fan and low-profile shapes (Arc A310 / A380, RTX A2000, Tesla T4 / P4). Drive labels
  carry a matte sticker by product line (WD Red / Blue / Black, IronWolf / Exos silver,
  Samsung / Crucial black, enterprise NVMe bare) through four new `--scene-hw-label-*` tokens;
  the Inspector lists the product line.
- **Spec changes in existing tests** (documented in place): the Arc A380 is single-fan dual-slot
  (no blower A380 exists); the Samsung 980 and WD80EFZZ now carry product-line accents; the
  registry fallback examples moved to models that are still unknown (Pi 3B+ is now exact).
- **Tests**: `tests/hardware-registry.test.ts` covers exact matching in all seven categories,
  family and class fallbacks, Supermicro / Omada / Netgear parsing, PCI / USB card naming,
  conditional rendering, the demo fleet with its reported cards, and per profile: every part
  drawn, nothing else drawn, no colliding parts, parts inside the chassis.
- Verification: lint, typecheck, Vitest 51 files / 825 tests, build, Playwright 178 passed /
  20 skipped (axe at 1280x800 and 390x844), tokens test green.

## M41 — Task 65: Exploded and Thermal views in the Inspector

- `src/lib/hardware/views.ts` (pure): `explodeOffsets` lifts what a person takes off first:
  the cooler over the processor (up when it sits over it in plan, out from a vertical tower
  board when beside it), graphics and expansion cards (straight up in a flat chassis such as a
  server riser, out of the slot otherwise), drives (front bays slide out of the front, internal
  M.2 / 2.5″ lift). Nothing ever moves below the floor. Offsets are cached per assembly so they
  keep identity across polls (the selection zoom does not re-trigger every 5 s).
- `thermalReadings` takes real readings only: the host's CPU sensor, drive temperatures from
  the storage report, and hwmon chip temperatures, now collected by `readHwmon`
  (`tempN_input` with the driver name) and mapped to parts by driver (amdgpu → GPU, mlx5 /
  ixgbe / i40e → the detected NIC card, rp1_adc → the Pi 5 RP1, pch → chipset). A matte ramp
  from 30 to 90 °C towards `--scene-heat`; parts without a reading fade towards the background.
- Inspector: parts render in per-part groups that ease to their exploded offset on demand
  (`frameloop="demand"`; instant with reduced motion); outlines, LEDs and the fit follow the
  offsets. Stage bar gains an "Exploded / Thermal" toggle pair (`aria-pressed`). The thermal
  view has a text equivalent over the model: each reading, its value and a band word (Cool /
  Normal / Warm / Hot); a reading selects its part. Leaving the Inspector (Back to rack, Esc)
  resets both toggles.
- Demo: atlas reports its ConnectX-4 Lx temperature, pi-witness its RP1.
- Spec change in `tests/live.test.ts`: `readHwmon` returns `temps` (new field; the empty-tree
  expectation includes it), plus a test that reads a chip temperature.
- Verification: lint, typecheck, Vitest 52 files / 833 tests, build, Playwright 180 passed /
  20 skipped (new: exploded and thermal toggles with axe at 1280x800 and 390x844).

## M42 — Task 66: network topology map

- `src/lib/topology.ts` (pure): `buildTopology(hosts, monitors, dockerNetworks)` builds a
  logical tree. Internet → gateway (UDM / router models) → core switch (the switch with the
  most ports) → other switches and hosts. Docker networks sit under the host LabPal runs on
  (`source: 'local'`, or the hub host in demo). Monitors sit under their host (by `hostId`, or
  their target's address or name), Docker monitors under the network holding the container,
  and everything else under the internet. The internet's status is up while any outside
  endpoint answers. `layoutTopology` is a deterministic tidy tree: leaves on rows, parents
  centred, columns by depth.
- Docker providers gain read-only `networks()` (bridge, macvlan, ipvlan and overlay drivers,
  with running containers' names); the map never waits on Docker (1 s / 1.5 s bounds).
- `/topology` ("Network"): an SVG map with hairline nodes, a status mark, status and latency in
  words, elbow links (degraded / down coloured, down dashed) and a scroll region. Its
  accessible equivalent is a nested "Network list" with `StatusLabel` (icon + text). The
  viewport picks the default (map on wide screens, list on phones) through CSS, so there is no
  flash. In the desktop sidebar, the command palette, and a "Network map" link on Rack (the
  phone tab bar keeps five tabs). Polls `/api/topology` every 5 s.
- Tests: `tests/topology.test.ts` (tree, attachment rules, internet status, layout invariants,
  determinism); `e2e/topology.spec.ts` (map and list, axe at both viewports), `/topology` added
  to the route sweep and the dead-link crawl.
- Verification: lint, typecheck, Vitest 53 files / 843 tests, build, Playwright 184 passed /
  20 skipped.

## M43 — Task 67: hardware spec sheet export

- `src/lib/hardware/specsheet.ts` (pure): `specJson` (schema `labpal.specsheet/1`: device,
  matched profile and match level, detected CPU / memory / network / power, every profile part
  with its specs, drives with product line, health and temperature, partitions, arrays) and
  `specMarkdown` (headed sections and escaped tables). Serial numbers go through
  `maskSerial` unless `includeSerials` is set; the sheet says which. `specFileName` gives a
  safe `labpal-<host>-spec.md|json`.
- Inspector parts drawer: a "Spec sheet" section with "Include serial numbers" (off by
  default) and Markdown / JSON download buttons, generated in the browser from the data the
  Inspector already shows (no new endpoint, nothing leaves the page).
- Tests: `tests/specsheet.test.ts` (content, masking, opt-in serials, table escaping, no
  telemetry, file names); E2E downloads both formats and checks masking and opt-in, with axe.
- Verification: lint, typecheck, Vitest 54 files / 848 tests, build, Playwright 186 passed /
  20 skipped.

## M44 — Task 68: power cost tracker

- `src/lib/power.ts` (pure): `hostPower` uses the host's measured draw (hwmon / power sensor)
  when reported, otherwise estimates from its class (idle / full-load wall power), CPU load
  and drives (HDD 6 W, NVMe 3 W, SSD 1.5 W), labelled "estimated". A down host counts as
  nothing. `energyCost` gives kWh and cost per day, month (365.25 / 12 days) and year;
  `rackPower` adds up the rack and counts measured against estimated. `money` formats in a
  fixed locale so server and client render the same text.
- Settings: an optional "Power cost" section (price per kWh, 0–10, and currency; empty clears
  it). PATCH `/api/settings` validates `power` with zod and logs the change. Demo seeds
  0.28 USD.
- Rack page: a full-width "Power" table (device, draw, day, month, year, with the rack total),
  energy only until a price is set, explaining which rows are estimated; the host drawer
  shows Power (W) and Cost per month. `rackData` carries the setting, so polls keep it live.
- Two regressions caught by the existing E2E suite and fixed in the app, not the tests: a
  reused `pw-cur` id collided with the password form, and a "Settings" link in the panel
  duplicated the nav link's name.
- Tests: `tests/power.test.ts` (measured vs estimated, drives, down hosts, cost maths, rack
  totals, formatting); `e2e/power.spec.ts` (panel, drawer, price validation, clearing, axe).
- Verification: lint, typecheck, Vitest 56 files / 856 tests, build, Playwright 188 passed /
  20 skipped.

## M45 — Task 69: real screenshots

- `pnpm screenshots` (`playwright.screenshots.config.ts`, `docs/capture/screenshots.capture.ts`;
  not part of `./check.sh`) boots the standalone build in DEMO_MODE on its own port and data
  directory. It captures at device pixel ratio 1, so the files are exactly the README sizes:
  - the Rack 3D view at 1280x800 (dark)
  - the Raspberry Pi 5 Inspector with the BCM2712 SoC selected, at 1280x800 (dark; the camera
    steps back after the selection zoom so the whole board frames the highlighted SoC)
  - Monitors on a phone at 390x844 (light)

  Review copies go to `/tmp/labpal-review/`, including 1920x1080, the other theme and the
  mobile Rack. `SAVE=1` writes the finals to `docs/screenshots/`.
- Review: the first Pi 5 capture was cropped by the selection zoom, so the capture now zooms
  out. The 1920x1080 and light-theme captures show no clipping (the page keeps its max width
  on wide screens).
- The SVG placeholders became `desktop.png`, `mobile.png` and `raspberry-pi-5.png` (same names
  and sizes, as the README asked). README links and its note were updated. Spec change in
  `tests/readme.test.ts`: the size check reads the PNG header (and checks the files are PNGs)
  instead of the SVG attributes.
- Verification: lint, typecheck, Vitest 56 files / 856 tests, build, Playwright 188 passed /
  20 skipped.

## Phase 5 Summary: v1.0 flagship sprint

| Task | Commit | What |
| --- | --- | --- |
| 64 | `d7f78bb` | Hardware registry. Exact, series and class matching across SBCs, mini PCs, rack servers, switches and gateways, NAS, GPUs and expansion cards, and drive product lines. Data-driven layouts. PCI / USB card detection. `tests/hardware-registry.test.ts`. |
| 65 | `f9c7e6c` | Inspector Exploded and Thermal views. hwmon chip temperatures, and a text readings list. |
| 66 | `83846ae` | Network topology map at `/topology`, with a map and an accessible list. Read-only Docker networks. |
| 67 | `b6b1a92` | Spec sheet export (Markdown / JSON), serials masked unless asked for. |
| 68 | `4b8237c` | Power cost tracker. Price per kWh in Settings; per-device and rack cost on Rack and in the drawer. |
| 69 | `b664fbf` | Real DEMO_MODE screenshots at the README sizes, and `pnpm screenshots`. |
| 70 | this entry | Final check and summary. |

- **Final verification:**
  - `./check.sh` passes: lint, typecheck, Vitest (56 files, 856 tests), build, and Playwright
    (188 passed, 20 skipped by project).
  - Axe runs at 1280x800 and 390x844 on every new view.
  - `tests/tokens.test.ts` is green.
  - `e2e/build.spec.ts` confirms the standalone output holds only `.next`, `drizzle`,
    `node_modules`, `package.json`, `public`, `server.js` and `peer.mjs`.
- **Standalone size:** 63 MB, up from 59 MB after task 61, almost all of it `node_modules`
  (50 MB). No new dependencies.
- **Spec changes to existing tests (each documented where it is):**
  - Registry fallback examples moved to still-unknown models.
  - The Arc A380 is single-fan.
  - Drive accents follow product lines.
  - `readHwmon` returns `temps`.
  - The README test reads PNG sizes.
- **Not done / worth knowing:**
  - The package version stays at 1.5.0. The brief asked for "v1.0.0", but the project has
    shipped 1.x releases before, and downgrading would confuse upgrade checks. Set the version
    to suit the release you want to tag.
  - DMI cannot tell LFF from SFF bays, or a switch's model. Profiles take the most common
    homelab configuration, and switches match from their host model string.

## M46 — Task 71: full-width fluid desktop layout

- `.page` lost its `max-width: 1440px`, and Settings lost its inline 960 px cap. App pages now
  fill the width beside the sidebar with the same 24 px page padding on both sides (16 px on
  phones). At 1920x1080 the right-hand gap went from 288 px (768 px on Settings) to the page
  padding. `/status` keeps its own centred 820 px column.
- The 3D stage grows with the viewport beside the 280 px device list (1360 px wide at 1920).
  Its height cap went from 820 to 1200 px, so tall screens are not left with an empty band.
- Settings: two columns from 1440 px viewport width (`.settings-cols` / `.settings-col`). The
  left column holds Hardware, Power cost and Backup and export; the right holds General, Alert
  quiet hours, Agents, Self-check and Password. Below 1440 px it is one column in the same
  order. Each column holds its cards at their natural height, so one tall card leaves no gap
  in the other. The price-per-kWh field is capped at 280 px instead of stretching.
- Device drawer: the inspector entry is now a primary "Inspect hardware" button in its own row
  under the drawer head, with a one-line hint (board, parts, exploded and thermal views). It
  was a plain "Inspect" button beside Close. The accessible name stays "Inspect <host>
  hardware" (the host name is visually hidden), so the visible label is part of the name.
- Tests: `e2e/layout.spec.ts` checks at 1920x1080 that every app page ends one page padding
  from the edge, that the stage is wider than 1300 px with the device list at the right edge,
  that Settings shows two columns, and that `/status` stays at most 820 px and centred. It
  failed on the previous build (gaps of 288 / 768 px) and passes now.
- Review captures: `docs/capture/layout.capture.ts` (run with
  `pnpm screenshots docs/capture/layout.capture.ts`) captures every page at 1280, 1440, 1920 and
  390 px into `/tmp/labpal-review/layout/`.
- Verification: lint, typecheck, Vitest 55 files / 856 tests, build; Playwright 197 passed /
  30 skipped, 1 failed: `inspector.spec.ts` "inspect a tower", a strict-mode clash between
  "Parts list" and the drawer's "Hide parts list" when the parts drawer finished opening between
  the helper's visibility check and its click. It passed 6 of 6 on its own
  (`--repeat-each=6`) and is not touched by this change. The first full run also tripped the
  timing budget in `heartbeats.test.ts` once (285 ms against 250); it passed on both re-runs.

## M47 — Task 72: X-Ray chassis cutaway

- `AssemblyModel.shell` holds the panels an open model leaves out: the tower's right side panel,
  the rack server's and mini PC's lids, and the NAS's right side and top. `Builder.shell()`
  adds them. The shell is never pickable.
- X-Ray view, on by default for models with a shell and toggled beside Exploded and Thermal:
  the shell and the case structure (part-less `chassis` / `chassisLight` shapes) draw as frosted
  panels. Those panels are 10 % opaque, matte, double-sided and write no depth, so everything
  inside stays visible and pickable. One line set draws their hairline edges at 32 %, with no
  glow. With X-Ray off the model is the open case it was before.
- Bug found on the way: `fitDrives` rebuilt the model without `shell`, so every host with a
  storage report lost its X-Ray. `tests/xray.test.ts` (shell present for forge, atlas, tiny-01
  and vault, inside the outline, case material only, kept through drive fitting; none on the
  Pi) failed on that and passes with the fix in `drives.ts`.

## M48 — Task 73: studio lighting and procedural PBR

- Lights (`StudioLights` in `Inspector.tsx`):
  - a neutral key from the front right above;
  - a cool rim from behind;
  - a dim fill and a hemisphere;
  - the three.js `RoomEnvironment` through `PMREMGenerator` as `scene.environment`, at
    intensity 0.4.

  Positions scale with the model. The colours are tokens (`--scene-light-key`, `-rim`,
  `-sky`). The Inspector canvas now uses PBR Neutral tone mapping, so bright metal rolls off
  instead of clipping; base colours stay as the tokens give them. The rack scene is unchanged.
- `src/components/inspector/finish.ts` gives every material key metalness, roughness and
  environment strength, and one of five grains:
  - solder-mask traces (copper runs at 0 / 45 / 90° with vias);
  - brushed aluminium;
  - bead blast;
  - fine grain;
  - none.

  Grains are greyscale bump and roughness `DataTexture`s from a seeded hash: no images, no
  colour strings. A small shader patch box-projects them in model millimetres (instance
  transform applied), so grain density is the same on every instance whatever its scale.
- New materials:
  - `copper`: heat pipes and cold plates;
  - `steel`: stainless port shields, the nickel SoC lid and shield cans;
  - `anodized`: black anodised shrouds.
- Shapes can be bevelled (`rbox`, radius in mm; drawn unbatched with `RoundedBoxGeometry`, one
  geometry per size) and turned about y (`ry`; bounds take the rotated footprint).
- Review loop (`docs/capture/inspector.capture.ts`): the first pass showed the trace bump as
  crackle and nickel / stainless clipping to white. Bump went from 0.35 to 0.1. Steel and
  brushed metal reflect less. Neutral tone mapping and a softer key and rim brought the SoC lid
  from 240 to about 205.

## M49 — Task 74: reference rebuilds and the replica loader

- Raspberry Pi 5 (`rpi5.ts`), rebuilt from Raspberry Pi Ltd's mechanical drawing RP-008347-DS.
  Positions were measured on the drawing at 300 dpi, 11.81 px/mm.
  - The SoC sits at (33.0, 22.7), not (31, 32). It has a nickel lid with the raised band
    between the two drawn ridges.
  - The LPDDR4X sits above the SoC at (33.1, 39.0).
  - RP1 is 12 × 12 at (58.3, 34.9). The Ethernet PHY is turned 45° at (63.8, 23.5). The PMIC is
    at (11.1, 15.1), with its two pairs of inductors above it.
  - The wireless can is 10.5 × 13.2 at (12.4, 42.3).
  - Now drawn:
    - the power button, 0.45 mm proud of the left edge;
    - the status LEDs on the left edge;
    - the RTC battery connector J5 between USB-C and HDMI0;
    - the UART between the HDMIs;
    - the 2 × 2 PoE header;
    - the Active Cooler push-pin holes.
  - The MIPI connectors are 15.6 long at x 48.65 / 54.85. The PCIe FFC is at (2.6, 30.6). The
    vertical fan connector is at (66.55, 52.05).
  - Ethernet and USB overhang the edge by 3 mm, as dimensioned. The board has its 3 mm
    rounded corners.
  - Silkscreen moved to the free band above the HDMI connectors.
- RTX 4070 SUPER Founders Edition (`foundersCard` in `kit.ts`, used by every Founders
  flow-through card). Sources: LanOC and hwcooling reviews, plus KitGuru's 244 × 112 mm, which
  matches the profile. Built as:
  - two 7-blade 90 mm fans with tip hoops in push-pull: the front one under the bracket half,
    the back one on the backplate side at the far end;
  - the PCB ending just past the middle, a copper cold plate and four heat pipes;
  - an open fin stack in the far half, visible along both edges;
  - frame rails on both faces and an end cap;
  - the 16-pin connector recessed in the top edge where the PCB ends;
  - a tinted bracket with HDMI and three DisplayPort, plus four vents.

  The 40 SUPER Founders cards are blacked out (shroud, frame, backplate; dark fins). The window
  edge keeps "GEFORCE RTX 4070 SUPER / 12 GB": the real card says only "GeForce RTX" there,
  but the existing spec (`tests/textures.test.ts`) names the reported card on the visible
  edge, and that spec stays.
- Spec change to an existing test: `tests/branding.test.ts` expected the 4070 SUPER FE shroud
  to be silver (`metal`). Per the reviews it is black (`anodized`). The test now also checks
  that the 4090 FE stays silver.
- Drop-in replicas: `src/lib/hardware/replicas.ts` (registry, empty) and
  `components/inspector/ReplicaModel.tsx` (GLTFLoader + DRACOLoader from three's examples; no
  new dependency). It loads lazily in its own chunk and falls back to the procedural model
  while loading or on error. Nodes named after part ids stay pickable. No model files and no
  decoder ship until an asset passes the licence checks. `public/models/LICENSES.md` gives
  the steps, and `tests/replicas.test.ts` guards files, credits, decoder and strays.
- Verification: lint, typecheck, Vitest 57 files / 864 tests, build, Playwright 198 passed /
  30 skipped (full `./check.sh`). Standalone build 63 MB, unchanged; no new dependencies.

## Phase 6 Summary: visual fidelity and wide layout

| Task | Commit | What |
| --- | --- | --- |
| 71 | `31036ac` | Full-width fluid desktop layout; Settings in two columns; Inspect hardware in the drawer. |
| 72–73 | `1b74fdf` | X-Ray chassis cutaway; studio lighting, PMREM reflections, procedural PBR finishes, bevels; lazy GLB / Draco replica loader. |
| 74 | `62e71f7` | Raspberry Pi 5 from RP-008347-DS; RTX 4070 SUPER Founders Edition flow-through card. |
| 75 | this entry | Final captures and check. |

- Final captures in `/tmp/labpal-review/`. `layout/` has every page at 1280, 1440, 1920 and
  390 px, including the pi-witness and forge inspectors. `inspector/` has close-ups (`pnpm
  screenshots docs/capture/inspector.capture.ts`). The README set is at the top level. At
  1920x1080 every app page ends one page padding from the right edge.
- `./check.sh` passes: lint, typecheck, Vitest (57 files, 864 tests), build, and Playwright
  (198 passed, 30 skipped by project), axe included. `tests/tokens.test.ts` is green, and
  `e2e/build.spec.ts` confirms the lean standalone output (63 MB). No new dependencies.
- Not done / worth knowing:
  - `docs/screenshots/*.png` (README) still show the previous models. Run `SAVE=1 pnpm
    screenshots` to refresh them.
  - `inspector.spec.ts` "inspect a tower" can race under load (see M46).
  - The Pi 5's wireless can, RAM lettering and silkscreen placement follow the drawing's
    outlines and the free board area. The drawing does not show the silkscreen, so its
    position is approximate.

## M50 — Tasks 76–78: external peripherals, the dock, studio grounding

- Collector. `src/server/hosts/peripherals.ts` calls systeminformation's `usb()`,
  `serialPorts()`, `bluetoothDevices()` and `thunderbolt()`. Each one is looked up by name,
  so a function missing from the installed version (or a test mock) contributes nothing. Each
  call is also bounded at 5 s. Linux sysfs (`/sys/bus/usb/devices/<bus>-<port>`) adds the
  negotiated speed and the port's `removable` flag; systeminformation reads neither. The join
  is by bus and device number, and either side works alone. Peripherals are read after storage,
  so an external drive is joined to its block device (by serial, else the only pair left) and
  its mount point.
- Classification (pure, `src/lib/hardware/peripherals.ts`):
  - known vendor:product ids: Coral, NCS2, ConBee II, Sigma UZB, RTL-SDR, HackRF, Airspy,
    JMS583 / RTL9210 / ASM2362 NVMe bridges, Nitrokey, Titan, Solo;
  - whole vendors: Yubico keys; APC, CyberPower, Eaton and Tripp Lite UPSes;
  - product-name rules for Zigbee / Z-Wave / SDR / UPS sticks on generic serial bridges;
  - USB mass storage, split into NVMe enclosure, flash stick or portable drive.

  Root hubs, hubs and anything on a port sysfs marks `fixed` (a laptop's camera, a fingerprint
  reader, the onboard Bluetooth radio) are never listed. An unknown device whose port placement
  is unknown is left out rather than guessed. Serial numbers are used only for the drive join
  and never reported.
- Telemetry: `hw.peripherals` (optional, zod-validated, at most 32 entries; ids restricted to
  a safe character set). Older agents simply do not send it.
- Demo hosts:
  - the Coral USB Accelerator moved from forge to tiny-01, joined by a Sonoff Zigbee 3.0 Dongle
    Plus on `/dev/ttyUSB0`;
  - forge has an RTL9210 NVMe enclosure (Samsung 990 PRO 1 TB, `sdb`, `/mnt/scratch`);
  - atlas has an APC Smart-UPS 1500 data cable;
  - the other hosts report none and show none.
- Dock (`src/lib/hardware/dock.ts`):
  - every peripheral is drawn at its common product's size: a finned accelerator stick, radio
    sticks (the Zigbee one with its upright antenna), an aluminium SDR, a desk UPS, a key fob,
    a Thunderbolt dock, an eGPU box, an NVMe enclosure / portable drive / flash stick, a serial
    adapter;
  - they stand on a matte shelf (`--scene-hw-dock`) on the side of the case that appears to the
    right of the default camera. The first review put forge's shelf in front of its open side;
    it now stands behind the tower;
  - each device has a hairline link (30 %, 80 % when selected) from the case side to its
    connector;
  - an external drive is drawn as its `drive:` part, so clicking it opens the Storage panel,
    which gains a Connection section (enclosure id, bus and speed, port). Every other peripheral
    is an `ext:` part of the new kind External, with a spec card: type, vendor, vendor / product
    ID, bus and speed, port, and its tty or mount point;
  - a USB accelerator the card classifier also names is listed once.
- Grounding:
  - the Inspector's key light casts a soft shadow: filtered PCF (`shadows="percentage"`;
    `PCFSoftShadowMap` is deprecated in three r182 and would warn), radius 5, intensity 0.55,
    camera fitted to the model, onto a ShadowMaterial floor;
  - each footprint (the case and the shelf) gets a contact shadow from a greyscale `DataTexture`
    falloff; there are no colour strings, and the tint is the `--scene-shadow` token;
  - the frosted X-Ray shell casts nothing. No glow, no post-processing.
- Studio: a "Studio" toggle beside X-Ray / Exploded / Thermal switches the canvas to a neutral
  dark backdrop (`--scene-studio-bg` / `-floor`, the same in both themes) and deepens the floor
  shadow. It is kept in localStorage through `useSyncExternalStore`, as the 3D / 2D mode is.
- Spec change to an existing test: `tests/drives.test.ts` expected every demo drive in a bay.
  The new USB drive stands on the dock by design (`FITS.usb` is empty), so the test now counts
  internal drives and asserts that the external one is not fitted inside the case.
- Tests:
  - `tests/peripherals.test.ts`, 37 tests: classification, merging, drive join, presentation,
    dock placement on every side, geometry above the floor, caching, and the collector against a
    sysfs fixture with a systeminformation mock lacking three functions. It caught two geometry
    bugs before the first screenshot (USB plugs overhanging the shelf, the key fob dipping below
    the floor).
  - e2e: peripherals in the parts list with spec cards (axe, no overflow); the external drive's
    Connection section; nothing on the Pi; the Studio toggle persisting.
- Verification: `./check.sh` passes. Lint, typecheck, Vitest 58 files / 901 tests, build,
  Playwright 202 passed / 30 skipped. Standalone 63 MB.

## M51 — Tasks 79–82: fidelity, the Parts list race, screenshots, visual critique
Commits: `b0d7eed` (tasks 76–78, M50), `c0f9a1e` (79), `3be4a69` (80), `8c6695b` (upload cleanup fix), and the M51 commit itself (81–82).
- 79 Fidelity (`c0f9a1e`):
  - axial fans (tower, NAS, server, mini PC) get seven swept blades, four screw bosses and a hub
    cap. Box shapes take an `rz` turn (bounds, instancing and bevels follow) so blades facing ±z
    can sweep;
  - heatsink fin stacks are 1.5x finer;
  - perforated vents: tower front intake, rear exhaust grille, PSU intake; OptiPlex Micro front
    intake; NAS rear fan grilles;
  - the tower's fan count no longer slices shapes by index; lettering textures use 8x anisotropy;
  - brand safety: silkscreen stays plain model text in OFL fonts on canvas textures. A new test
    fails if `public/` ships any image beyond the app icons. README gains a one-line
    nominative-use note, with a test.
- 80 Parts list race (`3be4a69`):
  - root cause, reproduced by a mutation-recording e2e test: on phones the first client render
    used the phone query's server snapshot (false), so the toggle announced the closed drawer as
    `aria-expanded="true"` until the next render. The helper could read that and skip its click.
    The toggle now omits `aria-expanded` until the viewport is known;
  - the helper waits for a real state, matches "Parts list" exactly (no "Hide parts list"), and
    retries;
  - inspector spec at `--repeat-each=6`: 104 passed / 4 failed before, 120 / 120 after.
- 81 Screenshots and critique:
  - `docs/screenshots/` regenerated from the demo (`SAVE=1 pnpm screenshots`): desktop, mobile,
    Raspberry Pi 5, plus new `rtx-4070-super-xray.png` (forge X-Ray with the card selected),
    `peripherals.png` (tiny-01's dock, light theme) and `desktop-wide.png` (1920x1080). The
    README shows them and `tests/readme.test.ts` checks their sizes;
  - `docs/capture/final.capture.ts`: 13 routes (Rack 3D / 2D, pi-witness normal / exploded /
    thermal, forge X-Ray, tiny-01 dock, Network, Monitors, Files, Docker, Logs, Settings) at
    1280x800, 1920x1080 and 390x844 in dark and light. That is 78 shots, into
    `/tmp/labpal-review/final-sprint/`, reviewed as contact sheets;
  - found and fixed:
    - stage toolbar: with the parts list open at 1280, the "Parts list" button wrapped onto a
      second row. Fit view, then Parts list, now fold to icon buttons on a narrow stage
      (container query). Their accessible names stay;
    - Network map at 1280: the map was wider than its panel, cutting Vaultwarden in half, and
      the Docker network line "172.21.0.0/24 · 4 containers" ran past its box. Node text
      (`nodeLines`) is now clipped to fit a 204 px box; columns are 224 px apart; the map scales
      to fit its panel down to 86 % before it scrolls. Unit test (text inside its box) and e2e
      (no horizontal overflow at 1280) first, both failing before;
    - phones, Thermal view: the temperatures panel covered the bottom of the model. It now has
      a strip under the canvas, and the stage grows to make room. An e2e test that failed first
      checks that the panel sits under the canvas;
  - also checked and left as is: Settings, Files, Docker, Logs and Monitors at all sizes. The
    forge X-Ray in light theme at 1920; the 2D grid; the mobile tab bar.
- 82 Final:
  - two full-suite-only test problems, fixed in the tests, not by loosening them:
    - "renders on demand" counted `gl.clear` calls as frames. Since the soft shadows (task 78),
      each redraw also clears the shadow map, so two telemetry redraws read as 6 frames against
      a limit of 4. It now counts only clears of the canvas framebuffer; the limit is unchanged;
    - the drawer's settle poll (getAnimations) used the 10 s default and timed out once while
      software GL held the main thread; it now waits 30 s, like the rest of the helper;
    - the phone Thermal check measured the `<canvas>` before R3F's resize observer had shrunk
      it; it now polls;
  - one real bug surfaced by the full suite (`8c6695b`) (an unhandled ENOENT in `tests/backup.test.ts`):
    `saveBody` deleted a rejected upload before its write stream had opened the file, so the
    late open recreated it (a stray file in the data directory), or threw unhandled if the
    folder was gone. It now removes the file after the stream closes, and listens for stream
    errors. A failing test came first;
  - `./check.sh` passes: lint, typecheck, Vitest 58 files / 905 tests, build, Playwright 204
    passed / 30 skipped (desktop 1280x800 and mobile 390x844, axe audits, `build.spec`, `layout.spec`),
    `tests/tokens.test.ts` green. Standalone build 63 MB; `e2e/build.spec.ts` passes (no stray
    files). No new dependencies. Not pushed.
- Next: nothing queued in Phase 7.

## M52 — Phase 8: Final cleanup & hardening (tasks 83–89)
Commits: `2fd92ed` (83), `9c618f6` (84), `d5d259c` (85), `9363fea` (86), `1d36f15` (87),
`15fe966` + `0106785` (PartDetails sibling-span fix), and this summary commit (88–89).
- 83 `AGENTS.md` & `GEMINI.md`: kept `AGENTS.md` lean (80 lines), updated package-manager notes
  to reflect `pnpm@10.34.10` via `corepack pnpm` (bare `pnpm` is not shimmed on PATH on this
  host), added Windows host prerequisites, and added `GEMINI.md` (3 lines) delegating directly
  to `@AGENTS.md`.
- 84 True HTTP `404` on invalid dynamic routes: removed `src/app/(app)/loading.tsx` so Next.js
  does not stream HTTP 200 headers before `monitors/[id]/page.tsx` calls `notFound()`; guarded
  `generateMetadata` against invalid numeric IDs; updated `e2e/monitors.spec.ts` to assert HTTP
  `404` on `/monitors/999999` and `/monitors/not-a-number` (verified on desktop & mobile).
- 85 Settings overrides (`bayLayout` & `switchModel`): added nullable `bay_layout` and
  `switch_model` columns to `hosts` (`drizzle/0005_warm_thing.sql`); preserved across telemetry
  ingest; validated via Zod + `switchProfileById` on `PATCH /api/hosts/[id]`; round-tripped in
  config export/import (invalid switch model cleared safely); added `SWITCH_MODEL_OPTIONS` and
  `applyBayLayout` (caps 1U 3.5″ to 4 LFF); updated NAS and tower 3D assemblies for 2.5″ bays;
  included bay form in `assemblyKey` / `buildAssembly` cache key; added Settings UI controls in
  `HostsSection.tsx`; added unit tests (`tests/hardware-registry.test.ts`, `tests/backup.test.ts`)
  and E2E test (`e2e/rack-layout.spec.ts`).
- 86 Authentic RTX 4070 SUPER FE side-edge label: updated `+x` side-edge silkscreen in
  `src/lib/hardware/kit.ts` to `"GeForce RTX"` (matching the real card); kept full model and
  VRAM on the backplate and added `part.sub` (`12 GB`) to the GPU Inspector drawer/spec header
  via `src/lib/hardware/branding.ts` and `src/components/inspector/Parts.tsx` (rendered as
  sibling spans in `.row.gap-1` so `PartDetails` preserves exact `"External"` and avoids strict-
  mode collisions with `<dd>` values). Updated `tests/textures.test.ts` with a brief comment.
- 87 Missing-sensor UI & Windows docs: replaced missing-sensor labels with calm muted
  `"Unavailable on this host"` across `live.ts`, `Parts.tsx`, `Drawer.tsx`, `HostBits.tsx` (no
  longer renders `—°C`), `smart.ts`, `DrivePanel.tsx`, `RackView.tsx`, and `selfcheck.ts` (also
  corrected note claiming `smartmontools` is in the Docker image); updated `tests/live.test.ts`;
  documented Windows prerequisites (Docker Desktop/WSL2, Node 22+, PowerShell 5+, optional
  `smartmontools`) and `corepack pnpm` commands in `README.md`.
- 88 License, trademark & container audit:
  - `LICENSE` is standard MIT (`2026 LabPal contributors`), `package.json` specifies
    `"license": "MIT"`, `README.md` carries the nominative-use disclaimer (`tests/readme.test.ts`),
    and `public/` ships only the app icons, OFL fonts, and model notes (`tests/textures.test.ts`).
  - Zero GPL/AGPL dependencies: `node_modules/.pnpm` has 476 unique packages (MIT 380, Apache-2.0
    37, ISC 23, BSD-3-Clause 16, BSD-2-Clause 7, MPL-2.0 4, OFL-1.1 2, BlueOak-1.0.0 2,
    Python-2.0 1, Unlicense 1, CC-BY-4.0 1, CC0-1.0 1, LGPL-3.0-or-later 1:
    `@img/sharp-libvips-linux-x64@1.3.5`, dynamically-linked optional dep of Apache-2.0 `sharp`);
    `.next/standalone/node_modules/.pnpm` has 61 unique packages (MIT 30, Apache-2.0 11,
    BSD-3-Clause 11, ISC 7, Unlicense 1, LGPL-3.0-or-later 1: `@img/sharp-libvips-linux-x64@1.3.5`).
  - Static container/CI audit: `.nvmrc` (`22.24.0`) matches `Dockerfile`
    (`node:22.24.0-bookworm-slim@sha256:...`); `Dockerfile` and `.github/workflows/ci.yml` both
    use `corepack enable` + `pnpm install --frozen-lockfile`; `Dockerfile` copies
    `.next/standalone`, `.next/static`, `public`, `drizzle` (incl. `0005_warm_thing.sql`), and
    `scripts/peer.mjs`; `docker-compose.yml`, `deploy/socket-proxy.yml` (Compose `!reset` tag),
    `.github/workflows/ci.yml`, and `deploy/tailscale/serve.json` all parse cleanly.
- 89 Verification: `./check.sh` passed — lint, typecheck, Vitest **58 files / 907 tests**,
  production build, Playwright **205 passed / 31 skipped** (desktop `1280x800` and mobile
  `390x844`, axe audits, `e2e/build.spec.ts`, `e2e/layout.spec.ts`), `tests/tokens.test.ts`
  green. Standalone build **63 MB** (only `.next`, `drizzle`, `node_modules`, `package.json`,
  `peer.mjs`, `public`, `server.js`). No new dependencies. Not pushed.
- Next: ready to push and deploy on Linux / Windows / Docker.

## M53 — Phase 9: Real-world Docker deployment polish (tasks 90–93)
Commits: `c30d748` (90), `803fa6f` (91), `3bb77e6` (92), and this summary commit (93).
- 90 One-command `docker compose up -d`: changed `TS_AUTHKEY` in `docker-compose.yml` from
  `${TS_AUTHKEY:?...}` to `${TS_AUTHKEY:-}` so Compose starts with zero env vars when the
  `tailscale` profile is off; mounted `/sys/class/dmi/id:/host/sys/class/dmi/id:ro`,
  `/etc/hostname:/host/etc/hostname:ro`, `/sys/class/hwmon:/host/sys/class/hwmon:ro`, and
  `/var/run/docker.sock:/var/run/docker.sock:ro` by default (container mutating actions remain
  opt-in/off). Retained the three host hardware mounts under `deploy/socket-proxy.yml`. Added
  regression assertions in `tests/boundaries.test.ts`.
- 91 Real hardware, hostname & thermal detection inside Docker:
  - Added `src/server/hosts/hostfs.ts` (`import 'server-only'`, `/*turbopackIgnore: true*/` on
    all runtime paths) with `chassisTypeName` (SMBIOS Type 3 decoder), `readHostName`, and
    `readDmi`.
  - Updated `src/server/hosts/hwmon.ts` to check `/host/sys/class/hwmon` before
    `/sys/class/hwmon` and added `pickCpuTemp` (prefers `coretemp`/`k10temp`/`cpu_thermal`
    package/Tctl/CPU readings, then `acpitz`; ignores NVMe/NIC chips).
  - Updated `src/server/hosts/archetype.ts` (maps Dell OptiPlex models to `minipc` unless
    explicitly `tower`/`mt`/`mini-tower`, matches `embedded` chassis, filters `Docker Container`
    as junk, and falls back to `boardName` when `product_name` is junk even if `sys_vendor` is
    present) and added exact `dell-optiplex-3060-micro` profile in `src/lib/hardware/catalog/minipc.ts`.
  - Updated `src/server/hosts/collector.ts` to prefer `/host/etc/hostname`, `/host/sys/class/dmi/id`,
    and `pickCpuTemp(hw?.temps)`. Added `pickCpuTemp` mock in `tests/telemetry-timeouts.test.ts`.
  - Added `tests/hostfs.test.ts` covering hostname trimming, SMBIOS decoding, DMI/board_name
    fallback, `Dell Inc.` + `OptiPlex 3060` → `minipc` / `dell-optiplex-3060-micro`, `OptiPlex 3060 Tower`
    → `tower`, `Docker Container` filtering, and `pickCpuTemp`.
- 92 Streamlined `/setup`: replaced the 3-step wizard in `src/components/auth/SetupWizard.tsx`
  with a single-page flow showing `Detected: <model> · <type>`, Docker/File hub status, an
  optional **Edit** toggle for Display name and Hardware type, and the admin password fields
  with **Finish setup**. Updated `e2e/setup.spec.ts` and `README.md`.
- 93 Verification: lint ok, typecheck ok, Vitest **59 files / 915 tests passed**, production
  build ok, Playwright full run **204 passed / 31 skipped** (`e2e/setup.spec.ts` and
  `e2e/build.spec.ts` passed; single mobile flake in `e2e/storage.spec.ts:10` where the drawer
  `getAnimations()` 10 s poll timed out under software-GL load — passed **1/1** in 20.2 s on
  immediate rerun). Standalone build **63 MB** (zero stray files). No new dependencies. Not pushed.
- Next: ready to push and redeploy on the Dell OptiPlex 3060 Docker host.

## M54 — Phase 10: Discover & 1-Tap Pair (tasks 94–97)
Commits: `8772491` (94), `2589938` (95), `1d868e6` (96), mobile Rack header fix, and this
summary commit (97).
- 94 LAN device discovery:
  - Added `src/server/discovery/arp.ts` (`import 'server-only'`, `/*turbopackIgnore: true*/`) to
    parse `/host/proc/net/arp` (fallback `/proc/net/arp`), filtering incomplete, loopback,
    link-local, multicast, and zero/broadcast addresses.
  - Added `src/server/discovery/scan.ts` with read-only mDNS (`224.0.0.251:5353`), reverse DNS,
    and fast TCP port probes (`22`, `80`, `443`, `3389`), 3 s cap, `classifyCandidate`, and
    `DEMO_CANDIDATES` (`pi-garage.local`, `media-box.local`, `gateway.lan`).
  - Exposed auth-protected `GET /api/discovery/scan` excluding already-added host IPs.
  - Added `tests/discovery.test.ts`.
- 95 1-tap pairing tokens, scripts & paired ingest:
  - Added `pair_tokens` table (`drizzle/0006_sleepy_miracleman.sql`, indexed on `token_hash` and
    `expires_at`) with SHA-256 hashed 10-minute single-use tokens (`src/server/discovery/pair.ts`).
  - Added `src/server/discovery/scripts.ts` rendering minimal zero-estimate POSIX (`sh -n`
    verified) and PowerShell 5+ hardware reader scripts that POST exact DMI/CPU/RAM/disk/temp
    payloads to `/api/ingest` (with continuous `AGENT_MODE=true` / `peer.mjs` hint).
  - Added auth-protected `POST / GET /api/pair` and rate-limited public `GET /pair/[token]`
    (`?os=windows` for PowerShell), registered in `tests/routes.test.ts`.
  - Extended `ingestSchema` with `archetype: 'auto'` (default, backwards-compatible) and
    optional `chassisType`; updated `POST /api/ingest` to accept valid single-use pairing tokens,
    resolve exact archetype/model on the server, and consume tokens atomically.
  - Added `tests/pair.test.ts`.
- 96 Add Device drawer UI:
  - Added `.drawer-global`, `.drawer-backdrop`, and `.hide-mobile` token-based utilities in
    `src/app/globals.css` (`tests/tokens.test.ts` green).
  - Created `src/components/rack/AddDeviceDrawer.tsx` (auto-scan, Refresh, 1-tap **Add** →
    **Pair & read hardware** with Linux/macOS & PowerShell toggle, **Copy command**, live
    `"Waiting for device…"` → `"Connected · Exact hardware loaded"` polling, and 1-tap
    **Add as monitor** for appliances). Only renders drawer contents when `open` so closed
    drawers never leave `aria-busy="true"` skeletons in the DOM.
  - Wired into `RackView.tsx` (hiding **Add device** and **Network map** while inspecting, and
    folding **Network map** to an icon button on mobile so controls stay on one row clear of the
    bottom sheets) and `HostsSection.tsx`.
  - Added `e2e/discovery.spec.ts` covering discovery, pairing toggle, copy, real `/pair/[token]`
    script fetch + `/api/ingest` live connect transition, and **Add as monitor**.
- 97 Verification: lint ok, typecheck ok, build ok, Vitest **61 files / 924 tests passed**
  (run with `--maxWorkers=2` due to unrelated host load ~21 from headless Godot autotests).
  Full Playwright run passed **205/207** (31 skipped); mobile `storage.spec.ts` (`NAS drive`)
  timed out on the `getAnimations()` 10 s poll under load and passed **1/1** (14.9 s) on rerun.
  Mobile `inspector.spec.ts` (`deep link opens the inspector`) surfaced the wrapped Rack header
  regression; after the compact mobile header fix it passed **1/1** (15.0 s), alongside
  `discovery.spec.ts` + `layout.spec.ts` + `build.spec.ts` (**13/13 passed**, 11 skipped).
  Standalone build **63 MB** (zero stray files). No new dependencies. Not pushed.
- Next: ready to push and try Discover & 1-Tap Pair on the LAN.

## M55 — Phase 11: Short Codes, QR & Zero-SSH Device Join (tasks 98–101)
- 98 Short temporary pairing codes:
  - Added `src/lib/pair-code.ts` (31-char unambiguous alphabet excluding `0/O/1/I/L`,
    case-insensitive + hyphen/space-tolerant `normalizePairCode`, `formatPairCode`).
  - Added `code_hash` column + index to `pair_tokens` (`drizzle/0007_bored_the_fury.sql`).
  - Extended `src/server/discovery/pair.ts` with `generatePairCode`, `findValidPairCode`,
    `consumePairCode`, and cross-lookup in `findValidPairToken` (10 min TTL, single-use atomic
    consumption, constant-time `timingSafeEqual` hash checks).
  - Extracted shared `resolvePairServerUrl` / `buildPairScriptResponse` in
    `src/server/discovery/scripts.ts`; refactored `GET /pair/[token]` and added rate-limited
    short alias `GET /p/[code]` (`?os=windows` for PowerShell).
- 99 Zero-SSH browser/phone linking:
  - Added pure browser device classifier (`src/lib/browser-device.ts`: iPhone, iPad incl.
    `MacIntel` + touch, Android phone/tablet + high-entropy Client Hints, ChromeOS, macOS,
    Windows, Linux).
  - Added `browserPairSchema` and rate-limited, body-capped `POST /api/pair/browser`
    (registered in `tests/routes.test.ts`).
  - Added mobile-first `/join` and `/join/[code]` pages backed by
    `src/components/pair/JoinDeviceView.tsx` (hydration-safe fact detection, pre-filled
    formatted code, optional custom display name, single **Link this device** button, `<Link />`
    navigation).
- 100 QR code & HTTP LAN clipboard fallback:
  - Added pure-TS ISO/IEC 18004 QR encoder (`src/lib/qr.ts`, Versions 1–10, Byte mode, EC
    Level M, full 4-rule mask scoring) and inline SVG `<QrCode />` component
    (`src/components/pair/QrCode.tsx`) using `--qr-bg`/`--qr-fg` tokens in `globals.css`.
  - Updated `AddDeviceDrawer.tsx` with inline QR pointing to `<origin>/join/<code>`, large
    monospace code (`ABC-DEF`), 1 s countdown timer, and short `/p/<code>` copyable commands.
  - Added off-screen `<textarea>` + `focus({ preventScroll: true })` + `execCommand('copy')`
    fallback in `useCopy()` (`src/components/client.ts`) for plain `http://` LAN URLs.
- 101 Verification: lint ok, typecheck ok, Vitest **62 files / 932 tests passed** (incl.
  `tests/qr.test.ts` GF(256) RS zero-syndrome round-trip across Versions 1–10, expanded
  `tests/pair.test.ts`, `tests/tokens.test.ts`, `tests/routes.test.ts`). Playwright specs
  (`e2e/discovery.spec.ts`, `e2e/join.spec.ts`) updated/added and run in full `./check.sh`
  at the end of Phase 12. No new dependencies. Not pushed.

## M56 — Phase 12: Refactor & Edge-Case Audit Summary (tasks 102–105)
Commits: `c9ec402` (Phase 11), `e36b3d2` (edge-case hardening), `963e21a` (refactor & dead-code
cleanup), and this docs commit.
- Edge cases hardened (`e36b3d2`):
  - **SQLite hygiene:** confirmed `openDb` enables `journal_mode = WAL`, `busy_timeout = 5000`,
    and `foreign_keys = ON` (regression test in `tests/db.test.ts`); extracted `prunePairTokens`
    and wired it into the hourly `sweep()` job in `src/server/runtime.ts`.
  - **Proxy/LAN origin safety:** hardened `resolvePairServerUrl` to parse RFC 7239 `Forwarded`
    and `X-Forwarded-Proto`/`Host`, validate hosts strictly, strip default `:80`/`:443`, and
    substitute a LAN IPv4 for `0.0.0.0`; returned `serverUrl` from `POST /api/pair` and added a
    calm localhost hint in `AddDeviceDrawer.tsx`.
  - **Dirty DMI & shell escaping:** expanded `JUNK` and added `cleanDmi` (strips NUL/control
    chars and OEM placeholders) across `archetype.ts`, `hostfs.ts`, `collector.ts`, and
    `/api/ingest` (no longer restores junk models). Hardened POSIX `json_esc` + `clean_dmi`
    (verified by executing extracted functions in `sh` with quotes, backslashes, `$(id)`,
    newlines, control chars, and OEM junk) and added PowerShell null-guards + `Win32_BaseBoard`
    fallback.
  - **Stale one-shot devices:** added optional `snapshot` boolean to `Telemetry`, `HostView`,
    and `telemetrySchema` (set on one-shot pairing ingest & `/api/pair/browser`, cleared on
    permanent agent pushes). Updated `hostStatus` so stale snapshots stay `'up'` (degrading if a
    linked monitor is down) and display `"Snapshot · Last seen …"` calmly in `Drawer.tsx`,
    `HostBits.tsx`, and `RackView.tsx`.
- Refactor & dead-code sweep (`963e21a`):
  - Extracted `src/components/rack/webgl.tsx` (`SceneBoundary`, `useWebglAvailable`,
    `useRackMode`, `useStudioBackdrop`, shared `bindWebglContextLoss` with listener cleanup and
    `webglcontextrestored` reset). Wired into `Scene.tsx`, `Inspector.tsx`, and `RackView.tsx`
    with a one-click **Retry 3D** action on transient context loss.
  - Decomposed `AddDeviceDrawer.tsx` into `buildMonitorPayload`, `isLocalhostOrigin`,
    `DiscoveredList`, and `PairPanel`.
  - Un-exported module-internal helpers (`MiniStats`, `toJsonRows`, `parseConfigFile`,
    `kindLabel`, `matchText`, `PartDetails`, `PartsList`). Audited all API routes: zero raw
    `req.json()` calls, all mutating handlers validated and guarded (verified via
    `tests/routes.test.ts`).
- Verification: `lint` ok, `typecheck` ok, Vitest **62 files / 938 tests passed**, production
  build ok (**64 MB** standalone, zero stray files). Full Playwright + Axe run passed **209/211**
  (31 skipped); the only failures were strict-mode `getByLabel('Pairing code')` in the new
  `e2e/discovery.spec.ts` (desktop & mobile), fixed with `{ exact: true }` and rerun **2/2
  passed** (12.3 s). No new dependencies. Not pushed.
- Next: ready to push and test short-code/QR pairing and `/join` on LAN devices.

## M57 — Factual host status reasons & legacy single-sample detection (task 106)
- Added pure helper `hostStatusInfo` (`src/lib/host-status.ts`) returning `{ kind, badge, reason }`:
  - Explicit `snapshot: true` hosts: `Snapshot · Last seen <relative> (one-time pair, no live agent)`.
  - Legacy agent hosts paired before `snapshot: true` with only 1 sample (`lastSeen === createdAt`):
    treated calmly as `Snapshot` past `HOST_STALE_MS` with
    `Snapshot · Last seen <relative> (single sample received, no live agent)`.
  - Down regular/agent hosts: `No telemetry for <duration> · Last seen <time>` (UTC before
    hydration, local after) or `No telemetry received yet` when `lastSeen === 0`.
  - Healthy `up` and `degraded` hosts keep `reason: null`.
- Extended `HostView` (`singleSample?`), `hostStatus` (`opts?.singleSample`), and `listHosts`
  (`src/server/queries.ts`).
- Surfaced the reason line cleanly using existing matte hairline tokens (`xsmall muted break`) in
  `Drawer.tsx` (plus `Single telemetry sample` in the `Source` row), `HostBits.tsx` (`CardGrid`),
  and `RackView.tsx` (Devices list, dropping `% cpu` on `unknown`/`down` rows).
- Verification: added `tests/host-status.test.ts`; full `./check.sh` passed — `lint` ok,
  `typecheck` ok, Vitest **63 files / 944 tests passed**, build ok, Playwright + Axe
  **211 passed / 31 skipped**. No new dependencies. Not pushed.

## M58 — Docker `ping` `spawn EPERM` fix (task 107)
- Root cause: Debian Bookworm's `iputils-ping` sets `cap_net_raw=ep` file capability on
  `/usr/bin/ping`; under `cap_drop: [ALL]` in `docker-compose.yml`, Linux rejects `execve()` with
  `-EPERM` before `ping` starts.
- Fix: `Dockerfile` strips file capabilities (`setcap -r /usr/bin/ping || true`) and reinstalls
  `/usr/bin/ping` as plain `0755` so unprivileged ICMP sockets work via
  `net.ipv4.ping_group_range=0 2147483647` without adding `cap_add`. Added an explicit `EPERM`
  diagnostic in `src/server/monitor/checks/ping.ts` and a regression assertion in
  `tests/boundaries.test.ts`.

## M59 — Phase 13: Notification Pinging/Pinning & Upgraded File Transfers (tasks 108–112)
- **Web Push:** auto-generated P-256 VAPID keys in SQLite settings (zero `NEXT_PUBLIC_`), pure Node
  RFC 8292 ES256 JWT + RFC 8291 `aes128gcm` encryption (`src/server/push/webpush.ts`, auto-prune
  on 404/410, demo sim), `/api/push/{subscribe,unsubscribe,test}`, service worker (`public/sw.js`
  with `Service-Worker-Allowed: /` and `Cache-Control: no-cache`), Settings → Alerts
  `PushSection.tsx`.
- **In-App Inbox & Pinning:** `inbox_notifications` table (`drizzle/0008_narrow_shadowcat.sql`),
  `/api/inbox*`, `NotificationInbox.tsx` (unread trigger, drawer with All/Unread/Pinned filters,
  Mark all read, Pin/Unpin, Dismiss, and top pinned banner). Wired into monitor alerts, host
  offline detection, and scheduled pruning.
- **Upgraded `/files`:** multi-file & nested folder drag-and-drop (`ensureDirs`), persistent
  bottom-right collapsible `TransferTray` across client navigation (`TransferContext.tsx`) with
  progress, speed (MB/s), cancel/retry and resumable chunk check (`GET /api/files/upload/[id]`),
  multi-select checkboxes + bulk bar (Download as ZIP, Move, Delete), and pure-TS streaming
  `DeflateRaw` `/api/files/download-zip` (`fs.realpath`-jailed, attachment + `nosniff`).
- Fixed during verification: `CryptoJsonWebKey` type import in `webpush.ts`, `webkitGetAsEntry`
  cast in `FilesView.tsx`, `NotificationTrigger` accessible name (`label-content-name-mismatch`),
  dropped redundant `role="status"` on `PinnedBanner` so landmark `region` works, and
  URL-settle/drawer-close waits in `e2e/inbox-transfers.spec.ts`.
- Verification: `lint` ok, `typecheck` ok, Vitest **66 files / 954 tests passed**, build ok,
  targeted Playwright + Axe green (`setup` 12/12, `files` 8/8, `notifications` 4/4,
  `inbox-transfers` 4/4 serial). No new dependencies. Not pushed.

## M60 — Phase 14: Universal 3D Realism, Shading & Internal Component Fidelity (tasks 113–118)
- **Shared studio PBR rig (`src/components/rack/studio.tsx`):** `STUDIO_GL_OPTIONS`
  (`ACESFilmicToneMapping`, exposure `1.04`, `shadows="percentage"` avoiding Three r182's
  deprecated `PCFSoftShadowMap` warning), lightweight 6-panel procedural studio softbox PMREM
  (deferred 60 ms so rapid 3D↔2D unmounts cancel cleanly, zero hex/rgb literals, full GPU
  disposal), balanced 3-point lighting rig (warm-neutral shadow-casting key, cool rear-left rim,
  soft fill + hemisphere), `ContactShadowPlanes`, LRU-disposed `bevelGeometry`. Wired into both
  `Scene.tsx` and `Inspector.tsx`, with tightened `Fit view` framing for 1–3 devices.
- **High-detail Rack overview chassis (`geometry.ts`, `Scene.tsx`):** upgraded all archetypes
  (`sbc`, `minipc`, `nas`, `tower`, `rack1u`, `rack2u`, `rack4u`, `switch`, and generic fallback)
  with beveled enclosures, perimeter bezel/panel seams, grounded rubber feet / machined rack ears,
  metallic port collars + USB-3 accents, multi-slat intake grilles, drive-bay latches, machined
  power button rings, rear I/O collars, collar-ringed translucent LED lenses, and dynamic
  `frontBadgeText` silkscreen badges from detected model/name (never hardcoded). Added
  `tests/geometry.test.ts`.
- **Internal X-Ray fidelity (`finish.ts`, `Inspector.tsx`, `src/lib/hardware/**`):** added
  `--scene-hw-pcb-blue` token (`globals.css`, `shapes.ts`); built 512×512 synchronized procedural
  PCB albedo + roughness + bump maps (FR-4 weave, differential traces, vias, SMD pads,
  pixel-aligned `vMapUv` box projection, strictly from `SceneColors`) with distinct green (`pcb`),
  charcoal (`board`), and blue (`pcbBlue`) solder masks; added conditional `ramModules` slot
  population (`branding.ts`, `devices.ts`, `server.ts`, `tower.ts`); upgraded `genericAssembly`;
  increased instanced micro-detail (`kit.ts` gold edge fingers, clips, copper heatpipes, `fanY`
  axial fans, compression fittings; `devices.ts` VRM banks, CMOS battery, 14-blade centrifugal
  blower; `rpi5.ts` SMD copper caps & crystal cans; `tower.ts` anodized VRM/PCH heatsinks, chokes,
  caps, ATX/EPS headers, CMOS battery; `server.ts` VRM rows & copper base).
- **Devices sidebar polish:** added `shortReason` to `hostStatusInfo` (`src/lib/host-status.ts`)
  so `RackView.tsx`'s right `Devices` list shows a crisp single-line `Snapshot · <relative>`
  subtitle while `Drawer.tsx` retains the full explanation. Updated `tests/host-status.test.ts`.
- **Visual self-critique loop (`/tmp/labpal-review/`, 22 screenshots):**
  - Inspected Rack Overview (`1280x800` & `1920x1080`, dark + light) and all 6 Inspector
    archetypes (`sbc`, `minipc`, `nas`, `tower`, `rack2u`, `switch` — normal, Exploded, Thermal).
  - Caught & fixed: (1) `InstancedMesh` disappearing when toggling **Thermal** view (switched
    `material={material}` out of `args`), (2) tower side-panel seam rendered as a solid black
    rectangle (replaced with 4-edge hairline perimeter frame), (3) dark `ventBacks` slabs on top
    of `minipc`/`sbc` (replaced with clean louver slots on brushed aluminum lids), (4) mottled
    copper traces on dark charcoal `board` (toned down islands and used cool metal traces), and
    (5) software-WebGL mount/compile speed (256×256 grain noise, `1024` shadow map / `blurSamples = 6`,
    6-panel softbox PMREM deferred 60 ms, standard UVs on `Scene.tsx`, tuned `MeshStandardMaterial`
    frosted X-Ray shell).
  - Re-captured & re-inspected: all 22 screenshots crisp with **zero console warnings/errors**.
- **Verification:** `lint` ok, `typecheck` ok, Vitest **67 files / 956 tests passed**, build ok,
  Playwright + Axe green (`212/215` in full run; after optimizations, `edge.spec.ts` desktop
  **10.7s** + mobile green, `inspector.spec.ts` desktop **100%** green incl. idle-frame check
  **24.9s**, remaining 2 mobile 2× DPR tests **2/2** green serially at 40.2s & 48.9s). No new
  dependencies. Not pushed.

## M61 — Phase 15: Full-App Performance, Frame Budget & Zero-Stutter Audit (tasks 119–123)
Commits: `e3627c7` (Milestone 1), `4ffbe7a` (Milestone 2), `adf5dc0` (Milestone 3), and this
Milestone 4 verification + docs commit.
- **Data fetching, polling, SQLite indexes & zero-waterfall SSR (`e3627c7`):**
  - Client `src/components/client.ts`: `inflightGet` concurrent request deduplication, bounded
    LRU `getCache` (64 entries), `invalidateGetCache` on mutations, raw-payload bail-out in
    `usePoll` (0 wasted re-renders when payload is unchanged), visibility-aware `setTimeout`
    polling with exponential error backoff (capped 60 s), visibility-aware `useNow`, and
    visibility-aware pairing poll in `AddDeviceDrawer.tsx`.
  - Docker & SSR: added `listNames()` on `DockerProvider` (`RealDocker` + `DemoDocker`) so
    `monitorFormOptions` never triggers per-container `.stats()` calls; cached `available()` 5 s,
    deduped `list()` with concurrency cap 6; single-row `generateMetadata` in
    `monitors/[id]/page.tsx`; `inboxSummary` + `?summary=1` + SSR `initialInbox` (polls summary
    when closed, memoized context value); shared `settingsData(db)` + SSR initial data on
    `/settings`, `/logs`, and `/files`.
  - SQLite & I/O: added composite indexes (`drizzle/0009_nappy_psylocke.sql`:
    `events_source_ts`, `events_level_ts`, `notifications_outcome_ts`, `monitors_host`,
    `monitors_public_enabled`); single-pass `countsWindows` rollup for d1/d7/d30; `?compact=1`
    on `GET /api/monitors` (omits raw `beats` while keeping `spark` + uptime); O(M) `listHosts`
    map + indexed per-host `host_metrics` query; parallel batched `listDir` (calling
    `resolveSafe` on child entries only when `d.isSymbolicLink()`). Verified via
    `tests/perf-queries.test.ts` (`EXPLAIN QUERY PLAN`, compact parity, `RealDocker` caching).
- **Zero-stutter 3D & Inspector transitions (`4ffbe7a`):**
  - Pure time-clamped `src/lib/camera-glide.ts` (`cubicEaseOut`, `MAX_GLIDE_DT = 0.05`,
    instant snap for `prefers-reduced-motion`) + `tests/camera-glide.test.ts`, wired into both
    `CameraRig` and `InspectRig` yielding immediately to `OrbitControls` `start`, `pointerdown`,
    `wheel`, and `Escape`, and pausing when `document.visibilityState === 'hidden'`.
  - Shared GPU caches across views: singleton unit geometries (`UNIT_BOX_GEO`, `UNIT_CYL_16_GEO`,
    `UNIT_CYL_28_GEO`), per-renderer `WeakMap` PMREM cache with `disposeStudioEnv(gl)` on unmount
    / context loss, LRU material caches (`cachedFinishMaterial`, `cachedFrostedMaterial`), 60 s
    grace window on `createTextureCache`, `dispose={null}` on meshes using shared/cached
    resources, and persistent `StageCanvas.tsx` preserving the single WebGL `<canvas>` across
    Rack ↔ Inspector via `CameraProjectionSync` (`get().camera`).
  - Fixed SSR timezone/hydration mismatches surfaced by the new SSR initial data in
    `LogsView.tsx` (`<LocalTime>`), `FilesView.tsx` (`<LocalTime>`), `HostsSection.tsx`
    (`serverNow` from `rackData(db)`), `QuietSection.tsx` (`useHydrated()` + `useNow`), and
    `AgentSection.tsx` (`useHydrated()`).
- **Frame budget, render discipline, list windowing & compositor-only motion (`adf5dc0`):**
  - `React.memo` on charts, `PowerPanel`, `HostDrawer`, `CardGrid`, `PartsDrawer`, `PartsGrid`,
    `DevicesList`, `SceneContent`, `InspectorContent`, `ShapeInstances`, `PrintedText`,
    `MonitorRow`, `FileRow`, `ContainerRow`, `EventRow`/`IncidentRow`/`NotificationRow`,
    `MapNode`/`TopologyMap`; pushed `useNow` down to Rack leaf components so 5 s ticks never
    re-render `StageCanvas`.
  - `startTransition` and `useDeferredValue` across Rack/Monitors/Palette/Files/Docker/Logs/
    Topology; `AbortController` on stale `/api/files/list` and `/api/files/search` requests;
    cap-rendered long file/container lists (150/100 chunks + `IntersectionObserver`); rAF-batched
    virtualized Docker SSE `LogsDialog` (<= 120 visible spans even at 2,000 buffered lines);
    memoized `mergeNewest` in `usePaged`; `content-visibility: auto` (`.cv-row`, `.cv-row-sm`).
  - Compositor-only `transform`/`opacity` on `.progress > span`, `.meter > span`, and drawers
    (`contain: layout style`); switched `.main` to `flex-direction: column` so mobile
    `PinnedBanner` never stretches to `1fr` or causes CLS.
- **Verification & profiling:**
  - Added `e2e/performance.spec.ts` (desktop `1280x800` + mobile `390x844`: route-to-route
    navigation timing with strict `< 3000 ms` non-3D hops and `< 10000 ms` WebGL `Rack` hops,
    CLS `< 0.05`, persistent `<canvas>` element identity across Rack ↔ Inspector ↔ Rack,
    reduced-motion snap, monitor filter & palette typing responsiveness, bounded Docker log DOM)
    and extended `e2e/stress.spec.ts` (400+ incident long-list scroll sweep + 60-monitor filter).
  - Full `./check.sh`: `lint` ok, `typecheck` ok, `test` ok (incl. `tokens.test.ts`,
    `perf-queries.test.ts`, `camera-glide.test.ts`), `build` ok (**64 MB** standalone, zero stray
    files), Playwright + Axe **222/223** passed (`e2e/performance.spec.ts` desktop+mobile 100%
    green, `stress-desktop` 7.3s & `stress-mobile` 7.6s 100% green, zero console warnings/errors,
    zero Axe violations). The single transient `inspector.spec.ts:134` 5-vs-4 idle frame reading
    under 2-worker SwiftShader load passed **3/3** on `--repeat-each=3` (14.0s, 15.1s, 16.6s).
  - Trace profiling note for future work: `Rack`'s 1024×1024 `shadows="percentage"` shadow map
    still redraws on every frame of camera glides/orbits even though rack geometry is static;
    freezing `gl.shadowMap.autoUpdate = false` when only the camera moves would cut software-GL
    glide cost further. No new dependencies. Not pushed.

## M62 — Phase 16: Upload Destination Picker (tasks 124–127)
- **Accessible Destinations API & allowlist:**
  - Pure shared helpers in `src/lib/destinations.ts` (`parseStorageRootsEnv` with labels,
    case-insensitive `:ro`/`:rw` suffixes, Windows drive letter safety, relative-path rejection,
    and deterministic deduplicated slug IDs; `formatDestinationPath`; `destinationBlockReason`;
    `pushRecentDestination`).
  - `src/server/env.ts`: added `storageRootsRaw` (`STORAGE_ROOTS`) and `storageDockDir`
    (`STORAGE_DOCK_DIR`, defaulting to `null` instead of `''` to prevent Turbopack from tracing
    the project root).
  - `src/server/files/destinations.ts`: server-assigned allowlist combining primary
    `STORAGE_ROOT`, configured `STORAGE_ROOTS`, auto-discovered `STORAGE_DOCK_DIR` mount
    subdirectories (excluding hidden entries, escaping symlinks, and dangling/looping links via
    `fs.realpathSync`), and demo USB dock mounts (`demo-usb-nvme` writable, `demo-usb-archive`
    read-only, `demo-usb-bay2` unmounted). Live `statfsSync` free/total bytes and `accessSync`
    writability probing. All `fs.*` / `path.*` calls carry `/*turbopackIgnore: true*/`.
  - Extended `src/server/files/ops.ts` (`EROFS` → 403), `src/server/files/uploads.ts` (optional
    `resolveRoot` callback, `rootId` in upload metadata validated at both `init` and `complete`,
    preserving exact `{ path, size }` return value for `tests/uploads.test.ts`), and
    `src/server/runtime.ts`.
  - Added session-guarded `GET /api/files/destinations`; added optional `root` parameter to
    `list`, `search`, `raw`, `op`, `bulk`, `download-zip`, and `upload` routes; updated
    `src/app/(app)/files/page.tsx` to pass SSR `initial` + `initialDestinations`.
- **Destination Picker UI & Transfer Tray:**
  - Added `src/components/files/recent.ts` (hydration-safe `useSyncExternalStore` +
    `localStorage` recent paths) and `src/components/files/UploadDestinationDialog.tsx`
    (accessible places with free/read-only/unmounted icon+text status, recent paths, folder
    browser, inline folder creation, `files`/`folder`/`confirm`/`retarget` modes, mounted in
    `Shell.tsx` so it works even when the tray is empty).
  - Updated `FilesView.tsx` (accessible places bar, `Upload to…` selector, dropzone opens
    picker in `confirm` mode, inline read-only/unmounted notices, disabled write controls on
    non-writable roots, preserved `data-testid="file-input"`), `dialogs.tsx`, `paths.ts`,
    `TransferContext.tsx` (narrowed `409` conflict check to `/exists/i` so unmounted `409`
    offers `Retry` + `Change destination`), `TransferTray.tsx` (explicit `To:` destination path
    line, upload-to trigger, `Change destination` on errors), and `globals.css` (matte
    token-only styles, horizontal-scrolling mobile `.places-bar`, and
    `.shell:has(.transfer-tray) .main` mobile bottom padding so rows stay clickable while the
    tray is open).
- **Compose & docs:** documented `STORAGE_ROOTS`, `STORAGE_DOCK_DIR`, read-write vs `:ro`
  USB dock bind mounts, unprivileged `labpal` UID/GID ownership, and `/etc/fstab` `nofail` notes
  in `docker-compose.yml`, `.env.example`, `README.md`, and `SECURITY.md` while keeping default
  `docker compose up -d` zero-config.
- **Bugs caught & fixed during verification:**
  - Turbopack file-tracing regression (`148M` standalone with stray files) traced to
    `storageDockDir` defaulting to `''` and unmarked `fs.*` calls in `destinations.ts`; fixed
    to `61M` (`65M` prepared standalone with `public/` + `peer.mjs`), zero stray files.
  - Two ESLint warnings (`useMemo` for `destinations` in `FilesView.tsx`, removed
    `aria-selected` from `<button>` in `UploadDestinationDialog.tsx`).
  - Mobile `390x844` overlap where the open `Uploads` tray intercepted clicks on bottom file
    rows (`e2e/files.spec.ts:13`); fixed with `.shell:has(.transfer-tray) .main` padding and
    compact mobile `.places-bar`.
- **Verification:** `lint` ok, `typecheck` ok, Vitest **70 files / 972 tests passed** (incl.
  `tests/destinations.test.ts`, `tests/tokens.test.ts`, `tests/boundaries.test.ts`,
  `tests/routes.test.ts`, `tests/readme.test.ts`), `build` ok (`61M` standalone, `65M`
  prepared). Full E2E run: **219/225 passed** (incl. `upload-destinations.spec.ts` desktop +
  mobile, `build.spec.ts`, `setup.spec.ts`, `inbox-transfers.spec.ts`); after the mobile tray
  padding fix, all 6 affected/failed specs + `build.spec.ts` passed **52/53** (incl.
  `files.spec.ts` mobile, `upload-destinations.spec.ts` desktop + mobile, `inspector.spec.ts`,
  `performance.spec.ts`, `palette.spec.ts`) and desktop `files.spec.ts` passed **4/4** on
  single-worker rerun after a transient Chromium `Target crashed` flake. Zero console/Axe
  errors. No new dependencies. Not pushed.



# TASKS — ordered. Tick only after ./check.sh (relevant steps) passes + commit.

## Phase A — Build
- [x] 0. Bootstrap: AGENTS.md, CLAUDE.md, requirements, check.sh, TASKS.md, dev log, deps
- [x] 1. Config: tsconfig, next.config, eslint, vitest, playwright; design tokens + fonts in globals.css
- [x] 2. DB: Drizzle schema, migrations, globalThis db handle, schema test
- [x] 3. Auth + setup state: scrypt password, signed session, requireAuth helpers, tests
- [x] 4. App shell: desktop sidebar, mobile 5-tab bottom nav, theme toggle, status badge, icons
- [x] 5. Files: path jail, list/search/preview/download/rename/move/delete/mkdir, chunked upload + tests
- [x] 6. Files UI: browser, breadcrumbs, search, preview dialog, upload progress, empty/error states
- [x] 7. Monitor engine: checks (http/tcp/ping/dns/docker), retry state, uptime math, maintenance, incidents + tests
- [x] 8. Scheduler: in-process, no overlap, resync, started in instrumentation.ts + tests
- [x] 9. Notifications: Discord/Slack/Telegram/ntfy/webhook dispatch, Test Alert + tests (mocked fetch)
- [x] 10. Monitors UI: list, sparklines, 24h/7d/30d, create/edit/delete, detail, incidents, maintenance, channels
- [x] 11. Public /status page
- [x] 12. Hosts: local collector (systeminformation), archetype detection, /api/ingest, agent mode + tests
- [x] 13. Docker: list + stats, live logs (SSE), opt-in start/stop/restart/prune, unavailable state
- [x] 14. 3D view: archetypes, rack frame, instanced LEDs/vents/ports, thermal tint, link LED, focus + drawer
- [x] 15. 2D card-grid fallback (1 tap + no-WebGL auto) and accessible device list
- [x] 16. Setup wizard (first run) + login page
- [x] 17. Demo mode: seeded homelab, simulated telemetry/monitors/incidents/docker, sample files
- [x] 18. Logs page: event log + incident log, filters
- [x] 19. Settings: hosts/rack, alert channels, docker actions toggle, ingest token, password
- [x] 20. PWA manifest + icons
- [x] 21. Packaging: Dockerfile, docker-compose (+tailscale profile), CI, LICENSE, CONTRIBUTING, SECURITY, README
- [x] 22. Playwright E2E desktop+mobile: 3D/no console errors, monitor create, upload/download, axe, mobile overflow, every control clicked

## Phase B — Overnight UI/UX polish (non-destructive; see brief in development_log.md)
- [x] 23. Safety commit; screenshot every route/tab desktop+mobile to /tmp/labpal-review/
- [x] 24. Score each screenshot 1–5 (calm, spacing, contrast, mobile ergonomics); list fixes
- [x] 25. Focused polish commits per view (<4 scores first); re-screenshot after each
- [x] 26. Verify loading/empty/error states per view; tokens-only check (no ad-hoc hex in components)
- [x] 27. Full ./check.sh; Overnight Polish Summary in development_log.md; final commit

## Phase 2 — Hardening & Power Features (v1.5)
Each item: `./check.sh` green (lint, typecheck, vitest, build, Playwright + axe, desktop + mobile),
dev-log entry, local commit. No new dependencies.
- [x] 28. Command palette: Ctrl+K / Cmd+K plus a visible trigger (sidebar, mobile top bar); jumps to
      routes, devices, monitors, containers, files. Combobox a11y (listbox, active descendant,
      arrows/Enter/Esc). Pure ranker + tests. Deep links: `/?device=`, `/docker?logs=`,
      `/files?path=&open=`. E2E desktop + mobile + axe.
- [x] 29. Backup & export: consistent SQLite snapshot download + validated restore; config JSON
      export/import (monitors, channels, maintenance, racks, host placement, settings); Uptime Kuma
      backup JSON import (type mapping, skipped list with reasons); CSV/JSON export of monitors,
      incidents, events (CSV formula-injection safe). Settings "Backup" section. Tests + E2E.
- [x] 30. Rack layout: server-side slot validation (fits the rack, no overlap); rack editor in
      Settings (slot map, assign, move up/down, unassign for 1U/2U/4U); 10″/19″ toggle per rack;
      3D camera presets Front / Rear / Iso. Tests + E2E.
- [x] 31. Public /status: custom title + description; incident notes (admin-edited, shown publicly);
      RSS feed `/status/rss.xml`; SVG uptime badge `/api/badge/[monitorId]` (public monitors only,
      status and uptime styles). Tests + E2E.
- [x] 32. Security audit: jail fuzz (dangling and looping symlinks, encoded `../`, null bytes,
      backslashes, overlong names); route-table test (every mutating handler guarded, explicit
      public allowlist); Sec-Fetch-Site CSRF check; spoof-resistant rate limiting on login and
      `/api/ingest`; ingest body size cap. Findings in SECURITY.md + dev log.
- [x] 33. Stress + pagination: cursor pagination for incidents and events (API + UI); 60 monitors,
      1,200 incidents, 5,000 events seeded into a separate test instance; E2E zero overflow, zero
      axe violations, pagination walks every page; query-time budget for monitor list at 30 days
      of heartbeats.
- [x] 34. v1.5 wrap-up: version 1.5.0, README/SECURITY/CONTRIBUTING updates, full `./check.sh`,
      Phase 2 summary in development_log.md.

## Phase 2 — Hardware-Aware 3D Inspector ("X-Ray Mode")
Order of work: 30 → 35–41 → 42–45 → 31–34 (30 and the Inspector both rework the scene and camera).
No new dependencies: glTF via three's own `GLTFLoader` + R3F `useLoader` (drei is not installed).
New scene colours (PCB, copper, solder mask) are `--scene-*` tokens in globals.css.
- [x] 35. Hardware registry + matcher (`src/lib/hardware/registry.ts`): profiles for Raspberry Pi 5/4,
      Dell PowerEdge R740/R640, UniFi USW-24-PoE, Synology DS923+, OptiPlex Micro, and generic
      SBC / mini-PC / NAS / tower / 1U / 2U / 4U / switch; fallback exact model → series → class;
      each profile lists its parts (id, kind, label, static specs). Tests.
- [x] 36. Inspector shell: "Inspect hardware" in the device drawer; own on-demand canvas with a
      smooth camera move in, free orbit/pan/zoom, "Back to rack" + Esc; drawer Parts list (2D,
      keyboard + screen reader) and part details. E2E + axe, no mobile overflow.
- [x] 37. Raspberry Pi 5 procedural board: PCB with canvas silkscreen, BCM2712 + heatspreader (thermal
      tint), RP1, LPDDR4X, DA9091 PMIC, 40-pin GPIO (instanced), USB 3.0 ×2 / 2.0 ×2, GbE,
      2× micro-HDMI, PCIe FFC, fan header, mounting holes. Hover/click part picking, matte outline.
- [x] 38. Procedural assemblies for the other classes: 1U/2U server (lid off: CPUs + heatsinks,
      DIMMs, fans, PSUs, bays), switch (RJ45 + SFP, PoE), mini-PC, NAS (bays), tower (GPU, PSU, drives).
- [x] 39. Live telemetry per part: CPU (model, cores, clock, load, temperature + tint), RAM (type,
      speed, used/free), NIC (link speed, IP, RX/TX, port LEDs), power/cooling when available,
      expansion (pinout, interface). Telemetry schema extended compatibly (collector, ingest, demo).
- [x] 40. Openly licensed glTF assets: search CC0 / CC-BY / MIT models, verify each license at the
      source, optimise, lazy-load with skeleton + procedural fallback, `public/models/LICENSES.md`.
      Where none qualifies, record that and keep the procedural model. Outcome: none qualified
      (see `public/models/LICENSES.md`); all Inspector models are procedural.
- [x] 41. Inspector verification: screenshots in `/tmp/labpal-review/` (Pi 5 zoomed in, CPU part
      clicked; desktop + mobile), idle frameloop check, full `./check.sh`.

## Phase 2 — Storage Inspector
Pure join/scan logic in `src/lib/hardware/storage.ts`; systeminformation and fs access in `src/server/`.
- [x] 42. Drive discovery: `diskLayout()` + `blockDevices()` + `fsSize()` joined into drives →
      partitions, labels, mounts, RAID members, used/free; demo drives (Pi microSD + NVMe HAT,
      NAS 4× 3.5″ HDD, servers dual NVMe boot + bulk HDD); agents push it. Tests for the mapping.
- [x] 43. Read-only top-level folder scan per mount: bounded depth, entries and time; one
      filesystem; never /proc, /sys, /dev or other pseudo filesystems; no symlinks; categories
      (Docker, media, backups, OS, File hub); cached. Tests.
- [x] 44. S.M.A.R.T.: optional `smartctl` via `execFile` (validated device path, timeout); shows
      "S.M.A.R.T. unavailable" when missing or not permitted. Tests with a mocked runner.
- [x] 45. 3D drive models (M.2 NVMe, 2.5″ SATA SSD, 3.5″ HDD in caddy with LED, microSD) in the
      Inspector; clickable bays + Parts list entries; Storage panel (model, brand, interface,
      serial masked with reveal, capacity, temp/health, used/free bar, mounts, breakdown, "Open
      in Files" when under STORAGE_ROOT). E2E + axe desktop + mobile.

## Phase 3 — Security Hardening, Refactor & Edge-Case Audit
Commit after each passing milestone; dev log entry each; final "Security & Refactor Summary".
- [x] 46. Dependencies and build: `pnpm audit --prod` clean (record), `next` at latest stable,
      Docker base image pinned by version and digest (latest Node 22 security release), CI on the
      same Node; `import 'server-only'` in server modules (no new dependency: Next resolves it;
      type declaration + Vitest alias) with a test that enforces it; no `NEXT_PUBLIC_` secrets.
- [x] 47. Sessions: cookie flags test (HttpOnly, SameSite=Lax, Secure over HTTPS, Path, Max-Age);
      sliding renewal (re-issued after a day of use) with an absolute sign-in age cap; old tokens
      accepted until they expire; constant-time compare everywhere a secret is checked (test).
- [x] 48. File hub at the route level: every files endpoint fuzzed through its handler (encoded,
      double-encoded `../`, NUL, backslash, dangling/looping/escaping symlinks, unicode); HTML,
      SVG, JS, XML and other script-capable types always sent as attachment with a strict CSP;
      the final path component opened without following symlinks.
- [x] 49. SSRF guardrails for monitor and alert-channel URLs: link-local / cloud metadata
      (169.254.0.0/16, fe80::/10, fd00:ec2::254) refused unless Settings opts in, checked on the
      resolved address at connect time (DNS rebinding); security headers in next.config.ts
      (nosniff, X-Frame-Options DENY, Referrer-Policy, Permissions-Policy, nonce-based CSP);
      Dockerfile/compose hardening (non-root, `cap_drop: [ALL]`, `no-new-privileges`, read-only
      root, pinned images, optional docker-socket-proxy profile); SECURITY.md.
- [x] 50. Storage hardening: drive serials masked in UI and absent from public routes (test);
      folder scans never enter /proc, /sys, /dev, /run (test); per-call timeouts around
      systeminformation/df/lsblk/smartctl so a hung NFS/SMB mount cannot stall telemetry.
- [x] 51. Refactor: dead code and unused exports, duplication, long components, weak types
      (`any`, `as unknown as`, needless `!`); no feature, route or schema changes; tokens test
      green.
- [x] 52. Edge cases: 0 devices / monitors / drives, empty STORAGE_ROOT, no Docker socket, no
      smartmontools; malformed / oversized payloads, invalid ids, concurrent and interrupted
      chunked uploads, unicode filenames; rapid 3D/2D toggling, WebGL context loss,
      desktop↔mobile resize, slow / failing ingest. A test for every bug found.
- [x] 53. Final: full `./check.sh`; "Security & Refactor Summary" in development_log.md
      (vulnerabilities fixed, refactors, edge cases, commit hashes, verification).

## Phase 3b — Brand-accurate inspector parts (queued after 53)
- [x] 54. `src/lib/hardware/branding.ts`: classify systeminformation vendor/model strings into visual
      profiles: GPUs (NVIDIA Founders / GeForce RTX / workstation, AMD Radeon RX / Pro, Intel Arc,
      generic → shroud `blower | dual-fan | triple-fan | founders-passthrough |
      passive-workstation`, matte colourway, fan count); CPUs (Intel, AMD Ryzen / EPYC, Apple
      Silicon, ARM / Broadcom, generic x86 → `1u-passive | tower-air | aio-block | bare-ihs |
      sbc-soc`); RAM (bare PCB vs heatspreader); drives (NVMe, 2.5″, 3.5″, microSD) label accents.
      Procedural assemblies only, detected parts only. Vitest: RTX, Radeon, Arc, EPYC, Xeon,
      Ryzen, Apple M, Pi 5.
- [x] 55. `src/lib/hardware/textures.ts`: runtime CanvasTexture silkscreen (brand, model, key spec:
      VRAM on the GPU edge, CPU model on the IHS, capacity on drives), crisp monochrome vector
      dividers, cached by (profile, label, sublabel), disposed on unmount. Brand-matched lettering
      from vendored OFL fonts (licences recorded), loaded with `document.fonts.load` before
      drawing; the app's mono for PCB/chip/drive labels. Text only, no vendor logos. UI chrome
      and tokens test unchanged. Lint, typecheck, build, Playwright + axe.

## Phase 4 — Adoption Essentials & Launch Polish (queued after 55)
- [x] 56. Audit Phase 2 features against the Phase 4 brief (palette, backup/restore, Kuma import,
      exports, /status title/description/notes, badge) and fill gaps: Kuma CSV import, RSS/Atom
      feed at `/api/status/feed`.
- [x] 57. Data retention setting (7 / 30 / 90 / 365 days) with an in-process prune job.
- [x] 58. Notification audit log (time, monitor, channel, HTTP status / error) with Test Alert.
- [x] 59. Alert quiet hours (global and per monitor) and a re-notification interval.
- [x] 60. System Self-Check panel in Settings: SQLite write access, smartmontools, Docker socket,
      last scheduler tick, opt-in non-blocking update check against GitHub releases.
- [x] 61. Bare-metal `install.sh` + `labpal.service` (systemd) for Linux / Raspberry Pi.
- [x] 62. README launch polish: 60-second quickstart, features, security note (Tailscale-first,
      socket proxy), screenshot placeholders (desktop, mobile, Raspberry Pi 5).
- [x] 63. Final: full check, Phase 4 summary with commit hashes.

## Phase 5 — v1.0 flagship sprint (queued after 63)
- [x] 64. Hardware registry expansion (`src/lib/hardware/catalog/*`, `profile.ts`, `cards.ts`):
      three-tier matching (exact model → series → class) from DMI product name + version,
      device-tree model and PCI / USB ids across SBCs, mini PCs, rack servers, switches /
      gateways, NAS, GPUs / expansion cards and drive product lines. Data-driven layouts for
      boards, mini PCs, NAS, servers and switches; detected NICs, HBAs and accelerators drawn in
      tower slots and server risers, listed elsewhere; drive label stickers by product line.
      Read-only PCI / USB sysfs reader. `tests/hardware-registry.test.ts`.
- [x] 65. Inspector Exploded View (lift heatsink, shroud, drives, HAT) and Thermal View (matte
      heat tint from reported CPU / NVMe / chip temperatures) toggles; Esc / Back to Rack.
- [x] 66. Network topology map (`/topology`, linked from Rack): devices, switches, Docker bridges and monitored
      endpoints with live latency / status, and an accessible list equivalent.
- [x] 67. Hardware spec sheet export (Markdown / JSON) from the Inspector, serials masked by default.
- [x] 68. Power cost tracker: optional price per kWh in Settings; daily / monthly / yearly cost per
      device and for the rack from live or estimated wattage.
- [x] 69. Real DEMO_MODE screenshots in `docs/screenshots/` (desktop, Raspberry Pi 5 inspector, mobile).
- [x] 70. Final: full check, lean standalone build, Phase 5 summary with commit hashes.

## Phase 6 — Visual fidelity and wide layout (v1.5.x)
- [x] 71. Full-width fluid desktop layout: no fixed page cap on the app pages (Rack 3D / 2D,
      Network, Monitors, Files, Docker, Logs, Settings); Settings in two balanced columns on wide
      screens with inputs kept to readable widths; `/status` stays narrow and centred. A clear
      "Inspect hardware" action in the device drawer. `e2e/layout.spec.ts`.
- [x] 72. X-Ray chassis cutaway: enclosed devices (tower, rack server, mini PC, NAS) keep their
      closed case as a frosted translucent shell with hairline edges; X-Ray toggle beside
      Exploded and Thermal.
- [x] 73. Studio lighting and procedural PBR in the Inspector: key, cool rim and hemisphere
      lights, PMREM room reflections; metalness / roughness per finish, procedural bump and
      roughness maps (solder-mask traces, brushed aluminium, bead-blasted shroud), bevelled hero
      parts. No new dependencies; tokens test green.
- [x] 74. Reference rebuilds: Raspberry Pi 5 from the official mechanical drawing
      (RP-008347-DS), RTX 4070 SUPER Founders Edition from published specs and reviews; a lazy
      Draco GLB loader for future licensed replicas in `public/models/`. Screenshot review loop.
- [x] 75. Final: screenshots at 1280x800, 1920x1080, 390x844; full check; log and summary.

## Phase 7 — Peripherals, rendering fidelity and visual critique (v1.5.x)
Commit after each passing milestone. No new dependencies; tokens test green; lean standalone build.
- [x] 76. External peripherals: `src/lib/hardware/peripherals.ts` (pure classification of
      systeminformation `usb()` / `serialPorts()` / `bluetoothDevices()` / `thunderbolt()` plus
      sysfs speed and fixed / removable port) and `src/server/hosts/peripherals.ts` (every source
      optional and bounded); external drives joined to their block device and mount; demo devices
      (Coral USB + Zigbee on tiny-01, NVMe enclosure on forge, UPS on atlas); only reported
      devices. `tests/peripherals.test.ts`.
- [x] 77. 3D peripheral dock beside the chassis (`src/lib/hardware/dock.ts`) with hairline links;
      click or Parts list opens the spec card (name, vendor / product ID, bus and speed, tty or
      mount); external drives open their Storage panel with a Connection section.
- [x] 78. Studio grounding: soft key-light shadows (filtered PCF) and per-footprint contact
      shadows; neutral dark Studio backdrop toggle (kept per browser).
- [x] 79. Material and silhouette refinements (pi-witness, forge RTX 4070 SUPER FE, atlas,
      tiny-01, vault); brand-safe silkscreen check; README nominative-use line.
- [x] 80. Fix the "inspect a tower" Parts list locator race.
- [x] 81. Refresh `docs/screenshots/`; full visual critique at 1280x800, 1920x1080, 390x844 in
      dark and light; fixes re-screenshotted.
- [x] 82. Final: full check, lean build, Phase 7 summary with commit hashes.

## Phase 8 — Final Cleanup & Hardening (v1.5.x)
Commit after each passing milestone. No new dependencies; tokens test green; lean standalone build.
- [x] 83. `AGENTS.md` & `GEMINI.md` parity: accurate `corepack pnpm` package manager notes and
      Windows prerequisites in `AGENTS.md` (80 lines); lean `GEMINI.md` delegating to `@AGENTS.md`.
- [x] 84. True HTTP `404` on invalid dynamic routes: removed `src/app/(app)/loading.tsx`, guarded
      `generateMetadata` in `src/app/(app)/monitors/[id]/page.tsx`, asserted HTTP `404` on
      `/monitors/999999` and `/monitors/not-a-number` in `e2e/monitors.spec.ts`.
- [x] 85. Settings overrides for drive bay size (`bayLayout: Auto / 3.5″ / 2.5″`) and switch model
      (`switchModel`): Drizzle schema + migration `0005_warm_thing.sql`, API validation, config
      export/import, `applyBayLayout`, 3D NAS/tower/server assemblies, cache key isolation,
      Settings UI, unit + E2E tests.
- [x] 86. Authentic RTX 4070 SUPER FE side-edge silkscreen (`"GeForce RTX"`), VRAM (`12 GB`) in
      Inspector drawer/spec header (sibling spans preserving `"External"` text), updated
      `tests/textures.test.ts` with comment.
- [x] 87. Graceful missing-sensor UI (`"Unavailable on this host"` across Inspector, Drawer,
      HostBits, DrivePanel, Thermal legend, Self-Check) and Windows + `corepack pnpm` docs in
      `README.md`.
- [x] 88. MIT license audit (0 GPL/AGPL deps), trademark safety check, static audit of
      `Dockerfile`, `docker-compose.yml`, `deploy/socket-proxy.yml`, `.github/workflows/ci.yml`,
      and `deploy/tailscale/serve.json`.
- [x] 89. Final: full `./check.sh`, lean 63 MB standalone build, Phase 8 summary with commit hashes.

## Phase 9 — Real-World Docker Deployment Polish
Commit after each passing milestone. No new dependencies; tokens test green; lean standalone build.
- [x] 90. Zero-env `docker compose up -d`: default `TS_AUTHKEY` to empty in `docker-compose.yml`,
      add read-only host mounts (`/sys/class/dmi/id`, `/etc/hostname`, `/sys/class/hwmon`,
      `/var/run/docker.sock:ro`), retain host mounts in `deploy/socket-proxy.yml`.
- [x] 91. Host identity & thermal detection inside Docker: `src/server/hosts/hostfs.ts`
      (`readHostName`, `readDmi`, `chassisTypeName`), `/host/sys/class/hwmon` fallback and
      `pickCpuTemp` in `hwmon.ts`, `Dell OptiPlex 3060` exact profile & `archetype.ts` matching,
      `systemModel` `boardName` fallback, unit tests (`tests/hostfs.test.ts`).
- [x] 92. Streamlined `/setup`: single-page auto-detected host summary with optional **Edit**
      toggle and admin password form; updated `e2e/setup.spec.ts` and `README.md`.
- [x] 93. Final: lint, typecheck, Vitest (59/915), build, Playwright + Axe (205/205 incl. mobile
      storage rerun), lean 63 MB standalone build, Phase 9 summary with commit hashes.

## Phase 10 — Discover & 1-Tap Pair
Commit after each passing milestone. No new dependencies; tokens test green; lean standalone build.
- [x] 94. LAN discovery: `src/server/discovery/arp.ts` (`/host/proc/net/arp` / `/proc/net/arp`),
      `src/server/discovery/scan.ts` (mDNS + reverse DNS + lightweight TCP port hints, 3 s cap,
      `DEMO_MODE` candidates), `GET /api/discovery/scan` (auth-protected), `tests/discovery.test.ts`.
- [x] 95. 1-tap pairing: `pair_tokens` table (`drizzle/0006_sleepy_miracleman.sql`),
      `src/server/discovery/pair.ts` (10 min single-use hashed tokens, atomic consume),
      `src/server/discovery/scripts.ts` (POSIX + PowerShell real-hardware scripts, `sh -n`
      verified), `/api/pair`, `/pair/[token]`, paired `/api/ingest` (`archetype: 'auto'` +
      `chassisType`), `tests/routes.test.ts`, `tests/pair.test.ts`.
- [x] 96. Add Device drawer UI: `AddDeviceDrawer.tsx` wired into Rack View and Settings (with
      compact mobile header), `.drawer-global`/`.drawer-backdrop` tokens in `globals.css`,
      `e2e/discovery.spec.ts` (desktop + mobile + live pairing + Add as monitor).
- [x] 97. Final: lint, typecheck, Vitest (61/924), build, Playwright + Axe (207/207 incl. mobile
      reruns), lean 63 MB standalone build, Phase 10 summary with commit hashes.

## Phase 11 — Short Codes, QR & Zero-SSH Device Join
Commit after passing verification. No new dependencies; tokens test green; lean standalone build.
- [x] 98. Short 6-char pairing codes: `src/lib/pair-code.ts` (31-char unambiguous alphabet,
      case-insensitive/hyphen-tolerant normalization), `pair_tokens.code_hash` migration
      (`drizzle/0007_bored_the_fury.sql`), atomic single-use `consumePairCode` &
      `findValidPairCode`, and short alias route `GET /p/[code]` (`?os=windows` support).
- [x] 99. Zero-SSH browser/phone linking: `src/lib/browser-device.ts`, `browserPairSchema`,
      rate-limited `POST /api/pair/browser`, mobile-first `/join` & `/join/[code]` pages
      (`JoinDeviceView.tsx`), registered in `tests/routes.test.ts`.
- [x] 100. Pure-TS QR encoder & clipboard fallback: zero-dependency ISO/IEC 18004 QR encoder
      (`src/lib/qr.ts`, v1–v10 EC M), inline token-styled `<QrCode />` + countdown timer +
      short `/p/<code>` command in `AddDeviceDrawer.tsx`, and `execCommand('copy')` fallback
      in `useCopy()` for plain `http://` LAN URLs.
- [x] 101. Unit tests (`tests/qr.test.ts` with GF(256) RS syndrome + round-trip decoder,
      expanded `tests/pair.test.ts`) and Playwright specs (`e2e/discovery.spec.ts`,
      `e2e/join.spec.ts`); verified with lint, typecheck, and Vitest (62/932).

## Phase 12 — Refactor, Dead-Code & Edge-Case Hardening
Commit after passing verification. No new dependencies; tokens test green; lean standalone build.
- [x] 102. Real-world edge cases: HTTP LAN `execCommand('copy')` fallback (with focus), SQLite
      `WAL` / `busy_timeout = 5000` verification + scheduled `prunePairTokens`, hardened
      `resolvePairServerUrl` (RFC 7239 `Forwarded`, `X-Forwarded-*`, default port stripping,
      `0.0.0.0` fallback, `serverUrl` in `POST /api/pair` + localhost hint).
- [x] 103. Dirty DMI, shell escaping & stale one-shot snapshots: `cleanDmi` across `archetype.ts`,
      `hostfs.ts`, `collector.ts`, `/api/ingest`; POSIX `json_esc` + `clean_dmi` and PowerShell
      null-guards + `Win32_BaseBoard` fallback; `snapshot` flag on `Telemetry`/`HostView` so
      one-shot paired devices show calm `"Snapshot · Last seen …"` instead of red `Down`.
- [x] 104. Structural refactor & dead-code sweep: extracted `src/components/rack/webgl.tsx`
      (shared `bindWebglContextLoss`, `Retry 3D` button on transient context loss), decomposed
      `AddDeviceDrawer.tsx` (`buildMonitorPayload`, `DiscoveredList`, `PairPanel`), un-exported
      module-internal helpers (`MiniStats`, `toJsonRows`, `parseConfigFile`, `kindLabel`,
      `matchText`, `PartDetails`, `PartsList`).
- [x] 105. Regression tests (`tests/db.test.ts`, `tests/hostfs.test.ts`, `tests/pair.test.ts`)
      and full `./check.sh` verification: lint, typecheck, Vitest (62/938), build (64 MB
      standalone), Playwright + Axe (211/211 incl. `e2e/discovery.spec.ts` `{ exact: true }`
      rerun).
- [x] 106. Factual host status reasons & legacy single-sample detection: pure `hostStatusInfo`
      helper (`src/lib/host-status.ts`), `singleSample` detection in `listHosts` / `hostStatus`,
      surfaced cleanly in `Drawer.tsx`, `HostBits.tsx`, and `RackView.tsx` (UTC-safe pre-hydration).
      Tests (`tests/host-status.test.ts`), full `./check.sh`: Vitest (63/944), Playwright + Axe
      (211/211).
- [x] 107. Docker `ping` `spawn EPERM` fix: strip `cap_net_raw` file capability from
      `/usr/bin/ping` in `Dockerfile` (resetting to plain `0755`) so unprivileged ICMP works via
      `net.ipv4.ping_group_range`, with explicit `EPERM` diagnostic in `checks/ping.ts` and
      regression assertion in `tests/boundaries.test.ts`.

## Phase 13 — Notification Pinging/Pinning & Upgraded File Transfers
Commit after passing verification. No new dependencies; tokens test green; lean standalone build.
- [x] 108. Web Push (PWA pings): P-256 VAPID keys auto-generated in SQLite settings (zero
      `NEXT_PUBLIC_`), pure Node RFC 8292 ES256 JWT + RFC 8291 `aes128gcm` encryption
      (`src/server/push/webpush.ts`), `/api/push/{subscribe,unsubscribe,test}`, `public/sw.js`,
      Settings → Browser and phone pings (`PushSection.tsx`), `tests/push.test.ts`.
- [x] 109. In-app notification inbox & pinning: `inbox_notifications` table
      (`drizzle/0008_narrow_shadowcat.sql`), `/api/inbox*`, `NotificationInbox.tsx` (header/sidebar
      unread trigger, All/Unread/Pinned filter, Mark all read, Pin/Unpin, Dismiss, slim top pinned
      banner), wired into monitor runner & host offline detection, `tests/inbox.test.ts`.
- [x] 110. Upgraded `/files` transfers: multi-file & nested folder drag-and-drop (`ensureDirs`),
      global collapsible Transfer Queue tray persisting across route navigation with MB/s speed,
      cancel/retry & resumable chunk check (`GET /api/files/upload/[id]`), `tests/uploads.test.ts`.
- [x] 111. Bulk actions & streaming ZIP download: multi-select checkboxes + bulk bar (Download as
      ZIP, Move, Delete), pure-TS CRC-32 + `DeflateRaw` streaming `/api/files/download-zip`
      (`fs.realpath`-jailed, `Content-Disposition: attachment`, `nosniff`), `tests/zip.test.ts`.
- [x] 112. Phase 13 E2E & Axe verification (`e2e/inbox-transfers.spec.ts`, `e2e/files.spec.ts`,
      `e2e/notifications.spec.ts`, `e2e/setup.spec.ts`), Vitest (66/954), lint & typecheck green.

## Phase 14 — Universal 3D Realism, Shading & Internal Component Fidelity
Commit after passing verification. No new dependencies; zero external HDRI/GLB; tokens test green.
- [x] 113. Shared studio PBR lighting, reflections & shadows (`src/components/rack/studio.tsx`):
      `STUDIO_GL_OPTIONS` (`ACESFilmicToneMapping`, calibrated exposure `1.04`, `shadows="percentage"`),
      lightweight 6-panel procedural studio softbox PMREM (deferred 60 ms, cleanly disposed),
      balanced 3-point rig, `ContactShadowPlanes`, LRU-disposed `bevelGeometry`; wired into both
      `Scene.tsx` and `Inspector.tsx` with tighter `Fit view` framing for 1–3 devices.
- [x] 114. High-detail procedural outer chassis for all archetypes + generic fallback
      (`src/components/rack/geometry.ts`, `Scene.tsx`): beveled enclosures, hairline perimeter
      seams, rubber feet / machined rack ears, metallic port collars + USB-3 accents, multi-slat
      intake grilles, drive-bay latches, machined power button rings, rear I/O, collar-ringed LED
      lenses, dynamic `frontBadgeText` silkscreen badges, `tests/geometry.test.ts`.
- [x] 115. Procedural PCB material system & micro-component density (`src/components/inspector/finish.ts`,
      `Inspector.tsx`, `src/lib/hardware/**`): `--scene-hw-pcb-blue` token (`globals.css`,
      `shapes.ts`), 512×512 synchronized PCB albedo + roughness + bump maps (FR-4 weave, copper
      traces, vias, SMD pads, pixel-aligned `vMapUv`), distinct green/charcoal/blue solder masks,
      frosted X-Ray shell, `InstancedMesh` micro-detail (VRM banks, copper heatpipes, blower
      impeller, RAM gold fingers, CMOS battery, ATX/EPS headers, crystal cans, PCH heatsink),
      conditional `ramModules` slot population, upgraded `genericAssembly`.
- [x] 116. Devices sidebar polish: added `shortReason` to `hostStatusInfo`
      (`src/lib/host-status.ts`) for crisp single-line `Snapshot · <relative>` rows in `RackView.tsx`,
      keeping full factual explanations in `Drawer.tsx`; updated `tests/host-status.test.ts`.
- [x] 117. Mandatory visual self-critique loop (`/tmp/labpal-review/`, 22 screenshots across
      Rack `1280x800`/`1920x1080` dark+light and all 6 Inspector archetypes normal/Exploded/Thermal):
      fixed `InstancedMesh` disappearing in Thermal view, tower side-panel seam, Mini-PC/SBC top
      vent patches, PCB trace contrast, and studio softbox / frosted-shell shader performance.
- [x] 118. Final verification: `lint` ok, `typecheck` ok, Vitest (67/956), build ok, Playwright +
      Axe green (`edge` 10.7s desktop, `inspector` desktop + mobile green, zero console warnings/errors).

## Phase 15 — Full-App Performance, Frame Budget & Zero-Stutter Audit
Commit after each passing milestone. No new dependencies; tokens test green; lean standalone build.
- [x] 119. Data fetching, polling, deduplication, SQLite indexes & zero-waterfall SSR (`e3627c7`):
      `inflightGet` dedup, bounded LRU `getCache`, `invalidateGetCache`, raw-payload bail-out &
      visibility-aware backoff polling in `usePoll`, visibility-aware `useNow` and pairing poll,
      `RealDocker.listNames()` (zero `stats()` calls) + 5 s `available()` cache + deduped `list()`
      (concurrency cap 6), single-row `generateMetadata`, `inboxSummary` + `?summary=1` + SSR
      `initialInbox`, shared `settingsData(db)` + SSR initial data on `/settings`, `/logs`, `/files`,
      composite SQLite indexes (`drizzle/0009_nappy_psylocke.sql`), single-pass `countsWindows`,
      `?compact=1` monitors list, O(M) `listHosts` + indexed per-host `host_metrics` lookup,
      parallel batched `listDir` (symlink-only `resolveSafe`), `tests/perf-queries.test.ts`.
- [x] 120. Zero-stutter 3D & Inspector transitions (`4ffbe7a`): pure time-clamped
      `src/lib/camera-glide.ts` + `tests/camera-glide.test.ts` (yields immediately to
      drag/wheel/pointerdown/Esc and respects `prefers-reduced-motion`), shared singleton unit
      geometries (`UNIT_BOX_GEO`, `UNIT_CYL_16_GEO`, `UNIT_CYL_28_GEO`), per-renderer `WeakMap`
      PMREM cache + `disposeStudioEnv`, LRU material caches (`cachedFinishMaterial`,
      `cachedFrostedMaterial`), 60 s texture cache grace window, `dispose={null}` on shared/cached
      meshes, persistent `StageCanvas.tsx` preserving the single WebGL context across
      Rack ↔ Inspector, visibility pause on glides and `useBlink`, SSR hydration fixes in
      `LogsView`, `FilesView`, `HostsSection`, `QuietSection`, `AgentSection`.
- [x] 121. Frame budget, render discipline, list windowing & compositor-only motion (`adf5dc0`):
      `React.memo` on charts/drawers/panels/rows/scene contents, `useNow` pushed down to Rack leaf
      components, `startTransition` and `useDeferredValue` across Rack/Monitors/Palette/Files/
      Docker/Logs/Topology, `AbortController` on stale searches, cap-rendered long file/container
      lists (150/100 chunks + `IntersectionObserver`), rAF-batched virtualized Docker SSE logs
      (<= 120 visible spans), memoized `usePaged` merge, `content-visibility: auto` on list/table
      rows, compositor-only `transform`/`opacity` on `.progress`/`.meter`/drawers, `contain: layout
      style`, `.main` flex-column layout fix for mobile `PinnedBanner`.
- [x] 122. Playwright timing/CLS/scrolling regression suite (`e2e/performance.spec.ts`,
      `e2e/stress.spec.ts`): desktop `1280x800` + mobile `390x844` route navigation timing, CLS
      `< 0.05`, persistent `<canvas>` identity across Rack ↔ Inspector ↔ Rack, reduced-motion
      snap, interactive filter/palette/Docker-log DOM cap, and long-list scrolling ergonomics.
- [x] 123. Verification & docs: full `./check.sh` (`lint`, `typecheck`, `test`, `build`,
      Playwright + Axe 222/223 in full run + 3/3 repeat on `inspector.spec.ts:134`, `64M`
      standalone build), Phase 15 summary in `development_log.md`, local commit (not pushed).

## Phase 16 — Upload Destination Picker
No new dependencies; 100% TypeScript; matte tokens green; lean standalone build.
- [x] 124. Accessible destinations API & allowlist: pure helpers (`src/lib/destinations.ts`),
      `STORAGE_ROOTS` / `STORAGE_DOCK_DIR` env config (`src/server/env.ts`), server allowlist
      with live `statfsSync` free space, read-only/unmounted probing, `fs.realpath` symlink &
      jail containment, demo USB dock mounts (`src/server/files/destinations.ts`), `EROFS`
      handling (`ops.ts`), multi-root `Uploads` (`uploads.ts`, `runtime.ts`), session-guarded
      `GET /api/files/destinations`, optional `root` on all file routes, and SSR
      `initialDestinations` on `/files`.
- [x] 125. Destination Picker UI & Transfer Tray: `UploadDestinationDialog.tsx` (accessible
      places, free/read-only/unmounted indicators, recent paths via `useSyncExternalStore`
      `localStorage` in `recent.ts`, folder browser, inline folder creation, `files`/`folder`/
      `confirm`/`retarget` modes), mounted globally in `Shell.tsx`; `FilesView.tsx` places bar,
      `Upload to…` selector, confirm-mode drag-and-drop, read-only/unmounted inline blocks;
      `TransferTray.tsx` explicit `To:` destination line, upload-to trigger, and `Change
      destination` on non-conflict upload errors; mobile bottom padding for open tray.
- [x] 126. Compose & docs: commented bind-mount examples (`:ro` vs read-write), `STORAGE_ROOTS` /
      `STORAGE_DOCK_DIR`, unprivileged `labpal` UID/GID ownership, and `/etc/fstab` `nofail`
      guidance in `docker-compose.yml`, `.env.example`, `README.md`, and `SECURITY.md`.
- [x] 127. Verification: `tests/destinations.test.ts` (Vitest 70/972 green),
      `e2e/upload-destinations.spec.ts` (desktop `1280x800` + mobile `390x844` + Axe),
      `./check.sh` checks (`lint`, `typecheck`, `test`, `build` 61M / 65M prepared standalone,
      zero stray files), and local commit (not pushed).

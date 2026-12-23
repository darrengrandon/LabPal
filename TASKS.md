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
- [ ] 28. Command palette: Ctrl+K / Cmd+K plus a visible trigger (sidebar, mobile top bar); jumps to
      routes, devices, monitors, containers, files. Combobox a11y (listbox, active descendant,
      arrows/Enter/Esc). Pure ranker + tests. Deep links: `/?device=`, `/docker?logs=`,
      `/files?path=&open=`. E2E desktop + mobile + axe.
- [ ] 29. Backup & export: consistent SQLite snapshot download + validated restore; config JSON
      export/import (monitors, channels, maintenance, racks, host placement, settings); Uptime Kuma
      backup JSON import (type mapping, skipped list with reasons); CSV/JSON export of monitors,
      incidents, events (CSV formula-injection safe). Settings "Backup" section. Tests + E2E.
- [ ] 30. Rack layout: server-side slot validation (fits the rack, no overlap); rack editor in
      Settings (slot map, assign, move up/down, unassign for 1U/2U/4U); 10″/19″ toggle per rack;
      3D camera presets Front / Rear / Iso. Tests + E2E.
- [ ] 31. Public /status: custom title + description; incident notes (admin-edited, shown publicly);
      RSS feed `/status/rss.xml`; SVG uptime badge `/api/badge/[monitorId]` (public monitors only,
      status and uptime styles). Tests + E2E.
- [ ] 32. Security audit: jail fuzz (dangling and looping symlinks, encoded `../`, null bytes,
      backslashes, overlong names); route-table test (every mutating handler guarded, explicit
      public allowlist); Sec-Fetch-Site CSRF check; spoof-resistant rate limiting on login and
      `/api/ingest`; ingest body size cap. Findings in SECURITY.md + dev log.
- [ ] 33. Stress + pagination: cursor pagination for incidents and events (API + UI); 60 monitors,
      1,200 incidents, 5,000 events seeded into a separate test instance; E2E zero overflow, zero
      axe violations, pagination walks every page; query-time budget for monitor list at 30 days
      of heartbeats.
- [ ] 34. v1.5 wrap-up: version 1.5.0, README/SECURITY/CONTRIBUTING updates, full `./check.sh`,
      Phase 2 summary in development_log.md.

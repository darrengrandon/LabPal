# TASKS — ordered. Tick only after ./check.sh (relevant steps) passes + commit.

## Phase A — Build
- [x] 0. Bootstrap: AGENTS.md, CLAUDE.md, requirements, check.sh, TASKS.md, dev log, deps
- [x] 1. Config: tsconfig, next.config, eslint, vitest, playwright; design tokens + fonts in globals.css
- [x] 2. DB: Drizzle schema, migrations, globalThis db handle, schema test
- [x] 3. Auth + setup state: scrypt password, signed session, requireAuth helpers, tests
- [ ] 4. App shell: desktop sidebar, mobile 5-tab bottom nav, theme toggle, status badge, icons
- [ ] 5. Files: path jail, list/search/preview/download/rename/move/delete/mkdir, chunked upload + tests
- [ ] 6. Files UI: browser, breadcrumbs, search, preview dialog, upload progress, empty/error states
- [x] 7. Monitor engine: checks (http/tcp/ping/dns/docker), retry state, uptime math, maintenance, incidents + tests
- [x] 8. Scheduler: in-process, no overlap, resync, started in instrumentation.ts + tests
- [ ] 9. Notifications: Discord/Slack/Telegram/ntfy/webhook dispatch, Test Alert + tests (mocked fetch)
- [ ] 10. Monitors UI: list, sparklines, 24h/7d/30d, create/edit/delete, detail, incidents, maintenance, channels
- [ ] 11. Public /status page
- [ ] 12. Hosts: local collector (systeminformation), archetype detection, /api/ingest, agent mode + tests
- [ ] 13. Docker: list + stats, live logs (SSE), opt-in start/stop/restart/prune, unavailable state
- [ ] 14. 3D view: archetypes, rack frame, instanced LEDs/vents/ports, thermal tint, link LED, focus + drawer
- [ ] 15. 2D card-grid fallback (1 tap + no-WebGL auto) and accessible device list
- [ ] 16. Setup wizard (first run) + login page
- [ ] 17. Demo mode: seeded homelab, simulated telemetry/monitors/incidents/docker, sample files
- [ ] 18. Logs page: event log + incident log, filters
- [ ] 19. Settings: hosts/rack, alert channels, docker actions toggle, ingest token, password
- [ ] 20. PWA manifest + icons
- [ ] 21. Packaging: Dockerfile, docker-compose (+tailscale profile), CI, LICENSE, CONTRIBUTING, SECURITY, README
- [ ] 22. Playwright E2E desktop+mobile: 3D/no console errors, monitor create, upload/download, axe, mobile overflow, every control clicked

## Phase B — Overnight UI/UX polish (non-destructive; see brief in development_log.md)
- [ ] 23. Safety commit; screenshot every route/tab desktop+mobile to /tmp/labpal-review/
- [ ] 24. Score each screenshot 1–5 (calm, spacing, contrast, mobile ergonomics); list fixes
- [ ] 25. Focused polish commits per view (<4 scores first); re-screenshot after each
- [ ] 26. Verify loading/empty/error states per view; tokens-only check (no ad-hoc hex in components)
- [ ] 27. Full ./check.sh; Overnight Polish Summary in development_log.md; final commit

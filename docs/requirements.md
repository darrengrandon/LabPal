# LabPal — Requirements

Source: the user's build brief (2026-12-23). Wording kept close to the original.

## Product
Open-source (MIT), zero-config, all-in-one homelab command center: interactive 3D hardware
visualization, Uptime Kuma-style monitoring & alerting, host/Docker management, mobile-first
file manager.

## Architecture (100% TypeScript, one repo)
- Next.js App Router: UI, API routes, server actions.
- SQLite via Drizzle ORM (no external DB container).
- React Three Fiber + Three.js: `frameloop="demand"`, instanced geometry for LEDs/vents,
  pinch/orbit touch controls, 1-tap fallback to a flat 2D card grid.
- `systeminformation`: amd64/arm64 CPU, RAM, disk, temp, network, DMI/device-tree model strings.
- `dockerode` via `/var/run/docker.sock`.
- `zod` for all inputs/webhooks. Lightweight in-process TS scheduler for uptime checks.

## Modules
1. **3D hardware view** — procedural low-poly archetypes: SBC (Raspberry Pi), Mini-PC
   (OptiPlex/Tiny), NAS/Tower, 1U/2U/4U rackmount server + switch in an optional 10"/19" rack.
   Telemetry-driven LEDs (up/degraded/down), subtle thermal tint on high load/temp, network link
   indicator, click hardware → smooth camera focus + drawer with metrics/monitors/files.
2. **Uptime & alerting** — HTTP(S) (status code, keyword, SSL expiry), TCP port, ICMP ping, DNS,
   Docker health checks in SQLite. 24h/7d/30d uptime %, response-time sparklines, incident log,
   maintenance windows, retry threshold. Webhooks: Discord, Slack, Telegram, ntfy, generic, with
   "Test Alert". Read-only public `/status`.
3. **Discovery, Docker, agent mode** — zero-config Setup Wizard on first run (no YAML). Docker
   containers: status, CPU/RAM, live logs, opt-in start/stop/restart/prune. `AGENT_MODE=true` on
   secondary nodes pushes telemetry to `/api/ingest` and acts as a remote witness.
4. **File hub & PWA** — path-jailed browser at `STORAGE_ROOT`: search, inline preview
   (image/video/PDF/code), chunked upload with progress, download, rename, move, delete, mkdir.
   Mobile 5-tab bottom nav (Rack, Monitors, Files, Docker, Logs), desktop sidebar, PWA manifest.
5. **Demo & packaging** — `DEMO_MODE=true` simulates Raspberry Pi + Mini-PC + 4-bay NAS + 19"
   rack server, healthy & degraded monitors, sample incidents, sample files. Multi-stage
   Dockerfile, docker-compose (`--profile tailscale`), GitHub Actions CI (typecheck + tests +
   multi-arch build), MIT LICENSE, CONTRIBUTING.md, SECURITY.md, concise README.md.

## UI rules
See `docs/design-standards.md` (the UI look reference) and the guardrails in `AGENTS.md`.
Extra gates: single-source tokens in `globals.css` (no ad-hoc hex in components), 4px spacing
scale, 4–6px radius; loading/empty/error states on every view; no horizontal overflow at
390x844; no dead controls.

## Decisions taken while building (not in the brief, needed for safety)
- Single admin password, set in the Setup Wizard; scrypt hash + HMAC-signed session cookie.
  Reason: the app exposes the Docker socket and the file system.
- Docker container actions default off; enabled in Settings.
- Agent ingest uses a bearer token generated at setup.
- "Logs" tab = app event log (checks, alerts, docker actions, logins) + incident log.

## Verification
Vitest: scheduler, retry logic, webhook mocking, path traversal, chunked upload, Drizzle schema.
Playwright desktop 1280x800 + mobile 390x844 with @axe-core/playwright: zero WebGL/console
errors, 3D renders, monitor creation, file upload/download, no mobile overflow.
Done = typecheck, lint, build, vitest, playwright (incl. axe) all pass.

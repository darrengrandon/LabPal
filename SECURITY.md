# Security

## Reporting a vulnerability
Use the repository's private vulnerability reporting (Security tab, "Report a vulnerability").
Please do not open a public issue. Include steps to reproduce and the affected version.

## Threat model in short
- **The Docker socket is root on the host.** Anyone who can call the Docker API can take over the
  machine. LabPal mounts it to read container state; start/stop/restart/prune stay disabled until
  an admin turns them on in Settings. If you do not need Docker features, remove the mount.
- **One admin account.** Password hashed with scrypt; sessions are signed, HTTP-only, SameSite
  cookies. Non-GET API calls must come from the same origin. Login is rate limited.
- **Agents** push telemetry to `/api/ingest` with a per-install bearer token (Settings, Agents).
  Regenerate it if it leaks; agents then need the new value.
- **File hub** is confined to `STORAGE_ROOT`. Paths are resolved and checked, including symlinks
  that point outside. User files are served with `nosniff`; HTML, SVG and scripts are sandboxed
  or sent as plain text so they cannot run in LabPal's origin.
- **Checks** run `ping` without a shell after strict host validation. HTTP checks can reach any
  address the server can, by design: only admins can create monitors.
- **Public surface:** `/status` (monitors you mark public), `/api/health`, login, first-run setup.
- **`DEMO_MODE=true` disables login.** Use it only on a machine nobody else can reach.
- Prefer private access (the compose `tailscale` profile, a VPN) over forwarding port 3000 to the
  internet. If you must expose it, put it behind HTTPS.

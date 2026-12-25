# Security

## Reporting a vulnerability
Use the repository's private vulnerability reporting (Security tab, "Report a vulnerability").
Please do not open a public issue. Include steps to reproduce and the affected version.

## Threat model in short
- **The Docker socket is root on the host.** Anyone who can call the Docker API can take over the
  machine. LabPal mounts it to read container state; start/stop/restart/prune stay disabled until
  an admin turns them on in Settings. If you do not need Docker features, remove the mount. For
  narrower access, `deploy/socket-proxy.yml` puts a read-only socket proxy in front (LabPal then
  uses `DOCKER_HOST=tcp://socket-proxy:2375` and never sees the socket); it needs Docker
  Compose 2.24 or later.
- **Container hardening** (`docker-compose.yml`): runs as the unprivileged `labpal` user with
  every Linux capability dropped, `no-new-privileges`, a read-only root filesystem (only the
  `/data` volume and tmpfs `/tmp` are writable) and a process limit. Ping monitors use
  unprivileged ICMP sockets (`net.ipv4.ping_group_range`) instead of `NET_RAW`. The Node base
  image and the optional Tailscale and socket-proxy images are pinned by digest.
- **Bare metal** (`install.sh`, `deploy/labpal.service`): the systemd service runs as the
  unprivileged `labpal` user with no Linux capabilities, `NoNewPrivileges`, `ProtectSystem=strict`
  (writable: its state directory and a `--storage` folder only), `ProtectHome=read-only`,
  a private `/tmp` and kernel, namespace and address-family restrictions. Settings in
  `/etc/labpal/labpal.env` are readable by root and the service only. The build runs as the user
  who invoked sudo, never as root. Docker access (`--docker`) is opt-in. The production build
  ships no sources, local data or `.env` files.
- **One admin account.** Password hashed with scrypt; sessions are signed, HTTP-only, SameSite
  cookies. Non-GET API calls must come from the same origin: a cross-site or same-site
  `Sec-Fetch-Site`, or a foreign `Origin`, is refused before anything else runs.
- **Rate limits** (per client, with doubling lockouts): failed sign-ins and wrong current
  passwords 8 per 5 minutes (lockout up to 1 hour); first-run setup 20 per 5 minutes; wrong
  ingest tokens 10 per 5 minutes; accepted agent pushes 240 per minute. The client is the TCP
  peer address, written into a header by the server's preload (`peer.mjs`) so clients cannot
  pick it; `X-Forwarded-For` is ignored. Behind a reverse proxy, set `TRUST_PROXY` to the
  number of proxies in front of LabPal so the address the outermost one saw is used; without
  it, everyone behind the proxy shares one limit.
- **Agents** push telemetry to `/api/ingest` with a per-install bearer token (Settings, Agents),
  compared in constant time. Bodies over 1 MiB are refused while streaming. Regenerate the token
  if it leaks; agents then need the new value.
- **File hub** is confined to `STORAGE_ROOT` (plus any explicitly allowlisted `STORAGE_ROOTS` or
  `STORAGE_DOCK_DIR` targets). Client requests select a destination by server-assigned ID only,
  never by raw filesystem path. Each destination is independently resolved and checked via
  `fs.realpath`, including symlinks that point outside (or across roots) and dangling or looping
  symlinks (refused: writing through one would create its target wherever it points). Read-only
  (`:ro`) and unwritable mounts reject uploads and mutations server-side. Names are limited to 255
  bytes and paths to 4096, as on Linux.
  User files are served with `nosniff`; HTML, SVG, JavaScript, XML and other script-capable
  types always download (`attachment`) under `sandbox; default-src 'none'`, so they cannot run
  in LabPal's origin. Files are opened by their real path without following a final symlink,
  and uploads complete atomically without overwriting through links. Limit: someone with shell
  access to the storage folder could still swap a parent folder for a link between the check
  and the open; LabPal itself never creates links.
- **Checks** run `ping` without a shell after strict host validation. HTTP and TCP checks and
  alert channels reach LAN, loopback, Tailscale and internet addresses, by design: only admins
  create them. **Link-local addresses** (169.254.0.0/16, fe80::/10, including the cloud metadata
  service at 169.254.169.254, which hands out credentials on cloud hosts) are refused unless
  Settings allows them. The check runs on every resolved address at connect time and on every
  redirect hop, so DNS that changes after a monitor is saved cannot slip past it. Alert requests
  do not follow redirects.
- **Response headers.** Pages get a Content Security Policy with a fresh nonce per request
  (`script-src 'nonce-…' 'strict-dynamic'`, no inline or eval script, `object-src 'none'`,
  `base-uri 'none'`, `frame-ancestors 'none'`); APIs get `default-src 'none'`. Everything gets
  `nosniff`, `X-Frame-Options: DENY` (the file route allows same-origin framing for PDF
  previews), `Referrer-Policy: same-origin`, `Cross-Origin-Opener-Policy: same-origin` and a
  Permissions-Policy that turns off camera, microphone, location, payment, USB and serial.
  Styles allow inline (React style attributes cannot carry a nonce). There is no HSTS or
  `upgrade-insecure-requests`, because LabPal is usually reached over plain http on a LAN; your
  HTTPS proxy should add HSTS.
- **Public surface:** `/status`, its RSS feed `/status/rss.xml` and the SVG badges
  `/api/badge/<id>` (monitors you mark public; unknown and private ids look the same),
  `/api/health`, login, first-run setup. `tests/routes.test.ts` fails if a handler becomes
  public without being added to its allowlist.
- **`DEMO_MODE=true` disables login.** Use it only on a machine nobody else can reach.
- Prefer private access (the compose `tailscale` profile, a VPN) over forwarding port 3000 to the
  internet. If you must expose it, put it behind HTTPS.

## Audit log
- **v1.5 (Phase 2, task 32).** Found and fixed, each with a test written first:
  - A dangling symlink inside `STORAGE_ROOT` pointing outside passed the jail (its target did
    not exist, so the check fell back to the link's parent). An upload completing by copy (temp
    dir on another filesystem, common with Docker volumes) would have written through it.
  - The sign-in limiter keyed on `X-Forwarded-For`, which any client can set: a new value per
    attempt bypassed it. It also counted successful sign-ins and never forgot clients.
  - `/api/ingest` had no rate limit and no body size cap.
  - Changing the password accepted an unbounded current password (hashed with scrypt) and did
    not count wrong guesses.
  - Cross-site writes without an `Origin` header were accepted; `Sec-Fetch-Site` is now checked.
  Checked and fine: encoded and double-encoded `../` (decoded once by the router, then literal
  names), NUL bytes, backslashes, route guards on every handler (route-table test plus an
  anonymous E2E sweep of every guarded route and method).

# LabPal

A self-hosted command center for a homelab: a 3D view of your hardware, uptime monitoring with
alerts, Docker containers, and a file hub that works on a phone. One container, SQLite, no YAML.
MIT licensed, 100% TypeScript.

![LabPal on a desktop: the rack view with status LEDs and the device list](docs/screenshots/desktop.png)

## Quickstart (60 seconds)

You need Docker with Compose.

```sh
git clone https://github.com/darrengrandon/LabPal.git labpal && cd labpal
docker compose up -d
```

Open `http://<this machine>:3000`. The setup wizard detects the machine and Docker and asks for
an admin password; there is nothing else to configure. To look around first without your own
hardware, set `DEMO_MODE: "true"` in `docker-compose.yml`: a sample homelab, no login.

Then add your first monitor (Monitors, New monitor) and an alert channel (Monitors, Alerts).
Coming from Uptime Kuma? Settings, Backup and export, imports its JSON backup or a CSV list.

## Features

- **Rack view.** Single-board computers, mini PCs, towers, NAS boxes and 1U/2U/4U servers and
  switches in a 10" or 19" rack, with status LEDs, thermal tint and link activity. Click a device
  for its metrics, monitors and files. A 2D grid and a plain device list cover the same data.
  Arrange devices in Settings: rack size, slot and height, checked for fit and overlap.
- **Hardware inspector.** Open a device to see its parts: CPU, memory, GPU, drives, fans, ports,
  with live load, temperature and activity on each, lettered like the real parts. Drives show
  capacity, space used, mounts, RAID membership, S.M.A.R.T. health (when `smartctl` is available)
  and the largest folders per mount; serial numbers stay masked until you reveal them. External
  devices (USB and NVMe drives, Zigbee / Z-Wave and SDR dongles, Coral USB accelerators, UPS
  data cables, security keys, Thunderbolt docks and eGPUs, serial adapters) stand on a dock
  beside the case, with their IDs, bus speed and tty or mount point; only what the host reports
  is shown. Every part is also listed in plain text and as 2D cards.
- **Uptime.** HTTP(S) with status, keyword and TLS expiry checks; TCP; ping; DNS; Docker health.
  24 h / 7 d / 30 d uptime, response charts, incidents, maintenance windows, retries before an
  alert.
- **Alerts.** Discord, Slack, Telegram, ntfy or any webhook, with a test button. Quiet hours
  (global, or per monitor) hold alerts overnight and send what is still true when they end.
  Optional reminders while a monitor stays down. Every delivery is in the notification log:
  sent, failed, or held, with the reason.
- **Status page.** A public `/status` page for the monitors you choose, with your title,
  description and a notice, incident notes, an RSS or Atom feed (`/api/status/feed`) and SVG
  badges for READMEs (`/api/badge/<id>`).
- **Docker.** Status, CPU and memory, live logs. Start, stop, restart and prune are opt-in.
- **Agents.** Run the same image with `AGENT_MODE=true` on another machine to report its
  telemetry. A silent agent shows as down.
- **Files.** Browse, search, preview images, video, PDF and code, upload large files in chunks,
  download, rename, move and delete, all inside one folder you choose.
- **Find anything.** Ctrl+K (Cmd+K) jumps to pages, devices, monitors, containers and files.
- **Backups and history.** A consistent database snapshot to download and restore, configuration
  export and import as JSON, monitors from Uptime Kuma, and monitors, incidents and events as CSV
  or JSON. History is kept for 7, 30, 90 or 365 days and pruned hourly.
- **System self-check.** Settings shows whether the database accepts writes, the scheduler is
  ticking, and smartmontools and Docker are reachable. An optional release check asks GitHub for
  new versions; it is off until you turn it on.

<p>
  <img src="docs/screenshots/mobile.png" alt="LabPal on a phone: monitors and the bottom navigation" width="260">
  <img src="docs/screenshots/raspberry-pi-5.png" alt="The hardware inspector open on a Raspberry Pi 5" width="520">
</p>
<p>
  <img src="docs/screenshots/rtx-4070-super-xray.png" alt="X-Ray view of a tower with its RTX 4070 SUPER Founders Edition selected" width="390">
  <img src="docs/screenshots/peripherals.png" alt="A mini PC with a Coral USB Accelerator and a Zigbee stick on the peripheral dock" width="390">
</p>

![The rack view filling a 1920 px wide screen beside the device list](docs/screenshots/desktop-wide.png)

## Security in one minute

- **Reach it over Tailscale, not the internet.** LabPal is built for a private network. For
  remote access, use the bundled Tailscale profile instead of forwarding a port; you get HTTPS
  and only your tailnet can connect:

  ```sh
  TS_AUTHKEY=tskey-... docker compose --profile tailscale up -d   # https://labpal.<tailnet>.ts.net
  ```

- **The Docker socket is root on the host.** Container actions stay off until you enable them in
  Settings. For narrower access, put a read-only socket proxy in front, so LabPal never sees the
  socket:

  ```sh
  docker compose -f docker-compose.yml -f deploy/socket-proxy.yml up -d
  ```

  Without the proxy, `docker-compose.yml` mounts the Docker socket read-only for container
  discovery (add `DOCKER_GID=$(stat -c %g /var/run/docker.sock)` if your host requires the group).
  Host DMI, hostname, and `hwmon` paths are also mounted read-only so LabPal identifies the
  physical machine and its temperatures inside Docker. If you do not need Docker features, remove
  the socket mount.
- **Hardened by default.** It runs as an unprivileged user with every capability dropped and a
  read-only filesystem except its data folder. There is one admin account (scrypt, signed
  HTTP-only cookies) and rate-limited sign-in. The file hub is locked to one folder, and it never
  runs uploaded HTML or SVG in LabPal's origin. The only outbound requests are your monitors'
  checks, your alert channels and, if you turn it on, the release check.

The full threat model is in [SECURITY.md](SECURITY.md).

## Install without Docker (Linux, Raspberry Pi)

On a Raspberry Pi 5 or any 64-bit Linux with systemd, and Node.js 22 or newer installed
system-wide (Raspberry Pi OS ships an older Node: install 22 from nodejs.org first):

```sh
git clone https://github.com/darrengrandon/LabPal.git && cd LabPal
sudo ./install.sh
```

It builds the checkout as you (not as root), installs the server to `/opt/labpal` and the
`labpal` systemd service, keeps data in `/var/lib/labpal` and settings in
`/etc/labpal/labpal.env`, and prints the address when LabPal answers. The service
([`deploy/labpal.service`](deploy/labpal.service)) runs as the unprivileged `labpal` user with
systemd's sandboxing and no Linux capabilities.

- **Upgrade:** `git pull && sudo ./install.sh`. Data and settings are kept; the previous version
  stays in `/opt/labpal.previous`.
- **Options:** `--port 8080`, `--storage /srv/files` for the file hub, `--docker` to join the
  docker group (root-equivalent; prefer `DOCKER_HOST` with a socket proxy), and `--uninstall`.
  `--help` lists them all.
- **Logs:** `journalctl -u labpal -f`.

For drive health install `smartmontools`. Reading S.M.A.R.T. data needs root, so on bare metal
Storage marks the drives the service cannot read; the self-check shows whether `smartctl` is
there.

### Windows

Docker Desktop with the WSL2 backend (`docker compose up -d`) is recommended on Windows. For
bare-metal or local development on Windows you need Node.js 22+, PowerShell 5+ (used by
`systeminformation` for host telemetry), and optionally `smartmontools`
(`winget install smartmontools`) for drive health. Linux-only `hwmon` sensors (fan RPM, board
voltage) gracefully display "Unavailable on this host".

### Another machine as an agent

Copy the command from Settings, Agents. It looks like:

```sh
docker run -d --name labpal-agent --restart unless-stopped \
  -e AGENT_MODE=true -e LABPAL_SERVER=http://labpal.lan:3000 -e LABPAL_TOKEN=<token> labpal:latest
```

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `DATA_DIR` | `/data` (image), `/var/lib/labpal` (install.sh), `./data` | SQLite database, upload temp files |
| `STORAGE_ROOT` | `$DATA_DIR/files` | Primary folder served by the file hub |
| `STORAGE_ROOTS` | unset | Comma/newline allowlist of extra roots (`Label=/path[:ro\|:rw]`), each independently path-jailed |
| `STORAGE_DOCK_DIR` | unset | Optional directory whose mounted subfolders appear as USB / Dock upload destinations |
| `DEMO_MODE` | `false` | Seeded sample homelab, no login |
| `AGENT_MODE` | `false` | Report telemetry to `LABPAL_SERVER` instead of running the UI |
| `LABPAL_SERVER`, `LABPAL_TOKEN` | | Agent target and ingest token |
| `AGENT_INTERVAL` | `15` | Agent report interval, seconds |
| `TRUST_PROXY` | `0` | Reverse proxies in front of LabPal, so rate limits see real client addresses (see SECURITY.md) |
| `DOCKER_SOCKET` | `/var/run/docker.sock` | Docker API socket |
| `DOCKER_HOST` | unset | `tcp://host:port` or `unix:///path`; overrides `DOCKER_SOCKET` (used by `deploy/socket-proxy.yml`) |
| `PORT` | `3000` | HTTP port |

Everything else (alert channels, quiet hours, retention, the status page, rack layout) is set in
the app and travels with the configuration export.

### External USB docks and multiple storage roots

By default LabPal runs zero-config with a single `STORAGE_ROOT`. To offer external USB dock bays
or additional shares in the File Hub **Upload to…** destination picker:

```yaml
environment:
  STORAGE_ROOTS: "USB Dock=/mnt/dock/bay1,Archive=/mnt/dock/archive:ro"
  # Or auto-discover mounted subdirectories under a parent dock folder:
  # STORAGE_DOCK_DIR: /mnt/dock
volumes:
  - /mnt/usb-dock:/mnt/dock/bay1
  - /mnt/usb-archive:/mnt/dock/archive:ro
```

- **Read-write vs read-only:** add `:ro` to the Docker bind mount and/or the `STORAGE_ROOTS` entry.
  LabPal marks read-only and unmounted destinations clearly and rejects writes server-side.
- **UID/GID permissions:** LabPal runs as the unprivileged `labpal` user inside the container. For
  ext4/btrfs drives, grant write access to that UID/GID (or use POSIX ACLs). For exFAT, FAT32, or
  NTFS drives, mount with `uid=`/`gid=` options matching the container user.
- **`/etc/fstab` safety:** add `nofail` (and optionally `x-systemd.automount`) so the host still
  boots cleanly if the USB dock is unplugged:
  `UUID=<uuid> /mnt/usb-dock ext4 defaults,nofail,noatime 0 2`.

## Develop

```sh
corepack enable && corepack pnpm install
DEMO_MODE=true corepack pnpm dev
./check.sh        # lint, typecheck, vitest, build, playwright + axe
```

Next.js (App Router), React Three Fiber, SQLite with Drizzle, zod, systeminformation, dockerode.
See [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md).

The images in `docs/screenshots/` are real captures of the demo: `corepack pnpm build && corepack pnpm screenshots`
writes them to `/tmp/labpal-review/` for review (also at 1920x1080 and in the other theme), and
`SAVE=1 corepack pnpm screenshots` replaces the README images.

## License

MIT

Hardware product names belong to their respective owners and are used only to identify the
devices a host reports; LabPal ships no vendor logos and is not affiliated with any of them.

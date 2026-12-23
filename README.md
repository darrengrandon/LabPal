# LabPal

A self-hosted command center for a homelab: a 3D view of your hardware, uptime monitoring with
alerts, Docker containers, and a file hub that works on a phone. One container, SQLite, no YAML.

- **Rack view.** Single-board computers, mini PCs, NAS boxes and 1U/2U/4U servers and switches in a
  10" or 19" rack, with status LEDs, thermal tint and link activity. Click a device for its
  metrics, monitors and files. A 2D grid and a plain device list cover the same data. Arrange
  devices in Settings: rack size, slot and height, checked for fit and overlap.
- **Hardware inspector.** Open a device to see its parts: CPU, memory, drives, fans, ports, with
  live load, temperature and activity on each. Drives show capacity, space used, mounts, RAID
  membership, S.M.A.R.T. health (when `smartctl` is available) and the largest folders per
  mount; serial numbers stay masked until you reveal them. Every part is also listed in plain
  text and as 2D cards.
- **Uptime.** HTTP(S) with status, keyword and TLS expiry checks; TCP; ping; DNS; Docker health.
  24 h / 7 d / 30 d uptime, response charts, incidents, maintenance windows, retries before an
  alert. Alerts to Discord, Slack, Telegram, ntfy or any webhook, with a test button. A public
  `/status` page for the monitors you choose, with your title and description, notes on
  incidents, an RSS feed (`/status/rss.xml`) and SVG badges for READMEs (`/api/badge/<id>`).
- **Docker.** Status, CPU and memory, live logs. Start, stop, restart and prune are opt-in.
- **Agents.** Run the same image with `AGENT_MODE=true` on another machine to report its
  telemetry. A silent agent shows as down.
- **Files.** Browse, search, preview images, video, PDF and code, upload large files in chunks,
  download, rename, move and delete, all inside one folder you choose.
- **Find anything.** Ctrl+K (Cmd+K) jumps to pages, devices, monitors, containers and files.
- **Backups.** Download a consistent database snapshot and restore it in Settings, export and
  import the configuration as JSON, import monitors from Uptime Kuma, and export monitors,
  incidents and events as CSV or JSON.

## Run it

```sh
git clone <this repository> labpal && cd labpal
docker compose up -d
```

Open `http://<host>:3000`. The setup wizard detects the machine and Docker and asks for an admin
password. To try it without your own hardware, set `DEMO_MODE: "true"` in `docker-compose.yml`.

Docker features need the socket's group: `DOCKER_GID=$(stat -c %g /var/run/docker.sock) docker compose up -d`.

Private remote access over Tailscale, without opening ports:

```sh
TS_AUTHKEY=tskey-... docker compose --profile tailscale up -d   # https://labpal.<tailnet>.ts.net
```

### Another machine as an agent

Copy the command from Settings, Agents. It looks like:

```sh
docker run -d --name labpal-agent --restart unless-stopped \
  -e AGENT_MODE=true -e LABPAL_SERVER=http://labpal.lan:3000 -e LABPAL_TOKEN=<token> labpal:latest
```

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `DATA_DIR` | `/data` (image), `./data` | SQLite database, upload temp files |
| `STORAGE_ROOT` | `$DATA_DIR/files` | Folder served by the file hub |
| `DEMO_MODE` | `false` | Seeded sample homelab, no login |
| `AGENT_MODE` | `false` | Report telemetry to `LABPAL_SERVER` instead of running the UI |
| `LABPAL_SERVER`, `LABPAL_TOKEN` | | Agent target and ingest token |
| `AGENT_INTERVAL` | `15` | Agent report interval, seconds |
| `TRUST_PROXY` | `0` | Reverse proxies in front of LabPal, so rate limits see real client addresses (see SECURITY.md) |
| `DOCKER_SOCKET` | `/var/run/docker.sock` | Docker API socket |
| `DOCKER_HOST` | unset | `tcp://host:port` or `unix:///path`; overrides `DOCKER_SOCKET` (used by `deploy/socket-proxy.yml`) |
| `PORT` | `3000` | HTTP port |

## Develop

```sh
corepack enable && pnpm install
DEMO_MODE=true pnpm dev
./check.sh        # lint, typecheck, vitest, build, playwright + axe
```

Next.js (App Router), React Three Fiber, SQLite with Drizzle, zod, systeminformation, dockerode.
See [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md).

## License

MIT

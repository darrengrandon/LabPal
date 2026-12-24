#!/usr/bin/env bash
# LabPal bare-metal installer for Linux and Raspberry Pi OS (x86_64, aarch64), with systemd.
#
#   git clone https://github.com/darrengrandon/LabPal.git && cd LabPal
#   sudo ./install.sh                  install or upgrade, then start on port 3000
#   sudo ./install.sh --help           every option
#
# It builds this checkout as the user who ran sudo (never as root), copies the production
# server to /opt/labpal, keeps data in /var/lib/labpal and settings in /etc/labpal/labpal.env,
# and runs it as the unprivileged system user "labpal". Upgrading: git pull, then run it again;
# data and settings are kept, and the previous version stays in /opt/labpal.previous.
# Docker (recommended on most machines) needs none of this: see the README.
set -Eeuo pipefail

PREFIX=/opt/labpal
DATA=/var/lib/labpal
ETC=/etc/labpal
UNIT_DIR=/etc/systemd/system
PORT=""
STORAGE=""
DOCKER=0
SERVICE=1
SKIP_BUILD=0
DESTDIR=""
ACTION=install
PURGE=0
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
NODE_MIN=22

say() { printf '%s\n' "$*"; }
step() { printf '\n== %s\n' "$*"; }
die() {
  printf 'install.sh: %s\n' "$*" >&2
  exit 1
}

usage() {
  cat <<EOF
Usage: sudo ./install.sh [options]

  --port N          Port to listen on (default 3000, or the one already configured)
  --storage DIR     File hub folder (default $DATA/files); made writable for the service
  --docker          Add the service to the docker group. Docker access is root on the host:
                    prefer DOCKER_HOST and a socket proxy (deploy/socket-proxy.yml).
  --prefix DIR      Where the server goes (default $PREFIX)
  --no-service      Copy files only; do not install, enable or start the systemd unit
  --skip-build      Use the existing build in .next/standalone (from "corepack pnpm build")
  --destdir DIR     Stage everything under DIR, as packagers do (implies --no-service; no root)
  --uninstall       Stop and remove the service and $PREFIX; keeps data and settings
  --purge           With --uninstall: also delete $DATA and $ETC (all monitors, history, files)
  -h, --help        This help

Needs Node.js $NODE_MIN or newer with corepack (Raspberry Pi OS ships an older Node: install
$NODE_MIN from nodejs.org or your distribution's backports first). Optional: iputils-ping for
ping monitors, smartmontools for drive health.
EOF
}

while [ $# -gt 0 ]; do
  case "$1" in
    --port) PORT="${2:-}"; shift 2 ;;
    --port=*) PORT="${1#*=}"; shift ;;
    --storage) STORAGE="${2:-}"; shift 2 ;;
    --storage=*) STORAGE="${1#*=}"; shift ;;
    --prefix) PREFIX="${2:-}"; shift 2 ;;
    --prefix=*) PREFIX="${1#*=}"; shift ;;
    --destdir) DESTDIR="${2:-}"; shift 2 ;;
    --destdir=*) DESTDIR="${1#*=}"; shift ;;
    --docker) DOCKER=1; shift ;;
    --no-service) SERVICE=0; shift ;;
    --skip-build) SKIP_BUILD=1; shift ;;
    --uninstall) ACTION=uninstall; shift ;;
    --purge) PURGE=1; shift ;;
    -h | --help) usage; exit 0 ;;
    *) usage >&2; die "unknown option: $1" ;;
  esac
done

# ---- Validate before touching anything ----
abs() { case "$1" in /*) ;; *) die "$2 must be an absolute path, got: $1" ;; esac; case "$1" in *[!A-Za-z0-9._/-]*) die "$2 may only use letters, digits and . _ / -: $1" ;; esac; }
abs "$PREFIX" --prefix
[ "$PREFIX" != / ] || die "--prefix / would replace the whole system"
[ -z "$STORAGE" ] || abs "$STORAGE" --storage
[ -z "$DESTDIR" ] || { abs "$DESTDIR" --destdir; SERVICE=0; }
if [ -n "$PORT" ]; then
  case "$PORT" in '' | *[!0-9]*) die "--port must be a number" ;; esac
  [ "$PORT" -ge 1 ] && [ "$PORT" -le 65535 ] || die "--port must be 1-65535"
fi
[ "$PURGE" = 0 ] || [ "$ACTION" = uninstall ] || die "--purge only goes with --uninstall"
[ "$(uname -s)" = Linux ] || die "this installer is for Linux; on other systems use Docker (see the README)"
case "$(uname -m)" in x86_64 | aarch64 | arm64) ;; *) die "unsupported CPU $(uname -m): LabPal runs on x86_64 and 64-bit ARM (Raspberry Pi OS 64-bit)" ;; esac

ROOT="$DESTDIR"
if [ -z "$DESTDIR" ] && [ "$(id -u)" -ne 0 ]; then die "run it with sudo (or use --destdir to stage without root)"; fi
if { [ "$SERVICE" = 1 ] || [ "$ACTION" = uninstall ]; } && [ -z "$DESTDIR" ]; then
  command -v systemctl >/dev/null || die "systemd was not found; use --no-service, or Docker"
fi

# ---- Uninstall ----
if [ "$ACTION" = uninstall ]; then
  step "Removing LabPal"
  if [ -z "$DESTDIR" ]; then
    systemctl disable --now labpal.service 2>/dev/null || true
    rm -rf "$UNIT_DIR/labpal.service" "$UNIT_DIR/labpal.service.d/10-install.conf"
    rmdir "$UNIT_DIR/labpal.service.d" 2>/dev/null || true
    systemctl daemon-reload
  fi
  rm -rf "$ROOT$PREFIX" "$ROOT$PREFIX.previous"
  if [ "$PURGE" = 1 ]; then
    rm -rf "$ROOT$DATA" "$ROOT$ETC"
    say "Removed the server, its data and its settings."
  else
    say "Removed the server. Data in $DATA and settings in $ETC are kept (--purge removes them)."
  fi
  exit 0
fi

# ---- Requirements ----
step "Checking requirements"
command -v node >/dev/null || die "Node.js $NODE_MIN or newer is required (https://nodejs.org). Installed with nvm? sudo drops it from PATH: sudo env \"PATH=\$PATH\" ./install.sh"
NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
[ "$NODE_MAJOR" -ge "$NODE_MIN" ] || die "Node.js $NODE_MIN or newer is required; this is $(node -v)"
NODE_BIN="$(command -v node)"
say "Node $(node -v) at $NODE_BIN"
for f in package.json pnpm-lock.yaml drizzle scripts/peer.mjs deploy/labpal.service; do
  [ -e "$SRC/$f" ] || die "run install.sh from a LabPal checkout ($f is missing in $SRC)"
done
command -v ping >/dev/null || say "Note: ping is not installed; ping monitors will fail (apt install iputils-ping)."
command -v smartctl >/dev/null || say "Note: smartctl is not installed; drive health is unavailable (apt install smartmontools)."

# ---- Build, as the user who ran sudo ----
BUILDER="${SUDO_USER:-}"
as_builder() {
  if [ "$(id -u)" -eq 0 ] && [ -n "$BUILDER" ] && [ "$BUILDER" != root ]; then
    sudo -u "$BUILDER" -H env "PATH=$PATH" COREPACK_ENABLE_DOWNLOAD_PROMPT=0 NEXT_TELEMETRY_DISABLED=1 "$@"
  else
    env COREPACK_ENABLE_DOWNLOAD_PROMPT=0 NEXT_TELEMETRY_DISABLED=1 "$@"
  fi
}
if [ "$SKIP_BUILD" = 0 ]; then
  step "Building (a few minutes; on a Raspberry Pi 5 about five)"
  command -v corepack >/dev/null || die "corepack was not found; it ships with Node.js (or: npm install -g corepack)"
  (cd "$SRC" && as_builder corepack pnpm install --frozen-lockfile && as_builder corepack pnpm build)
fi
[ -f "$SRC/.next/standalone/server.js" ] || die "no build found in $SRC/.next/standalone; run without --skip-build"

# ---- Stage the release next to the target, then swap it in ----
step "Installing to $PREFIX"
mkdir -p "$ROOT$(dirname "$PREFIX")"
STAGE="$(mktemp -d "$ROOT$PREFIX.new.XXXXXX")"
trap 'rm -rf "$STAGE"' EXIT
cp -a "$SRC/.next/standalone/." "$STAGE/"
# Never ship the build machine's data or secrets (Next copies .env* files into the build).
rm -rf "$STAGE/data" "$STAGE"/.env "$STAGE"/.env.*
mkdir -p "$STAGE/.next"
cp -a "$SRC/.next/static" "$STAGE/.next/static"
rm -rf "$STAGE/public" && cp -a "$SRC/public" "$STAGE/public"
rm -rf "$STAGE/drizzle" && cp -a "$SRC/drizzle" "$STAGE/drizzle"
cp "$SRC/scripts/peer.mjs" "$STAGE/peer.mjs"
chmod -R u=rwX,go=rX "$STAGE"

if [ "$SERVICE" = 1 ] && systemctl is-active --quiet labpal.service; then
  say "Stopping the running service for the upgrade"
  systemctl stop labpal.service
fi
if [ -d "$ROOT$PREFIX" ]; then
  rm -rf "$ROOT$PREFIX.previous"
  mv "$ROOT$PREFIX" "$ROOT$PREFIX.previous"
fi
mv "$STAGE" "$ROOT$PREFIX"
trap - EXIT

# ---- Settings, user, data ----
mkdir -p "$ROOT$ETC"
ENVF="$ROOT$ETC/labpal.env"
if [ -n "$STORAGE" ]; then STORE_ENV="STORAGE_ROOT=$STORAGE"; else STORE_ENV="# STORAGE_ROOT=$DATA/files"; fi
if [ ! -f "$ENVF" ]; then
  cat >"$ENVF" <<EOF
# LabPal settings, read by labpal.service. Restart after a change: sudo systemctl restart labpal
PORT=${PORT:-3000}
DATA_DIR=$DATA
# File hub folder (default \$DATA_DIR/files). Outside $DATA it must also be writable by the
# service: run install.sh --storage DIR instead of editing this line.
$STORE_ENV
# Docker through a socket proxy (recommended over the raw socket): deploy/socket-proxy.yml
# DOCKER_HOST=tcp://127.0.0.1:2375
EOF
  say "Wrote $ETC/labpal.env"
else
  # Keep the admin's file; change only what was asked for on the command line.
  setkey() { if grep -q "^$1=" "$ENVF"; then sed -i "s|^$1=.*|$1=$2|" "$ENVF"; else printf '%s=%s\n' "$1" "$2" >>"$ENVF"; fi; }
  [ -z "$PORT" ] || setkey PORT "$PORT"
  [ -z "$STORAGE" ] || setkey STORAGE_ROOT "$STORAGE"
  say "Kept $ETC/labpal.env"
fi
chmod 0640 "$ENVF"
PORT_NOW="$(sed -n 's/^PORT=\([0-9]*\)$/\1/p' "$ENVF" | tail -1)"
PORT_NOW="${PORT_NOW:-3000}"

if [ -z "$DESTDIR" ]; then
  getent group labpal >/dev/null || groupadd --system labpal
  id -u labpal >/dev/null 2>&1 || useradd --system --gid labpal --home-dir "$DATA" --no-create-home --shell /usr/sbin/nologin labpal
  chgrp labpal "$ENVF"
  # Node installed under a home directory (nvm) is usually not reachable by a system user.
  GID="$(getent group labpal | cut -d: -f3)"
  read -r PING_LO PING_HI </proc/sys/net/ipv4/ping_group_range 2>/dev/null || { PING_LO=1; PING_HI=0; }
  if [ "$GID" -lt "$PING_LO" ] || [ "$GID" -gt "$PING_HI" ]; then
    say "Note: ping monitors need unprivileged ICMP for group labpal (gid $GID); this machine allows $PING_LO-$PING_HI."
    say "      Fix: echo 'net.ipv4.ping_group_range = 0 2147483647' | sudo tee /etc/sysctl.d/60-labpal-ping.conf && sudo sysctl --system"
  fi
  sudo -u labpal test -x "$NODE_BIN" || die "the labpal user cannot run $NODE_BIN; install Node.js $NODE_MIN system-wide (e.g. /usr/bin/node from nodejs.org or NodeSource) and run install.sh again"
fi
mkdir -p "$ROOT$DATA"
chmod 0750 "$ROOT$DATA"
[ -n "$DESTDIR" ] || chown labpal:labpal "$ROOT$DATA"
if [ -n "$STORAGE" ]; then
  mkdir -p "$ROOT$STORAGE"
  [ -n "$DESTDIR" ] || chown labpal:labpal "$ROOT$STORAGE"
fi

# ---- systemd ----
mkdir -p "$ROOT$UNIT_DIR/labpal.service.d"
sed -e "s|^WorkingDirectory=.*|WorkingDirectory=$PREFIX|" -e "s|^ExecStart=/usr/bin/env node |ExecStart=$NODE_BIN |" "$SRC/deploy/labpal.service" >"$ROOT$UNIT_DIR/labpal.service"
DROPIN="$ROOT$UNIT_DIR/labpal.service.d/10-install.conf"
STORE_LINE=""
if [ -n "$STORAGE" ]; then STORE_LINE="ReadWritePaths=$STORAGE"; elif [ -f "$DROPIN" ]; then STORE_LINE="$(grep '^ReadWritePaths=' "$DROPIN" || true)"; fi
DOCKER_LINE=""
if [ "$DOCKER" = 1 ]; then
  [ -n "$DESTDIR" ] || getent group docker >/dev/null || die "--docker: there is no docker group on this machine"
  DOCKER_LINE="SupplementaryGroups=docker"
elif [ -f "$DROPIN" ]; then DOCKER_LINE="$(grep '^SupplementaryGroups=' "$DROPIN" || true)"; fi
{
  printf '# Written by install.sh; your own changes belong in "systemctl edit labpal".\n[Service]\n'
  [ -z "$STORE_LINE" ] || printf '%s\n' "$STORE_LINE"
  [ -z "$DOCKER_LINE" ] || printf '%s\n' "$DOCKER_LINE"
} >"$DROPIN"

if [ "$SERVICE" = 0 ]; then
  step "Done (files only)"
  say "Server in $ROOT$PREFIX, unit in $ROOT$UNIT_DIR/labpal.service."
  exit 0
fi

step "Starting labpal.service"
systemctl daemon-reload
systemctl enable --now labpal.service >/dev/null
for _ in $(seq 1 60); do
  if node -e "fetch('http://127.0.0.1:$PORT_NOW/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" 2>/dev/null; then
    IP="$(hostname -I 2>/dev/null | awk '{print $1}')"
    say "LabPal is running: http://${IP:-localhost}:$PORT_NOW"
    say "Open it and create the admin account. Logs: journalctl -u labpal -f"
    [ ! -d "$PREFIX.previous" ] || say "The previous version is in $PREFIX.previous."
    exit 0
  fi
  sleep 1
done
say "LabPal did not answer on port $PORT_NOW within 60 s. Recent log:"
journalctl -u labpal -n 40 --no-pager || true
exit 1

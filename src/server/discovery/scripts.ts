import 'server-only';
import { PAIR_CODE_RE } from '@/lib/pair-code';
import { PAIR_TOKEN_RE } from './pair';

const SERVER_URL_RE = /^https?:\/\/[A-Za-z0-9._:[\]-]+$/;

function assertInputs(serverUrl: string, rawToken: string) {
  if (!SERVER_URL_RE.test(serverUrl)) throw new Error('Invalid server URL');
  if (!PAIR_TOKEN_RE.test(rawToken) && !PAIR_CODE_RE.test(rawToken)) throw new Error('Invalid pairing token');
}

/** Resolves the server base URL from forwarded headers or the request URL. */
export function resolvePairServerUrl(req: Request): string {
  const u = new URL(req.url);
  const proto = req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim() || u.protocol.replace(':', '');
  const host = req.headers.get('x-forwarded-host')?.split(',')[0]?.trim() || req.headers.get('host') || u.host;
  const scheme = proto === 'https' ? 'https' : 'http';
  return `${scheme}://${host}`;
}

/** Builds the HTTP Response serving either the PowerShell (`?os=windows`) or POSIX pairing script. */
export function buildPairScriptResponse(req: Request, secret: string): Response {
  const serverUrl = resolvePairServerUrl(req);
  const os = new URL(req.url).searchParams.get('os');
  if (os === 'windows') {
    return new Response(renderPowerShellPairScript({ serverUrl, token: secret }), {
      headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' },
    });
  }
  return new Response(renderPosixPairScript({ serverUrl, token: secret }), {
    headers: { 'content-type': 'text/x-shellscript; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' },
  });
}

/** Renders a minimal POSIX shell script that reads exact hardware facts and POSTs to `/api/ingest`. */
export function renderPosixPairScript(opts: { serverUrl: string; token: string }): string {
  assertInputs(opts.serverUrl, opts.token);
  const { serverUrl, token: pairKey } = opts;
  return `#!/bin/sh
set -eu

SERVER="${serverUrl}"
AUTH_KEY="${pairKey}"

read_file() {
  if [ -r "$1" ]; then
    tr -d '\\r\\n' < "$1" 2>/dev/null || true
  fi
}

json_esc() {
  printf '%s' "$1" | sed -e 's/\\\\/\\\\\\\\/g' -e 's/"/\\\\"/g' | tr '\\r\\n\\t' '   '
}

HOST="$(hostname 2>/dev/null || read_file /etc/hostname || printf 'host')"
HOST_ID="$(printf '%s' "$HOST" | tr '[:upper:]' '[:lower:]' | sed -e 's/[^a-z0-9-]/-/g' -e 's/^-*//' -e 's/-*$//' | cut -c1-63)"
[ -n "$HOST_ID" ] || HOST_ID="host"

OS_NAME="$(uname -sr 2>/dev/null || printf 'Unix')"
if [ -r /etc/os-release ]; then
  PRETTY="$(sed -n 's/^PRETTY_NAME=//p' /etc/os-release | head -n1 | tr -d '"')"
  [ -n "$PRETTY" ] && OS_NAME="$PRETTY"
fi
ARCH="$(uname -m 2>/dev/null || printf 'unknown')"

VENDOR="$(read_file /sys/class/dmi/id/sys_vendor)"
PRODUCT="$(read_file /sys/class/dmi/id/product_name)"
VERSION="$(read_file /sys/class/dmi/id/product_version)"
BOARD="$(read_file /sys/class/dmi/id/board_name)"
CHASSIS="$(read_file /sys/class/dmi/id/chassis_type)"
DT_MODEL="$(tr -d '\\0\\r\\n' < /proc/device-tree/model 2>/dev/null || true)"

MODEL=""
if [ -n "$DT_MODEL" ]; then
  MODEL="$DT_MODEL"
elif [ -n "$VENDOR" ] || [ -n "$PRODUCT" ]; then
  MODEL="$VENDOR $PRODUCT"
  case "$VERSION" in
    *[a-zA-Z][a-zA-Z][a-zA-Z]*)
      MODEL="$MODEL $VERSION"
      ;;
  esac
elif [ -n "$BOARD" ]; then
  MODEL="$BOARD"
elif command -v sysctl >/dev/null 2>&1; then
  MODEL="$(sysctl -n hw.model 2>/dev/null || true)"
fi
MODEL="$(printf '%s' "$MODEL" | sed -e 's/  */ /g' -e 's/^ *//' -e 's/ *$//')"

IP=""
if command -v ip >/dev/null 2>&1; then
  IP="$(ip route get 1.1.1.1 2>/dev/null | sed -n 's/.* src \\([0-9.]*\\).*/\\1/p' | head -n1 || true)"
fi
if [ -z "$IP" ] && command -v hostname >/dev/null 2>&1; then
  IP="$(hostname -I 2>/dev/null | awk '{print $1}' || true)"
fi

CPU_MODEL=""
CORES="0"
if [ -r /proc/cpuinfo ]; then
  CPU_MODEL="$(sed -n 's/^model name[[:space:]]*:[[:space:]]*//p' /proc/cpuinfo | head -n1 || true)"
  CORES="$(grep -c '^processor' /proc/cpuinfo 2>/dev/null || printf '0')"
elif command -v sysctl >/dev/null 2>&1; then
  CPU_MODEL="$(sysctl -n machdep.cpu.brand_string 2>/dev/null || true)"
  CORES="$(sysctl -n hw.ncpu 2>/dev/null || printf '0')"
fi
[ -n "$CORES" ] || CORES="0"

MEM_TOTAL="0"
MEM_USED="0"
if [ -r /proc/meminfo ]; then
  MT_KB="$(awk '/^MemTotal:/ {print $2}' /proc/meminfo)"
  MA_KB="$(awk '/^MemAvailable:/ {print $2}' /proc/meminfo)"
  [ -n "$MA_KB" ] || MA_KB="$(awk '/^MemFree:/ {print $2}' /proc/meminfo)"
  MT_KB="\${MT_KB:-0}"
  MA_KB="\${MA_KB:-0}"
  MEM_TOTAL=$((MT_KB * 1024))
  if [ "$MT_KB" -ge "$MA_KB" ]; then
    MEM_USED=$(((MT_KB - MA_KB) * 1024))
  fi
elif command -v sysctl >/dev/null 2>&1; then
  MEM_TOTAL="$(sysctl -n hw.memsize 2>/dev/null || printf '0')"
  MEM_USED="0"
fi

UPTIME="0"
if [ -r /proc/uptime ]; then
  UPTIME="$(awk '{printf "%d", $1}' /proc/uptime)"
fi

LOAD="null"
if [ -r /proc/loadavg ]; then
  LVAL="$(awk '{print $1}' /proc/loadavg)"
  case "$LVAL" in
    [0-9]*) LOAD="$LVAL" ;;
  esac
fi

TEMP="null"
if [ -d /sys/class/hwmon ]; then
  for h in /sys/class/hwmon/hwmon*; do
    name="$(read_file "$h/name")"
    case "$name" in
      coretemp|k10temp|zenpower|cpu_thermal|soc_thermal|x86_pkg_temp)
        for tf in "$h"/temp*_input; do
          [ -r "$tf" ] || continue
          mc="$(read_file "$tf")"
          if [ -n "$mc" ] && [ "$mc" -gt 0 ] 2>/dev/null; then
            TEMP="$(awk -v m="$mc" 'BEGIN { printf "%.1f", m/1000 }')"
            break 2
          fi
        done
        ;;
    esac
  done
fi
if [ "$TEMP" = "null" ] && [ -r /sys/class/thermal/thermal_zone0/temp ]; then
  mc="$(read_file /sys/class/thermal/thermal_zone0/temp)"
  if [ -n "$mc" ] && [ "$mc" -gt 0 ] 2>/dev/null; then
    TEMP="$(awk -v m="$mc" 'BEGIN { printf "%.1f", m/1000 }')"
  fi
fi

DISK_USED="0"
DISK_SIZE="0"
if command -v df >/dev/null 2>&1; then
  DISK_LINE="$(df -Pk / 2>/dev/null | awk 'NR==2 {print $2, $3}')"
  if [ -n "$DISK_LINE" ]; then
    DS_KB="$(printf '%s' "$DISK_LINE" | awk '{print $1}')"
    DU_KB="$(printf '%s' "$DISK_LINE" | awk '{print $2}')"
    DISK_SIZE=$((DS_KB * 1024))
    DISK_USED=$((DU_KB * 1024))
  fi
fi

CPU_JSON=""
if [ -n "$CPU_MODEL" ] || [ "$CORES" -gt 0 ] 2>/dev/null; then
  CPU_JSON=",\\"hw\\":{\\"cpu\\":{\\"model\\":\\"$(json_esc "$CPU_MODEL")\\",\\"cores\\":$CORES,\\"threads\\":$CORES,\\"sockets\\":null,\\"ghz\\":null,\\"maxGhz\\":null}}"
fi

PAYLOAD="$(printf '{"hostId":"%s","name":"%s","archetype":"auto","chassisType":"%s","model":"%s","os":"%s","arch":"%s","ip":"%s","telemetry":{"cpu":0,"memUsed":%s,"memTotal":%s,"temp":%s,"rx":0,"tx":0,"linkUp":true,"uptimeSec":%s,"load":%s,"disks":[{"mount":"/","used":%s,"size":%s}]%s}}' \\
  "$(json_esc "$HOST_ID")" \\
  "$(json_esc "$HOST")" \\
  "$(json_esc "$CHASSIS")" \\
  "$(json_esc "$MODEL")" \\
  "$(json_esc "$OS_NAME")" \\
  "$(json_esc "$ARCH")" \\
  "$(json_esc "$IP")" \\
  "$MEM_USED" \\
  "$MEM_TOTAL" \\
  "$TEMP" \\
  "$UPTIME" \\
  "$LOAD" \\
  "$DISK_USED" \\
  "$DISK_SIZE" \\
  "$CPU_JSON")"

if command -v curl >/dev/null 2>&1; then
  curl -fsS -X POST "$SERVER/api/ingest" \\
    -H "Content-Type: application/json" \\
    -H "Authorization: Bearer $AUTH_KEY" \\
    -d "$PAYLOAD" >/dev/null
elif command -v wget >/dev/null 2>&1; then
  wget -qO- --header="Content-Type: application/json" \\
    --header="Authorization: Bearer $AUTH_KEY" \\
    --post-data="$PAYLOAD" "$SERVER/api/ingest" >/dev/null
else
  echo "LabPal pairing requires curl or wget." >&2
  exit 1
fi

echo "Paired $HOST with LabPal ($SERVER)."
echo "For continuous 15 s telemetry, run the LabPal agent container with AGENT_MODE=true and LABPAL_SERVER=$SERVER (or node --import ./peer.mjs server.js with AGENT_MODE=true)."
`;
}

/** Renders a minimal PowerShell 5+ script that reads exact Windows hardware facts and POSTs to `/api/ingest`. */
export function renderPowerShellPairScript(opts: { serverUrl: string; token: string }): string {
  assertInputs(opts.serverUrl, opts.token);
  const { serverUrl, token: pairKey } = opts;
  return `$ErrorActionPreference = 'Stop'

$Server = '${serverUrl}'
$AuthKey = '${pairKey}'

$cs = Get-CimInstance Win32_ComputerSystem
$enc = Get-CimInstance Win32_SystemEnclosure | Select-Object -First 1
$cpu = Get-CimInstance Win32_Processor | Select-Object -First 1
$os = Get-CimInstance Win32_OperatingSystem
$disk = Get-CimInstance Win32_LogicalDisk -Filter "DeviceID='C:'" | Select-Object -First 1

$hostName = $env:COMPUTERNAME
$hostId = ($hostName.ToLower() -replace '[^a-z0-9-]+', '-').Trim('-')
if (-not $hostId) { $hostId = 'host' }
if ($hostId.Length -gt 63) { $hostId = $hostId.Substring(0, 63) }

$ipObj = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
  Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' -and $_.InterfaceAlias -notlike '*Loopback*' } |
  Select-Object -First 1
$ip = if ($ipObj) { $ipObj.IPAddress } else { '' }

$memTotal = [int64]$cs.TotalPhysicalMemory
$memFree = [int64]$os.FreePhysicalMemory * 1024
$memUsed = [Math]::Max([int64]0, $memTotal - $memFree)
$uptimeSec = [int64]((Get-Date) - $os.LastBootUpTime).TotalSeconds
$chassis = if ($enc -and $enc.ChassisTypes -and $enc.ChassisTypes.Count -gt 0) { [string]$enc.ChassisTypes[0] } else { '' }
$diskSize = if ($disk) { [int64]$disk.Size } else { 0 }
$diskUsed = if ($disk) { [int64]($disk.Size - $disk.FreeSpace) } else { 0 }
$model = ("$($cs.Manufacturer) $($cs.Model)").Trim()

$payload = @{
  hostId = $hostId
  name = $hostName
  archetype = 'auto'
  chassisType = $chassis
  model = $model
  os = $os.Caption
  arch = $env:PROCESSOR_ARCHITECTURE
  ip = $ip
  telemetry = @{
    cpu = [double]($cpu.LoadPercentage | ForEach-Object { if ($_ -ne $null) { $_ } else { 0 } })
    memUsed = $memUsed
    memTotal = $memTotal
    temp = $null
    rx = 0
    tx = 0
    linkUp = $true
    uptimeSec = $uptimeSec
    load = $null
    disks = @(
      @{ mount = 'C:'; used = $diskUsed; size = $diskSize }
    )
    hw = @{
      cpu = @{
        model = ($cpu.Name).Trim()
        cores = [int]$cpu.NumberOfCores
        threads = [int]$cpu.NumberOfLogicalProcessors
        sockets = 1
        ghz = $null
        maxGhz = if ($cpu.MaxClockSpeed) { [Math]::Round($cpu.MaxClockSpeed / 1000, 2) } else { $null }
      }
    }
  }
} | ConvertTo-Json -Depth 6 -Compress

Invoke-RestMethod -Method Post -Uri "$Server/api/ingest" \`
  -ContentType 'application/json' \`
  -Headers @{ Authorization = "Bearer $AuthKey" } \`
  -Body $payload | Out-Null

Write-Host "Paired $hostName with LabPal ($Server)."
Write-Host "For continuous 15 s telemetry, run the LabPal agent with AGENT_MODE=true and LABPAL_SERVER=$Server."
`;
}

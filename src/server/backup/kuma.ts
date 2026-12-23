import 'server-only';
import { z } from 'zod';
import type { ConfigFile, ImportSkip } from './config';
import { CONFIG_FORMAT, CONFIG_VERSION } from './config';

/**
 * Uptime Kuma 1.x backup (Settings → Backup → Export, a JSON file with `monitorList` and
 * `notificationList`) → LabPal config file. Pure. Anything LabPal cannot check the same way is
 * skipped with a reason instead of being imported half-right.
 */

const kumaNotification = z.object({
  id: z.number(),
  name: z.string().nullable().optional(),
  active: z.union([z.boolean(), z.number()]).nullable().optional(),
  // Kuma stores the notification settings as a JSON string.
  config: z.string().nullable().optional(),
});

const kumaMonitor = z
  .object({
    id: z.number().optional(),
    name: z.string().nullable().optional(),
    type: z.string(),
    url: z.string().nullable().optional(),
    method: z.string().nullable().optional(),
    hostname: z.string().nullable().optional(),
    port: z.union([z.number(), z.string()]).nullable().optional(),
    interval: z.number().nullable().optional(),
    maxretries: z.number().nullable().optional(),
    timeout: z.number().nullable().optional(),
    keyword: z.string().nullable().optional(),
    invertKeyword: z.union([z.boolean(), z.number()]).nullable().optional(),
    ignoreTls: z.union([z.boolean(), z.number()]).nullable().optional(),
    accepted_statuscodes: z.array(z.string()).nullable().optional(),
    dns_resolve_type: z.string().nullable().optional(),
    dns_resolve_server: z.string().nullable().optional(),
    docker_container: z.string().nullable().optional(),
    active: z.union([z.boolean(), z.number()]).nullable().optional(),
    notificationIDList: z.record(z.string(), z.union([z.boolean(), z.number()])).nullable().optional(),
  })
  .passthrough();

const kumaBackup = z.object({
  version: z.string().optional(),
  notificationList: z.array(kumaNotification).default([]),
  monitorList: z.array(kumaMonitor),
});

export function isKumaBackup(raw: unknown): boolean {
  return !!raw && typeof raw === 'object' && Array.isArray((raw as { monitorList?: unknown }).monitorList);
}

const truthy = (v: unknown) => v === true || v === 1;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const DNS_TYPES = new Set(['A', 'AAAA', 'CNAME', 'MX', 'TXT', 'NS']);

/** Kuma notification provider → LabPal channel type + config. */
function mapNotification(cfg: Record<string, unknown>): { type: string; config: Record<string, unknown> } | { reason: string } {
  const s = (k: string) => (typeof cfg[k] === 'string' ? (cfg[k] as string) : '');
  switch (cfg.type) {
    case 'discord':
      return { type: 'discord', config: { webhookUrl: s('discordWebhookUrl') } };
    case 'slack':
      return { type: 'slack', config: { webhookUrl: s('slackwebhookURL') } };
    case 'telegram':
      return { type: 'telegram', config: { botToken: s('telegramBotToken'), chatId: s('telegramChatID') } };
    case 'ntfy':
      return { type: 'ntfy', config: { serverUrl: s('ntfyserverurl') || 'https://ntfy.sh', topic: s('ntfytopic'), token: s('ntfyaccesstoken') } };
    case 'webhook':
      return { type: 'webhook', config: { url: s('webhookURL') } };
    default:
      return { reason: `provider "${String(cfg.type ?? 'unknown')}" is not supported` };
  }
}

export function kumaToConfig(raw: unknown): { config: ConfigFile; skipped: ImportSkip[] } {
  const k = kumaBackup.parse(raw);
  const skipped: ImportSkip[] = [];
  const config: Required<Pick<ConfigFile, 'channels' | 'monitors'>> & ConfigFile = {
    format: CONFIG_FORMAT,
    version: CONFIG_VERSION,
    settings: {},
    channels: [],
    monitors: [],
  };

  const refs = new Set<string>();
  for (const n of k.notificationList) {
    const name = n.name?.trim() || `Notification ${n.id}`;
    let cfg: Record<string, unknown>;
    try {
      cfg = JSON.parse(n.config ?? '{}') as Record<string, unknown>;
    } catch {
      skipped.push({ kind: 'notification', name, reason: 'its settings are not valid JSON' });
      continue;
    }
    const mapped = mapNotification(cfg);
    if ('reason' in mapped) {
      skipped.push({ kind: 'notification', name, reason: mapped.reason });
      continue;
    }
    const ref = `kuma-${n.id}`;
    refs.add(ref);
    config.channels.push({ ref, name: name.slice(0, 80), type: mapped.type, config: mapped.config, enabled: n.active === undefined || n.active === null ? true : truthy(n.active) });
  }

  for (const m of k.monitorList) {
    const name = (m.name?.trim() || `${m.type} monitor`).slice(0, 80);
    const skip = (reason: string) => skipped.push({ kind: 'monitor', name, reason });
    const interval = m.interval ?? 60;
    const common = {
      name,
      intervalSec: clamp(Math.round(interval), 10, 86400),
      retries: clamp(Math.round(m.maxretries ?? 0), 0, 10),
      // Kuma's timeout is in seconds (default 0.8 × interval); 0 or missing means "default".
      timeoutMs: m.timeout && m.timeout > 0 ? clamp(Math.round(m.timeout * 1000), 500, 60000) : 10000,
      enabled: m.active === undefined || m.active === null ? true : truthy(m.active),
      isPublic: false,
      channels: Object.entries(m.notificationIDList ?? {})
        .filter(([, on]) => truthy(on))
        .map(([id]) => `kuma-${id}`)
        .filter((r) => refs.has(r)),
    };
    const method = (m.method ?? 'GET').toUpperCase();
    switch (m.type) {
      case 'http':
      case 'keyword': {
        if (!m.url) {
          skip('no URL');
          break;
        }
        if (method !== 'GET' && method !== 'HEAD') {
          skip(`HTTP ${method} checks are not supported (GET and HEAD only)`);
          break;
        }
        if (m.type === 'keyword' && truthy(m.invertKeyword)) {
          skip('inverted keyword checks are not supported');
          break;
        }
        config.monitors.push({
          ...common,
          type: 'http',
          config: {
            url: m.url,
            method,
            expectedStatus: (m.accepted_statuscodes?.length ? m.accepted_statuscodes : ['200-299']).join(','),
            keyword: m.type === 'keyword' ? (m.keyword ?? '') : '',
            ignoreTls: truthy(m.ignoreTls),
          },
        });
        break;
      }
      case 'port':
        config.monitors.push({ ...common, type: 'tcp', config: { host: m.hostname ?? '', port: Number(m.port) } });
        break;
      case 'ping':
        config.monitors.push({ ...common, type: 'ping', config: { host: m.hostname ?? '' } });
        break;
      case 'dns': {
        const recordType = (m.dns_resolve_type ?? 'A').toUpperCase();
        if (!DNS_TYPES.has(recordType)) {
          skip(`DNS record type ${recordType} is not supported`);
          break;
        }
        // Kuma's default resolver is 1.1.1.1; keep whatever the monitor used.
        config.monitors.push({ ...common, type: 'dns', config: { hostname: m.hostname ?? '', recordType, server: m.dns_resolve_server ?? '' } });
        break;
      }
      case 'docker':
        config.monitors.push({ ...common, type: 'docker', config: { container: m.docker_container ?? '' } });
        break;
      case 'group':
        skip('monitor groups are not supported; their members are imported on their own');
        break;
      default:
        skip(`type "${m.type}" is not supported`);
    }
  }
  return { config, skipped };
}

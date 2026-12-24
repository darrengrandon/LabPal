import { z } from 'zod';
import { HHMM, isTimeZone } from './alerting';

/** Hostname or IP literal. Rejects leading '-' so values can never be read as CLI flags. */
export const hostSchema = z
  .string()
  .trim()
  .min(1)
  .max(253)
  .regex(/^(?!-)[A-Za-z0-9._:%[\]-]+$/, 'Enter a hostname or IP address');

const httpUrl = z
  .string()
  .trim()
  .url('Enter a full URL, e.g. https://example.com')
  .refine((u) => /^https?:\/\//i.test(u), 'URL must start with http:// or https://');

export const statusRangeSchema = z
  .string()
  .trim()
  .regex(/^\d{3}(-\d{3})?(,\s*\d{3}(-\d{3})?)*$/, 'Use codes or ranges, e.g. 200-299,301');

export const httpConfig = z.object({
  url: httpUrl,
  method: z.enum(['GET', 'HEAD']).default('GET'),
  expectedStatus: statusRangeSchema.default('200-299'),
  keyword: z.string().max(200).optional().default(''),
  sslExpiryDays: z.coerce.number().int().min(0).max(365).default(14),
  ignoreTls: z.boolean().default(false),
});
export const tcpConfig = z.object({ host: hostSchema, port: z.coerce.number().int().min(1).max(65535) });
export const pingConfig = z.object({ host: hostSchema });
export const dnsConfig = z.object({
  hostname: hostSchema,
  recordType: z.enum(['A', 'AAAA', 'CNAME', 'MX', 'TXT', 'NS']).default('A'),
  server: z.union([hostSchema, z.literal('')]).optional().default(''),
  expected: z.string().max(200).optional().default(''),
});
export const dockerConfig = z.object({ container: z.string().trim().min(1).max(128).regex(/^[A-Za-z0-9_.-]+$/) });

/** A monitor's quiet hours rule (see `alerting.ts`); "inherit" uses the global quiet hours. */
export const monitorQuiet = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('inherit') }),
  z.object({ mode: z.literal('off') }),
  z.object({ mode: z.literal('custom'), start: z.string().regex(HHMM, 'Use HH:MM'), end: z.string().regex(HHMM, 'Use HH:MM') }),
]);

/** Global quiet hours (Settings). */
export const quietHoursInput = z.object({
  enabled: z.boolean(),
  start: z.string().regex(HHMM, 'Use HH:MM'),
  end: z.string().regex(HHMM, 'Use HH:MM'),
  timeZone: z.string().max(64).refine(isTimeZone, 'Unknown time zone'),
});

export const monitorInput = z.discriminatedUnion('type', [
  z.object({ type: z.literal('http'), config: httpConfig }),
  z.object({ type: z.literal('tcp'), config: tcpConfig }),
  z.object({ type: z.literal('ping'), config: pingConfig }),
  z.object({ type: z.literal('dns'), config: dnsConfig }),
  z.object({ type: z.literal('docker'), config: dockerConfig }),
]).and(
  z.object({
    name: z.string().trim().min(1, 'Name is required').max(80),
    intervalSec: z.coerce.number().int().min(10).max(86400).default(60),
    timeoutMs: z.coerce.number().int().min(500).max(60000).default(10000),
    retries: z.coerce.number().int().min(0).max(10).default(2),
    hostId: z.string().max(64).nullable().optional().default(null),
    isPublic: z.boolean().default(false),
    enabled: z.boolean().default(true),
    channelIds: z.array(z.number().int().positive()).max(50).default([]),
    quiet: monitorQuiet.default({ mode: 'inherit' }),
    /** Minutes between reminders while down; 0 = none; at most a week. */
    renotifyMin: z.coerce.number().int().min(0).max(10080).default(0),
  }),
);
export type MonitorInput = z.infer<typeof monitorInput>;

export type HttpConfig = z.infer<typeof httpConfig>;
export type TcpConfig = z.infer<typeof tcpConfig>;
export type PingConfig = z.infer<typeof pingConfig>;
export type DnsConfig = z.infer<typeof dnsConfig>;
export type DockerConfig = z.infer<typeof dockerConfig>;

export const channelConfigs = {
  discord: z.object({ webhookUrl: httpUrl }),
  slack: z.object({ webhookUrl: httpUrl }),
  telegram: z.object({
    botToken: z.string().trim().regex(/^\d+:[A-Za-z0-9_-]+$/, 'Bot token looks like 123456:ABC-xyz'),
    chatId: z.string().trim().regex(/^-?\d+$|^@[A-Za-z0-9_]{4,}$/, 'Numeric chat id or @channel'),
  }),
  ntfy: z.object({
    serverUrl: httpUrl.default('https://ntfy.sh'),
    topic: z.string().trim().regex(/^[A-Za-z0-9_-]{1,64}$/, 'Letters, digits, - and _ only'),
    token: z.string().max(200).optional().default(''),
  }),
  webhook: z.object({ url: httpUrl }),
} as const;
export type ChannelType = keyof typeof channelConfigs;

export const channelInput = z.discriminatedUnion('type', [
  z.object({ type: z.literal('discord'), config: channelConfigs.discord }),
  z.object({ type: z.literal('slack'), config: channelConfigs.slack }),
  z.object({ type: z.literal('telegram'), config: channelConfigs.telegram }),
  z.object({ type: z.literal('ntfy'), config: channelConfigs.ntfy }),
  z.object({ type: z.literal('webhook'), config: channelConfigs.webhook }),
]).and(z.object({ name: z.string().trim().min(1).max(80), enabled: z.boolean().default(true) }));

export const maintenanceInput = z
  .object({
    title: z.string().trim().min(1).max(120),
    startsAt: z.coerce.number().int().positive(),
    endsAt: z.coerce.number().int().positive(),
    monitorIds: z.array(z.number().int().positive()).max(500).default([]),
  })
  .refine((m) => m.endsAt > m.startsAt, { message: 'End must be after start', path: ['endsAt'] });

const bytes = z.number().min(0).max(1e18);
const count = z.number().min(0).max(1e15).nullable();
const hexId = z.string().regex(/^(0x)?[0-9a-f]{4}$/i);
const devName = z.string().regex(/^[A-Za-z0-9._:-]{1,64}$/);
const driveSchema = z.object({
  name: devName,
  device: z.string().max(128),
  kind: z.enum(['nvme', 'ssd', 'hdd', 'sd', 'emmc', 'usb', 'other']),
  interface: z.string().max(32),
  model: z.string().max(120),
  brand: z.string().max(64).nullable(),
  serial: z.string().max(64).nullable(),
  size: bytes,
  removable: z.boolean(),
  temp: z.number().min(-50).max(150).nullable(),
  smart: z.enum(['ok', 'failing', 'unknown']),
  health: z
    .discriminatedUnion('available', [
      z.object({
        available: z.literal(true),
        passed: z.boolean().nullable(),
        temp: z.number().min(-50).max(150).nullable(),
        hours: count,
        cycles: count,
        wear: z.number().min(0).max(255).nullable(),
        spare: z.number().min(0).max(255).nullable(),
        reallocated: count,
        pending: count,
        uncorrectable: count,
        mediaErrors: count,
      }),
      z.object({ available: z.literal(false), reason: z.enum(['missing', 'permission', 'unsupported', 'error']) }),
    ])
    .optional(),
  raid: devName.nullable(),
  partitions: z
    .array(
      z.object({
        name: devName,
        label: z.string().max(64).nullable(),
        fsType: z.string().max(32).nullable(),
        mount: z.string().max(256).nullable(),
        size: bytes,
        used: bytes.nullable(),
        available: bytes.nullable(),
        raid: devName.nullable(),
      }),
    )
    .max(128),
});

export const telemetrySchema = z.object({
  cpu: z.number().min(0).max(100),
  memUsed: z.number().min(0),
  memTotal: z.number().min(0),
  temp: z.number().min(-50).max(150).nullable(),
  rx: z.number().min(0),
  tx: z.number().min(0),
  linkUp: z.boolean(),
  uptimeSec: z.number().min(0),
  load: z.number().min(0).nullable(),
  disks: z.array(z.object({ mount: z.string().max(256), used: z.number().min(0), size: z.number().min(0) })).max(32),
  hw: z
    .object({
      cpu: z
        .object({
          model: z.string().max(120),
          cores: z.number().int().min(0).max(4096),
          threads: z.number().int().min(0).max(8192),
          sockets: z.number().int().min(0).max(16).nullable(),
          ghz: z.number().min(0).max(20).nullable(),
          maxGhz: z.number().min(0).max(20).nullable(),
        })
        .optional(),
      mem: z.object({ type: z.string().max(32).nullable(), mhz: z.number().min(0).max(20000).nullable(), modules: z.number().int().min(0).max(128).nullable(), vendor: z.string().max(64).nullable().optional(), part: z.string().max(64).nullable().optional() }).optional(),
      gpus: z.array(z.object({ vendor: z.string().max(120), subVendor: z.string().max(120), model: z.string().max(160), vramMb: z.number().int().min(0).max(1_048_576).nullable() })).max(8).optional(),
      nic: z.object({ iface: z.string().max(32), mbps: z.number().min(0).max(1_000_000).nullable() }).optional(),
      fans: z.array(z.object({ label: z.string().max(64), rpm: z.number().min(0).max(100_000) })).max(16).optional(),
      temps: z.array(z.object({ chip: z.string().max(32), label: z.string().max(64), c: z.number().min(-40).max(150) })).max(32).optional(),
      watts: z.number().min(0).max(100_000).nullable().optional(),
      volts: z.number().min(0).max(1000).nullable().optional(),
      /** PCI devices (physical functions) and USB ids, for expansion-card detection. */
      pci: z
        .array(z.object({ address: z.string().regex(/^[0-9a-f]{4}:[0-9a-f]{2}:[0-9a-f]{2}\.[0-7]$/i), vendorId: hexId, deviceId: hexId, classId: z.string().regex(/^(0x)?[0-9a-f]{6}$/i), inSlot: z.boolean().nullable() }))
        .max(128)
        .optional(),
      usb: z.array(z.object({ vendorId: hexId, productId: hexId })).max(64).optional(),
      peripherals: z
        .array(
          z.object({
            id: z.string().regex(/^[A-Za-z0-9._:/-]{1,80}$/),
            bus: z.enum(['usb', 'thunderbolt', 'bluetooth', 'serial']),
            kind: z.enum(['storage', 'zigbee', 'zwave', 'sdr', 'accelerator', 'ups', 'security-key', 'dock', 'egpu', 'serial', 'bluetooth', 'usb']),
            name: z.string().min(1).max(120),
            vendor: z.string().max(120).nullable(),
            vendorId: z.string().regex(/^[0-9a-f]{4}$/).nullable(),
            productId: z.string().regex(/^[0-9a-f]{4}$/).nullable(),
            speedMbps: z.number().min(0).max(200_000).nullable(),
            path: z.string().max(256).nullable(),
            drive: devName.nullable().optional(),
            form: z.enum(['nvme', 'portable', 'stick']).nullable().optional(),
          }),
        )
        .max(32)
        .optional(),
    })
    .optional(),
  storage: z
    .object({
      drives: z.array(driveSchema).max(64),
      arrays: z
        .array(
          z.object({
            name: devName,
            level: z.string().max(16),
            members: z.array(devName).max(64),
            size: bytes,
            mount: z.string().max(256).nullable(),
            used: bytes.nullable(),
            available: bytes.nullable(),
            degraded: z.boolean(),
          }),
        )
        .max(32),
      scans: z
        .array(
          z.object({
            mount: z.string().max(256),
            at: z.number().min(0),
            folders: z.array(z.object({ name: z.string().max(255), category: z.enum(['docker', 'media', 'backups', 'os', 'files', 'home', 'other']), bytes, partial: z.boolean(), denied: z.boolean() })).max(16),
            rest: z.object({ bytes, partial: z.boolean() }),
            partial: z.boolean(),
            skipped: z.enum(['pseudo', 'network', 'denied', 'missing']).nullable(),
          }),
        )
        .max(16)
        .optional(),
      filesRoot: z.string().max(1024).nullable().optional(),
    })
    .optional(),
  snapshot: z.boolean().optional(),
});

export const archetypeSchema = z.enum(['sbc', 'minipc', 'nas', 'tower', 'rack1u', 'rack2u', 'rack4u', 'switch']);
export const bayLayoutSchema = z.enum(['35', '25']);

/**
 * Largest accepted ingest body. A 64-drive NAS with several partitions per drive reports about
 * 200 KB; the cap is checked while the body streams in, before any parsing.
 */
export const INGEST_MAX_BYTES = 1024 * 1024;

export const pairCreateSchema = z.object({
  label: z.string().trim().max(80).optional().default(''),
  targetIp: z.string().trim().max(64).optional().default(''),
});

export const browserPairSchema = z.object({
  code: z.string().trim().min(1, 'Enter the 6-character code').max(20),
  displayName: z.string().trim().max(80).optional().default(''),
  userAgent: z.string().max(400).optional().default(''),
  platform: z.string().max(80).optional().default(''),
  uaModel: z.string().max(80).optional().default(''),
  uaPlatform: z.string().max(80).optional().default(''),
  uaPlatformVersion: z.string().max(40).optional().default(''),
  uaArch: z.string().max(32).optional().default(''),
  uaMobile: z.boolean().nullable().optional().default(null),
  screenWidth: z.number().int().min(0).max(20_000).nullable().optional().default(null),
  screenHeight: z.number().int().min(0).max(20_000).nullable().optional().default(null),
  pixelRatio: z.number().min(0).max(16).nullable().optional().default(null),
  maxTouchPoints: z.number().int().min(0).max(64).nullable().optional().default(null),
  hardwareConcurrency: z.number().int().min(0).max(512).nullable().optional().default(null),
  deviceMemoryGb: z.number().min(0).max(1024).nullable().optional().default(null),
  timezone: z.string().max(80).optional().default(''),
  language: z.string().max(32).optional().default(''),
});

export const ingestSchema = z.object({
  hostId: z.string().trim().regex(/^[a-z0-9][a-z0-9-]{0,62}$/),
  name: z.string().trim().min(1).max(80),
  archetype: z.union([archetypeSchema, z.literal('auto')]).optional().default('auto'),
  chassisType: z.string().max(64).optional().default(''),
  model: z.string().max(200).default(''),
  os: z.string().max(200).default(''),
  arch: z.string().max(32).default(''),
  ip: z.string().max(64).default(''),
  telemetry: telemetrySchema,
  witness: z.object({ serverLatencyMs: z.number().min(0).max(120000).nullable() }).optional(),
});
export type IngestPayload = Omit<z.infer<typeof ingestSchema>, 'archetype' | 'chassisType'> & { archetype: z.infer<typeof archetypeSchema>; chassisType?: string };

export const hostUpdate = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  archetype: archetypeSchema.optional(),
  rackId: z.string().max(64).nullable().optional(),
  rackU: z.number().int().min(1).max(52).nullable().optional(),
  bayLayout: bayLayoutSchema.nullable().optional(),
  switchModel: z.string().trim().max(64).regex(/^[a-z0-9-]+$/).nullable().optional(),
});

export const rackInput = z.object({
  name: z.string().trim().min(1).max(60),
  width: z.enum(['10', '19']),
  units: z.coerce.number().int().min(4).max(52),
});

export const passwordSchema = z.string().min(8, 'At least 8 characters').max(200);

/** Formats zod errors as { field: message } for forms. */
export function fieldErrors(err: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of err.issues) {
    const key = issue.path.filter((p) => p !== 'config').join('.') || '_';
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}

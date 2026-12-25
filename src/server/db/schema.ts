import { sqliteTable, text, integer, real, index, primaryKey } from 'drizzle-orm/sqlite-core';

export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
});

export const racks = sqliteTable('racks', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  width: text('width', { enum: ['10', '19'] }).notNull().default('19'),
  units: integer('units').notNull().default(12),
});

export const hosts = sqliteTable('hosts', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  archetype: text('archetype').notNull(),
  model: text('model').notNull().default(''),
  source: text('source', { enum: ['local', 'agent', 'demo'] }).notNull(),
  os: text('os').notNull().default(''),
  arch: text('arch').notNull().default(''),
  ip: text('ip').notNull().default(''),
  rackId: text('rack_id').references(() => racks.id, { onDelete: 'set null' }),
  rackU: integer('rack_u'),
  bayLayout: text('bay_layout', { enum: ['35', '25'] }),
  switchModel: text('switch_model'),
  lastSeen: integer('last_seen').notNull().default(0),
  telemetry: text('telemetry'),
  witnessLatencyMs: real('witness_latency_ms'),
  createdAt: integer('created_at').notNull(),
});

export const hostMetrics = sqliteTable(
  'host_metrics',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    hostId: text('host_id').notNull().references(() => hosts.id, { onDelete: 'cascade' }),
    ts: integer('ts').notNull(),
    cpu: real('cpu').notNull(),
    mem: real('mem').notNull(),
    temp: real('temp'),
    rx: real('rx').notNull(),
    tx: real('tx').notNull(),
  },
  (t) => [index('host_metrics_host_ts').on(t.hostId, t.ts)],
);

export const monitors = sqliteTable(
  'monitors',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    name: text('name').notNull(),
    type: text('type', { enum: ['http', 'tcp', 'ping', 'dns', 'docker'] }).notNull(),
    config: text('config').notNull(),
    intervalSec: integer('interval_sec').notNull().default(60),
    timeoutMs: integer('timeout_ms').notNull().default(10000),
    retries: integer('retries').notNull().default(2),
    hostId: text('host_id').references(() => hosts.id, { onDelete: 'set null' }),
    isPublic: integer('is_public', { mode: 'boolean' }).notNull().default(false),
    enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
    status: text('status', { enum: ['pending', 'up', 'down', 'maintenance'] }).notNull().default('pending'),
    failCount: integer('fail_count').notNull().default(0),
    lastCheckAt: integer('last_check_at'),
    lastLatencyMs: real('last_latency_ms'),
    lastMessage: text('last_message'),
    sslExpiresAt: integer('ssl_expires_at'),
    sim: text('sim'),
    createdAt: integer('created_at').notNull(),
    /** Quiet hours rule as JSON (`MonitorQuiet`); null inherits the global quiet hours. */
    quiet: text('quiet'),
    /** Minutes between reminders while down; 0 = none. */
    renotifyMin: integer('renotify_min').notNull().default(0),
    /** The last state an alert went out for, and when (alerts held in quiet hours do not count). */
    alertedState: text('alerted_state', { enum: ['up', 'down'] }),
    lastAlertAt: integer('last_alert_at'),
  },
  (t) => [index('monitors_host').on(t.hostId), index('monitors_public_enabled').on(t.isPublic, t.enabled)],
);

export const heartbeats = sqliteTable(
  'heartbeats',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    monitorId: integer('monitor_id').notNull().references(() => monitors.id, { onDelete: 'cascade' }),
    ts: integer('ts').notNull(),
    status: text('status', { enum: ['pending', 'up', 'down', 'maintenance'] }).notNull(),
    latencyMs: real('latency_ms'),
    message: text('message'),
  },
  (t) => [index('heartbeats_monitor_ts').on(t.monitorId, t.ts)],
);

/**
 * Heartbeat counts per monitor, UTC hour (`ts / 3600000`) and status. Maintained by SQLite
 * triggers on `heartbeats` (see the migration that creates it), so every write path, the
 * retention prune and cascades keep it exact. Uptime windows read this instead of the raw rows.
 */
export const heartbeatHours = sqliteTable(
  'heartbeat_hours',
  {
    monitorId: integer('monitor_id').notNull().references(() => monitors.id, { onDelete: 'cascade' }),
    hour: integer('hour').notNull(),
    status: text('status', { enum: ['pending', 'up', 'down', 'maintenance'] }).notNull(),
    n: integer('n').notNull(),
  },
  (t) => [primaryKey({ columns: [t.monitorId, t.hour, t.status] })],
);

export const incidents = sqliteTable(
  'incidents',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    monitorId: integer('monitor_id').notNull().references(() => monitors.id, { onDelete: 'cascade' }),
    startedAt: integer('started_at').notNull(),
    resolvedAt: integer('resolved_at'),
    cause: text('cause').notNull().default(''),
    /** Admin-written explanation, shown on the public status page and in its feed. */
    note: text('note').notNull().default(''),
  },
  (t) => [index('incidents_monitor').on(t.monitorId, t.startedAt), index('incidents_started').on(t.startedAt)],
);

export const maintenance = sqliteTable('maintenance', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  title: text('title').notNull(),
  startsAt: integer('starts_at').notNull(),
  endsAt: integer('ends_at').notNull(),
  /** JSON array of monitor ids; empty array = all monitors */
  monitorIds: text('monitor_ids').notNull().default('[]'),
  createdAt: integer('created_at').notNull(),
});

export const channels = sqliteTable('channels', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  type: text('type', { enum: ['discord', 'slack', 'telegram', 'ntfy', 'webhook'] }).notNull(),
  config: text('config').notNull(),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
  createdAt: integer('created_at').notNull(),
});

export const monitorChannels = sqliteTable(
  'monitor_channels',
  {
    monitorId: integer('monitor_id').notNull().references(() => monitors.id, { onDelete: 'cascade' }),
    channelId: integer('channel_id').notNull().references(() => channels.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.monitorId, t.channelId] })],
);

export const events = sqliteTable(
  'events',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    ts: integer('ts').notNull(),
    level: text('level', { enum: ['info', 'warn', 'error'] }).notNull(),
    source: text('source', { enum: ['monitor', 'alert', 'docker', 'auth', 'system', 'files', 'agent'] }).notNull(),
    message: text('message').notNull(),
  },
  (t) => [index('events_ts').on(t.ts), index('events_source_ts').on(t.source, t.ts), index('events_level_ts').on(t.level, t.ts)],
);

/**
 * Notification audit log: one row per delivery attempt (monitor alerts, reminders, Test Alert),
 * whatever happened. Names are copied so the log still reads after a monitor or channel is
 * deleted (the ids are then set null). Pruned with the history retention.
 */
export const notifications = sqliteTable(
  'notifications',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    ts: integer('ts').notNull(),
    kind: text('kind', { enum: ['down', 'up', 'reminder', 'test'] }).notNull(),
    monitorId: integer('monitor_id').references(() => monitors.id, { onDelete: 'set null' }),
    monitorName: text('monitor_name').notNull(),
    channelId: integer('channel_id').references(() => channels.id, { onDelete: 'set null' }),
    channelName: text('channel_name').notNull(),
    channelType: text('channel_type').notNull(),
    /** sent, failed, simulated (demo mode), or suppressed (quiet hours). */
    outcome: text('outcome', { enum: ['sent', 'failed', 'simulated', 'suppressed'] }).notNull(),
    httpStatus: integer('http_status'),
    error: text('error'),
    durationMs: integer('duration_ms'),
  },
  (t) => [index('notifications_ts').on(t.ts), index('notifications_monitor').on(t.monitorId, t.ts), index('notifications_channel').on(t.channelId, t.ts), index('notifications_outcome_ts').on(t.outcome, t.ts)],
);

export type Host = typeof hosts.$inferSelect;
export type Monitor = typeof monitors.$inferSelect;
export type Heartbeat = typeof heartbeats.$inferSelect;
export type Incident = typeof incidents.$inferSelect;
export type Maintenance = typeof maintenance.$inferSelect;
export type Channel = typeof channels.$inferSelect;
export type Rack = typeof racks.$inferSelect;
export type EventRow = typeof events.$inferSelect;

/** Short-lived, single-use pairing tokens for 1-tap device onboarding (`/pair/[token]`, `/p/[code]`, `/join/[code]`). */
export const pairTokens = sqliteTable(
  'pair_tokens',
  {
    id: text('id').primaryKey(),
    tokenHash: text('token_hash').notNull(),
    codeHash: text('code_hash').notNull().default(''),
    label: text('label').notNull().default(''),
    targetIp: text('target_ip').notNull().default(''),
    createdAt: integer('created_at').notNull(),
    expiresAt: integer('expires_at').notNull(),
    usedAt: integer('used_at'),
    hostId: text('host_id'),
  },
  (t) => [
    index('pair_tokens_hash').on(t.tokenHash),
    index('pair_tokens_code_hash').on(t.codeHash),
    index('pair_tokens_expires').on(t.expiresAt),
  ],
);

/** Browser / phone Web Push subscriptions (VAPID, auth-gated). */
export const pushSubscriptions = sqliteTable(
  'push_subscriptions',
  {
    id: text('id').primaryKey(),
    endpoint: text('endpoint').notNull().unique(),
    p256dh: text('p256dh').notNull(),
    auth: text('auth').notNull(),
    userAgent: text('user_agent').notNull().default(''),
    createdAt: integer('created_at').notNull(),
    lastSentAt: integer('last_sent_at'),
  },
  (t) => [index('push_subscriptions_created').on(t.createdAt)],
);

/** In-app notification inbox with read, pinned, and dismissed state. */
export const inboxNotifications = sqliteTable(
  'inbox_notifications',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    severity: text('severity', { enum: ['info', 'warn', 'error'] }).notNull().default('info'),
    title: text('title').notNull(),
    message: text('message').notNull().default(''),
    sourceType: text('source_type', { enum: ['monitor', 'host', 'push', 'system'] }).notNull().default('system'),
    sourceId: text('source_id').notNull().default(''),
    read: integer('read', { mode: 'boolean' }).notNull().default(false),
    pinned: integer('pinned', { mode: 'boolean' }).notNull().default(false),
    dismissed: integer('dismissed', { mode: 'boolean' }).notNull().default(false),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [
    index('inbox_dismissed_pinned_created').on(t.dismissed, t.pinned, t.createdAt),
    index('inbox_dismissed_read').on(t.dismissed, t.read),
  ],
);

export type PushSubscriptionRow = typeof pushSubscriptions.$inferSelect;
export type InboxNotificationRow = typeof inboxNotifications.$inferSelect;

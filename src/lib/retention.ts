/** How long history is kept, in days. 30 is the default (what LabPal always kept). */
export const RETENTION_DAYS = [7, 30, 90, 365] as const;
export type RetentionDays = (typeof RETENTION_DAYS)[number];
export const isRetentionDays = (n: unknown): n is RetentionDays => RETENTION_DAYS.includes(n as RetentionDays);

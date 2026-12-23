/** What GET /api/settings returns. */
export type Settings = { dockerActions: boolean; allowLinkLocal: boolean; statusTitle: string; statusDescription: string; statusNotes: string; retentionDays: number; quietHours: { enabled: boolean; start: string; end: string; timeZone: string }; ingestToken: string; storageRoot: string; dataDir: string; demo: boolean };

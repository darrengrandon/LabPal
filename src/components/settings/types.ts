/** What GET /api/settings returns. */
export type Settings = { dockerActions: boolean; allowLinkLocal: boolean; statusTitle: string; statusDescription: string; ingestToken: string; storageRoot: string; dataDir: string; demo: boolean };

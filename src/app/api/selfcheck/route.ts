import { api, json } from '@/server/api';
import { getDb } from '@/server/db';
import { runSelfCheck } from '@/server/selfcheck';

/** System Self-Check: database write, scheduler, smartmontools, Docker, retention. */
export const GET = api(async () => json(await runSelfCheck(getDb())));

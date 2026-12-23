import { api, json } from '@/server/api';
import { getDb } from '@/server/db';
import { checkForUpdate } from '@/server/selfcheck';

/** Opt-in release check (Settings); `?force=1` skips the 6-hour cache. Never fails the request. */
export const GET = api(async (req) => json(await checkForUpdate(getDb(), { force: new URL(req.url).searchParams.get('force') === '1' })));

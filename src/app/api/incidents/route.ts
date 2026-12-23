import { api, json } from '@/server/api';
import { getDb } from '@/server/db';
import { listIncidents } from '@/server/queries';

export const GET = api(async () => json({ incidents: listIncidents(getDb(), 200) }));

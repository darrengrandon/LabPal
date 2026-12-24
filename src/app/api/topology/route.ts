import { api, json } from '@/server/api';
import { getDb } from '@/server/db';
import { topologyData } from '@/server/topology';

export const GET = api(async () => json(await topologyData(getDb())));

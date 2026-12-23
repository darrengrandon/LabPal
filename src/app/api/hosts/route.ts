import { api, json } from '@/server/api';
import { getDb } from '@/server/db';
import { rackData } from '@/server/queries';

export const GET = api(async () => json(rackData(getDb())));

import { api, json } from '@/server/api';
import { listDestinations } from '@/server/files/destinations';

export const GET = api(async () => {
  return json({ destinations: listDestinations(), defaultId: 'default' });
});

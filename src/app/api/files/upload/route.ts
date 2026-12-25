import { z } from 'zod';
import { api, body, json } from '@/server/api';
import { uploads } from '@/server/runtime';

export const POST = api(async (req) => {
  const p = await body(req, z.object({ dir: z.string().max(4096), name: z.string().max(255), size: z.number().int().min(0), overwrite: z.boolean().default(false), ensureDirs: z.boolean().default(false) }));
  return json(await uploads().init(p.dir, p.name, p.size, p.overwrite, p.ensureDirs), 201);
});

import 'server-only';
import fs from 'node:fs';
import { env } from '../env';

export function storageRoot(): string {
  const root = env().storageRoot;
  fs.mkdirSync(root, { recursive: true });
  return root;
}

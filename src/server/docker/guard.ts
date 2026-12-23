import 'server-only';
import { HttpError } from '../api';
import { getDb } from '../db';
import { getSetting } from '../db/settings';

export function assertActionsEnabled() {
  if (!getSetting(getDb(), 'dockerActions')) throw new HttpError(403, 'Container actions are off. Enable them in Settings.');
}

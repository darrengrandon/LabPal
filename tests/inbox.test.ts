import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDb, type DB } from '@/server/db';
import { createInboxItem, listInbox, markAllInboxRead, pruneInbox, updateInboxItem } from '@/server/notify/inbox';

let dir: string;
let db: DB;
let close: () => void;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'labpal-inbox-'));
  const o = openDb(path.join(dir, 't.db'));
  db = o.db;
  close = () => o.sqlite.close();
});

afterEach(() => {
  close();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('in-app notification inbox', () => {
  it('supports create, filtering (all/unread/pinned), pin/unpin, dismiss, and markAllRead', () => {
    const a = createInboxItem(db, { severity: 'error', title: 'NAS down', message: 'No reply', sourceType: 'monitor', sourceId: '1' }, 1000);
    const b = createInboxItem(db, { severity: 'warn', title: 'Temp high', message: '82 C', sourceType: 'host', sourceId: 'atlas' }, 2000);
    const c = createInboxItem(db, { severity: 'info', title: 'Test ping', message: 'OK', sourceType: 'push', read: true }, 3000);

    expect(listInbox(db, 'all').unreadCount).toBe(2);
    expect(listInbox(db, 'unread').items.map((x) => x.id)).toEqual([b.id, a.id]);
    expect(listInbox(db, 'pinned').items).toHaveLength(0);

    // Pinning moves item to top and populates pinned list
    updateInboxItem(db, a.id, { pinned: true });
    const afterPin = listInbox(db, 'all');
    expect(afterPin.pinned.map((x) => x.id)).toEqual([a.id]);
    expect(afterPin.items[0]!.id).toBe(a.id);
    expect(listInbox(db, 'pinned').items.map((x) => x.id)).toEqual([a.id]);

    // Mark all read clears unreadCount without touching pinned
    expect(markAllInboxRead(db)).toBe(2);
    expect(listInbox(db, 'all').unreadCount).toBe(0);
    expect(listInbox(db, 'pinned').items).toHaveLength(1);

    // Dismissing unpins and hides item
    updateInboxItem(db, a.id, { dismissed: true });
    expect(listInbox(db, 'pinned').items).toHaveLength(0);
    expect(listInbox(db, 'all').items.map((x) => x.id)).toEqual([c.id, b.id]);

    // Unknown id returns null
    expect(updateInboxItem(db, 99999, { read: true })).toBeNull();
  });

  it('pruneInbox removes only old unpinned read/dismissed rows', () => {
    const oldPinned = createInboxItem(db, { title: 'Keep pinned', pinned: true, read: true }, 100);
    const oldUnread = createInboxItem(db, { title: 'Keep unread', read: false }, 100);
    const oldRead = createInboxItem(db, { title: 'Drop read', read: true }, 100);
    const recentRead = createInboxItem(db, { title: 'Keep recent', read: true }, 5000);

    expect(pruneInbox(db, 1000)).toBe(1);
    const remaining = listInbox(db, 'all').items.map((x) => x.id).sort();
    expect(remaining).toEqual([oldPinned.id, oldUnread.id, recentRead.id].sort());
    expect(remaining).not.toContain(oldRead.id);
  });
});

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { openDb, type DB } from '@/server/db';
import { hosts, racks } from '@/server/db/schema';
import { checkRackResize, resolvePlacement } from '@/server/hosts/placement';

let dir: string;
let db: DB;
let close: () => void;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'labpal-place-'));
  const o = openDb(path.join(dir, 't.db'));
  db = o.db;
  close = () => o.sqlite.close();
  db.insert(racks).values([{ id: 'a', name: 'Rack A', width: '19', units: 12 }, { id: 'small', name: 'Small', width: '10', units: 2 }]).run();
  const h = (id: string, archetype: string, rackId: string | null, rackU: number | null) => ({ id, name: id, archetype, source: 'agent' as const, rackId, rackU, createdAt: 1 });
  db.insert(hosts).values([h('srv', 'rack2u', 'a', 5), h('sw', 'switch', 'a', 10), h('new', 'rack1u', null, null), h('pi', 'sbc', null, null), h('big', 'rack4u', null, null)]).run();
});
afterEach(() => {
  close();
  fs.rmSync(dir, { recursive: true, force: true });
});
const get = (id: string) => db.select().from(hosts).where(eq(hosts.id, id)).get()!;

describe('resolvePlacement', () => {
  it('accepts a free slot and refuses overlaps and out-of-rack slots', () => {
    expect(resolvePlacement(db, get('new'), { rackId: 'a', rackU: 7 })).toEqual({ rackId: 'a', rackU: 7 });
    expect(() => resolvePlacement(db, get('new'), { rackId: 'a', rackU: 6 })).toThrow(/overlap/);
    expect(() => resolvePlacement(db, get('new'), { rackId: 'a', rackU: 13 })).toThrow(/outside/);
  });
  it('a device may stay on its own slot or move within it', () => {
    expect(resolvePlacement(db, get('srv'), { rackU: 6 })).toEqual({ rackId: 'a', rackU: 6 });
  });
  it('assigning a rack without a slot takes the lowest free slot', () => {
    expect(resolvePlacement(db, get('new'), { rackId: 'a' })).toEqual({ rackId: 'a', rackU: 1 });
  });
  it('a full rack refuses another device', () => {
    expect(() => resolvePlacement(db, get('big'), { rackId: 'small' })).toThrow(/no free 4U slot/);
  });
  it('growing a device to a size that collides moves it to a free slot', () => {
    // 1U switch at 10 becomes a 4U server: 10–13 does not fit a 12U rack.
    expect(resolvePlacement(db, get('sw'), { archetype: 'rack4u' })).toEqual({ rackId: 'a', rackU: 1 });
  });
  it('desk devices cannot be put in a rack, but keep a stored slot when switched to a desk model', () => {
    expect(() => resolvePlacement(db, get('pi'), { rackId: 'a', rackU: 1 })).toThrow(/rack-mount/);
    expect(resolvePlacement(db, get('srv'), { archetype: 'tower' })).toEqual({ rackId: 'a', rackU: 5 });
  });
  it('a slot needs a rack; clearing the rack clears the slot', () => {
    expect(() => resolvePlacement(db, get('new'), { rackU: 3 })).toThrow(/Choose a rack/);
    expect(resolvePlacement(db, get('srv'), { rackId: null })).toEqual({ rackId: null, rackU: null });
  });
  it('unknown racks are refused', () => {
    expect(() => resolvePlacement(db, get('new'), { rackId: 'nope' })).toThrow(/Rack not found/);
  });
});

describe('checkRackResize', () => {
  it('refuses shrinking below the highest placed device', () => {
    expect(() => checkRackResize(db, 'a', 9)).toThrow(/slot 10/);
    expect(() => checkRackResize(db, 'a', 10)).not.toThrow();
  });
});

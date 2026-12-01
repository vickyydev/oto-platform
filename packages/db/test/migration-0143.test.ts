import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate as applyMigrations } from 'drizzle-orm/node-postgres/migrator';
import { createTestDatabase, stopTestServer } from '../src/testing';

/**
 * SCRUM-1109 — no name and no nanny's name on a band (migration 0143), asserted
 * against a live database built from the committed migrations:
 *
 *   - every live kids and adult band template loses its "Holder name" and
 *     "Assigned nanny name" keys, on or off, and its version is bumped, so
 *     the boxes pull it; every other key on it stays as it was;
 *   - a band row with neither key, an archived band row, and the kitchen and
 *     bar tickets' "Holder name" are left alone;
 *   - run again, it changes nothing.
 */

const PKG = join(dirname(fileURLToPath(import.meta.url)), '..');
const MIGRATIONS = join(PKG, 'migrations');

let db: { url: string; drop: () => Promise<void> };
let client: pg.Client;

beforeAll(async () => {
  db = await createTestDatabase();
  client = new pg.Client({ connectionString: db.url });
  await client.connect();
}, 180_000);

afterAll(async () => {
  await client?.end();
  await db?.drop();
  await stopTestServer();
});

async function one<T = string>(c: pg.Client, text: string, values: unknown[] = []): Promise<T> {
  const { rows } = await c.query(text, values);
  return Object.values(rows[0] as Record<string, unknown>)[0] as T;
}

/** A database on the same server with every migration up to and including `last` applied. */
async function databaseThrough(last: number): Promise<{ client: pg.Client; drop: () => Promise<void> }> {
  const name = `oto_test_s1109_${last}_${Date.now()}`;
  await client.query(`create database ${name}`);
  const url = db.url.replace(/\/[^/]*$/, `/${name}`);
  const journal = JSON.parse(readFileSync(join(MIGRATIONS, 'meta', '_journal.json'), 'utf8')) as {
    entries: Array<{ idx: number; tag: string }>;
  };
  const through = journal.entries.filter((e) => e.idx <= last);
  const folder = mkdtempSync(join(tmpdir(), `oto-s1109-${last}-`));
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try {
    mkdirSync(join(folder, 'meta'));
    for (const e of through) copyFileSync(join(MIGRATIONS, `${e.tag}.sql`), join(folder, `${e.tag}.sql`));
    writeFileSync(join(folder, 'meta', '_journal.json'), JSON.stringify({ ...journal, entries: through }));
    await applyMigrations(drizzle(c), { migrationsFolder: folder });
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
  return {
    client: c,
    drop: async () => {
      await c.end();
      await client.query(`drop database if exists ${name} with (force)`);
    },
  };
}

const sql0143 = () =>
  readFileSync(join(MIGRATIONS, '0143_band_names_off.sql'), 'utf8')
    .split('\n')
    .filter((line) => !line.startsWith('--'))
    .join('\n');

describe('SCRUM-1109 — 0143 takes the name and the nanny’s name off every band template', () => {
  it('strips both keys from every live band row, bumps its version, and touches nothing else', async () => {
    const d = await databaseThrough(142);
    try {
      const c = d.client;
      const op = await one(c, `insert into core.operator (id, name) values (gen_random_uuid(), 'S1109 Op') returning id`);
      const branchOf = (name: string) =>
        one(
          c,
          `insert into core.branch (id, operator_id, name, code)
           values (gen_random_uuid(), $1, $2, 'p-' || substr(md5(random()::text), 1, 8)) returning id`,
          [op, name],
        );
      const template = (branchId: string, type: string, fields: object, version = 1) =>
        one(
          c,
          `insert into pos.print_template (id, operator_id, branch_id, type, name, show_logo, fields, version)
           values (gen_random_uuid(), $1, $2, $3, $3, false, $4::jsonb, $5) returning id`,
          [op, branchId, type, JSON.stringify(fields), version],
        );
      const rest = { durationTime: true, qr: true, startEndTime: true, partyName: true, supervisionBadge: true };
      const parkA = await branchOf('Park A');
      const parkB = await branchOf('Park B');
      const parkC = await branchOf('Park C');
      const kids = await template(parkA, 'kids_wristband', { holderName: true, assignedNannyName: true, allergyLine: true, ...rest }, 3);
      const adultSeeded = await template(parkA, 'adult_wristband', { holderName: false, assignedNannyName: true, ...rest });
      const adultNameOnly = await template(parkB, 'adult_wristband', { holderName: true, qr: true }, 2);
      const clean = await template(parkC, 'kids_wristband', { ...rest, allergyLine: true }, 4);
      const kitchen = await template(parkA, 'kitchen_ticket', { holderName: true, orderRefTime: true });
      const bar = await template(parkA, 'bar_ticket', { holderName: true, orderRefTime: true });
      const archived = await template(parkB, 'kids_wristband', { holderName: true, qr: true }, 5);
      await c.query(`update pos.print_template set archived_at = now() where id = $1`, [archived]);

      const changed = await c.query(sql0143());
      expect(changed.rowCount).toBe(3);

      const rows = await c.query<{ id: string; fields: Record<string, boolean>; version: number }>(
        `select id, fields, version from pos.print_template where id = any($1::uuid[])`,
        [[kids, adultSeeded, adultNameOnly, clean, kitchen, bar, archived]],
      );
      const byId = new Map(rows.rows.map((r) => [r.id, r]));
      expect(byId.get(kids)).toMatchObject({ fields: { allergyLine: true, ...rest }, version: 4 });
      expect(byId.get(kids)!.fields).not.toHaveProperty('holderName');
      expect(byId.get(kids)!.fields).not.toHaveProperty('assignedNannyName');
      expect(byId.get(adultSeeded)!.fields).toEqual(rest);
      expect(byId.get(adultSeeded)!.version).toBe(2);
      expect(byId.get(adultNameOnly)).toMatchObject({ fields: { qr: true }, version: 3 });
      expect(byId.get(adultNameOnly)!.fields).toEqual({ qr: true });
      expect(byId.get(clean)).toMatchObject({ fields: { ...rest, allergyLine: true }, version: 4 });
      expect(byId.get(kitchen)).toMatchObject({ fields: { holderName: true, orderRefTime: true }, version: 1 });
      expect(byId.get(bar)).toMatchObject({ fields: { holderName: true, orderRefTime: true }, version: 1 });
      expect(byId.get(archived)).toMatchObject({ fields: { holderName: true, qr: true }, version: 5 });

      // Run again: nothing left to change.
      const again = await c.query(sql0143());
      expect(again.rowCount).toBe(0);
    } finally {
      await d.drop();
    }
  }, 300_000);

  it('applies cleanly as part of the whole chain', async () => {
    const d = await databaseThrough(143);
    try {
      expect(await one(d.client, `select count(*)::int from pos.print_template`)).toBe(0);
    } finally {
      await d.drop();
    }
  }, 300_000);
});

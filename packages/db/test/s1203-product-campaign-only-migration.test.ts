import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { createTestDatabase, stopTestServer } from '../src/testing';

/**
 * SCRUM-1203 — a shop item sold from the till's Campaigns door and not listed
 * on the Shop tab (the Golden Ticket gift sale). Migration 0155 adds
 * `pos.product.campaign_only`. Expand only: one column with a constant
 * default, so every product already on a till reads false and every Shop lists
 * exactly what it listed before.
 */

const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
const TAG = '0155_product_campaign_only';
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

describe('migration 0155', () => {
  it('adds campaign_only, boolean, not null, false by default', async () => {
    const { rows } = await client.query<{ type: string; nullable: string; def: string | null }>(
      `select data_type as type, is_nullable as nullable, column_default as def
         from information_schema.columns
        where table_schema = 'pos' and table_name = 'product' and column_name = 'campaign_only'`,
    );
    expect(rows).toEqual([{ type: 'boolean', nullable: 'NO', def: 'false' }]);
  });

  it('is expand only: one ADD COLUMN with a constant default, nothing dropped, renamed or rewritten', () => {
    const statements = readFileSync(join(MIGRATIONS, `${TAG}.sql`), 'utf8')
      .split('--> statement-breakpoint')
      .map((s) => s.replace(/--.*$/gm, '').replace(/\s+/g, ' ').trim())
      .filter(Boolean);
    expect(statements).toEqual(['ALTER TABLE "pos"."product" ADD COLUMN "campaign_only" boolean DEFAULT false NOT NULL;']);
  });

  /** Drizzle applies an entry only when its time is later than the one before it. */
  it('is later in the journal than the entry immediately before it', () => {
    const journal = JSON.parse(readFileSync(join(MIGRATIONS, 'meta', '_journal.json'), 'utf8')) as {
      entries: Array<{ idx: number; when: number; tag: string }>;
    };
    const at = journal.entries.findIndex((e) => e.tag === TAG);
    expect(at).toBeGreaterThan(0);
    const before = journal.entries[at - 1]!;
    expect(journal.entries[at]!.when, `after ${before.tag}`).toBeGreaterThan(before.when);
  });
});

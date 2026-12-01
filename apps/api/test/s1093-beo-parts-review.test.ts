import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createTestDatabase } from '@oto/db/testing';
import { describe, expect, it } from 'vitest';

/**
 * SCRUM-1093 house review: the BEO's data and saving one part at a time (BEO redesign
 * story A, first half: A1 the migration, A2 the adults' mode, A3 the part routes).
 *
 * Passing pins hold what the lane promises; `it.fails` FINDINGs are what still stands,
 * each with its severity and the prescribed fix (the contract:
 * docs/progress/plans/beo-redesign-20261130/PART_ROUTES.md). The routes' own checks run
 * against a private database: tests/beo-part-routes.check.ts and tests/beo-adults-mode.check.ts.
 */

const APP = (path: string) => fileURLToPath(new URL(`../../oto-app/${path}`, import.meta.url));
const runner = APP('node_modules/tsx/dist/cli.mjs');
/** A source as text, its line ends as the repository keeps them whatever the checkout wrote. */
const source = (path: string) => readFileSync(APP(path), 'utf8').replace(/\r\n/g, '\n');
const partRoutes = source('server/beo-part-routes.ts');
const bodies = source('server/lib/beoPartBodies.ts');
const beoRoutes = source('server/beo-routes.ts');
const migration = source('migrations/0064_beo_parts_data.sql');

/** One `app.<method>("<path>", …` registration's line. */
const registration = (source: string, method: string, path: string): string => {
  const at = source.indexOf(`app.${method}("${path}"`);
  expect(at, path).toBeGreaterThan(-1);
  return source.slice(at, source.indexOf('\n', at));
};

describe('SCRUM-1093 review: who may save a part, and how', () => {
  it('pin: the three part routes are a manager\'s, as every BEO write (BUILD_PLAN 2.9)', () => {
    for (const part of ['event', 'food', 'notes']) {
      expect(registration(partRoutes, 'put', `/api/events/:eventId/beo/parts/${part}`)).toContain('requireAuth, requireManager');
    }
  });

  it('pin: a part\'s version is checked under the BEO\'s write lock and the party\'s row lock, inside the Save\'s transaction', () => {
    const hold = partRoutes.slice(partRoutes.indexOf('async function holdPart('), partRoutes.indexOf('function changedKeys('));
    expect(hold.indexOf('lockKitchenPlanMutation(tx, party.id)')).toBeLessThan(hold.indexOf('readPartVersion(tx, party.id, part)'));
    expect(hold).toContain('.for("update")');
    expect(hold).toContain('code: BEO_PART_CHANGED');
    for (const save of ['saveEventPart', 'saveFoodPart', 'saveNotesPart']) {
      const body = partRoutes.slice(partRoutes.indexOf(`async function ${save}(`));
      expect(body.indexOf('await db.transaction(async (tx) => {\n    await holdPart(tx, party,'), save).toBeGreaterThan(-1);
    }
  });

  it('pin: every body is strict, and no part body names a deposit (PUT /beo keeps SCRUM-840 and SCRUM-1034 until story H)', () => {
    for (const name of ['eventPartBodySchema', 'foodPartBodySchema', 'notesPartBodySchema']) {
      const at = bodies.indexOf(`export const ${name}`);
      const end = bodies.indexOf(`export type`, at);
      expect(bodies.slice(at, end).trimEnd().endsWith('.strict();'), name).toBe(true);
    }
    expect(bodies).not.toMatch(/prepayment|depositPaid|depositDate|prepaymentReceived/);
  });

  it('pin: the read answers each part\'s version; the editor\'s own Save is left as it was', () => {
    expect(beoRoutes).toContain('partVersions: await partVersionsOf(db, eventId)');
    expect(registration(beoRoutes, 'put', '/api/events/:eventId/beo')).toContain('requireAuth, requireManager');
    expect(beoRoutes).toContain('.set({ ...eventUpdates, updatedAt: new Date() })');
  });

  it('pin: the migration is expand only, schema-unqualified, and stamps every party that exists when it runs', () => {
    expect(migration).not.toMatch(/\bDROP\b|\bRENAME\b|"public"\./i);
    expect(migration).toContain('UPDATE "core_events" SET "beo_steps_done_at" = now() WHERE "beo_steps_done_at" IS NULL;');
    expect(migration).toContain('ADD COLUMN "outside_company" boolean DEFAULT false NOT NULL');
    expect(migration).toContain('ADD COLUMN "name_typed_per_party" boolean DEFAULT false NOT NULL');
    expect(migration).toContain('CONSTRAINT "beo_timeline_step_words_event_source_key" UNIQUE("event_id","source_key")');
  });
});

describe('SCRUM-1093 review: what still stands for the second half of story A', () => {
  it.fails('FINDING (MEDIUM, A4): a part\'s Save writes no activity row yet, so the refusal can say only "Changed elsewhere"; prescribed fix: write beo_part_saved with metadataJson { eventId, part, partVersions (after the write), fields } (PART_ROUTES.md section 3)', () => {
    expect(partRoutes).toContain('beo_part_saved');
  });

  it.fails('FINDING (MEDIUM, A6): the old timeline routes still spread the body into the row, so a row can set isSystemGenerated or sourceKey; prescribed fix: a checked body on POST, PATCH and PUT /beo/timeline (BUILD_PLAN 2.2)', () => {
    const patch = beoRoutes.slice(beoRoutes.indexOf('app.patch("/api/events/:eventId/beo/timeline/:id"'), beoRoutes.indexOf('app.delete("/api/events/:eventId/beo/timeline/:id"'));
    expect(patch).not.toContain('...req.body');
  });
});

it.skipIf(!existsSync(runner))(
  'SCRUM-1093: the part routes and the adults\' mode against a private database (tests/beo-part-routes.check.ts, tests/beo-adults-mode.check.ts)',
  async () => {
    const pure = spawnSync(process.execPath, [runner, 'tests/beo-adults-mode.check.ts'], { cwd: APP(''), env: { ...process.env, TZ: 'UTC' }, encoding: 'utf8', timeout: 60_000 });
    expect(pure.status, pure.stderr || pure.stdout).toBe(0);
    expect(pure.stdout).toContain('beo-adults-mode.check: 11 checks passed');
    const { url, drop } = await createTestDatabase({ otoapp: true });
    try {
      const result = spawnSync(process.execPath, [runner, 'tests/beo-part-routes.check.ts'], {
        cwd: APP(''),
        env: { ...process.env, DATABASE_URL: url, OBJECT_STORAGE: 'local', APP_ENV: 'dev', TZ: 'UTC', STORAGE_ENV_PREFIX: 'test', SESSION_SECRET: randomUUID() },
        encoding: 'utf8',
        timeout: 240_000,
      });
      expect(result.status, `${result.stdout}\n${result.stderr}`.slice(-4000)).toBe(0);
      expect(result.stdout).toContain('beo-part-routes.check: 18 checks passed');
    } finally {
      await drop();
    }
  },
  300_000,
);

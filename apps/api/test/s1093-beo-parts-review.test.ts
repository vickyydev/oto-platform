import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createTestDatabase } from '@oto/db/testing';
import { describe, expect, it } from 'vitest';

/**
 * SCRUM-1093 house review: the BEO's data and saving one part at a time (BEO redesign
 * story A: A1 the migration, A2 the adults' mode, A3 the part routes, A4 the records of who
 * did what, A5 the one Allergies value, A6 checked bodies on the old timeline routes).
 *
 * Passing pins hold what the lane promises; `it.fails` FINDINGs are what still stands,
 * each with its severity and the prescribed fix (the contract:
 * docs/progress/plans/beo-redesign-20261130/PART_ROUTES.md). The routes' own checks run
 * against a private database: tests/beo-part-routes.check.ts, and the pure ones
 * tests/beo-adults-mode.check.ts and tests/beo-allergy.check.ts.
 */

const APP = (path: string) => fileURLToPath(new URL(`../../oto-app/${path}`, import.meta.url));
const runner = APP('node_modules/tsx/dist/cli.mjs');
/** A source as text, its line ends as the repository keeps them whatever the checkout wrote. */
const source = (path: string) => readFileSync(APP(path), 'utf8').replace(/\r\n/g, '\n');
const partRoutes = source('server/beo-part-routes.ts');
const bodies = source('server/lib/beoPartBodies.ts');
const versions = source('server/lib/beoPartVersions.ts');
const activity = source('server/lib/beoActivity.ts');
const timelineBodies = source('server/lib/beoTimelineBodies.ts');
const beoRoutes = source('server/beo-routes.ts');
const schema = source('shared/schema.ts');
const logbook = source('client/src/pages/activity-logbook-page.tsx');
const migration = source('migrations/0064_beo_parts_data.sql');

/** One `app.<method>("<path>", …` registration's line. */
const registration = (source: string, method: string, path: string): string => {
  const at = source.indexOf(`app.${method}("${path}"`);
  expect(at, path).toBeGreaterThan(-1);
  return source.slice(at, source.indexOf('\n', at));
};
/** The text of a function or a handler, from its opening to the next marker. */
const between = (text: string, from: string, to: string): string => {
  const at = text.indexOf(from);
  expect(at, from).toBeGreaterThan(-1);
  const end = text.indexOf(to, at + from.length);
  return text.slice(at, end === -1 ? undefined : end);
};

describe('SCRUM-1093 review: who may save a part, and how', () => {
  it('pin: the three part routes are a manager\'s, as every BEO write (BUILD_PLAN 2.9)', () => {
    for (const part of ['event', 'food', 'notes']) {
      expect(registration(partRoutes, 'put', `/api/events/:eventId/beo/parts/${part}`)).toContain('requireAuth, requireManager');
    }
  });

  it('pin: a part\'s version is checked under the BEO\'s write lock and the party\'s row lock, inside the Save\'s transaction', () => {
    const hold = between(partRoutes, 'async function holdPart(', 'async function leftBySave');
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

  it('pin: the read answers each part\'s version and the one Allergies value; the editor\'s own Save is left as it was', () => {
    expect(beoRoutes).toContain('res.json({ ...result, oneDeposit: oneDepositOf(deposit), partVersions, allergy });');
    expect(beoRoutes).toContain('const allergy = beoAllergyOf({ allergiesNotes: event.allergiesNotes, dietaryNotes: kitchenPlan?.dietaryNotes, specialRequests: event.specialRequests });');
    expect(registration(beoRoutes, 'put', '/api/events/:eventId/beo')).toContain('requireAuth, requireManager');
    expect(beoRoutes).toContain('.set({ ...eventUpdates, updatedAt: new Date() })');
  });

  it('pin (was FINDING MEDIUM, review): the read takes each part\'s version BEFORE the rows it answers, so a change landing while they are read is never answered with a version that already includes it (the window\'s Save is refused over it, never written over it)', () => {
    const read = between(beoRoutes, 'app.get("/api/events/:eventId/beo", requireAuth,', '\n  });\n');
    const versionsAt = read.indexOf('const partVersions = await partVersionsOf(db, eventId);');
    expect(versionsAt).toBeGreaterThan(-1);
    // After the park group's access check, before the party's own row and every row of its parts.
    const accessAt = read.indexOf('if (!access || !req.userWithAccess || !canUserAccessBranch(req.userWithAccess, access.branchId))');
    expect(accessAt).toBeGreaterThan(-1);
    expect(accessAt).toBeLessThan(versionsAt);
    for (const rows of ['await db.select().from(coreEvents)', 'from(beoPartyHostAssignments)', 'from(beoSetupPlans)', 'from(beoKitchenPlans)', 'from(beoBarPlans)', 'from(beoEventBilling)', 'from(beoTimelineItems)', 'from(beoPackageSnapshots)']) {
      expect(read.indexOf(rows), rows).toBeGreaterThan(versionsAt);
    }
  });

  it('pin: the migration is expand only, schema-unqualified, and stamps every party that exists when it runs', () => {
    expect(migration).not.toMatch(/\bDROP\b|\bRENAME\b|"public"\./i);
    expect(migration).toContain('UPDATE "core_events" SET "beo_steps_done_at" = now() WHERE "beo_steps_done_at" IS NULL;');
    expect(migration).toContain('ADD COLUMN "outside_company" boolean DEFAULT false NOT NULL');
    expect(migration).toContain('ADD COLUMN "name_typed_per_party" boolean DEFAULT false NOT NULL');
    expect(migration).toContain('CONSTRAINT "beo_timeline_step_words_event_source_key" UNIQUE("event_id","source_key")');
  });
});

describe('SCRUM-1093 review: records of who did what (A4)', () => {
  it('pin (was FINDING MEDIUM, A4): each part\'s Save writes its beo_part_saved row inside its own transaction, with the versions it left, and answers those versions', () => {
    const left = between(partRoutes, 'async function leftBySave', 'async function allergyNow');
    expect(left.indexOf('const partVersions = await partVersionsOf(tx, party.id);')).toBeLessThan(left.indexOf('await recordPartSaved(tx,'));
    for (const [save, part] of [['saveEventPart', 'event'], ['saveFoodPart', 'food'], ['saveNotesPart', 'notes']]) {
      const body = between(partRoutes, `async function ${save}(`, '\n}\n');
      expect(body, save).toContain(`leftBySave(tx, req, party, "${part}",`);
      expect(body, save).toContain('version: saved.version, partVersions: saved.partVersions, changed: saved.changed');
    }
    expect(between(activity, 'export async function recordPartSaved(', 'export async function readBeoParts(')).toContain('type: "beo_part_saved"');
  });

  it('pin: a refusal names only a row that saved that part, at the version it has now; a row of another part, or of none, names nobody', () => {
    const words = between(versions, 'export async function partChangedWords(', '\n}\n');
    expect(words).toContain('inArray(activityLog.activityType, [...BEO_PART_ROW_TYPES])');
    expect(words).toContain('eq(activityLog.tenantId, party.tenantId)');
    expect(words).toContain('return rowSavedPart(meta, part) && recordOf(meta.partVersions)[part] === current;');
    expect(words).toContain('{ words: "Changed elsewhere", by: null, at: null }');
  });

  it('pin: the editor\'s Save writes its row after its writes and the sync, under the BEO\'s lock, claiming only the parts it named and moved; a part another Save already claims is not taken', () => {
    const save = between(beoRoutes, 'app.put("/api/events/:eventId/beo", requireAuth, requireManager,', '\n  });\n');
    expect(save.indexOf('const partsBefore = await readBeoParts(db, eventId);')).toBeLessThan(save.indexOf('await db.transaction(async (tx) => {'));
    expect(save.indexOf('await syncApprovedBeoAdditions(eventId, user.id);')).toBeLessThan(save.indexOf('await recordEditorSave({'));
    const editor = between(activity, 'export async function recordEditorSave(', '\n}\n');
    expect(editor).toContain('SELECT pg_advisory_xact_lock(hashtext(${input.eventId}))');
    expect(editor).toContain('const moved = input.named.filter(');
    expect(editor).toContain('const parts = moved.filter((part) => !claimedElsewhere(part));');
  });

  it('pin: a row the BEO makes, hidden, and hidden rows shown again, are recorded in the same transaction as the change; a typed row deleted is not', () => {
    const del = between(beoRoutes, 'app.delete("/api/events/:eventId/beo/timeline/:id"', 'app.delete("/api/events/:eventId/beo/timeline-suppressions"');
    expect(del).toContain('type: "beo_timeline_row_hidden"');
    expect(del.indexOf('if (hidden) {')).toBeGreaterThan(del.indexOf('hidden = true;'));
    const shown = between(beoRoutes, 'app.delete("/api/events/:eventId/beo/timeline-suppressions"', 'app.post("/api/events/:eventId/beo/timeline/:id/complete"');
    expect(shown).toContain('type: "beo_timeline_row_shown"');
    expect(shown).toContain('if (shown.length > 0) {');
  });

  it('pin: the six record types are the app\'s own and the Activity Logbook names each; a row keeps counts, field names and times only', () => {
    for (const type of ['beo_part_saved', 'beo_plan_moved', 'beo_programme_changed', 'beo_timeline_row_hidden', 'beo_timeline_row_shown', 'beo_steps_finished']) {
      expect(schema, type).toContain(`"${type}", //`);
      expect(logbook, type).toMatch(new RegExp(`\\n  ${type}: "BEO [^"]+",`));
      expect(versions, type).toContain(`"${type}",`);
    }
    // What a row may say before and after: counts and clock times, never a note's words or a number.
    const kept = between(activity, 'export function guestsAndTimesOf(', '\n}\n');
    expect(kept).not.toMatch(/allergiesNotes|specialRequests|whatsapp|internalStaffNotes|kitchenNotes/);
  });
});

describe('SCRUM-1093 review: the one Allergies value (A5) and the old timeline routes (A6)', () => {
  it('pin: the Allergies value never says "all clear": nothing recorded is "none_recorded" and its words ask the family', () => {
    const allergy = source('shared/beoAllergy.ts');
    expect(allergy).toContain('export const NO_ALLERGY_RECORDED = "No allergy recorded. Ask the family.";');
    expect(allergy).toContain('{ text: null, sources: [], state: "none_recorded" }');
    expect(allergy.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')).not.toMatch(/all clear/i);
  });

  it('pin (was FINDING MEDIUM, A6): the old timeline routes read a checked body, never the request spread into the row', () => {
    const create = between(beoRoutes, 'app.post("/api/events/:eventId/beo/timeline", requireAuth, requireManager,', '\n  });\n');
    expect(create).toContain('timelineRowCreateSchema.safeParse(req.body ?? {})');
    expect(create).toContain('insertBeoTimelineItemSchema.parse({ ...checked.data, eventId })');
    const change = between(beoRoutes, 'const changeTimelineRow = async', '\n  };\n');
    expect(change).toContain('timelineRowChangeSchema.safeParse(req.body ?? {})');
    expect(change).toContain('.set({ ...checked.data, updatedAt: new Date() })');
    expect(registration(beoRoutes, 'patch', '/api/events/:eventId/beo/timeline/:id')).toContain('requireAuth, requireManager, changeTimelineRow');
    expect(registration(beoRoutes, 'put', '/api/events/:eventId/beo/timeline/:id')).toContain('requireAuth, requireManager, changeTimelineRow');
    const patch = beoRoutes.slice(beoRoutes.indexOf('app.patch("/api/events/:eventId/beo/timeline/:id"'), beoRoutes.indexOf('app.delete("/api/events/:eventId/beo/timeline/:id"'));
    expect(patch).not.toContain('...req.body');
    for (const name of ['timelineRowCreateSchema', 'timelineRowChangeSchema']) {
      const at = timelineBodies.indexOf(`export const ${name}`);
      expect(timelineBodies.slice(at, timelineBodies.indexOf(';', at) + 1).trimEnd().endsWith('.strict();'), name).toBe(true);
    }
    expect(timelineBodies).not.toMatch(/isSystemGenerated: |sourceKey: |isCompleted: |assignedUserId: |eventId: /);
  });
});

describe('SCRUM-1093 review: what still stands after story A', () => {
  it.fails('FINDING (LOW, story I): the editor\'s Save is not one transaction, so its record is written after its writes and a failure between leaves that Save unrecorded (logged); prescribed fix: when story I sends every part with its version through PUT /beo, its writes and its row go in one transaction as the part routes\' do', () => {
    const save = between(beoRoutes, 'app.put("/api/events/:eventId/beo", requireAuth, requireManager,', '\n  });\n');
    expect(save).not.toContain('.catch((error: unknown) => log().warn(');
  });

  it('pin (was FINDING LOW, story D; SCRUM-1096): the Programme window\'s PUT /beo/programme writes beo_programme_changed in its own transaction (BUILD_PLAN 2.2, 2.8); the old timeline and activity routes still write none until they retire with the old editor, which s1096-beo-programme-review.test.ts keeps as its own finding', () => {
    const programme = source('server/beo-programme-routes.ts');
    expect(programme).toContain('type: "beo_programme_changed"');
    expect(beoRoutes).not.toContain('type: "beo_programme_changed"');
  });

  it.fails('FINDING (LOW, story E): the POS\'s kitchen edit records its change (beo_kitchen_plan_till_edit) with no part versions, so a Food & Drinks window refused over it reads "Changed elsewhere", not who changed it on the POS; prescribed fix: that row carries part "food" and the versions it left, its type joins BEO_PART_ROW_TYPES, and the refusal names the POS user from its metadata', () => {
    expect(versions).toContain('"beo_kitchen_plan_till_edit",');
  });
});

it.skipIf(!existsSync(runner))(
  'SCRUM-1093: the part routes, their records, the Allergies value and the old timeline routes against a private database (tests/beo-part-routes.check.ts); the adults\' mode and the Allergies value pure (tests/beo-adults-mode.check.ts, tests/beo-allergy.check.ts)',
  async () => {
    for (const [file, passed] of [['tests/beo-adults-mode.check.ts', 'beo-adults-mode.check: 11 checks passed'], ['tests/beo-allergy.check.ts', 'beo-allergy.check: 7 checks passed']]) {
      const pure = spawnSync(process.execPath, [runner, file!], { cwd: APP(''), env: { ...process.env, TZ: 'UTC' }, encoding: 'utf8', timeout: 60_000 });
      expect(pure.status, pure.stderr || pure.stdout).toBe(0);
      expect(pure.stdout).toContain(passed);
    }
    const { url, drop } = await createTestDatabase({ otoapp: true });
    try {
      const result = spawnSync(process.execPath, [runner, 'tests/beo-part-routes.check.ts'], {
        cwd: APP(''),
        env: { ...process.env, DATABASE_URL: url, OBJECT_STORAGE: 'local', APP_ENV: 'dev', TZ: 'UTC', STORAGE_ENV_PREFIX: 'test', SESSION_SECRET: randomUUID() },
        encoding: 'utf8',
        timeout: 240_000,
      });
      expect(result.status, `${result.stdout}\n${result.stderr}`.slice(-4000)).toBe(0);
      expect(result.stdout).toContain('beo-part-routes.check: 25 checks passed');
    } finally {
      await drop();
    }
  },
  300_000,
);

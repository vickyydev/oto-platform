import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createTestDatabase } from '@oto/db/testing';
import { describe, expect, it } from 'vitest';

/**
 * SCRUM-1096 house review: the BEO's programme as one list, its server part (BEO redesign
 * story D: D1 the builder of the one list, D2 the Programme window's one Save, D3 the
 * same-moment guard).
 *
 * Passing pins hold what the lane promises; `it.fails` FINDINGs are what still stands, each
 * with its severity and the prescribed fix (the contract:
 * docs/progress/plans/beo-redesign-20261130/PART_ROUTES.md section 13). The checks of the
 * lane run in the HR app: tests/beo-programme.check.ts (the list and the guard, pure) and
 * tests/beo-programme-routes.check.ts (the routes against a private database).
 */

const APP = (path: string) => fileURLToPath(new URL(`../../oto-app/${path}`, import.meta.url));
const runner = APP('node_modules/tsx/dist/cli.mjs');
/** A source as text, its line ends as the repository keeps them whatever the checkout wrote. */
const source = (path: string) => readFileSync(APP(path), 'utf8').replace(/\r\n/g, '\n');
const routes = source('server/beo-programme-routes.ts');
const body = source('server/lib/beoProgrammeBody.ts');
const programme = source('shared/beoProgramme.ts');
const sameMoment = source('shared/beoSameMoment.ts');
const timeline = source('shared/beoTimeline.ts');
const timelineRead = source('server/lib/beoTimelineRead.ts');
const beoRoutes = source('server/beo-routes.ts');
const appRoutes = source('server/routes.ts');

/** One `app.<method>("<path>", …` registration's line. */
const registration = (text: string, method: string, path: string): string => {
  const at = text.indexOf(`app.${method}("${path}"`);
  expect(at, path).toBeGreaterThan(-1);
  return text.slice(at, text.indexOf('\n', at));
};
/** The text of a function or a handler, from its opening to the next marker. */
const between = (text: string, from: string, to: string): string => {
  const at = text.indexOf(from);
  expect(at, from).toBeGreaterThan(-1);
  const end = text.indexOf(to, at + from.length);
  return text.slice(at, end === -1 ? undefined : end);
};

describe('SCRUM-1096 review: who may change the programme, and how (D2)', () => {
  it('pin: the Save, hide and show are a manager\'s (R10, BUILD_PLAN 2.9); the list is read as the timeline is, by anyone who may see the party; the routes are registered after the part routes', () => {
    expect(registration(routes, 'put', '/api/events/:eventId/beo/programme')).toContain('requireAuth, requireManager');
    expect(registration(routes, 'post', '/api/events/:eventId/beo/timeline/hidden')).toContain('requireAuth, requireManager');
    expect(registration(routes, 'delete', '/api/events/:eventId/beo/timeline/hidden/:key')).toContain('requireAuth, requireManager');
    const read = registration(routes, 'get', '/api/events/:eventId/beo/programme');
    expect(read).toContain('requireAuth, handler(');
    expect(read).not.toContain('requireManager');
    // The park group and park are checked for every route (404 for another's or a deleted party).
    expect(between(routes, 'async function partyOf(', '\n}\n')).toContain('canUserAccessBranch(user, party.branchId)');
    expect(appRoutes.indexOf('registerBeoProgrammeRoutes(app);')).toBeGreaterThan(appRoutes.indexOf('registerBeoPartRoutes(app);'));
  });

  it('pin: the Save holds the BEO\'s write lock and the party\'s row lock, reads the Programme version before it writes, and refuses BEO_PART_CHANGED for a part that moved, all in one transaction', () => {
    const save = between(routes, 'async function saveProgramme(', '\n// ─── Hide and show');
    const tx = save.indexOf('const saved = await db.transaction(async (tx) => {');
    expect(tx).toBeGreaterThan(-1);
    expect(save.indexOf('await holdParty(tx, party.id);')).toBeGreaterThan(tx);
    expect(save.indexOf('await holdParty(tx, party.id);')).toBeLessThan(save.indexOf('const current = await readPartVersion(tx, party.id, "programme");'));
    expect(save.indexOf('const current = await readPartVersion(tx, party.id, "programme");')).toBeLessThan(save.indexOf('await tx.insert(beoEntertainmentItems)'));
    expect(save).toContain('if (current !== body.version) await refuseChanged(tx, party, "programme", current);');
    expect(save).toContain('if (foodFields.length > 0 && foodCurrent !== body.foodVersion) await refuseChanged(tx, party, "food", foodCurrent!);');
    const hold = between(routes, 'async function holdParty(', '\n}\n');
    expect(hold.indexOf('lockKitchenPlanMutation(tx, eventId)')).toBeLessThan(hold.indexOf('.for("update")'));
  });

  it('pin: the record of who changed what is written inside the Save\'s transaction, with the versions it left, counts and field names only (BUILD_PLAN 2.8)', () => {
    const save = between(routes, 'async function saveProgramme(', '\n// ─── Hide and show');
    const record = save.indexOf('type: "beo_programme_changed"');
    expect(record).toBeGreaterThan(save.indexOf('const partVersions = await partVersionsOf(tx, party.id);'));
    expect(record).toBeLessThan(save.indexOf('await generateTimelineFromBeo(party.id);'));
    const extra = between(save, 'extra: {', '\n      },\n    });');
    expect(extra).toContain('...count,');
    expect(extra).not.toMatch(/name|note|words|label|people/i);
    for (const hideOrShow of ['async function hideRow(', 'async function showRow(']) {
      const fn = between(routes, hideOrShow, '\n}\n');
      expect(fn.indexOf('await recordBeoActivity(tx,')).toBeGreaterThan(fn.indexOf('await db.transaction(async (tx) => {'));
    }
  });

  it('pin: a new activity is stored under the id minted on the device, once: an id already stored is a change, the same id twice in one body is one activity, another party\'s id is refused', () => {
    const save = between(routes, 'async function saveProgramme(', '\n// ─── Hide and show');
    expect(save).toContain('for (const a of body.activities ?? []) activities.set(a.id, { ...activities.get(a.id), ...a });');
    expect(save).toContain('if (elsewhere.some((row) => row.eventId !== party.id)) refuse(400,');
    expect(save).toContain('await tx.insert(beoEntertainmentItems).values({\n          id: a.id,');
    // A Save sent again that changes nothing is answered as saved, writing nothing and no record.
    expect(save.indexOf('if (fields.length + foodFields.length === 0) {')).toBeLessThan(save.indexOf('if (current !== body.version)'));
  });

  it('pin: every level of the body is strict, and it names no deposit, no source key, no BEO mark and no tick', () => {
    const schema = between(body, 'export const programmeBodySchema = z', 'export type ProgrammeBody');
    expect(schema).toContain('.strict()\n  .refine(');
    expect(between(body, 'const activitySchema = z', 'export const programmeBodySchema')).toContain('.strict();');
    expect(body).not.toMatch(/prepayment|deposit|sourceKey:|isSystemGenerated|isCompleted|assignedUserId/);
  });
});

describe('SCRUM-1096 review: the one list (D1) and the same moment (D3)', () => {
  it('pin: Party ends is a row of the list only: the generator\'s steps make none, so the end time stores no step (SCRUM-1027)', () => {
    expect(between(timeline, 'export function beoMadeSteps(', '\n}\n')).not.toContain('party_end');
    expect(programme).toContain('export const PARTY_END_KEY = "party_end";');
    expect(between(programme, '// "Party ends": the end time', '\n  }\n')).toContain('ticks: [], isCompleted: false');
  });

  it('pin: a dish\'s own serving time is keyed by its group or line, and the key of before is matched in every reader for one release: today\'s timeline, the one list, the Day-of tick and the generator', () => {
    expect(between(timeline, 'function servingSteps(', '\n}\n')).toContain('legacyKey: legacyServingKeyOf(key, at.time)');
    expect(between(timeline, 'export function buildBeoTimeline(', '\n}\n')).toContain('(s.legacyKey && suppressed.has(s.legacyKey))');
    expect(between(programme, 'export function buildBeoProgramme(', '\n}\n')).toContain('(step.legacyKey ? storedAuto.get(step.legacyKey) : undefined)');
    expect(between(timelineRead, 'export async function tickMadeStep(', '\n}\n')).toContain('madeStepOfKey(');
    const gen = between(beoRoutes, 'export async function generateTimelineFromBeo(', 'export function registerBeoRoutes(');
    expect(gen).toContain('await moveHiddenStepKeys(eventId, sourceMap)');
    expect(gen).toContain('...(movedFrom ? { sourceKey } : {})');
  });

  it('pin (from the lane\'s review): a group named at a minute keys its serving row before a dish with no group, whatever the list\'s order, so moving that dish never carries the group\'s tick and words away; a row\'s members give each key\'s own words and label, and the hide record names the key\'s own row', () => {
    const steps = between(timeline, 'function servingSteps(', '\n}\n');
    expect(steps.indexOf('there.filter((line) => groupKeyOf(line.serviceGroup))')).toBeLessThan(steps.indexOf('there.filter((line) => !groupKeyOf(line.serviceGroup))'));
    expect(programme).toContain('members: members.flatMap((r) => r.members),');
    expect(between(routes, 'async function hideRow(', '\n}\n')).toContain('const label = programmeKeyLabel(list, key) ?? key;');
    // Thai is matched anywhere in a name, so "บาร์" (bar) is kept from "บาร์บี้" (Barbie) by the letters after it.
    expect(sameMoment).toContain('const THAI_NOT_FOLLOWED_BY');
  });

  it('pin: the same-moment words are kept in one shared file, in English, Thai and Russian, for each moment the BEO makes; only the minute joins a name to a row', () => {
    for (const key of ['setup_ready', 'guests_arrive', 'bar_service', 'kids_food', 'adults_food', 'cake', 'party_end']) {
      const words = between(sameMoment, `  ${key}: {`, '\n  },');
      expect(words, key).toMatch(/en: \[/);
      expect(words, key).toMatch(/th: \[/);
      expect(words, key).toMatch(/ru: \[/);
    }
    expect(between(sameMoment, 'export function sameMomentOf<', '\n}\n')).toContain('if (row.minuteOfDay !== minuteOfDay) continue;');
    // The Save asks only of a new activity, and lets it through when the window says keepAsActivity.
    const save = between(routes, 'async function saveProgramme(', '\n// ─── Hide and show');
    expect(save).toContain('if (a.keepAsActivity) continue;');
    expect(save).toContain('code: BEO_PROGRAMME_SAME_MOMENT,');
  });
});

describe('SCRUM-1096 review: what still stands after the server part of story D', () => {
  it.fails('FINDING (LOW, story K): a party not saved since the release keeps its serving times\' rows and hidden rows under the keys of before ("kids_food::13:00"), read only through the alias every reader keeps for one release; prescribed fix: before the release that drops the alias, run the timeline generator over every upcoming party (generateTimelineFromBeo moves both the stored rows, with their ticks, and the hidden keys), then remove `legacyKey` from shared/beoTimeline.ts and its readers', () => {
    expect(timeline).not.toContain('legacyKey');
  });

  it.fails('FINDING (LOW, R10, story K4): today\'s activity routes (POST, PUT and DELETE …/beo/entertainment-items) are open to anyone signed in and write no record, so they move the Programme version unrecorded and a Programme window refused over them reads "Changed elsewhere"; prescribed fix: they retire with the side-sheet editor (K4); until then the Day-of view and the side sheet keep them as they are (BUILD_PLAN R10)', () => {
    expect(registration(beoRoutes, 'post', '/api/events/:eventId/beo/entertainment-items')).toContain('requireManager');
  });
});

it.skipIf(!existsSync(runner))(
  'SCRUM-1096: the one list and the guard pure (tests/beo-programme.check.ts); the routes against a private database (tests/beo-programme-routes.check.ts)',
  async () => {
    const pure = spawnSync(process.execPath, [runner, 'tests/beo-programme.check.ts'], { cwd: APP(''), env: { ...process.env, TZ: 'UTC' }, encoding: 'utf8', timeout: 60_000 });
    expect(pure.status, pure.stderr || pure.stdout).toBe(0);
    expect(pure.stdout).toContain('beo-programme.check: 18 checks passed');
    const { url, drop } = await createTestDatabase({ otoapp: true });
    try {
      const result = spawnSync(process.execPath, [runner, 'tests/beo-programme-routes.check.ts'], {
        cwd: APP(''),
        env: { ...process.env, DATABASE_URL: url, OBJECT_STORAGE: 'local', APP_ENV: 'dev', TZ: 'UTC', STORAGE_ENV_PREFIX: 'test', SESSION_SECRET: randomUUID() },
        encoding: 'utf8',
        timeout: 240_000,
      });
      expect(result.status, `${result.stdout}\n${result.stderr}`.slice(-4000)).toBe(0);
      expect(result.stdout).toContain('beo-programme-routes.check: 12 checks passed');
    } finally {
      await drop();
    }
  },
  300_000,
);

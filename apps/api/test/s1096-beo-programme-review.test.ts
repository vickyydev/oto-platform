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
 *
 * D4, the client lane (PART_ROUTES.md 13.6, 16.14 and 17): the Programme part reads the one list
 * and its window saves through the programme's route, on the frame every window shares; checked by
 * tests/beo-programme-window.check.ts (what the window holds and sends, pure) and
 * tests/beo-programme-window-ui.check.ts (the record and the window under jsdom).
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
const RECORD = 'client/src/components/beo/record';
/** The code of a source with its comments taken out, so words in a comment never pass a pin. */
const code = (text: string) => text.replace(/\/\*[\s\S]*?\*\/|(^|[^:])\/\/.*$/gm, '$1');
const progWindow = source(`${RECORD}/windows/ProgrammeWindow.tsx`);
const progModel = source(`${RECORD}/windows/programmeWindowModel.ts`);
const progPane = source(`${RECORD}/panes/ProgrammePane.tsx`);
const windowsIndex = source(`${RECORD}/windows/index.tsx`);
const partWindow = source(`${RECORD}/windows/usePartWindow.ts`);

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

describe('SCRUM-1096 review: the Programme part and its window (D4)', () => {
  it('pin: the part reads the one list (GET …/beo/programme), never the built timeline; the window is the Programme\'s on the shared frame, never on a phone (D3)', () => {
    expect(code(progPane)).toContain('queryKey: programmeReadKey(eventId)');
    expect(code(progPane)).not.toContain('builtTimelineKey');
    expect(code(windowsIndex)).toContain('programme: ProgrammeWindow,');
    expect(code(windowsIndex)).toContain('return layout !== "phone" || part === "notes" || part === "food";');
    const win = code(progWindow);
    expect(win).toContain('part: "programme",');
    expect(win).toContain('path: `/api/events/${encodeURIComponent(eventId)}/beo/programme`,');
    expect(win).toContain('const res = await fetch(`/api/events/${encodeURIComponent(eventId)}/beo/programme`, { credentials: "include" });');
    expect(win).toContain('<PartWindow controller={c} title="Edit Programme"');
  });

  it('pin: the window opens on the read of that moment with that read\'s versions (read before its rows), and Load the newest reads the list again; nothing else is written from it', () => {
    const win = code(progWindow);
    expect(win).toContain('versionsOf: () => versionsOfAnswer(answer),');
    expect(win).toContain('const newest = await readProgramme(eventId).catch(() => null);');
    expect(code(partWindow)).toContain('versions: { ...(spec.versionsOf ? spec.versionsOf() : beo.partVersions ?? {}) }');
    // No old activity, timeline or suppression route is called from the record's Programme (PART_ROUTES 13.6).
    for (const text of [win, code(progModel), code(progPane)]) {
      expect(text).not.toMatch(/entertainment-items|\/beo\/timeline|timeline-suppressions|apiRequest\(/);
      expect(text).not.toMatch(/method: "(POST|PATCH|DELETE)"/);
    }
  });

  it('pin: a new row takes an id made on the device when it begins to be typed and keeps it (a row sent twice is stored once); the body sends it whole under that id', () => {
    const win = code(progWindow);
    expect(win).toContain('if (c && typeof c.randomUUID === "function") return c.randomUUID();');
    expect(win).toContain('const rowId = () => (addId.current ??= newRowId());');
    // Minted as either box is first typed in, and taken by the press of Add (so Enter and a click take the same).
    expect(win.match(/rowId\(\);/g)?.length).toBe(3);
    expect(win).toContain('const id = rowId();');
    const sent = between(code(progModel), 'export function programmeBodyOf(', '\n}\n');
    expect(sent).toContain('if (!was) {');
    expect(sent).toContain('id: a.id,');
  });

  it('pin: the same moment is the shared word list\'s (English, Thai, Russian), asked before a row is added and answered when the server refuses it; "Add these words" makes no activity', () => {
    expect(code(progModel)).toContain('import { momentOfKey, sameMomentOf } from "@shared/beoSameMoment";');
    expect(code(progModel)).not.toMatch(/"cake\*"|"birthday song"|торт|เค้ก/);
    const add = between(code(progModel), 'export function addMoment(', '\n}\n');
    expect(add.indexOf('alreadyInPlan(')).toBeLessThan(add.indexOf('sameMomentInRows('));
    expect(add).toContain('if (!args.keep) {');
    expect(between(code(progModel), 'export function addWordsToMoment(', '\n}\n')).toContain('if (dropActivity) delete activities[dropActivity];');
    expect(code(progWindow)).toContain('const refusal = programmeRefusalOfAnswer(sent, status);');
    expect(code(partWindow)).toContain('if (s.onRefused(answer, res.status)) return false;');
  });

  it('pin: a new time of a row the BEO makes goes in times with the Food & Drinks version; Guests arrive and Party ends are Event\'s; a joined row\'s words are its members\', key by key', () => {
    const sent = between(code(progModel), 'export function programmeBodyOf(', '\n}\n');
    expect(sent).toContain('body.foodVersion = versions.food;');
    expect(code(progModel)).toContain('const timedFromFood = (row: Pick<BeoProgrammeRow, "keys">): boolean => row.keys.every((k) => programmeTimeFromOfKey(k) === "food");');
    expect(code(progModel)).toContain('for (const m of row.members) draft.words[m.key] = m.words ?? "";');
    expect(code(progModel)).not.toMatch(/draft\.words\[row\.key\]\s*=\s*row\.words/);
  });

  it('pin: a show on the POS bill keeps its name and charge (no Name box, no Remove, no outside-company switch); no price, amount or deposit is ever sent from the window (D26 B)', () => {
    const win = code(progWindow);
    expect(win).toContain('{a && !r.billed ? (');
    expect(win).toContain('const canRemove = !!a && !r.billed;');
    expect(win).toContain('onOutside={r.billed ? null : (on) =>');
    expect(between(code(progModel), 'export function programmeBodyOf(', '\n}\n')).not.toMatch(/price|amount|deposit|billable/i);
  });
});

describe('SCRUM-1096 review: what still stands after the server part of story D', () => {
  it.fails('FINDING (LOW, story K): a party not saved since the release keeps its serving times\' rows and hidden rows under the keys of before ("kids_food::13:00"), read only through the alias every reader keeps for one release; prescribed fix: before the release that drops the alias, run the timeline generator over every upcoming party (generateTimelineFromBeo moves both the stored rows, with their ticks, and the hidden keys), then remove `legacyKey` from shared/beoTimeline.ts and its readers', () => {
    expect(timeline).not.toContain('legacyKey');
  });

  it.fails('FINDING (LOW, R10, story K4): today\'s activity routes (POST, PUT and DELETE …/beo/entertainment-items) are open to anyone signed in and write no record, so they move the Programme version unrecorded and a Programme window refused over them reads "Changed elsewhere"; prescribed fix: they retire with the side-sheet editor (K4); until then the Day-of view and the side sheet keep them as they are (BUILD_PLAN R10)', () => {
    expect(registration(beoRoutes, 'post', '/api/events/:eventId/beo/entertainment-items')).toContain('requireManager');
  });

  it.fails('FINDING (LOW, owner, D4): the board draws "Move the whole plan…" as a stepper inside the Programme window; the window opens the Event window instead, where moving the start asks D25\'s question (the move travels in the Event part\'s Save, PART_ROUTES 16.5, and the Programme\'s route takes no start); prescribed fix: if the owner wants the stepper here, the Programme window sends the Event part\'s Save with movePlan before its own, with nothing of its own unsaved', () => {
    expect(code(progWindow)).toContain('movePlan');
  });

  it.fails('FINDING (LOW, owner, D4): the board draws "Who runs it" on a row the BEO makes (Guests arrive: ZZ TEST Host A); the row holds words only (M3, PART_ROUTES 13.7 point 10), so the window offers words there and the Staff BEO names the party host and the setup\'s person itself; prescribed fix: if the owner wants a person on those rows, M3 gains a person and the window its picker', () => {
    expect(code(progModel)).toMatch(/members[^\n]*person/);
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

it.skipIf(!existsSync(runner))(
  'SCRUM-1096 (D4): the Programme window pure (tests/beo-programme-window.check.ts) and the record and the window under jsdom (tests/beo-programme-window-ui.check.ts)',
  () => {
    const pure = spawnSync(process.execPath, [runner, 'tests/beo-programme-window.check.ts'], { cwd: APP(''), env: { ...process.env, TZ: 'UTC' }, encoding: 'utf8', timeout: 60_000 });
    expect(pure.status, pure.stderr || pure.stdout).toBe(0);
    expect(pure.stdout).toContain('beo-programme-window.check: 10 checks passed');
    const ui = spawnSync(process.execPath, [runner, 'tests/beo-programme-window-ui.check.ts'], {
      cwd: APP(''), env: { ...process.env, TZ: 'UTC', TSX_TSCONFIG_PATH: 'tests/tsconfig.jsx.json' }, encoding: 'utf8', timeout: 240_000,
    });
    expect(ui.status, `${ui.stdout}\n${ui.stderr}`.slice(-4000)).toBe(0);
    expect(ui.stdout).toContain('beo-programme-window-ui.check: 9 checks passed');
  },
  300_000,
);

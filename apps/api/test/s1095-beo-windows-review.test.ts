import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createTestDatabase } from '@oto/db/testing';
import { describe, expect, it } from 'vitest';

/**
 * SCRUM-1095 house review: the BEO record's edit windows (BEO redesign story C), this lane's
 * part: the frame every window shares (open from the part's Edit, seeded once with the part's
 * version, one Save through the part's own route, the refusal kept on screen with the typing,
 * the leave question, the device draft, the part read again after a Save) and C1, the Event
 * window (the package applied at Save in one transaction, add-ons D11, Other extra D10, the
 * contact line D4, the whole plan moved with the start D25).
 *
 * Passing pins hold what the lane promises; `it.fails` FINDINGs are what still stands, each
 * with its severity and the prescribed fix (the contract:
 * docs/progress/plans/beo-redesign-20261130/PART_ROUTES.md sections 4, 9, 14 and 15). The
 * lane's checks run in the HR app: tests/beo-move-plan.check.ts and
 * tests/beo-event-window.check.ts (pure), tests/beo-event-window-routes.check.ts (the route
 * against a private database), tests/beo-event-window-ui.check.ts (the record and the window
 * under jsdom, in CI).
 */

const APP = (path: string) => fileURLToPath(new URL(`../../oto-app/${path}`, import.meta.url));
const runner = APP('node_modules/tsx/dist/cli.mjs');
/** A source as text, its line ends as the repository keeps them whatever the checkout wrote. */
const source = (path: string) => readFileSync(APP(path), 'utf8').replace(/\r\n/g, '\n');
/** The code of a source with its comments taken out, so words in a comment never pass a pin. */
const code = (text: string) => text.replace(/\/\*[\s\S]*?\*\/|(^|[^:])\/\/.*$/gm, '$1');
const RECORD = 'client/src/components/beo/record';
const record = (file: string) => source(`${RECORD}/${file}`);
const windowFiles = (readdirSync(APP(`${RECORD}/windows`)) as string[]).filter((f) => /\.(ts|tsx)$/.test(f));
const frame = record('BeoRecord.tsx');
const windows = record('windows/index.tsx');
const partWindow = record('windows/usePartWindow.ts');
const frameUi = record('windows/PartWindow.tsx');
const draft = record('useWindowDraft.ts');
const model = record('windows/eventWindowModel.ts');
const eventWindow = record('windows/EventWindow.tsx');
const partRoutes = source('server/beo-part-routes.ts');
const bodies = source('server/lib/beoPartBodies.ts');
const move = source('server/lib/beoMovePlan.ts');

/** The text of a function or a handler, from its opening to the next marker. */
const between = (text: string, from: string, to: string): string => {
  const at = text.indexOf(from);
  expect(at, from).toBeGreaterThan(-1);
  const end = text.indexOf(to, at + from.length);
  return text.slice(at, end === -1 ? undefined : end);
};

describe('SCRUM-1095 review: the window frame', () => {
  it('pin: Edit opens the part\'s window when it has one, today\'s side sheet otherwise (R9); a phone opens only the notes\' and the allergy\'s (D3)', () => {
    const edit = between(code(frame), 'const edit = useCallback(', '\n  );\n');
    expect(edit).toContain('if (windowOpensOn(part, layout)) {\n        setOpenWindow(part);');
    expect(edit).toContain('setOlderForm({ autoFill: null });');
    expect(between(windows, 'export const RECORD_WINDOWS', '};')).toContain('event: EventWindow,');
    expect(between(windows, 'export function windowOpensOn(', '\n}\n')).toContain('return layout !== "phone" || part === "notes" || part === "food";');
    // More keeps the older form until K4; the record's read is held still only under that form.
    expect(code(frame)).toContain('{ id: "older-form", label: "Edit in the older BEO form"');
    expect(code(frame)).toContain('const { beoRead, reads, activitiesSettled } = useRecordReads(eventId, { live: olderForm === null });');
  });

  it('pin: a window is seeded once, from the read of the moment it opens, never again while it is open (PART_ROUTES 14.3)', () => {
    expect(code(partWindow)).toContain('const [opening] = useState(() => ({ seed: spec.seedOf(beo), versions: { ...(beo.partVersions ?? {}) } as PartVersions }));');
    expect(code(draft)).toContain('const [held, setHeld] = useState(() => ({ seed: seedNow, draft: seedNow, versions: versionsNow }));');
    // Only the person's own action re-seeds: Restore, or Load the newest after a refusal.
    expect((code(draft).match(/setHeld\(\{ seed:/g) ?? []).length).toBe(2);
  });

  it('pin: a Save goes only to the part\'s own route, PUT, with the body the window builds; a 409 keeps the draft and shows the server\'s words', () => {
    const save = between(code(partWindow), 'const save = useCallback(', '}, [close, eventId, label, refresh, toast]);');
    expect(save).toContain('res = await fetch(s.path, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), credentials: "include" });');
    expect(save).toContain('if (res.status === 409 && answer?.code === "BEO_PART_CHANGED") {');
    expect(save.indexOf('stateRef.current.forget();', save.indexOf('if (res.ok) {'))).toBeGreaterThan(-1);
    expect(save).toContain('await refresh();');
    // A refusal never forgets the draft: forget() is called only when nothing is to be sent, or the Save went through.
    const refused = save.slice(save.indexOf('const words ='));
    expect(refused).not.toContain('forget');
    // No window writes anything else: no side-sheet Save, no package route, no billing.
    for (const file of windowFiles) {
      const text = code(record(`windows/${file}`));
      expect(text, file).not.toMatch(/apiRequest\(|package-snapshot|\/beo\/billing|method: "(POST|PATCH|DELETE)"/);
    }
  });

  it('pin: the device draft is kept per person, party and part, in try/catch, never written over while the one of before waits for its answer, and gone after Save or Close without saving', () => {
    expect(draft).toContain('`beo-window-draft:v1:${userId ?? "anyone"}:${eventId}:${part}`');
    for (const fn of ['export function readStoredDraft<D>(', 'export function writeStoredDraft<D>(', 'export function removeStoredDraft(']) {
      expect(between(draft, fn, '\n}\n'), fn).toContain('try {');
    }
    const keep = between(code(draft), '  useEffect(() => {\n    if (stored) return;', '}, [held, dirty, stored, storageKey]);');
    expect(keep).toContain('writeStoredDraft<D>(storageKey,');
    expect(code(frame)).toContain('for (const draft of Object.values(draftsRef.current)) draft?.discard?.();');
    expect(code(frameUi)).toContain('Restore your unsaved changes from {clockWordsOf(c.offer.at, timeZone) ?? "before"}?');
  });

  it('pin: the window sizes itself to the visible screen, so Save stays above a tablet\'s keyboard (risk C2); every rule of the look stays under the record', () => {
    expect(code(frameUi)).toContain('window.visualViewport');
    const styles = record('recordStyles.ts');
    expect(styles).toContain('max-height:min(904px,calc(var(--br-vvh,100vh) - 32px))');
    expect(styles).toContain('.beo-rec-scrim.br-win-scrim{z-index:55;');
  });
});

describe('SCRUM-1095 review: the Event window (C1)', () => {
  it('pin: the Save sends only the Event part: its version and the fields that changed, never another part\'s field or a deposit', () => {
    const body = between(code(model), 'export function eventBodyOf(', '\n}\n');
    expect(body).toContain('const body: Record<string, unknown> = { version: versions.event ?? "" };');
    expect(body).not.toMatch(/allerg|decoration|requests|finalMessage|reminders|prepayment|deposit|activities|kitchen|slipsTime/i);
    expect(code(eventWindow)).toContain('path: `/api/events/${encodeURIComponent(eventId)}/beo/parts/event`,');
  });

  it('pin: the package is applied at Save, by the part route, in its one transaction (the snapshot code reused, risk C1)', () => {
    const save = between(partRoutes, 'async function saveEventPart(', '\n}\n');
    expect(save).toContain('await applyPackageSnapshot(tx, { eventId: party.id, template: template! });');
    expect(save.indexOf('const saved = await db.transaction(async (tx) => {')).toBeLessThan(save.indexOf('await applyPackageSnapshot(tx,'));
    // The window never calls today's package routes.
    expect(code(eventWindow)).not.toContain('package-snapshot');
  });

  it('pin: no money is typed in the window but an add-on\'s price (D11) and the Other extra\'s (D10); the cake has none here', () => {
    expect((code(eventWindow).match(/inputMode="decimal"/g) ?? []).length).toBe(2);
    // The Event window holds no cake (D12: the cake has no price, and it is Food & Drinks').
    expect(code(model)).not.toMatch(/cake/i);
  });

  it('pin: Move all travels in the Event Save: the minutes the start moved, both versions read, refused past midnight, refused when Food & Drinks or the Programme moved, all in the Save\'s transaction', () => {
    const schema = between(bodies, 'export const eventPartBodySchema', 'export type EventPartBody');
    expect(schema).toContain('movePlan: z');
    expect(schema).toContain('foodVersion: version,');
    expect(schema).toContain('programmeVersion: version,');
    expect(schema.trimEnd().endsWith('.strict();')).toBe(true);
    const save = between(partRoutes, 'async function saveEventPart(', '\n}\n');
    const tx = save.indexOf('const saved = await db.transaction(async (tx) => {');
    expect(save.indexOf('if (foodBefore !== body.movePlan.foodVersion) await refuseChanged(tx, party, "food", foodBefore!);')).toBeGreaterThan(tx);
    expect(save.indexOf('if (programmeBefore !== body.movePlan.programmeVersion) await refuseChanged(tx, party, "programme", programmeBefore!);')).toBeGreaterThan(tx);
    expect(save).toContain('if (!from || !to || to.minute - from.minute !== body.movePlan.minutes) {');
    expect(save.indexOf('plan = await movePlanIn(tx, party.id, body.movePlan.minutes);')).toBeGreaterThan(tx);
    expect(save).toContain('if (past) refuse(400, `The plan was not moved: ${past.what} at ${past.time} would pass midnight.');
    expect(save).toContain('type: "beo_plan_moved",');
    // Counts and times only in the record, never a name.
    expect(between(save, 'type: "beo_plan_moved",', '});')).not.toMatch(/customName|itemName|label/);
  });

  it('pin: every time of the plan moves (setup, both menus, a dish\'s and a drink\'s own, an old service block, the bar, the cake, each activity), the slips time does not', () => {
    const pure = between(code(move), 'export function movedPlanOf(', '\n}\n');
    for (const time of ['menus.kidsFoodTime', 'menus.adultsFoodTime', 'shiftLines(menus[list]', 'block.time', 'k.cakeTime', 'plan.barPlan.serviceTime', 'plan.barPlan.items', 'held.readyBy', 'a.startTime']) {
      expect(pure, time).toContain(time);
    }
    expect(pure).not.toMatch(/slips/i);
  });

  it('pin: the window asks once when the start moves (D25) and Save waits for the answer', () => {
    expect(code(eventWindow)).toContain('Move the whole plan by ${signedMinutes(delta)}?');
    expect(code(eventWindow)).toContain('pendingMove.current ? "The start moved: choose Move all or Only the start first." : eventRefusalOf(');
  });
});

describe('SCRUM-1095 review: what still stands after this lane', () => {
  it.fails('FINDING (MEDIUM, story C2 and C3, the next lanes): Food & Drinks, Notes and the Programme have no window yet, so their Edit still opens today\'s side sheet over the record; prescribed fix: their windows join RECORD_WINDOWS on the same frame (Food & Drinks with the phone\'s allergy-only sheet, Notes a sheet on a phone, the Programme from story D4)', () => {
    const named = between(windows, 'export const RECORD_WINDOWS', '};');
    for (const part of ['food:', 'notes:', 'programme:']) expect(named).toContain(part);
  });

  it.fails('FINDING (LOW, owner\'s ruling): an add-on changed on a party already settled at the POS changes nothing on its sale and refunds nothing; the window says so but lets it be changed, as today\'s editor does (no rule exists for add-ons, SCRUM-1002 covers the kitchen and bar lines); prescribed fix: the owner rules whether add-ons lock once the party is settled', () => {
    expect(code(eventWindow)).toMatch(/settled \? \(\s*<span[^]*disabled/);
  });

  it.fails('FINDING (LOW, story K3 and Q8): no package has its "Other extra (type its price)" line yet, and Settings has no switch for it, so "+ Add an extra with its price" shows on no party until K3; the window says the package has no such line; prescribed fix: K3 adds the line per package on the owner\'s word (Q8), with Settings\' "Name typed on the party" (BUILD_PLAN 4.8)', () => {
    expect(source('client/src/components/beo/birthday-packages-settings.tsx')).toContain('nameTypedPerParty');
  });
});

it.skipIf(!existsSync(runner))(
  'SCRUM-1095: the move and the Event window\'s model pure (tests/beo-move-plan.check.ts, tests/beo-event-window.check.ts); the route against a private database (tests/beo-event-window-routes.check.ts)',
  async () => {
    for (const [file, passed] of [['tests/beo-move-plan.check.ts', 'beo-move-plan.check: 5 checks passed'], ['tests/beo-event-window.check.ts', 'beo-event-window.check: 7 checks passed']]) {
      const pure = spawnSync(process.execPath, [runner, file!], { cwd: APP(''), env: { ...process.env, TZ: 'UTC' }, encoding: 'utf8', timeout: 60_000 });
      expect(pure.status, pure.stderr || pure.stdout).toBe(0);
      expect(pure.stdout).toContain(passed);
    }
    const { url, drop } = await createTestDatabase({ otoapp: true });
    try {
      const result = spawnSync(process.execPath, [runner, 'tests/beo-event-window-routes.check.ts'], {
        cwd: APP(''),
        env: { ...process.env, DATABASE_URL: url, OBJECT_STORAGE: 'local', APP_ENV: 'dev', TZ: 'UTC', STORAGE_ENV_PREFIX: 'test', SESSION_SECRET: randomUUID() },
        encoding: 'utf8',
        timeout: 240_000,
      });
      expect(result.status, `${result.stdout}\n${result.stderr}`.slice(-4000)).toBe(0);
      expect(result.stdout).toContain('beo-event-window-routes.check: 7 checks passed');
    } finally {
      await drop();
    }
  },
  300_000,
);

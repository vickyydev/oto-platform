import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createTestDatabase } from '@oto/db/testing';
import { describe, expect, it } from 'vitest';

/**
 * SCRUM-1101 house review: a new party's steps (BEO redesign story I, I1 to I3; BUILD_PLAN.md 4.7,
 * R2, D37; board B-NewParty). New Event asks the start time with no presets and opens the steps where
 * the park's record switch is on (I1); the steps are the record's own windows drawn in the page, each
 * saving only its part, Review with Change links, Finish stamping the steps done, leaving and coming
 * back (I2); a party booked from the inbox runs today's AI Fill review first and opens on Event with
 * its values (I3). Older parties, finished parties, staff and a phone open the record.
 *
 * Passing pins hold what the lane promises; `it.fails` FINDINGs are what still stands, each with its
 * severity and the prescribed fix (the contract: docs/progress/plans/beo-redesign-20261130/PART_ROUTES.md
 * section 23). The lane's checks run in the HR app: tests/beo-steps.check.ts (pure),
 * tests/beo-steps-routes.check.ts (the routes against a private database) and
 * tests/beo-steps-ui.check.ts (New Event, the steps and the record under jsdom).
 */

const APP = (path: string) => fileURLToPath(new URL(`../../oto-app/${path}`, import.meta.url));
const REPO = (path: string) => fileURLToPath(new URL(`../../../${path}`, import.meta.url));
const runner = APP('node_modules/tsx/dist/cli.mjs');
/** A source as text, its line ends as the repository keeps them whatever the checkout wrote. */
const source = (path: string) => readFileSync(APP(path), 'utf8').replace(/\r\n/g, '\n');
/** The code of a source with its comments taken out, so words in a comment never pass a pin. */
const code = (text: string) => text.replace(/\/\*[\s\S]*?\*\/|(^|[^:])\/\/.*$/gm, '$1');
const RECORD = 'client/src/components/beo/record';
const record = (file: string) => source(`${RECORD}/${file}`);
const frame = code(record('BeoRecord.tsx'));
const steps = code(record('steps/BeoSteps.tsx'));
const stepFrame = code(record('steps/StepWindowFrame.tsx'));
const partWindow = code(record('windows/PartWindow.tsx'));
const foodWindow = code(record('windows/FoodWindow.tsx'));
const heading = code(record('PartHeading.tsx'));
const shared = code(source('shared/beoSteps.ts'));
const routes = code(source('server/beo-steps-routes.ts'));
const appRoutes = code(source('server/routes.ts'));
const events = code(source('client/src/pages/studio/events.tsx'));
const migration = source('migrations/0066_beo_steps_release.sql');
const ci = readFileSync(REPO('.github/workflows/ci.yml'), 'utf8');

/** The text of a function or a handler, from its opening to the next marker. */
const between = (text: string, from: string, to: string): string => {
  const at = text.indexOf(from);
  expect(at, from).toBeGreaterThan(-1);
  const end = text.indexOf(to, at + from.length);
  return text.slice(at, end === -1 ? undefined : end);
};

describe('SCRUM-1101 review: who opens in the steps (R2)', () => {
  it('pin: only a party whose steps are open (read and empty), a birthday or a private event, for a person who changes BEOs; a phone and the record\'s own checks open the record', () => {
    const opens = between(shared, 'export function opensInSteps(', '\n}\n');
    expect(opens).toContain('if (!beo || !canEdit) return false;');
    expect(opens).toContain('if (!("beoStepsDoneAt" in beo) || beo.beoStepsDoneAt !== null) return false;');
    expect(opens).toContain('return type === "birthday" || type === "private_event";');
    expect(frame).toContain('const inSteps = !recordOnly && !!beo && opensInSteps(beo, canEdit) && !phone;');
    expect(frame).toContain('const canEdit = MANAGER_ROLES.includes(user?.role ?? "");');
  });

  it('pin: app migration 0066 is data only, one statement, and stamps only the parties whose steps are open', () => {
    const statements = migration.split('\n').filter((line) => line.trim() && !line.trim().startsWith('--'));
    expect(statements).toEqual(['UPDATE "core_events" SET "beo_steps_done_at" = now() WHERE "beo_steps_done_at" IS NULL;']);
    expect(migration).not.toMatch(/\b(DROP|RENAME|ALTER|DELETE|TRUNCATE|CREATE)\b/);
    const journal = JSON.parse(source('migrations/meta/_journal.json')) as { entries: { idx: number; tag: string }[] };
    expect(journal.entries.find((e) => e.idx === 66)?.tag).toBe('0066_beo_steps_release');
  });
});

describe('SCRUM-1101 review: the steps are the record\'s windows, each saving only its part (I2)', () => {
  it('pin: each step mounts the part\'s own window under a step host; the window frame draws the step, never a copy of its fields', () => {
    expect(steps).toContain('const Window = part ? RECORD_WINDOWS[part] ?? null : null;');
    expect(steps).toContain('<StepHostContext.Provider value={host}>');
    expect(steps).toContain('<Window key={`${step}:${generation}`} onClose={onWindowClose} />');
    expect(partWindow).toContain('const step = useStepHost();');
    expect(partWindow).toContain('<StepWindowFrame controller={c} host={step}');
    // Food & Drinks shows one of its five parts per step, the record's window all of them.
    expect(foodWindow).toContain('const shown = (sub: FoodSub) => only === null || only === sub;');
  });

  it('pin: Back and Next save through the window\'s own Save (only what changed, with the version the step opened on), and the party is read again before the next step opens', () => {
    const go = between(stepFrame, 'const go = (to: StepKey | null) => {', '\n  };');
    expect(go).toContain('host.aim(to);');
    expect(go).toContain('void c.save();');
    expect(go).not.toContain('fetch(');
    const moveTo = between(steps, 'const moveTo = useCallback(', '\n  );');
    expect(moveTo.indexOf('await refresh();')).toBeGreaterThan(-1);
    expect(moveTo.indexOf('await refresh();')).toBeLessThan(moveTo.indexOf('setStep(to);'));
  });

  it('pin: Review shows the record\'s own parts with a Change link each; Finish posts once and the record opens', () => {
    expect(steps).toContain('const Pane = RECORD_PANES[p];');
    expect(heading).toContain('const changeable = info.marked && canEdit && mode === "steps";');
    const finish = between(steps, 'const finish = async () => {', '\n  };');
    expect(finish).toContain('if (finishing) return;');
    expect(finish).toContain('apiRequest("POST", `/api/events/${encodeURIComponent(eventId)}/beo/steps/finish`, {})');
    expect(finish).toContain('forgetStepsPassed(progressKey);');
  });

  it('pin: coming back reads this device first and the server\'s saved parts only where this device knows nothing of the part', () => {
    const done = between(shared, 'export function stepsDoneOf(', '\n}\n');
    expect(done).toContain('if (steps.some((step) => here.has(step))) continue;');
    expect(between(shared, 'export function resumeStepOf(', '\n}\n')).toContain('const done = stepsDoneOf(passed, saved);');
  });

  it('pin (review): leaving a step through the stepper saves its typing first through the window\'s own Save, as Next does; nothing typed, it goes at once', () => {
    const leave = between(steps, 'const leaveTo = useCallback(', '\n  );');
    expect(leave).toContain('const held = heldDraft?.() ?? null;');
    expect(leave).toContain('goNow(to, false);');
    expect(leave).toContain('aimed.current = { to, fromReview: false };');
    expect(leave).toContain('void held.save();');
    expect(leave).not.toContain('fetch(');
    expect(steps).toContain('onGo={leaveTo}');
    expect(steps).not.toContain('onGo={(to) => goNow(to, false)}');
    expect(frame).toContain('heldDraft={() => Object.values(draftsRef.current).find((draft): draft is RecordDraft => !!draft) ?? null}');
  });

  it('pin (review): a reload comes back at the step whose typing this device kept (it offers it back), never past it to Review', () => {
    const resume = between(shared, 'export function resumeStepOf(', '\n}\n');
    expect(resume).toContain('const typed = STEP_PARTS.find((part) => kept.has(part));');
    expect(resume.indexOf('if (typed) {')).toBeLessThan(resume.indexOf('STEP_SEQUENCE.find('));
    expect(steps).toContain('const held = STEP_PARTS.filter((p) => hasStoredDraft(user?.id, eventId, p));');
    expect(steps).toContain('setStep(resumeStepOf(passed, stepsRead.data?.saved ?? [], held));');
  });

  it('pin (review): the summary names the deposit inside its tile, as the board does ("Deposit: none yet")', () => {
    expect(code(record('steps/stepsModel.ts'))).toContain('valueLabel: "Deposit",');
    expect(steps).toContain('{fact.valueLabel ? <p className="br-steps-fact-label br-steps-fact-label-in">{fact.valueLabel}</p> : null}');
  });
});

describe('SCRUM-1101 review: the routes', () => {
  it('pin: both routes are a manager\'s, on a party of the caller\'s park group at a park they may open (404 otherwise), registered after the programme\'s', () => {
    expect(routes).toContain('app.get("/api/events/:eventId/beo/steps", requireAuth, requireManager,');
    expect(routes).toContain('app.post("/api/events/:eventId/beo/steps/finish", requireAuth, requireManager,');
    expect(between(routes, 'async function partyOf(', '\n}\n')).toContain('canUserAccessBranch(user, party.branchId)');
    expect(appRoutes.indexOf('registerBeoStepsRoutes(app);')).toBeGreaterThan(appRoutes.indexOf('registerBeoProgrammeRoutes(app);'));
  });

  it('pin: Finish takes nothing (strict), runs in one transaction under the BEO\'s locks, writes nothing a second time, stores only the adults\' mode beside the plan, and records beo_steps_finished', () => {
    expect(routes).toContain('const finishBodySchema = z.object({}).strict();');
    const finish = between(routes, 'app.post("/api/events/:eventId/beo/steps/finish"', '\n  });\n');
    expect(finish).toContain('await db.transaction(async (tx) => {');
    expect(finish).toContain('await lockKitchenPlanMutation(tx, party.id);');
    expect(finish).toContain('.for("update")');
    expect(finish).toContain('return { finished: false, beoStepsDoneAt: already');
    expect(finish).toContain('set({ menus: { ...menus, adultsMode: adultsModeStored } })');
    expect(finish).not.toContain('adultsDiffer');
    expect(finish).toContain('type: "beo_steps_finished",');
    expect(finish).toContain('part: "beo",');
  });

  it('pin: where the steps stand is read from the part Saves\' records only, never AI Fill\'s', () => {
    expect(shared).toContain('export const STEPS_SAVED_ROW_TYPES = ["beo_part_saved", "beo_programme_changed", "beo_plan_moved"] as const;');
    expect(routes).toContain('inArray(activityLog.activityType, [...STEPS_SAVED_ROW_TYPES]),');
    expect(shared).not.toContain('beo_ai_fill');
  });
});

describe('SCRUM-1101 review: New Event (I1, D37) and the inbox\'s party (I3)', () => {
  it('pin: the start box and the empty guests only where the chosen park opens the record; refused before anything is sent; Create opens the steps only there', () => {
    expect(events).toContain('const newEventRecordOn = !editingEvent && recordOnForNewEvent(selectedBranchId || activeBranchId, recordView);');
    expect(events).toContain('setFormData({ ...defaultFormData, ...newEventStartOf(recordOnForNewEvent(activeBranchId, recordView)) });');
    expect(events).toContain('{newEventRecordOn ? (');
    const submit = between(events, 'const handleSubmit = () => {', 'let normalizedPhone');
    expect(submit).toContain('const startRefused = newEventStartRefusal(newEventRecordOn, formData.startTime);');
    expect(submit).toContain('if (startRefused) return;');
    expect(events).toContain('recordView.on(createdEvent.branchId) && (createdEvent.eventType === "birthday" || createdEvent.eventType === "private_event")');
  });

  it('pin: a party booked from the inbox opens on Event once today\'s review closes; no step is drawn under the review', () => {
    expect(frame).toContain('const stepsStartAt = useRef<"event" | null>(autoFill === "inbox" ? "event" : null);');
    expect(frame).toContain('paused={olderForm || fillOpen || stepsHeld}');
    const close = between(frame, 'const closeEditor = useCallback(() => {', '\n  }, [refresh]);');
    expect(close).toContain('setStepsHeld(true);');
    expect(close).toContain('void refresh();');
    // Drawn afresh only once the party's read after the review is in.
    const resume = between(frame, 'if (!stepsHeld || beoRead.isFetching) return;', '}, [stepsHeld');
    expect(resume).toContain('setStepsGeneration((n) => n + 1);');
  });

  it('pin (review): with no park chosen (all parks) New Event asks as a park that opens the record wherever any park does, so the server\'s first park never gets today\'s presets unasked', () => {
    const model = code(record('steps/stepsModel.ts'));
    expect(between(model, 'export function newEventRecordOn(', '\n}\n')).toContain('return park ? reading.on(park) : reading.anyOn;');
    expect(events).toContain('import { newEventRecordOn as recordOnForNewEvent,');
    const parkChanged = between(events, 'const newEventParkChanged = (', '\n  };');
    expect(parkChanged).toContain('newEventStartOf(recordOnForNewEvent(from, recordView))');
    expect(parkChanged).toContain('newEventStartOf(recordOnForNewEvent(to, recordView))');
  });

  it('pin: the three checks run in CI', () => {
    for (const check of ['tests/beo-steps.check.ts', 'tests/beo-steps-routes.check.ts', 'tests/beo-steps-ui.check.ts']) expect(ci).toContain(`run: npx tsx ${check}`);
  });
});

describe('SCRUM-1101 review: what still stands', () => {
  it.fails('FINDING (LOW, story E): a party finished with no kitchen plan stores no adults\' mode (Finish makes no plan, so nothing the POS reads changes), and a plan written for it later reads Same as kids, not "not chosen"; prescribed fix: with story E (the POS reads the mode), Finish writes a kitchen plan holding only `adultsMode: "unset"` when the party has none, once the POS\'s view reads a plan with no lines as no food planned', () => {
    expect(between(routes, 'app.post("/api/events/:eventId/beo/steps/finish"', '\n  });\n')).toContain('insert(beoKitchenPlans)');
  });

  it.fails('FINDING (LOW, owner, go-live): a party made after the release at a park whose record switch is off is planned in the side sheet, which never finishes its steps, so when that park\'s switch is turned on each such upcoming party opens in its steps once for a manager; prescribed fix, if the owner prefers: turning a park\'s switch on stamps its upcoming parties\' steps done in the switch\'s own transaction', () => {
    expect(code(source('server/beo-record-view-routes.ts'))).toContain('beoStepsDoneAt');
  });

  it.fails('FINDING (LOW, owner): the board\'s "Discard this new party…" in the steps\' More is not built: New Event made the party, so discarding it deletes or archives a party, which the plan does not cover; prescribed fix: on the owner\'s word, More in the steps gains it as the record\'s Archive… (asked first), never a delete', () => {
    expect(frame).toContain('Discard this new party');
  });
});

it.skipIf(!existsSync(runner))(
  'SCRUM-1101: the steps pure (tests/beo-steps.check.ts) and the routes against a private database (tests/beo-steps-routes.check.ts)',
  async () => {
    const pure = spawnSync(process.execPath, [runner, 'tests/beo-steps.check.ts'], { cwd: APP(''), env: { ...process.env, TZ: 'UTC' }, encoding: 'utf8', timeout: 60_000 });
    expect(pure.status, pure.stderr || pure.stdout).toBe(0);
    expect(pure.stdout).toContain('beo-steps.check: 10 checks passed');
    const { url, drop } = await createTestDatabase({ otoapp: true });
    try {
      const result = spawnSync(process.execPath, [runner, 'tests/beo-steps-routes.check.ts'], {
        cwd: APP(''),
        env: { ...process.env, DATABASE_URL: url, OBJECT_STORAGE: 'local', APP_ENV: 'dev', TZ: 'UTC', STORAGE_ENV_PREFIX: 'test', SESSION_SECRET: randomUUID() },
        encoding: 'utf8',
        timeout: 240_000,
      });
      expect(result.status, `${result.stdout}\n${result.stderr}`.slice(-4000)).toBe(0);
      expect(result.stdout).toContain('beo-steps-routes.check: 7 checks passed');
    } finally {
      await drop();
    }
  },
  300_000,
);

it.skipIf(!existsSync(runner))(
  'SCRUM-1101: New Event, the steps, Review, Finish and the inbox\'s party under jsdom (tests/beo-steps-ui.check.ts)',
  () => {
    const ui = spawnSync(process.execPath, [runner, 'tests/beo-steps-ui.check.ts'], {
      cwd: APP(''), env: { ...process.env, TZ: 'UTC', TSX_TSCONFIG_PATH: 'tests/tsconfig.jsx.json' }, encoding: 'utf8', timeout: 240_000,
    });
    expect(ui.status, `${ui.stdout}\n${ui.stderr}`.slice(-4000)).toBe(0);
    expect(ui.stdout).toContain('beo-steps-ui.check: 12 checks passed');
  },
  300_000,
);

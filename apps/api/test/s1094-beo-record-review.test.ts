import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createTestDatabase } from '@oto/db/testing';
import { describe, expect, it } from 'vitest';

/**
 * SCRUM-1094 house review: the BEO record, read-only (BEO redesign story B: B7 the switch
 * `beo_record_view` and the way in; B1 the frame, its address, history, leave question and
 * not-yours state; B2 the header and More; B3 the key facts, the part list and its markers;
 * B6's tokens and fonts).
 *
 * Passing pins hold what the lane promises; `it.fails` FINDINGs are what still stands, each
 * with its severity and the prescribed fix (the contract:
 * docs/progress/plans/beo-redesign-20261130/PART_ROUTES.md section 13). The record's own
 * checks: tests/beo-record-view.check.ts (pure), tests/beo-record-ui.check.ts (the Events page
 * and the record under jsdom) and tests/beo-record-view-db.check.ts (the switch's routes).
 */

const APP = (path: string) => fileURLToPath(new URL(`../../oto-app/${path}`, import.meta.url));
const runner = APP('node_modules/tsx/dist/cli.mjs');
/** A source as text, its line ends as the repository keeps them whatever the checkout wrote. */
const source = (path: string) => readFileSync(APP(path), 'utf8').replace(/\r\n/g, '\n');
/** The code of a source with its comments taken out, so words in a comment never pass a pin. */
const code = (text: string) => text.replace(/\/\*[\s\S]*?\*\/|(^|[^:])\/\/.*$/gm, '$1');
const RECORD = 'client/src/components/beo/record';
const recordFiles = (readdirSync(APP(RECORD), { recursive: true }) as string[])
  .map((f) => f.replace(/\\/g, '/'))
  .filter((f) => /\.(ts|tsx)$/.test(f));
const record = (file: string) => source(`${RECORD}/${file}`);
const switchRoutes = source('server/beo-record-view-routes.ts');
const switchShared = source('shared/beoRecordView.ts');
const serverRoutes = source('server/routes.ts');
const events = source('client/src/pages/studio/events.tsx');
const model = record('recordModel.ts');
const styles = record('recordStyles.ts');

/** One `app.<method>("<path>", …` registration's line. */
const registration = (text: string, method: string, path: string): string => {
  const at = text.indexOf(`app.${method}("${path}"`);
  expect(at, path).toBeGreaterThan(-1);
  return text.slice(at, text.indexOf('\n', at));
};
const between = (text: string, from: string, to: string): string => {
  const at = text.indexOf(from);
  expect(at, from).toBeGreaterThan(-1);
  const end = text.indexOf(to, at + from.length);
  return text.slice(at, end === -1 ? undefined : end);
};

describe('SCRUM-1094 review: the switch beo_record_view (B7)', () => {
  it('pin: anyone signed in reads it; only an administrator switches it; the routes are registered', () => {
    expect(registration(switchRoutes, 'get', '/api/beo/record-view')).toContain('requireAuth, async');
    expect(registration(switchRoutes, 'put', '/api/beo/record-view')).toContain('requireAuth, requireAdmin, async');
    expect(serverRoutes).toContain('registerBeoRecordViewRoutes(app);');
  });

  it('pin: the body is { branchId, on } and nothing else; the park must be of the caller\'s park group and one they may see', () => {
    const body = between(switchRoutes, 'const RecordViewBody = z', ';\n');
    expect(body.trimEnd().endsWith('.strict()')).toBe(true);
    const put = between(switchRoutes, 'app.put("/api/beo/record-view"', '\n  });\n');
    expect(put).toContain('eq(branches.id, branchId), eq(branches.tenantId, tenantId)');
    expect(put).toContain('canUserAccessBranch(req.userWithAccess, park.id)');
  });

  it('pin: the park group\'s own row only, read and written under one lock per park group; only its own parks are answered', () => {
    expect(between(switchRoutes, 'async function storedValueOf(', '\n}\n')).toContain('eq(settings.tenantId, tenantId), eq(settings.key, BEO_RECORD_VIEW_KEY)');
    expect(between(switchRoutes, 'async function ownParksOf(', '\n}\n')).toContain('eq(branches.tenantId, tenantId), inArray(branches.id, named)');
    const put = between(switchRoutes, 'app.put("/api/beo/record-view"', '\n  });\n');
    expect(put.indexOf('pg_advisory_xact_lock')).toBeLessThan(put.indexOf('storedValueOf(tx, tenantId)'));
    expect(code(switchRoutes)).not.toContain('storage.getSetting');
  });

  it('pin: off by default: no row, an empty list or an unreadable value is no park', () => {
    expect(switchShared).toContain('export const BEO_RECORD_VIEW_KEY = "beo_record_view";');
    expect(between(switchShared, 'export function recordViewParksOf(', '\n}\n')).toContain('return [];');
    expect(between(switchShared, 'export function recordViewOn(', '\n}\n')).toContain('return !!branchId && !!parks && parks.includes(branchId);');
  });
});

describe('SCRUM-1094 review: the Events page with the switch off does what it did', () => {
  it('pin: today\'s side sheet is opened exactly as before: the same state, the same sheet, the same editor props', () => {
    expect(between(events, 'const openBeoSideSheet = (event: Event) => {', '};')).toBe('const openBeoSideSheet = (event: Event) => {\n    setViewingStudioEvent(event);\n    setShowBeoEditor(true);\n  ');
    expect(between(events, 'const openBeoEditor = (event: Event) => {', '\n  };')).toContain('if (recordView.on(event.branchId)) {');
    expect(events).toContain('<Sheet open={showBeoEditor} onOpenChange={(open) => { if (!open) { setShowBeoEditor(false); setBeoAutoFill(null); setViewingStudioEvent(null); setStudioEventDetails(null); setStudioEventTasks([]); setStudioEventBookings([]); } else { setShowBeoEditor(true); } }}>');
  });

  it('pin: a ?beo= link with the switch off everywhere: both parameters off at once with no state, and "Event not found" as before', () => {
    const arrive = between(events, 'const arriveAtBeo = async', '\n  };\n');
    expect(arrive).toContain('if (!recordAnywhere) window.history.replaceState(null, "", withoutBeoParam(pathname, search));');
    expect(arrive).toContain('toast({ title: "Event not found", description: "The event this link names is not one you can open.", variant: "destructive" });');
    expect(arrive).toContain('setBeoAutoFill(fill);\n    openBeoSideSheet(event);');
  });

  it('pin: the read-only Party Details page shows "Edit BEO" only to a BEO\'s editors, and only where the park opens the record', () => {
    const details = source('client/src/pages/core/event-detail.tsx');
    const rule = between(details, 'const canEditBeoRecord =', ';\n');
    expect(rule).toContain('["global_admin", "operator_admin", "admin", "manager"].includes(user?.role ?? "")');
    expect(rule).toContain('recordView.on(event.branchId)');
    expect(details).toContain('{canEditBeoRecord && (\n              <Link href={withBeoParam("/studio/events/kanban", "", event.id)}>');
  });

  it('pin: Back and Forward act on a ?beo= address only while a park has the switch on', () => {
    expect(between(events, 'const beoRecord = useBeoRecordRoute({', '});')).toContain('if (recordView.anyOn) void arriveAtBeoRef.current?.(eventId, null);');
  });
});

describe('SCRUM-1094 review: what the record says (B1 to B3)', () => {
  it('pin: the allergy is read only from the read\'s one value (shared/beoAllergy.ts) and nothing says "all clear"', () => {
    for (const file of recordFiles) {
      const text = code(record(file));
      expect(text, file).not.toMatch(/allergiesNotes|dietaryNotes|specialRequests/);
      expect(text, file).not.toMatch(/all clear/i);
    }
    expect(model).toContain('if (!allergy || allergy.state !== "recorded" || !allergy.text) {');
    expect(model).toContain('return { value: "Not recorded", sub: "Ask the family", allergyState: "none_recorded" };');
  });

  it('pin: the money cells are the POS\'s figures, and "POS not reachable" rather than a figure of the app\'s own', () => {
    const money = between(model, 'function moneyCellsOf(', '\nconst paidAt');
    expect(money).toContain('const figures = tillFiguresOf(till);');
    expect(money).toContain('bahtOfSatang(figures.depositSatang)');
    expect(money).toContain('const outstanding = figures.outstandingSatang + open.outstandingSatang;');
    expect(money).toContain(': [POS_NOT_REACHABLE, "Try again from Money"];');
    expect(money).not.toMatch(/totalValue|prepaymentAmount|lineItems|amountThb \*/);
    expect(model).toContain('export const POS_NOT_REACHABLE = "POS not reachable";');
  });

  it('pin: an older party is never "Adults\' food not chosen"; a read with no word of the steps reads as an older one', () => {
    expect(model).toContain('const steps = "beoStepsDoneAt" in beo ? { beoStepsDoneAt: beo.beoStepsDoneAt } : undefined;');
    expect(model).toContain('adultsModeOf(beo.kitchenPlan?.menus, steps) === "unset"');
  });

  it('pin: a party that cannot be read says "This party is not available to you" with Back (the server\'s 404, and 403 read the same)', () => {
    const frame = record('BeoRecord.tsx');
    expect(frame).toContain('if (!res.ok) throw new BeoReadError(res.status === 403 ? 404 : res.status);');
    expect(frame).toContain('<h2 className="br-h2">This party is not available to you</h2>');
  });

  it('pin: no "Open in POS" in the record (D35); no Save in its header: the windows save', () => {
    for (const file of recordFiles) expect(code(record(file)), file).not.toMatch(/Open in POS/);
    expect(code(record('RecordHeader.tsx'))).not.toMatch(/>Save</);
  });
});

describe('SCRUM-1094 review: the look (V1, V2)', () => {
  it('pin: the coral main action and its hover and pressed shades; the fonts served with the app, under names of their own', () => {
    expect(styles).toContain('accent: "#C04F15"');
    expect(styles).toContain('accentText: "#9E4011"');
    expect(styles).toContain('accentPressed: "#84350E"');
    for (const family of ['BEO Inter', 'BEO Prompt', 'BEO Noto Sans Thai']) expect(styles).toContain(`face("${family}"`);
    expect(styles).not.toMatch(/googleapis|gstatic|https?:\/\//);
    for (const file of ['inter-latin.woff2', 'prompt-600-latin.woff2', 'prompt-600-thai.woff2', 'noto-sans-thai-thai.woff2', 'OFL.txt', 'README.md']) {
      expect(existsSync(APP(`client/public/beo-record/fonts/${file}`)), file).toBe(true);
    }
  });

  it('pin: every rule is scoped to the record, so no other screen of the app changes', async () => {
    const { BEO_RECORD_CSS: css } = (await import(APP(`${RECORD}/recordStyles.ts`))) as { BEO_RECORD_CSS: string };
    const rules = css.replace(/@font-face\{[^}]*\}/g, '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/@media[^{]*\{/g, '');
    const selectors = [...rules.matchAll(/(^|\})\s*([^{}@]+)\{/g)].flatMap((m) => m[2]!.split(',').map((s) => s.trim())).filter(Boolean);
    expect(selectors.length).toBeGreaterThan(40);
    expect(selectors.filter((s) => !/^\.beo-rec(-scrim|-pop|-dialog-scrim)?\b/.test(s))).toEqual([]);
  });
});

describe('SCRUM-1094 review: what still stands after B1, B2, B3 and B7', () => {
  it.fails('FINDING (MEDIUM, B4 and B5, this story): the parts read only their heading; prescribed fix: each part\'s read-only pane in panes/ (Event, Food & Drinks, Programme, Notes, Family links per BUILD_PLAN 4.3; Money per 2.6 with the managers\' typed deposit kept as one action, R4), named in RECORD_PANES', () => {
    const panes = record('panes/index.tsx');
    expect(panes).not.toContain('headingOnly("event")');
    expect(panes).not.toContain('headingOnly("food")');
    expect(panes).not.toContain('MoneyHeadingPane,');
  });

  it.fails('FINDING (LOW, B6, this story): a phone shows the tablet frame narrowed, not its own overview (the allergy as a line, the parts as a list, "Edit on a tablet or computer" for Event, Food & Drinks and Money: D3, boards/C-Phone); prescribed fix: the phone layout of B6', () => {
    expect(code(record('BeoRecord.tsx'))).toMatch(/useIsMobile|Edit on a tablet or computer/);
  });

  it.fails('FINDING (LOW, story C): Print and the menu link do not ask "Save first?" while a window holds unsaved changes (MINIMAL_BRIEF 2.7); prescribed fix: C4 asks before printing or sending', () => {
    expect(code(record('BeoRecord.tsx'))).toContain('Save first?');
  });

  it.fails('FINDING (LOW, story F4 and Q18): "portions that do not match the kids" is not a marker: the park\'s set menus give one portion per choice group, so the comparison would mark every party; prescribed fix: count the portions per option of D14 once Settings holds them', () => {
    expect(code(model)).toMatch(/portions/);
  });
});

it.skipIf(!existsSync(runner))(
  'SCRUM-1094: the record pure (tests/beo-record-view.check.ts), the switch\'s routes against a private database (tests/beo-record-view-db.check.ts)',
  async () => {
    const pure = spawnSync(process.execPath, [runner, 'tests/beo-record-view.check.ts'], { cwd: APP(''), env: { ...process.env, TZ: 'UTC' }, encoding: 'utf8', timeout: 60_000 });
    expect(pure.status, pure.stderr || pure.stdout).toBe(0);
    expect(pure.stdout).toContain('beo-record-view.check: 16 checks passed');
    const { url, drop } = await createTestDatabase({ otoapp: true });
    try {
      const result = spawnSync(process.execPath, [runner, 'tests/beo-record-view-db.check.ts'], {
        cwd: APP(''),
        env: { ...process.env, DATABASE_URL: url, OBJECT_STORAGE: 'local', APP_ENV: 'dev', TZ: 'UTC', STORAGE_ENV_PREFIX: 'test', SESSION_SECRET: randomUUID() },
        encoding: 'utf8',
        timeout: 240_000,
      });
      expect(result.status, `${result.stdout}\n${result.stderr}`.slice(-4000)).toBe(0);
      expect(result.stdout).toContain('beo-record-view-db.check: 7 checks passed');
    } finally {
      await drop();
    }
  },
  300_000,
);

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
 * B6's tokens and fonts, then its tablet and phone layouts and the phone rule D3; B7's second
 * half, the same parts read-only on the Party Details page).
 *
 * Passing pins hold what the lane promises; `it.fails` FINDINGs are what still stands, each
 * with its severity and the prescribed fix (the contract:
 * docs/progress/plans/beo-redesign-20261130/PART_ROUTES.md section 14). The record's own
 * checks: tests/beo-record-view.check.ts (pure), tests/beo-record-ui.check.ts (the Events page
 * and the record under jsdom), tests/beo-record-layouts-ui.check.ts (the four widths and the Party
 * Details page under jsdom) and tests/beo-record-view-db.check.ts (the switch's routes).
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
const paneModel = record('paneModel.ts');
const programme = record('programmeRead.ts');
const moneyPane = record('panes/MoneyPane.tsx');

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
    // Through the storage helper, the one place the settings table is touched (s217b-r4a's census).
    const storage = source('server/storage.ts');
    expect(between(storage, 'async getOwnSettingValue(', '\n        }\n')).toContain('eq(settings.tenantId, tenantId), eq(settings.key, key)');
    const change = between(storage, 'async changeOwnSetting(', '\n        }\n');
    expect(change).toContain('eq(settings.tenantId, tenantId), eq(settings.key, key)');
    expect(change.indexOf('pg_advisory_xact_lock')).toBeGreaterThan(-1);
    expect(change.indexOf('pg_advisory_xact_lock')).toBeLessThan(change.indexOf('.from(settings)'));
    expect(code(switchRoutes)).toContain('storage.getOwnSettingValue(BEO_RECORD_VIEW_KEY, tenantId)');
    expect(code(switchRoutes)).toContain('storage.changeOwnSetting(BEO_RECORD_VIEW_KEY, tenantId, (stored) => recordViewValueWith(stored, branchId, on))');
    expect(code(switchRoutes)).not.toMatch(/\b(from|insert|update)\(settings\)/);
    expect(between(switchRoutes, 'async function ownParksOf(', '\n}\n')).toContain('eq(branches.tenantId, tenantId), inArray(branches.id, named)');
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
      expect(text, file).not.toMatch(/allergiesNotes|dietaryNotes|beoAllergyOf\(|allergyLinesOfRequests/);
      expect(text, file).not.toMatch(/all clear/i);
      // The requests box is read once, by the Notes part (B4), never for an allergy.
      if (file !== 'paneModel.ts') expect(text, file).not.toMatch(/specialRequests/);
    }
    const notes = between(paneModel, 'export function notesPaneOf(', '\n}\n');
    expect(notes).toContain('row("requests", "Requests and notes for the team", beo.specialRequests,');
    expect(code(paneModel.replace(notes, '')).match(/specialRequests/g)).toHaveLength(1);
    expect(model).toContain('if (!allergy || allergy.state !== "recorded" || !allergy.text) {');
    expect(model).toContain('return { value: "Not recorded", sub: "Ask the family", allergyState: "none_recorded" };');
  });

  it('pin: the full allergy line (4.6) reads the same one value, in amber with nothing recorded (SCRUM-1116; never green); Food & Drinks draws it and no other part does', () => {
    const line = between(paneModel, 'export function allergyLineOf(', '\n}\n');
    expect(line).toContain('if (!allergy || allergy.state !== "recorded" || !allergy.text || !allergy.text.trim()) {');
    expect(line).toContain('return { state: "none_recorded", lines: [NO_ALLERGY_RECORDED], alsoFrom: null, tone: "amber" };');
    expect(line).not.toMatch(/tone: "green"/);
    expect(between(paneModel, 'export function foodPaneOf(', '\n}\n')).toContain('allergy: allergyLineOf(beo.allergy),');
    // Food & Drinks draws the full line; a phone's overview draws it in place of the summary bar's cell (B6, C-Phone).
    const drawers = recordFiles.filter((file) => code(record(file)).includes('<AllergyLineView')).sort();
    expect(drawers).toEqual(['PhoneRecord.tsx', 'panes/FoodPane.tsx']);
    const phone = code(record('PhoneRecord.tsx'));
    expect(phone).toContain('const facts = cells.filter((cell) => cell.id !== "allergy");');
    expect(phone).toContain('allergy={allergyLineOf(beo.allergy)}');
  });

  it('pin: the money cells are the POS\'s figures, and "POS not reachable" rather than a figure of the app\'s own (SCRUM-1167: but for the deposit the party holds)', () => {
    const money = between(model, 'function moneyCellsOf(', '\nconst paidAt');
    const depositCell = between(model, 'function depositCellOf(', '\nfunction moneyCellsOf(');
    expect(money).toContain('const figures = tillFiguresOf(till);');
    // With a quote the Deposit cell is the POS's figure, in the words of depositCellOf.
    expect(money).toContain('const deposit = depositCellOf(reads, figures.depositSatang);');
    expect(depositCell).toContain('depositValue = `${bahtOfSatang(depositSatang)} paid`;');
    expect(money).toContain('const outstanding = partyBillStateOf(till)?.outstandingSatang ?? 0;');
    expect(money).toContain(': [POS_NOT_REACHABLE, "Try again from Money"];');
    expect(money).not.toMatch(/totalValue|prepaymentAmount|lineItems|amountThb \*/);
    expect(depositCell).not.toMatch(/totalValue|prepaymentAmount|lineItems|amountThb/);
    expect(model).toContain('export const POS_NOT_REACHABLE = "POS not reachable";');
    // SCRUM-1167 (B1 of the check at Robinson Chalong): with no figures, the deposit the party holds (the BEO's
    // one deposit, or link and POS together when more) fills the Deposit cell in a quote's words; Still to pay
    // keeps the no-figure words; before the POS answers, and when it could not be reached ("POS not reachable", never
    // a figure of the app's own in its place), as before. Never the app's total, prepayment or rows. The Money part
    // reads the deposit by the same rule.
    expect(money).toContain('const held = till && till.status !== "not_reachable" ? heldDepositSatangOf(beo, reads.deposit) : 0;');
    expect(paneModel).toContain('const held = !figures && till && till.status !== "not_reachable" ? heldDepositSatangOf(beo, deposit) : 0;');
    expect(money).toContain('held > 0\n        ? depositCellOf(reads, held)\n        : { id: "deposit", label: "Deposit", value, sub, part: "money", aria: aria("Deposit"), tone: "grey", noFigure: true, ...narrow },');
    expect(money).toContain('{ id: "still", label: "Still to pay", value, sub, part: "money", aria: aria("Still to pay"), tone: "grey", noFigure: true, ...narrow },');
    const held = between(model, 'export function heldDepositSatangOf(', '\n}\n');
    expect(held).toContain('const typed = Math.max(0, Math.round(Number(beo.oneDeposit?.amountThb) || 0)) * 100;');
    expect(held).toContain('return Math.max(typed, byLink + posDepositSatangOf(deposit.answer));');
    expect(held).not.toMatch(/totalValue|prepaymentAmount|prepaymentReceived|lineItems|billing\./);
  });

  it('pin: an older party is never "Adults\' food not chosen"; a read with no word of the steps reads as an older one', () => {
    expect(model).toContain('const steps = "beoStepsDoneAt" in beo ? { beoStepsDoneAt: beo.beoStepsDoneAt } : undefined;');
    expect(model).toContain('adultsModeOf(beo.kitchenPlan?.menus, steps) === "unset"');
  });

  it('pin: a party that cannot be read says "This party is not available to you" with Back (the server\'s 404, and 403 read the same)', () => {
    // The one read of the record (B1) and of the Party Details page (B7): useRecordReads.ts.
    expect(record('useRecordReads.ts')).toContain('if (!res.ok) throw new BeoReadError(res.status === 403 ? 404 : res.status);');
    expect(code(record('BeoRecord.tsx'))).toContain('const { beoRead, reads, activitiesSettled } = useRecordReads(eventId, { live: olderForm === null });');
    expect(record('BeoRecord.tsx')).toContain('<h2 className="br-h2">This party is not available to you</h2>');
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

describe('SCRUM-1094 review: the read-only parts (B4, B5)', () => {
  it('pin (was FINDING MEDIUM, B4 and B5): each part\'s read-only pane is its own file in panes/, named in RECORD_PANES, and starts with its heading (where story C mounts its window)', () => {
    const panes = record('panes/index.tsx');
    expect(between(panes, 'export const RECORD_PANES', '};')).toBe(
      'export const RECORD_PANES: Readonly<Record<RecordPart, ComponentType>> = {\n  event: EventPane,\n  food: FoodPane,\n  programme: ProgrammePane,\n  notes: NotesPane,\n  money: MoneyPane,\n  family: FamilyPane,\n',
    );
    for (const [file, part] of [['EventPane', 'event'], ['FoodPane', 'food'], ['ProgrammePane', 'programme'], ['NotesPane', 'notes'], ['FamilyPane', 'family']] as const) {
      expect(code(record(`panes/${file}.tsx`)), file).toContain(`<PartHeading part="${part}" />`);
    }
    // SCRUM-1167 (W1): the Money part's quiet words are the park's: today's where the POS takes deposits.
    expect(code(moneyPane)).toContain('<PartHeading part="money" aside={words.aside} />');
    expect(moneyPane).toContain('const words = posDeposits.typed(park) ? MONEY_WORDS_DEPOSIT_TYPED : MONEY_WORDS_AT_THE_POS;');
    expect(moneyPane).toContain('aside: "from the POS · read-only",');
  });

  it('pin: the Money rows are the summary bar\'s cells: the POS\'s figures, the sale\'s outstanding plus open additional bills, "Paid" only when settled with nothing left, never a figure of the app\'s own', () => {
    const money = between(paneModel, 'export function moneyPaneOf(', '\n}\n');
    expect(money).toContain('const figures = tillFiguresOf(till);');
    expect(money).toContain('const open = openAdditionalBillsOf(till);');
    expect(money).toContain('const outstanding = partyBillStateOf(till)?.outstandingSatang ?? 0;');
    expect(money).toContain('const stillAmount = figures.kind === "sale" && outstanding <= 0 ? "Paid" : bahtOfSatang(outstanding);');
    expect(between(model, 'function moneyCellsOf(', '\nconst paidAt')).toContain('const stillValue = figures.kind === "sale" && outstanding <= 0 ? "Paid" : bahtOfSatang(outstanding);');
    expect(money).not.toMatch(/totalValue|prepaymentAmount|amountThb \*|depositPaidAmount/);
    // The app's own invoice rows: read-only, "not the bill", no total.
    expect(code(moneyPane)).toContain('Older invoice rows · not the bill');
    expect(between(paneModel, 'const olderRows = ', ';\n')).not.toMatch(/reduce|sum/);
  });

  it('pin: the managers\' typed deposit is ONE action (R4); SCRUM-1100 (H5) the board\'s words where the park\'s POS takes deposits; SCRUM-1137 the typed deposit where it does not: managers only, the Billing section\'s write with the deposit the record read, never below link and POS together', () => {
    // SCRUM-1137: the party's own park decides; in the record only (never the new party's steps or Party Details).
    expect(moneyPane).toContain('const park = (beo as PaneRead).branchId;');
    expect(moneyPane).toContain('const typedHere = mode === "record" && posDeposits.typed(park);');
    expect(moneyPane).toContain('const atThePos = !details && posDeposits.atThePos(park);');
    expect(moneyPane).toContain('{phone ? BEO_DEPOSIT_AT_THE_POS_SHORT : BEO_DEPOSIT_AT_THE_POS}');
    const typed = between(moneyPane, 'function TypedDeposit(', '\n}\n');
    // SCRUM-1100 (H1): never below what was paid by link and at the POS together.
    // The link's floor as the server reads it: 0 where the POS is not linked or not set up, unknown only when it did not answer.
    expect(typed).toContain('const paidByLinkSatang = linkFloorSatangOf(reads.deposit, pane.paidByLinkSatang);');
    expect(typed).toContain('const problem = typedDepositProblem({ amountBaht: baht, day, storedBaht, paidByLinkSatang, paidAtPosSatang: pane.paidAtPosSatang });');
    const floor = between(paneModel, 'export function linkFloorSatangOf(', '\n}\n');
    expect(floor).toContain('if (paidByLinkSatang !== null) return paidByLinkSatang;');
    expect(floor).toContain('return deposit && (deposit.status === "not_linked" || deposit.status === "unconfigured" || deposit.status === "not_a_party") ? 0 : null;');
    expect(typed).toContain('await apiRequest("PUT", `/api/events/${encodeURIComponent(eventId)}/beo/billing`, {');
    expect(typed).toContain('expectedDeposit: { amountThb: storedBaht, date: stored?.date ?? null },');
    expect(typed).toContain('{canEdit ? (');
    expect(typed).toContain('{BEO_DEPOSIT_MANAGERS_ONLY}');
    expect((code(moneyPane).match(/apiRequest\("PUT"/g) ?? []).length).toBe(1);
    const rule = between(paneModel, 'export function typedDepositProblem(', '\n}\n');
    expect(rule).toContain('if (paidByLinkSatang === null) return');
    expect(rule).toContain('if (atPos > 0 && amountBaht * 100 < paidByLinkSatang + atPos) {');
    expect(rule).toContain('if (amountBaht * 100 < paidByLinkSatang) return');
    // A deposit typed before still reads, named where it came from.
    expect(between(paneModel, 'export function depositSourceWordsOf(', '\n}\n')).toContain('if (parts.length === 0) return ", recorded in the BEO";');
  });

  it('pin: a payment by link is asked once per press (D33): its own id, kept for a retry after a lost answer; Resend and Cancel are today\'s routes', () => {
    const link = between(moneyPane, 'function PaymentLink(', '\n}\n');
    expect(link).toContain('const press = usePressId();');
    expect(link).toContain('const base = `/api/events/${encodeURIComponent(eventId)}/beo/deposit-request`;');
    expect(link).toContain('sendPath: `${base}/${link.id}/resend`');
    expect(link).toContain('sendPath: `${base}/${link.id}/cancel`');
    // SCRUM-1116: no press is made here; the window's Send makes it with this press id.
    expect(code(link)).not.toMatch(/apiRequest\("POST"/);
    expect(link).toContain('<SendToFamilyWindow');
    expect(link).toContain('press={press}');
    const window = code(record('SendToFamilyWindow.tsx'));
    expect(window).toContain('body: JSON.stringify({ actionId: press.take(), previewFingerprint: fingerprint, ...(ask.body ?? {}) }),');
    // Spent once the server answered (a 2xx or a 4xx); kept while no answer came, for the retry.
    expect(window).toContain('if (res.ok) {\n        press.spend();');
    expect(window).toContain('if (res.status >= 400 && res.status < 500) {\n        press.spend();');
  });

  it('pin: the Programme part draws only what its one reader answers (story D swapped the reader for the one list, SCRUM-1096 D4); an outside company\'s show is never on the POS bill; a show\'s amount is the POS\'s line', () => {
    const pane = code(record('panes/ProgrammePane.tsx'));
    expect(pane).toContain('useQuery<{ programme?: unknown }>({ queryKey: programmeReadKey(eventId), staleTime: 0, refetchOnMount: "always", retry: false })');
    expect(pane).toContain('programmeReadOf({ beo: beo as PaneRead, programme, till: reads.till })');
    expect(pane).not.toContain('timeline/built');
    expect(code(programme)).toContain('!!row.billedShow && row.billedShow.billable && !row.outsideCompany;');
    expect(code(programme)).toContain('.filter((l) => l.role === "entertainment")');
    expect(code(programme)).not.toMatch(/\.price\s*\*|price:\s*\w+\.price/);
  });
});

describe('SCRUM-1094 review: the tablets, the phone and the Party Details page (B6, B7)', () => {
  it('pin (was FINDING LOW, B6): a phone has its own overview and part pages, not the tablet frame narrowed; the layout follows the style sheet\'s breakpoints', () => {
    const frame = code(record('BeoRecord.tsx'));
    expect(frame).toContain('const layout = useRecordLayout();');
    expect(frame).toMatch(/\{phone \? \(\n\s*<PhoneRecord /);
    const layouts = record('useRecordLayout.ts');
    for (const query of ['["phone", "(max-width: 639px)"]', '["upright", "(max-width: 1023px)"]', '["tablet", "(max-width: 1279px)"]']) expect(layouts).toContain(query);
    for (const media of ['@media (max-width: 1279px)', '@media (max-width: 1023px)', '@media (max-width: 639px)']) expect(styles).toContain(media);
  });

  it('pin: the phone rule D3: Event, the menus, the programme and money say they are changed on a tablet or computer; only the notes and the allergy carry a way in; no older form from a phone\'s More', () => {
    expect(code(record('panes/EventPane.tsx'))).toContain('Event is changed on a tablet or computer.');
    expect(code(record('panes/FoodPane.tsx'))).toContain('Menus, the bar, setup and the cake are changed on a tablet or computer.');
    expect(code(record('panes/ProgrammePane.tsx'))).toContain('The programme is changed on a tablet or computer.');
    expect(code(record('PhoneRecord.tsx'))).toContain('On a phone you can change the notes and the allergy. Menus and money are changed on a tablet or computer.');
    // SCRUM-1100 (H5): where the park's POS takes deposits a phone says the board's short words (C-Phone); SCRUM-1137:
    // where it does not, a phone says the typed deposit is recorded on a tablet or computer (D3). The link stays.
    expect(code(moneyPane)).toContain('{phone ? BEO_DEPOSIT_AT_THE_POS_SHORT : BEO_DEPOSIT_AT_THE_POS}');
    expect(code(moneyPane)).toContain('<OnATablet words="A deposit paid in cash or by bank transfer is recorded on a tablet or computer." testId="beo-record-money-on-a-tablet" />');
    expect(code(moneyPane)).toMatch(/\) : typedHere && phone \? \(/);
    // Every way in on a phone is the record's one edit(part), so story C swaps the windows in one place.
    const phoneEdits = ['PhoneRecord.tsx', 'panes/FoodPane.tsx', 'panes/NotesPane.tsx']
      .flatMap((file) => [...code(record(file)).matchAll(/edit\("(\w+)"\)/g)].map((m) => m[1]));
    expect([...new Set(phoneEdits)].sort()).toEqual(['food', 'notes']);
    const more = between(record('BeoRecord.tsx'), 'const moreItems: MoreItem[] = !beo', '];\n');
    expect(between(more, ': phone', ': [\n          ...(canEdit')).not.toContain('older-form');
  });

  it('pin: an upright tablet writes the key facts on two short lines from the same figures; a tablet puts the kitchen notes first (C-Tablet, C-TabletUpright)', () => {
    expect(code(record('SummaryBar.tsx'))).toContain('layout === "upright" && cell.upright ? cell.upright : { value: cell.value, sub: cell.sub }');
    const money = between(model, 'function moneyCellsOf(', '\nconst paidAt');
    // SCRUM-1167: the Deposit cell's words (and its short lines) are depositCellOf's, with a quote and without one.
    expect(between(model, 'function depositCellOf(', '\nfunction moneyCellsOf(')).toContain('upright: { value: depositValue, sub: depositShort }');
    expect(money).toContain('upright: { value: stillValue, sub: stillShort }');
    expect(code(record('panes/FoodPane.tsx'))).toContain('const kitchenFirst = layout !== "wide";');
  });

  it('pin (B7): the Party Details page shows the record\'s own parts read-only where the park opens the record: the same reads, no Edit, no money action, no family link', () => {
    const details = source('client/src/pages/core/event-detail.tsx');
    expect(between(details, 'const showBeoRecordParts =', ';\n')).toContain('recordView.on(event.branchId)');
    expect(details).toContain('{showBeoRecordParts && (');
    expect(details).toContain('<BeoRecordReadOnly eventId={event.id} />');
    const readOnly = code(record('BeoRecordReadOnly.tsx'));
    expect(readOnly).toContain('const { beoRead, reads } = useRecordReads(eventId);');
    expect(readOnly).toContain('canEdit: false, layout: "phone", mode: "details", edit: nothing');
    expect(readOnly).toContain('export const DETAILS_PARTS: readonly RecordPart[] = ["event", "food", "programme", "notes", "money"];');
    expect(readOnly).not.toMatch(/apiRequest|method: "(POST|PUT|PATCH|DELETE)"/);
    expect(code(record('PartHeading.tsx'))).toContain('const editable = info.marked && canEdit && mode === "record";');
    expect(code(moneyPane)).toContain('<PaymentLink pane={pane} canEdit={canEdit && !details}');
  });
});

describe('SCRUM-1094 review: the independent read of the whole story (one pass)', () => {
  it('pin (was FINDING HIGH, B1 and R9): today\'s editor over the record keeps what is typed: the record\'s read of the BEO is held still while the sheet is open, and read afresh when it closes', () => {
    // The editor reads the BEO under the record's key and fills its whole form again from every new
    // read; the record read it again when the window came back (staleTime 0), so a manager's unsaved
    // typing in the older form was replaced by the stored party once it had changed elsewhere
    // (tests/beo-record-ui.check.ts holds it on screen).
    const reads = code(record('useRecordReads.ts'));
    expect(reads).toContain('export function useRecordReads(eventId: string, { live = true }: RecordReadsOptions = {}): RecordReadsState {');
    const beo = between(reads, 'const beoRead = useQuery<', '\n  });');
    expect(beo).toContain('staleTime: live ? 0 : Infinity,');
    expect(beo).toContain('refetchOnWindowFocus: live,');
    const frame = code(record('BeoRecord.tsx'));
    expect(frame.indexOf('const [olderForm, setOlderForm] = useState')).toBeLessThan(frame.indexOf('useRecordReads(eventId, { live: olderForm === null })'));
    expect(between(frame, 'const closeOlderForm = useCallback(() => {', '}, [refresh]);')).toContain('void refresh();');
    expect(frame).toContain('<Sheet open={olderForm !== null} onOpenChange={(open) => { if (!open) closeOlderForm(); }}>');
    expect(frame).toContain('onClose={closeOlderForm}');
    // The Party Details page holds no editor: its read stays live.
    expect(code(record('BeoRecordReadOnly.tsx'))).toContain('const { beoRead, reads } = useRecordReads(eventId);');
  });

  it('pin (was FINDING MEDIUM, B5 and D31): Still to pay never reads below nothing: the cell, the Money row and the breakdown read as the POS\'s party page shows a deposit larger than the bill (฿0)', () => {
    const cells = between(model, 'function moneyCellsOf(', '\nconst paidAt');
    expect(cells).toContain('const outstanding = partyBillStateOf(till)?.outstandingSatang ?? 0;');
    expect(cells).not.toContain('figures.outstandingSatang + open.outstandingSatang');
    const money = between(paneModel, 'export function moneyPaneOf(', '\n}\n');
    expect(money).toContain('const outstanding = partyBillStateOf(till)?.outstandingSatang ?? 0;');
    expect(money).toContain('amount: bahtOfSatang(Math.max(0, figures.outstandingSatang)),');
  });

  it('pin (was FINDING LOW, B4 and the boards): the adults\' own dishes carry no "extra" mark (boards/C-*: kind !== "adults"); the kids\' list and the bar keep it', () => {
    const food = between(paneModel, 'export function foodPaneOf(', '\n}\n');
    expect(food).toContain('dishRowsOf(adultsLines, "food", menus.adultsFoodTime, partyDate, "adults", false)');
    expect(food).toContain('dishRowsOf(barLines, "bar", bar?.serviceTime, partyDate, "bar")');
    expect(between(paneModel, 'function dishRowsOf(', '\n}\n')).toContain('const words = [set || !markExtras ? "" : "extra",');
  });
});

describe('SCRUM-1094 review: what still stands after B1 to B7', () => {

  // Flipped by story C's C4 (SCRUM-1095): every print and every link the family is sent goes through
  // the record's `beforeOutside`, which asks "Save first?" while a window holds unsaved changes.
  it('pin (was FINDING LOW, story C): Print, the kitchen sheet, the PDF, the menu link and a payment link ask "Save first?" while a window holds unsaved changes (MINIMAL_BRIEF 2.7, DESIGN 2.2)', () => {
    const frame = code(record('BeoRecord.tsx'));
    expect(frame).toContain('title: "Save first?",');
    expect(frame).toContain('{ id: "saved", label: "Print the saved version" },');
    expect(frame).toContain('{ id: "save", label: "Save and print", primary: true },');
    expect(frame).toContain('{ id: "save", label: "Save and continue", primary: true },');
    expect(frame).toContain('const print = () => outside({ kind: "print" }, () => window.open(');
    expect(frame).toContain('if (!(await beforeOutside({ kind: "print" }))) return;');
    expect(code(record('panes/FamilyPane.tsx'))).toContain('if (!(await beforeOutside({ kind: "send", what: "The menu link" }))) return;');
    expect(code(record('panes/MoneyPane.tsx'))).toContain('if (what !== "cancel" && !(await beforeOutside({ kind: "send", what: "The payment link" }))) return;');
  });

  it.fails('FINDING (LOW, story F4 and Q18): "portions that do not match the kids" is not a marker: the park\'s set menus give one portion per choice group, so the comparison would mark every party; prescribed fix: count the portions per option of D14 once Settings holds them', () => {
    expect(code(model)).toMatch(/portions/);
  });
});

it.skipIf(!existsSync(runner))(
  'SCRUM-1094: what each read-only part says, for a full party, an empty one and one stored the old way (tests/beo-record-panes.check.ts)',
  () => {
    const panes = spawnSync(process.execPath, [runner, 'tests/beo-record-panes.check.ts'], { cwd: APP(''), env: { ...process.env, TZ: 'UTC' }, encoding: 'utf8', timeout: 60_000 });
    expect(panes.status, panes.stderr || panes.stdout).toBe(0);
    // SCRUM-1137: one more, the managers' typed deposit where the park's POS takes none (typedDepositProblem).
    expect(panes.stdout).toContain('beo-record-panes.check: 27 checks passed');
  },
  90_000,
);

it.skipIf(!existsSync(runner))(
  'SCRUM-1094: the record pure (tests/beo-record-view.check.ts), the switch\'s routes against a private database (tests/beo-record-view-db.check.ts)',
  async () => {
    const pure = spawnSync(process.execPath, [runner, 'tests/beo-record-view.check.ts'], { cwd: APP(''), env: { ...process.env, TZ: 'UTC' }, encoding: 'utf8', timeout: 60_000 });
    expect(pure.status, pure.stderr || pure.stdout).toBe(0);
    expect(pure.stdout).toContain('beo-record-view.check: 17 checks passed');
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

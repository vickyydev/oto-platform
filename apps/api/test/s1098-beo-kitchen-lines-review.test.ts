import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * SCRUM-1098 house review: the Staff BEO and the Kitchen sheet (BEO redesign story F): F1 the one
 * kitchen builder both kitchen papers print from, F4 the set menu's kitchen names and portions in
 * Settings, F2 the Staff BEO rebuilt (no money, coloured blocks, the Programme from the one list)
 * and F3 the Kitchen sheet with its route.
 *
 * Passing pins hold what the lane promises; `it.fails` FINDINGs are what still stands, each with
 * its severity and the prescribed fix (the contract:
 * docs/progress/plans/beo-redesign-20261130/PART_ROUTES.md section 14). The F2 and F3 FINDINGs of
 * the first half are flipped, and so is the record's More menu item (the record landed beside the
 * lane); the one left is the client lane's D5 (the Day-of view). The checks of the lane run in the HR app: tests/beo-kitchen-lines.check.ts (the
 * builder, pure), tests/set-menu-kitchen-names-ui.check.ts (Settings under jsdom, and the server's
 * check of the set menu's items), tests/beo-staff-print.check.ts and tests/beo-kitchen-sheet.check.ts
 * (the two papers).
 */

const APP = (path: string) => fileURLToPath(new URL(`../../oto-app/${path}`, import.meta.url));
const runner = APP('node_modules/tsx/dist/cli.mjs');
/** A source as text, its line ends as the repository keeps them whatever the checkout wrote. */
const source = (path: string) => readFileSync(APP(path), 'utf8').replace(/\r\n/g, '\n');
/** Comments out, so a sentence in a comment never stands in for code. */
const code = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
const builder = source('server/lib/beoKitchenLines.ts');
const names = source('shared/setMenuKitchenNames.ts');
const pdf = source('server/pdf.ts');
const beoRoutes = source('server/beo-routes.ts');
const editor = source('client/src/components/beo/beo-event-editor.tsx');
const viewOnly = source('client/src/components/beo/beo-view-only.tsx');
const record = source('client/src/components/beo/record/BeoRecord.tsx');
const dayOf = source('client/src/components/beo/beo-day-of-view.tsx');
const schema = source('server/db/coreSchema.ts');
const settings = source('client/src/components/beo/set-menu-templates-settings.tsx');

/** The text from a marker to the next one. */
const between = (text: string, from: string, to: string): string => {
  const at = text.indexOf(from);
  expect(at, from).toBeGreaterThan(-1);
  const end = text.indexOf(to, at + from.length);
  return text.slice(at, end === -1 ? undefined : end);
};

describe('SCRUM-1098 review: one kitchen builder for both papers (F1)', () => {
  it('pin: the builder is pure: it reads no database, no request and no clock, and writes nothing', () => {
    const body = code(builder);
    expect(body).not.toMatch(/from "\.\.\/db"|from "\.\/db"|drizzle-orm|storage|fetch\(|new Date\(|Date\.now\(/);
    expect(body).toContain('export function beoKitchenBlockOf(source: BeoKitchenSource): BeoKitchenBlock {');
  });

  it("pin: the allergy is the party's one value (D8), the adults' food is read by its mode (D6), the package's waffles by their one rule (D20)", () => {
    const body = code(builder);
    expect(body).toContain('beoAllergyOf({ allergiesNotes: source.allergiesNotes, dietaryNotes: kp?.dietaryNotes, specialRequests: source.specialRequests })');
    expect(body).toContain('words: allergyValue.text ?? NO_ALLERGY_RECORDED');
    expect(body).not.toMatch(/all clear/i);
    expect(body).toContain('const mode = adultsModeOf({ ...menus, kids: kidsLines, adults: adultsLines }, party);');
    expect(body).toContain('if (isPackageWafflesLine(line)) name = BEO_ADULT_WAFFLES;');
  });

  it('pin: a set menu prints its kitchen names only once every item and option has one (R6); the reader is the one Settings reads', () => {
    expect(code(builder)).toContain('kitchenNames: names.state === "complete",');
    expect(code(names)).toContain('const state = total === 0 ? "empty" : missing.length === 0 ? "complete" : "missing";');
    expect(settings).toContain('from "@shared/setMenuKitchenNames"');
    expect(code(settings)).toContain('{KITCHEN_NAMES_MISSING}');
  });

  it('pin: a dish adds up with another only by its printed name, never by a till code alone (no typed word lost)', () => {
    const body = code(builder);
    expect(body).not.toMatch(/productCode|setMenuCodeOfLine|`c:/);
    expect(body.match(/keys: \[`n:\$\{foldDishName\(/g)?.length).toBe(3);
  });

  it("pin: the Staff BEO's Kitchen prints from the builder: no badge, price or mark in it; the allergy heads its frame and each menu's heading its table", () => {
    const kitchen = between(code(pdf), 'const kitchen = beoKitchenBlockOf(data);', 'const setup = data.setupPlan;');
    expect(kitchen).not.toMatch(/foodTable\(|SET_BADGE|extraBadgeOf|unresolvedNote|beoExtraChargeOf|price/);
    expect(kitchen).toContain('<thead><tr><th>${allergyHtml}</th></tr></thead>');
    expect(kitchen).toMatch(/<thead><tr><th colspan="2"><h3 data-menu-heading>/);
    expect(kitchen).toContain('const kitchenHtml = kitchen.printsKitchen ? `');
    expect(pdf).toContain('.kitchen-frame > tbody > tr { break-inside: auto; page-break-inside: auto; }');
  });

  it("pin: both papers read the party's set menu of its own park group only, through one reader, after the event's own access check", () => {
    const reader = between(code(beoRoutes), 'async function beoPrintDataOf(event: typeof coreEvents.$inferSelect): Promise<BeoPdfData> {', '\n}\n');
    expect(reader).toContain('.where(and(eq(beoSetMenuTemplates.id, resolvedSetMenuTemplateId), eq(beoSetMenuTemplates.tenantId, event.tenantId)));');
    expect(reader).toContain('setMenuItems: pdfSetMenuItems,');
    expect(reader).toContain('dietaryNotes: kitchenPlan.dietaryNotes || undefined,');
    expect(reader).toContain('beoStepsDoneAt: event.beoStepsDoneAt ?? null,');
    // SCRUM-1167: the Staff BEO's data carries the party's park's deposits setting beside the one reader's.
    for (const [path, maker, data] of [
      ['/api/events/:eventId/beo/pdf', 'generateBeoPdf(pdfData)', 'const pdfData = { ...(await beoPrintDataOf(event)), posTakesDeposits: await posTakesDepositsAt(event) };'],
      ['/api/events/:eventId/beo/kitchen-pdf', 'generateBeoKitchenPdf(pdfData)', 'const pdfData = await beoPrintDataOf(event);'],
    ] as const) {
      const route = between(code(beoRoutes), `app.get("${path}", requireAuth, async (req, res, next) => {`, maker);
      expect(route.indexOf('verifyEventAccess(eventId, req.userWithAccess)'), path).toBeGreaterThan(-1);
      expect(route.indexOf(data), path).toBeGreaterThan(-1);
      expect(route.indexOf('verifyEventAccess(eventId, req.userWithAccess)'), path).toBeLessThan(route.indexOf(data));
    }
  });

  // Run where the HR app is installed (its own lockfile); CI's app job runs the same check itself.
  it.skipIf(!existsSync(runner))("pin: the builder's check passes in the HR app (BUILD_PLAN 5.1 and 5.2's rules on the Mila party of the boards)", () => {
    const run = spawnSync(process.execPath, [runner, 'tests/beo-kitchen-lines.check.ts'], {
      cwd: APP(''), encoding: 'utf8', env: { ...process.env, TZ: 'UTC' }, timeout: 180_000,
    });
    expect(run.status, `${run.stdout}\n${run.stderr}`).toBe(0);
    expect(run.stdout).toMatch(/\n19 checks passed/);
  }, 200_000);
});

describe('SCRUM-1098 review: the kitchen names and portions in Settings (F4)', () => {
  it("pin: the keys are the print's only, checked by the server's set menu routes; no option, code or Qty is renamed or moved", () => {
    const items = between(code(schema), 'export const setMenuTemplateItemsSchema = z.array(', '.passthrough(),');
    expect(items).toContain('kitchenName: kitchenNameSchema.nullish(),');
    expect(items).toContain('portions: kitchenPortionsSchema.nullish(),');
    expect(items).toContain('optionKitchenNames: z.record(z.string(), kitchenNameSchema.nullable()).optional(),');
    expect(items).toContain('optionPortions: z.record(z.string(), kitchenPortionsSchema.nullable()).optional(),');
    // The Save keeps the item's own words and its till codes as they were.
    const clean = between(code(settings), 'function cleanItem(item: SetMenuTemplateItem): SetMenuTemplateItem {', '\n}\n');
    expect(clean).toContain('if (Object.keys(codes).length > 0) cleaned.optionProductCodes = codes;');
    expect(clean).toContain('if (qty != null && Number.isInteger(qty) && qty > 0) cleaned.qty = qty;');
    expect(clean).not.toMatch(/label\s*=|options\s*=/);
  });

  it.skipIf(!existsSync(runner))("pin: Settings' check passes in the HR app (the warning, the boxes, the Save, the server's check)", () => {
    const run = spawnSync(process.execPath, [runner, 'tests/set-menu-kitchen-names-ui.check.ts'], {
      cwd: APP(''), encoding: 'utf8', env: { ...process.env, TZ: 'UTC', TSX_TSCONFIG_PATH: 'tests/tsconfig.jsx.json' }, timeout: 180_000,
    });
    expect(run.status, `${run.stdout}\n${run.stderr}`).toBe(0);
    expect(run.stdout).toMatch(/\n5 checks passed/);
  }, 200_000);
});

describe('SCRUM-1098 review: the Staff BEO rebuilt (F2)', () => {
  // Flipped from the first half's FINDING (MEDIUM, F2; D16 A): the Bar printed each drink's EXTRA
  // badge, its price words and the "*" mark, and the POS money box stood in the header.
  it('pin: the Staff BEO carries no money anywhere (D16): no badge, price words, mark or POS money box; the money box module is gone', () => {
    expect(code(pdf)).not.toMatch(/extraBadgeOf|beoPdfTillMoneyHtml|UNRESOLVED_MARK|beoExtraChargeOf|beoExtraPrintWordsOf|tillFiguresOf|formatCurrency|cakePrice|cakeIncluded/);
    expect(existsSync(APP('server/lib/beoPdfMoney.ts'))).toBe(false);
    // The papers' reader reads no money: not the POS's figures, not the POS's menu, not a typed price.
    const reader = between(code(beoRoutes), 'async function beoPrintDataOf(', '\n}\n');
    expect(reader).not.toMatch(/readingFor\(|readFillTillMenu\(|tillMenuIndexOf\(|\.price\b|prepaymentReceived|packageBasePrice|depositDate/);
  });

  it('pin: the Bar prints from the one kitchen builder, as the Kitchen does (D16, D19)', () => {
    const body = code(pdf);
    expect(body).toContain('const bar = kitchen.bar;');
    expect(body).toContain('${kitchenRows(bar, null)}');
  });

  it("pin: the Programme is the one list (D22), read by the papers' reader as the record reads it; Time, Moment, Who, Note", () => {
    expect(code(beoRoutes)).toContain('const programme = await readBeoProgramme(eventId, event.tenantId);');
    expect(code(pdf)).toContain(`'<tr class="cols"><th>Time</th><th>Moment</th><th>Who</th><th>Note</th></tr>'`);
    expect(code(pdf)).not.toMatch(/beoPdfTimelineOf|buildBeoTimeline|timelineStepLine/);
  });

  it('pin: the block colours are placeholders in one place (D21 B, Q1), every block bordered in ink so it reads in black and white', () => {
    const tints = between(code(pdf), 'export const BEO_PRINT_TINTS = {', '} as const;');
    const colours = [...tints.matchAll(/#[0-9A-F]{6}/g)].map(([c]) => c);
    expect(colours.length).toBe(9);
    for (const colour of new Set(colours)) expect(code(pdf).split(colour).length - 1, colour).toBe(colours.filter((c) => c === colour).length);
    expect(pdf).toContain('.block { border: 1px solid var(--ink);');
    expect(pdf).toContain('print-color-adjust: exact;');
  });

  it.skipIf(!existsSync(runner))("pin: the Staff BEO's check passes in the HR app (the board's party, no money, the one list, the blocks)", () => {
    const run = spawnSync(process.execPath, [runner, 'tests/beo-staff-print.check.ts'], {
      cwd: APP(''), encoding: 'utf8', env: { ...process.env, TZ: 'UTC' }, timeout: 180_000,
    });
    expect(run.status, `${run.stdout}\n${run.stderr}`).toBe(0);
    expect(run.stdout).toMatch(/\n27 checks passed/);
  }, 200_000);
});

describe('SCRUM-1098 review: the Kitchen sheet (F3)', () => {
  // Flipped from the first half's FINDING (LOW, F3; BUILD_PLAN 2.7, 5.2, V3): the Kitchen sheet was not built.
  it('pin: the Kitchen sheet has its route, printed from the one builder, kept under its own name', () => {
    const route = between(code(beoRoutes), 'app.get("/api/events/:eventId/beo/kitchen-pdf", requireAuth, async (req, res, next) => {', '\n  });\n');
    expect(route).toContain('const pdfBuffer = await generateBeoKitchenPdf(pdfData);');
    expect(route).toContain('const objectName = `${eventId}-kitchen.pdf`;');
    const sheet = between(code(pdf), 'export async function beoKitchenSheetHtml(data: BeoPdfData): Promise<string> {', '\n}\n');
    expect(sheet).toContain('const kitchen = beoKitchenBlockOf(data);');
    expect(sheet).toContain("...kitchen.times.filter((t) => t.key !== 'bar'),");
    // The review's fix: the cake keeps its count on the sheet, and a cake with no time is still there.
    expect(sheet).toContain("...(cake && !cake.time ? [{ key: 'cake', label: 'Cake', time: null, detail: kitchenCakeWords(cake) }] : []),");
    expect(sheet).toContain('(!kitchen.kids && !adults && !kitchen.kitchenNotes && !cake)');
  });

  it("pin: today's editor and the view-only page open the Kitchen sheet beside Print", () => {
    for (const page of [editor, viewOnly]) {
      expect(page).toContain('/api/events/${eventId}/beo/kitchen-pdf');
      expect(page).toContain('data-testid="button-print-kitchen-sheet"');
    }
  });

  it.skipIf(!existsSync(runner))("pin: the Kitchen sheet's check passes in the HR app (the board's sheet, the same lines as the Staff BEO)", () => {
    const run = spawnSync(process.execPath, [runner, 'tests/beo-kitchen-sheet.check.ts'], {
      cwd: APP(''), encoding: 'utf8', env: { ...process.env, TZ: 'UTC' }, timeout: 180_000,
    });
    expect(run.status, `${run.stdout}\n${run.stderr}`).toBe(0);
    expect(run.stdout).toMatch(/\n12 checks passed/);
  }, 200_000);
});

describe('SCRUM-1098 review: what stands for the client lane', () => {
  // Flipped from this lane's own FINDING (LOW; BUILD_PLAN 5.2 "In More: Print the kitchen sheet"):
  // the record (SCRUM-1094) landed while the lane was open, so its More menu now holds the item, first
  // of its group as MINIMAL_BRIEF 2.7 orders it; a phone's More stays the Day-of view and the PDF (D3).
  it("pin: the record's More menu opens the Kitchen sheet on a computer and a tablet", () => {
    const more = between(record, 'const moreItems: MoreItem[] = !beo', '];\n');
    expect(more).toContain('{ id: "kitchen-sheet", label: "Print the kitchen sheet", group: 2, onSelect: printKitchen },');
    expect(between(more, ': phone', ': [\n          ...(canEdit')).not.toContain('kitchen-sheet');
    // SCRUM-1095 (C4): through the record's "Save first?" while a window holds changes, then the same tab.
    expect(code(record)).toContain('const printKitchen = () => outside({ kind: "print" }, () => window.open(`/api/events/${encodeURIComponent(eventId)}/beo/kitchen-pdf`, "_blank"));');
  });

  // Was a FINDING (LOW, client lane D5; PART_ROUTES 13.6): the Staff BEO printed the one list while the
  // Day-of view read the timeline of before (GET …/beo/timeline/built). SCRUM-1096 (D5) moved the Day-of
  // view to GET …/beo/programme, under the record's own key, so the paper and the screen word each
  // moment alike ("Drinks", "Party ends", food and drinks at one minute joined).
  it('pin (was a FINDING, fixed by D5): the Day-of view reads the one list the Staff BEO prints', () => {
    const list = source('client/src/components/beo/beo-programme-list.tsx');
    expect(dayOf).toContain('useProgrammeList(eventId, { refetchInterval: 30000 })');
    expect(dayOf).not.toContain('useBuiltTimeline');
    expect(list).toContain('queryKey: programmeReadKey(eventId)');
    expect(source('client/src/components/beo/record/RecordContext.tsx')).toContain('["/api/events", eventId, "beo", "programme"]');
  });
});

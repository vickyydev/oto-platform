import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * SCRUM-1098 house review: the Staff BEO and the Kitchen sheet (BEO redesign story F), its first
 * half: F1 the one kitchen builder both kitchen papers print from, and F4 the set menu's kitchen
 * names and portions in Settings.
 *
 * Passing pins hold what the lane promises; `it.fails` FINDINGs are what still stands, each with
 * its severity and the prescribed fix (the contract:
 * docs/progress/plans/beo-redesign-20261130/PART_ROUTES.md section 14). The two FINDINGs left are
 * F2's and F3's own work: when they are built, their pins flip. The checks of the lane run in the
 * HR app: tests/beo-kitchen-lines.check.ts (the builder, pure) and
 * tests/set-menu-kitchen-names-ui.check.ts (Settings under jsdom, and the server's check of the
 * set menu's items).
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

  it("pin: the PDF route reads the party's set menu of its own park group only, after the event's own access check", () => {
    const route = between(code(beoRoutes), 'app.get("/api/events/:eventId/beo/pdf"', 'generateBeoPdf(pdfData)');
    expect(route).toContain('.where(and(eq(beoSetMenuTemplates.id, resolvedSetMenuTemplateId), eq(beoSetMenuTemplates.tenantId, event.tenantId)));');
    expect(route.indexOf('verifyEventAccess(eventId, req.userWithAccess)')).toBeLessThan(route.indexOf('beoSetMenuTemplates.items'));
    expect(route).toContain('setMenuItems: pdfSetMenuItems,');
    expect(route).toContain('dietaryNotes: kitchenPlan.dietaryNotes || undefined,');
    expect(route).toContain('beoStepsDoneAt: event.beoStepsDoneAt ?? null,');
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

describe('SCRUM-1098 review: what stands for F2 and F3', () => {
  // FINDING (MEDIUM, F2; D16 A "In every option the Kitchen and Bar blocks carry no money"): the
  // Staff BEO's Bar still prints each drink's EXTRA badge, its price words and the "*" mark, and the
  // POS money box stays in the header. Prescribed fix: print the Bar from the builder's `bar`
  // (dish x count, no money), drop the print's money code (foodRow, foodTable, the EXTRA badges, the
  // mark and its words, beoPdfMoney.ts's box), and flip this pin.
  it.fails('FINDING (MEDIUM, F2): the Staff BEO carries no money anywhere (D16)', () => {
    expect(code(pdf)).not.toMatch(/extraBadgeOf|beoPdfTillMoneyHtml|UNRESOLVED_MARK/);
  });

  // FINDING (LOW, F3; BUILD_PLAN 2.7, 5.2, V3): the Kitchen sheet is not built. Prescribed fix:
  // GET /api/events/:eventId/beo/kitchen-pdf, the same access check and reads as /beo/pdf, drawn
  // from beoKitchenBlockOf in large type per boards/Print-KitchenSheet, and flip this pin.
  it.fails('FINDING (LOW, F3): the Kitchen sheet has its route, printed from the one builder', () => {
    expect(code(beoRoutes)).toContain('"/api/events/:eventId/beo/kitchen-pdf"');
  });
});

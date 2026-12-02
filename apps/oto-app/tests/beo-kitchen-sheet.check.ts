// seed: none — no database, no server, no browser. Not a Playwright file.
//
// SCRUM-1098 (BEO redesign story F, F3; BUILD_PLAN.md 2.7, 5.2, V3) — the Kitchen
// sheet (server/pdf.ts beoKitchenSheetHtml), A4 in large type for the pass, the
// approved look of boards/Print-KitchenSheet.dc.html, from ZZ TEST parties only
// (tests/fixtures/beo-staff-print.ts):
//
//   1. the header: "Kitchen sheet", the party, its day, room and times; the
//      planned guests and the ones who may come;
//   2. the party's one allergy first, in full, under a heavy border, at the
//      top of every page the sheet runs onto (D8); nothing recorded says so;
//   3. the Kitchen notes before the dishes (E14); the serving times of the
//      kids' menu, the adults' menu and the cake (no drinks: the bar's);
//   4. the kids' and the adults' menus "dish × count" only, from the SAME
//      kitchen builder as the Staff BEO's Kitchen, so the two papers never name
//      the same food differently; each menu's heading repeated with it on the
//      next page; a choice not made and "not chosen yet" in bold;
//   5. no money, no badges; slot labels only until the set menu's kitchen
//      names are filled (R6);
//   6. the kitchen Not Needed, and no kitchen plan, say so;
//   7. every page's foot: the paper, the party, when it was printed, the page;
//   8. the route: the Staff BEO's access check and reader; the editor and the
//      view-only page open it beside "Print".
//
// Run from apps/oto-app: npx tsx tests/beo-kitchen-sheet.check.ts
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

process.env.APP_ENV ??= "dev";
process.env.STORAGE_ENV_PREFIX ??= "zz-test-1098";
process.env.OBJECT_STORAGE ??= "local";
process.env.DEPLOY_ENV ??= "local";
process.env.SESSION_SECRET ??= randomUUID() + randomUUID();
// The PDF module reads the app's config, which wants a database address; nothing here connects to one.
process.env.DATABASE_URL ??= "postgres://zz-test-1098@127.0.0.1:1/none";

const { beoKitchenSheetHtml, beoKitchenSheetFooterTemplate, beoPdfHtml, BEO_PRINT_TINTS, KITCHEN_SHEET_NO_PLAN } = await import("../server/pdf");
const { normalParty, longParty, thaiParty, dish, milaParty, milaSetMenuUnnamed, milaKids } = await import("./fixtures/beo-staff-print");
type PdfData = import("../server/pdf").BeoPdfData;
type Menus = NonNullable<NonNullable<PdfData["kitchenPlan"]>["menus"]>;

const APP = fileURLToPath(new URL("../", import.meta.url));
const read = (path: string) => readFileSync(APP + path, "utf8").replace(/\r\n/g, "\n");
const code = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

let checks = 0;
const failed: string[] = [];
const check = async (title: string, fn: () => Promise<void> | void) => {
  try {
    await fn();
    checks += 1;
    console.log(`  ok  ${title}`);
  } catch (error) {
    failed.push(title);
    console.log(`  FAIL  ${title}\n${error instanceof Error ? error.message : String(error)}`);
  }
};

const noIcon = (html: string) => html.replace(/<svg[\s\S]*?<\/svg>/g, "");
const textOf = (html: string) => noIcon(html).replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
/** The page's body, the style aside. */
const bodyOf = (html: string) => noIcon(html.slice(html.indexOf("<body>")));
/** The dishes as the kitchen reads them ("Margherita × 2 · no dip"), times of their own and choices not made, in the page's order. */
const linesOf = (html: string) =>
  [...html.matchAll(/<tr data-(kitchen-line|kitchen-at|open-choice|kitchen-empty)>([\s\S]*?)<\/tr>/g)].map(([, kind, row]) => {
    const notes = [...row!.matchAll(/<div class="dish-note" data-kitchen-note>([\s\S]*?)<\/div>/g)].map(([, n]) => ` · ${textOf(n!)}`).join("");
    const bare = textOf(row!.replace(/<div class="dish-note"[\s\S]*?<\/div>/g, ""));
    return kind === "open-choice" ? `! ${bare}` : `${bare}${notes}`;
  });
/** The Staff BEO's Kitchen block, for the same lines. */
const staffKitchen = (html: string) => {
  const at = html.indexOf('data-part="kitchen"');
  return at < 0 ? "" : html.slice(at, html.indexOf("data-part=", at + 10));
};
const kitchenWith = (menus: Record<string, unknown>, over: Partial<NonNullable<PdfData["kitchenPlan"]>> = {}, party: Partial<PdfData> = {}): PdfData => ({
  ...normalParty,
  ...party,
  kitchenPlan: { ...normalParty.kitchenPlan!, setMenuEnabled: false, menus: menus as unknown as Menus, ...over },
});
const MONEY = /฿|\bEXTRA\b|\bINCL\b|\bSET\b|\beach\b|till price|Price unresolved|not charged|\d+฿/;

const mila = await beoKitchenSheetHtml(milaParty);

await check("the header: 'Kitchen sheet', the party, its day, room and times; the planned guests and the ones who may come", async () => {
  const head = textOf(mila.slice(mila.indexOf('<div class="sheet-header">'), mila.indexOf('data-kitchen-frame')));
  for (const words of ["Kitchen sheet", "ZZ TEST Mila turns 6", "Sat 12 Dec 2026 · ZZ TEST Party Room A · 14:00–17:00", "12 kids · 10 adults", "+2 children · +3 adults may come"]) {
    assert.ok(head.includes(words), `${words} in ${head}`);
  }
});

await check("the party's one allergy first, in full, under a heavy border; it heads the sheet's frame, so it opens every page (D8)", async () => {
  const body = bodyOf(mila);
  assert.match(body, /<table class="frame" data-kitchen-frame>\s*<thead><tr><th><div class="sheet-allergy" data-allergy="recorded"><span class="allergy-label">Allergy<\/span><span class="allergy-text">One child is allergic to peanuts\. No nuts at the kids' table\.<\/span><\/div><\/th><\/tr><\/thead>/);
  assert.ok(body.indexOf('data-allergy="recorded"') < body.indexOf("data-kitchen-notes"), "before everything the kitchen reads");
  assert.match(mila, /\.sheet-allergy \{[^}]*border: 4px solid var\(--ink\);/);
  assert.match(mila, /\.frame > tbody > tr \{ break-inside: auto; page-break-inside: auto; \}/);
  assert.match(mila, /thead \{ display: table-header-group; \}/);
  // Nothing recorded: said in grey with a dashed border, never "all clear".
  const none = bodyOf(await beoKitchenSheetHtml({ ...milaParty, allergiesNotes: undefined }));
  assert.match(none, /<div class="sheet-allergy none" data-allergy="none_recorded"><span class="allergy-label">Allergy<\/span><span class="allergy-text">No allergy recorded\. Ask the family\.<\/span><\/div>/);
  assert.equal(/all clear/i.test(none), false);
});

await check("the Kitchen notes before the dishes; the serving times of the kids' menu, the adults' menu and the cake, in clock order, no drinks", async () => {
  const body = bodyOf(mila);
  assert.match(body, /<section class="sheet-notes" data-kitchen-notes>\s*<h2>Kitchen notes<\/h2>\s*<p>Cut the grapes in half\. No chilli in the kids' food\.<\/p>/);
  assert.ok(body.indexOf("data-kitchen-notes") < body.indexOf("data-sheet-times") && body.indexOf("data-sheet-times") < body.indexOf('data-menu="kids"'));
  assert.deepEqual([...body.matchAll(/<div class="sheet-time" data-time="(\w+)">/g)].map(([, key]) => key), ["kids", "adults", "cake"]);
  assert.equal(textOf(body.slice(body.indexOf("data-sheet-times"), body.lastIndexOf("<", body.indexOf('data-menu="kids"')))).replace(/^.*?> /, ""), "Kids' menu 14:45 12 kids Adults' menu 15:30 Own menu · 7 portions Cake 16:00 Own cake · candles");
  assert.equal(/data-time="bar"|Drinks/.test(body), false, "the drinks are the bar's, not the kitchen's (the board)");
  // The cake is on the sheet only in the times strip: with its count, as the Staff BEO's Cake block and
  // the kitchen slip say it, and still there, last, when it has no time of its own.
  const strip = (html: string) => textOf(html.slice(html.indexOf('<div class="sheet-times"'), html.lastIndexOf("<table", html.indexOf('data-menu="kids"'))));
  const twoCakes = await beoKitchenSheetHtml({ ...milaParty, kitchenPlan: { ...milaParty.kitchenPlan!, cakeMode: "INTERNAL", cakeQuantity: 2 } });
  assert.ok(strip(twoCakes).includes("Cake 16:00 Our cake · × 2 · candles"), strip(twoCakes));
  const untimed = bodyOf(await beoKitchenSheetHtml({ ...milaParty, kitchenPlan: { ...milaParty.kitchenPlan!, cakeTime: undefined, cakeQuantity: 2 } }));
  assert.deepEqual([...untimed.matchAll(/<div class="sheet-time" data-time="(\w+)">/g)].map(([, key]) => key), ["kids", "adults", "cake"]);
  assert.ok(strip(untimed).endsWith("Cake No time set Own cake · × 2 · candles"), strip(untimed));
  // A kitchen plan with a cake and nothing else never says there is nothing for the kitchen.
  const cakeOnly = bodyOf(await beoKitchenSheetHtml(kitchenWith({ kids: [], adults: [], adultsDiffer: false }, { notes: undefined, cakeMode: "INTERNAL", cakeQuantity: 1, cakeTime: "15:00", cakeNotes: undefined })));
  assert.equal(cakeOnly.includes("data-no-plan"), false, textOf(cakeOnly));
  assert.ok(textOf(cakeOnly).includes("Cake 15:00 Our cake"), textOf(cakeOnly));
});

await check("the board's menus: dish × count only, the same lines as the Staff BEO's Kitchen (one builder); each heading with its guests and time", async () => {
  const lines = linesOf(mila);
  assert.deepEqual(lines, [
    "Margherita × 2", "Hawaiian × 1", "Chicken Fried Rice × 3", "Fish Fingers × 2", "Chicken Schnitzel × 2", "Mini Pancakes × 2", "French Fries × 3", "Fruit Skewers × 2", "Vegetable Sticks × 2",
    "Pad Thai × 4", "Spring Rolls × 2", "Fruit Platter × 1",
  ]);
  for (const party of [milaParty, normalParty, longParty(), thaiParty, { ...milaParty, setMenuItems: milaSetMenuUnnamed }]) {
    assert.deepEqual(linesOf(await beoKitchenSheetHtml(party)), linesOf(staffKitchen(await beoPdfHtml(party))), party.eventTitle);
  }
  // Each menu's heading is its table's head, so it opens every page the menu runs onto.
  assert.match(mila, /<table class="sheet-menu" data-menu="kids">\s*<colgroup>.*<\/colgroup>\s*<thead><tr><th colspan="2"><div class="sheet-band"><h2 data-menu-heading>Kids' menu<\/h2><span class="band-aside">12 kids, 2 more may come · served 14:45<\/span><\/div><\/th><\/tr><\/thead>/);
  assert.match(mila, /<table class="sheet-menu" data-menu="adults" data-adults="own">[\s\S]*?<h2 data-menu-heading>Adults' menu<\/h2><span class="band-aside">own menu · 10 adults, 3 more may come · served 15:30<\/span>/);
  // Large type for the pass: the board's sizes.
  assert.match(mila, /\.sheet-menu td \{ padding: 4px 16px; font-size: 22px;/);
  assert.match(mila, /\.sheet-menu td\.count \{[^}]*font-size: 26px;[^}]*font-weight: 700;/);
  assert.match(mila, /tr \{ break-inside: avoid; page-break-inside: avoid; \}/);
});

await check("no money and no badges (D16); slot labels only until the set menu's kitchen names are filled (R6); a choice not made in bold", async () => {
  for (const party of [milaParty, normalParty, longParty(), thaiParty]) assert.equal(MONEY.test(textOf(bodyOf(await beoKitchenSheetHtml(party)))), false, party.eventTitle);
  assert.deepEqual(linesOf(await beoKitchenSheetHtml({ ...milaParty, setMenuItems: milaSetMenuUnnamed })).slice(0, 3), ["Margherita (Pizza 1) × 1", "Hawaiian (Pizza 2) × 1", "Margherita (Pizza 3) × 1"]);
  const open = await beoKitchenSheetHtml({ ...milaParty, kitchenPlan: { ...milaParty.kitchenPlan!, menus: { ...(milaParty.kitchenPlan!.menus as object), kids: milaKids.filter((l) => l.groupId !== "zz_mila_pizza2") } as unknown as Menus } });
  assert.match(open, /<tr data-open-choice><td colspan="2" class="open-choice">Pizza 2: not chosen yet, ask the birthday manager<\/td><\/tr>/);
  assert.match(open, /\.sheet-menu td\.open-choice \{ font-weight: 700; \}/);
});

await check("the adults by their mode (D6): 'Adults eat the kids' menu', 'No adults' food', in bold 'not chosen yet'", async () => {
  const same = bodyOf(await beoKitchenSheetHtml(kitchenWith({ kids: [dish("Nuggets", 8)], adults: [], adultsDiffer: false, kidsFoodTime: "11:30", adultsFoodTime: "12:00" })));
  assert.match(same, /<p class="sheet-line" data-adults="same">Adults eat the kids' menu: the quantities above are for 11 kids and 10 adults · served 12:00<\/p>/);
  assert.ok(textOf(same).includes("Adults' menu 12:00 Same as kids"), "the times strip says so too");
  const none = bodyOf(await beoKitchenSheetHtml(kitchenWith({ kids: [dish("Nuggets", 8)], adults: [], adultsMode: "none", adultsDiffer: false })));
  assert.match(none, /<p class="sheet-line" data-adults="none">No adults' food<\/p>/);
  const unset = bodyOf(await beoKitchenSheetHtml({ ...kitchenWith({ kids: [dish("Nuggets", 8)], adults: [] }), beoStepsDoneAt: null }));
  assert.match(unset, /<p class="sheet-line bold" data-adults="unset">Adults' food not chosen yet: ask the birthday manager<\/p>/);
});

await check("the kitchen Not Needed says so with the allergy; no kitchen plan says there is nothing for the kitchen yet (nothing inferred)", async () => {
  const notNeeded = bodyOf(await beoKitchenSheetHtml(kitchenWith({ kids: [dish("Nuggets", 8)] }, { required: false })));
  assert.match(notNeeded, /<p class="sheet-line bold" data-no-food>No food for this party<\/p>/);
  assert.ok(notNeeded.includes('data-allergy="recorded"'));
  assert.equal(/data-kitchen-line|data-menu=|data-kitchen-notes/.test(notNeeded), false);
  const noPlan = bodyOf(await beoKitchenSheetHtml({ ...normalParty, kitchenPlan: undefined }));
  assert.match(noPlan, new RegExp(`<p class="sheet-line" data-no-plan>${KITCHEN_SHEET_NO_PLAN.replace(/\./g, "\\.")}</p>`));
  assert.equal(/data-kitchen-line|data-menu=/.test(noPlan), false);
});

await check("a long order runs onto more pages row by row: every dish printed, a dish never parted from its note", async () => {
  const long = await beoKitchenSheetHtml(longParty());
  assert.equal(linesOf(long).length, 6 + 34 + 22);
  assert.match(long, /<tr data-kitchen-line><td class="dish">ZZ TEST kids dish 01<div class="dish-note" data-kitchen-note>cut small, no chilli, served warm on the side<\/div><\/td><td class="count">× 1<\/td><\/tr>/);
  assert.match(long, /\.sheet-menu tr\[data-kitchen-at\] \{ break-after: avoid; page-break-after: avoid; \}/);
});

await check("every page's foot: the paper, the party, when it was printed on the park's clock, Page n of m; the colours from the one place", async () => {
  const foot = beoKitchenSheetFooterTemplate(milaParty);
  assert.ok(foot.includes("Kitchen sheet &middot; ZZ TEST Mila turns 6 &middot; printed 12 Dec 2026, 09:00 &middot; Block colours are placeholders until the 12 Nov reference"), foot);
  assert.match(foot, /Page <span class="pageNumber"><\/span> of <span class="totalPages"><\/span>/);
  assert.ok(beoKitchenSheetFooterTemplate({ eventTitle: "ZZ TEST <b>x</b>" }).includes("ZZ TEST &lt;b&gt;x&lt;/b&gt;"));
  assert.ok(mila.includes(`--tint-kitchen: ${BEO_PRINT_TINTS.kitchen};`) && mila.includes(`--tint-allergy: ${BEO_PRINT_TINTS.allergy};`));
  assert.match(mila, /\.sheet-band \{[^}]*background: var\(--tint-kitchen\);/);
  const gen = code(read("server/pdf.ts"));
  assert.match(gen, /export async function generateBeoKitchenPdf\(data: BeoPdfData\): Promise<Buffer> \{\n {2}return beoPrintPdf\(await beoKitchenSheetHtml\(data\), beoKitchenSheetFooterTemplate\(data\)\);/);
});

await check("Thai beside English, in the fonts that carry Thai", async () => {
  const page = await beoKitchenSheetHtml(thaiParty);
  assert.ok(page.includes("ZZ TEST งานวันเกิด น้องทดสอบ"));
  assert.deepEqual(linesOf(page), ["ข้าวผัดไก่ × 4 · ไม่เผ็ด", "French fries × 2"]);
  assert.match(page, /font-family: 'Helvetica Neue', Arial, 'Noto Sans Thai', Loma, Garuda, 'Leelawadee UI', Tahoma, sans-serif;/);
});

await check("the route: signed in, the Staff BEO's access check and reader, then the Kitchen sheet; kept under its own name, a short-lived link", async () => {
  const routes = code(read("server/beo-routes.ts"));
  const start = routes.indexOf('app.get("/api/events/:eventId/beo/kitchen-pdf", requireAuth, async (req, res, next) => {');
  assert.ok(start > 0, "registered, signed in");
  const route = routes.slice(start, routes.indexOf("\n  });\n", start));
  const order = ["verifyEventAccess(eventId, req.userWithAccess)", "beoPrintDataOf(event)", "generateBeoKitchenPdf(pdfData)", "const objectName = `${eventId}-kitchen.pdf`;", 's3PresignedGet("beo-pdfs", objectName, 300)'];
  const at = order.map((w) => route.indexOf(w));
  assert.ok(at.every((i) => i > 0), JSON.stringify(at));
  assert.deepEqual([...at].sort((a, b) => a - b), at);
  assert.match(route, /return res\.status\(404\)\.json\(\{ error: "Event not found" \}\);/);
});

await check("the record's More menu, today's editor and the view-only page open the Kitchen sheet", async () => {
  // The record (SCRUM-1094): "Print the kitchen sheet", first of its group (MINIMAL_BRIEF 2.7); not on a phone (D3).
  const record = read("client/src/components/beo/record/BeoRecord.tsx");
  // SCRUM-1095 (C4): through the record's "Save first?" while a window holds changes.
  assert.ok(record.includes('const printKitchen = () => outside({ kind: "print" }, () => window.open(`/api/events/${encodeURIComponent(eventId)}/beo/kitchen-pdf`, "_blank"));'), "the record opens the sheet in a new tab");
  assert.match(record, /\{ id: "kitchen-sheet", label: "Print the kitchen sheet", group: 2, onSelect: printKitchen \},\n\s*\{ id: "download"/);
  const editor = read("client/src/components/beo/beo-event-editor.tsx");
  assert.match(editor, /window\.open\(`\/api\/events\/\$\{eventId\}\/beo\/kitchen-pdf`, '_blank'\)/);
  assert.match(editor, /data-testid="button-print-kitchen-sheet"/);
  assert.match(editor, />\s*Kitchen sheet\s*</);
  const viewOnly = read("client/src/components/beo/beo-view-only.tsx");
  assert.match(viewOnly, /window\.open\(`\/api\/events\/\$\{eventId\}\/beo\/kitchen-pdf`, '_blank'\)/);
  assert.match(viewOnly, /data-testid="button-print-kitchen-sheet"/);
});

console.log(`\n${checks} checks passed${failed.length ? `, ${failed.length} failed` : ""}`);
if (failed.length) {
  console.log(failed.map((f) => `  - ${f}`).join("\n"));
  process.exit(1);
}
process.exit(0);

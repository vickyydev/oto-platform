// seed: none — no database, no server, no browser. Not a Playwright file.
//
// SCRUM-1028 — the Staff BEO print rebuilt (server/pdf.ts beoPdfHtml), on the
// BEO as it is stored today, from ZZ TEST parties (tests/fixtures/beo-staff-print.ts);
// SCRUM-1098 (BEO redesign F2) — the paper of the approved board
// (boards/Print-Staff.dc.html):
//
//   1. the header: the party's name, day ("Sat 5 Dec 2099"), times, room and
//      status; the park and when the paper was printed on the park's clock;
//   2. PARTY: the child, the hosts, the planned guests, the booking name and
//      the contact; the package and what it includes (SCRUM-1029's words); the
//      extras on the POS bill by name; the party's one allergy in a band that
//      closes it (D8); nothing for expected extra guests or socks on a party
//      that stores none (SCRUM-1031: tests/beo-print-fields.check.ts);
//   3. PROGRAMME: the one list (D22), Time · Moment · Who · Note, one row per
//      moment, the dishes and drinks never printed there a second time;
//   4. KITCHEN on the left, from the one kitchen builder (SCRUM-1098, F1): the
//      party's allergy first, then its notes, then the kids' menu, one line per
//      dish "Margherita × 2" with no badge or price, a set menu's choices with
//      their group label until its kitchen names are filled (R6); the adults as
//      their own list with their own counts, one line when they eat the kids'
//      menu; "Not Needed" when the kitchen is set so, and no Kitchen at all when
//      the BEO holds nothing for it (no "no food" is inferred);
//   5. SETUP, BAR (from the same builder), ENTERTAINMENT (each activity: time,
//      name with "Outside company" or "On the POS bill", its people), CAKE and
//      NOTES on the right, each only with something in it;
//   6. NO MONEY anywhere (D16): no price, badge or mark, no POS total, deposit
//      or outstanding; a note the family agreed an amount in prints as typed;
//   7. coloured blocks (D21 B) whose colours are placeholders in one place
//      (Q1), readable in black and white;
//   8. a long order that runs onto more pages (no block held whole, headings
//      kept with what follows, every page's foot naming the party and its page);
//      Thai beside English;
//   9. the route reads the party for both papers in one reader, after the
//      party's own access check, and reads no money.
//
// Run from apps/oto-app: npx tsx tests/beo-staff-print.check.ts
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

process.env.APP_ENV ??= "dev";
process.env.STORAGE_ENV_PREFIX ??= "zz-test-1028";
process.env.OBJECT_STORAGE ??= "local";
process.env.DEPLOY_ENV ??= "local";
process.env.SESSION_SECRET ??= randomUUID() + randomUUID();
// The PDF module reads the app's config, which wants a database address; nothing here connects to one.
process.env.DATABASE_URL ??= "postgres://zz-test-1028@127.0.0.1:1/none";

const { beoPdfHtml, beoPdfFooterTemplate, BEO_PRINT_TINTS, BEO_PRINT_TINTS_NOTE } = await import("../server/pdf");
const { normalParty, longParty, thaiParty, dish, set, milaParty, milaSetMenuUnnamed, milaKids, programmeOf } = await import("./fixtures/beo-staff-print");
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

/** The allergy's octagon is a drawing, not words: left out of what a check reads. */
const noIcon = (html: string) => html.replace(/<svg[\s\S]*?<\/svg>/g, "");
/** One part of the page, from its mark to the tag that opens the next part. */
const part = (html: string, name: string) => {
  const at = html.indexOf(`data-part="${name}"`);
  if (at < 0) return "";
  const next = html.indexOf("data-part=", at + 10);
  return noIcon(html.slice(at, next < 0 ? undefined : html.lastIndexOf("<", next)));
};
/** The text of each table row of a slice, tags aside. */
const rowsOf = (html: string) =>
  html.split(/<tr(?:\s[^>]*)?>/).slice(1).map((r) => r.slice(0, r.indexOf("</tr>")).replace(/<[^>]+>/g, " ").replace(/&mdash;/g, "—").replace(/\s+/g, " ").trim());
const textOf = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&mdash;/g, "—").replace(/&bull;/g, "•").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
/** The Programme's rows, each "Time | Moment | Who | Note" (an empty cell is empty). */
const programmeOfPage = (html: string) =>
  [...part(html, "programme").matchAll(/<tr data-programme-row>([\s\S]*?)<\/tr>/g)].map(([, row]) =>
    [...row!.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map(([, cell]) => textOf(cell!)).join(" | "));
/**
 * SCRUM-1098 (F1): the Kitchen's lines as the kitchen reads them, from the one kitchen builder: each dish
 * "Margherita × 2" with its notes after it ("· no dip"), each time of its own ("At 16:00"), each choice not
 * made ("! Pizza 2: not chosen yet, …"), in the page's order.
 */
const kitchenLinesOf = (html: string) =>
  [...html.matchAll(/<tr data-(kitchen-line|kitchen-at|open-choice|kitchen-empty)>([\s\S]*?)<\/tr>/g)].map(([, kind, row]) => {
    const notes = [...row!.matchAll(/<div class="dish-note" data-kitchen-note>([\s\S]*?)<\/div>/g)].map(([, n]) => ` · ${textOf(n!)}`).join("");
    const bare = textOf(row!.replace(/<div class="dish-note"[\s\S]*?<\/div>/g, ""));
    return kind === "open-choice" ? `! ${bare}` : `${bare}${notes}`;
  });
const kitchenWith = (menus: Record<string, unknown>, over: Partial<NonNullable<PdfData["kitchenPlan"]>> = {}): PdfData => ({
  ...normalParty,
  kitchenPlan: { ...normalParty.kitchenPlan!, setMenuEnabled: false, menus: menus as unknown as Menus, ...over },
});
/** Money words a paper of the kitchen and the floor never says (D16). */
const MONEY = /฿|\bEXTRA\b|\bINCL\b|\bSET\b|\beach\b|till price|Price unresolved|not charged|Party money|Till not reachable|Outstanding|Deposit paid|Expected total|\bPOS Total\b|\d+฿/;

const html = await beoPdfHtml(normalParty);
const mila = await beoPdfHtml(milaParty);

// ── 1. The header ────────────────────────────────────────────────────────────

await check("the header: the party's name, day, times, room, status; the park and when the paper was printed, on the park's clock", async () => {
  const head = textOf(html.slice(0, html.indexOf('data-part="party"')));
  for (const words of ["Staff BEO · confirmed", "ZZ TEST Birthday Party", "Sat 5 Dec 2099 · 11:00–14:00 · ZZ TEST Party Room A", "ZZ TEST Park", "ZZ TEST address", "Printed 5 Dec 2099, 09:00"]) {
    assert.ok(head.includes(words), `${words} in ${head}`);
  }
  // The board's party: "Sat 12 Dec 2026 · 14:00–17:00", printed at 09:00 at the park.
  assert.ok(textOf(mila.slice(0, mila.indexOf('data-part="party"'))).includes("Sat 12 Dec 2026 · 14:00–17:00 · ZZ TEST Party Room A"));
  assert.match(mila, /<div class="generated">Printed 12 Dec 2026, 09:00<\/div>/);
  // When the page was made: under the park's name, never alone on a last page.
  assert.equal(html.slice(html.indexOf('class="columns"')).includes("Printed"), false);
});

await check("Party: the child, the hosts, the planned guests, the booking name and the contact, read row by row as the board draws them", async () => {
  const facts = textOf(part(html, "party"));
  const order = ["Birthday child: ZZ TEST Child, turns 6", "Party host: ZZ TEST Host Noi", "Guests planned: 11 kids · 10 adults", "Second host: ZZ TEST Host Ben", "Booking name: ZZ TEST Booking", "Parent: ZZ TEST Parent", "WhatsApp: ZZ TEST WhatsApp"];
  for (const words of order) assert.ok(facts.includes(words), `${words} in ${facts}`);
  const at = order.map((w) => facts.indexOf(w));
  assert.deepEqual([...at].sort((a, b) => a - b), at, facts);
  // A role prints only for a party with no named host; a host with nothing named prints no line.
  const role = textOf(part(await beoPdfHtml({ ...normalParty, partyHost: { roleName: "ZZ TEST Hosts" } }), "party"));
  assert.ok(role.includes("Host role: ZZ TEST Hosts") && !role.includes("Party host:"));
  const none = textOf(part(await beoPdfHtml({ ...normalParty, partyHost: { assignedName: undefined, backupName: undefined } }), "party"));
  assert.ok(!none.includes("Party host") && !none.includes("Second host"));
});

await check("Party: the package and what it includes in the editor's words; the extras on the POS bill by name; no money (D16)", async () => {
  const party = textOf(part(html, "party"));
  // SCRUM-1029: the BEO editor's Event Info says the same words from the same snapshot (shared/beoPackageLine.ts).
  const { beoPackageIncludedOf } = await import("../shared/beoPackageLine");
  assert.ok(party.includes(`Package: ZZ TEST Weekend Birthday · Included: ${beoPackageIncludedOf(normalParty.packageSnapshot)}, ZZ TEST Kids' table`), party);
  assert.ok(party.includes("Package: ZZ TEST Weekend Birthday · Included: 10 kids + 4 adults, play, basic program, cake (ice cream), ZZ TEST Kids' table"));
  // SCRUM-1138: a Party Details line is never billed by the POS (SCRUM-822): the party's "Photo zone" is a
  // reminder, printed in Notes under "Reminders (not billed)", never among the extras on the bill.
  assert.equal(party.includes("Extras on the bill"), false, party);
  assert.ok(textOf(part(html, "notes")).includes("Reminders (not billed) ZZ TEST Photo zone · PRO"), textOf(part(html, "notes")));
  // The board's party: its package from the snapshot alone, and the show AI approval put on the POS bill.
  const milaParty = textOf(part(mila, "party"));
  assert.ok(milaParty.includes("Package: ZZ TEST Gold Birthday · Included: 12 kids + 4 adults, play, programme, cake"), milaParty);
  assert.ok(milaParty.includes("Extras on the bill: ZZ TEST Bubble Show"), milaParty);
  for (const page of [html, mila]) assert.equal(MONEY.test(textOf(part(page, "party"))), false, textOf(part(page, "party")));
  // A party with nothing of a package: no package line, no extras line.
  const bare = textOf(part(await beoPdfHtml({ ...normalParty, partyDetails: undefined, packageSnapshot: undefined, programme: undefined }), "party"));
  assert.equal(/Package:|Extras on the bill/.test(bare), false, bare);
});

await check("Party: the party's one allergy closes the block, in full; nothing recorded says so in grey, never 'all clear' (D8)", async () => {
  const p = part(mila, "party");
  assert.match(p, /<div class="allergy-band" data-allergy="recorded"><span class="allergy-label">Allergy<\/span><span class="allergy-text">One child is allergic to peanuts\. No nuts at the kids' table\.<\/span><\/div>/);
  assert.ok(p.indexOf('data-allergy="recorded"') > p.indexOf("WhatsApp"), "under the facts");
  const none = part(await beoPdfHtml({ ...normalParty, allergiesNotes: undefined }), "party");
  assert.match(none, /<div class="allergy-band none" data-allergy="none_recorded"><span class="allergy-label">Allergy<\/span><span class="allergy-text">No allergy recorded\. Ask the family\.<\/span><\/div>/);
  assert.equal(/all clear/i.test(none), false);
  // The drawing beside the word is ink only, so it prints in black and white.
  assert.match(mila, /<span class="allergy-label"><svg class="allergy-icon"[^>]*stroke="currentColor"[^>]*>/);
});

// SCRUM-1031 filled the place this check kept empty: the Party block says the socks arrangement and the
// expected extra guests when the party stores them (tests/beo-print-fields.check.ts). A party that
// stores neither, as every party saved before them, still prints nothing of them.
await check("a party that stores no expected extra guests and no socks arrangement prints neither", async () => {
  const head = textOf(html.slice(0, html.indexOf('data-part="programme"')));
  assert.equal(/expected extra|socks/i.test(head), false, head);
});

// ── 2. The parts in their places ─────────────────────────────────────────────

await check("the order of the page: header, Party, Programme, Kitchen on the left; Setup, Bar, Entertainment, Cake, Notes on the right", async () => {
  const at = ["party", "programme", "kitchen", "setup", "bar", "entertainment", "cake", "notes"].map((p) => html.indexOf(`data-part="${p}"`));
  assert.ok(at.every((i) => i > 0), JSON.stringify(at));
  assert.deepEqual([...at].sort((a, b) => a - b), at);
  const left = html.slice(html.indexOf('class="col-left"'), html.indexOf('class="col-right"'));
  assert.ok(left.includes('data-part="kitchen"') && !left.includes('data-part="setup"'));
  const right = html.slice(html.indexOf('class="col-right"'));
  for (const p of ["setup", "bar", "entertainment", "cake", "notes"]) assert.ok(right.includes(`data-part="${p}"`), p);
  for (const h of ["<h2>Party</h2>", "<h2>Programme</h2>", "<h2>Kitchen</h2>", "<h2>Setup</h2>", "<h2>Bar</h2>", "<h2>Entertainment</h2>", "<h2>Cake</h2>", "<h2>Notes</h2>"]) assert.ok(html.includes(h), h);
  assert.equal(html.includes("<h2>Timeline</h2>"), false, "the one list replaced the timeline");
});

await check("coloured blocks (D21 B): each block bordered in ink with a tinted band, its colour from the one place of placeholders (Q1)", async () => {
  // The one place: every colour of a block is the paper's custom property, set from BEO_PRINT_TINTS.
  for (const [key, colour] of Object.entries(BEO_PRINT_TINTS)) assert.ok(html.includes(`--tint-${key}: ${colour};`), key);
  for (const p of ["party", "programme", "kitchen", "setup", "bar", "entertainment", "cake", "notes"]) {
    assert.match(html, new RegExp(`data-part="${p}" style="--tint: var\\(--tint-${p}\\);"`), p);
  }
  const pdf = code(read("server/pdf.ts"));
  // No colour of a block is written anywhere else in the print.
  const tints: string[] = Object.values(BEO_PRINT_TINTS);
  for (const colour of new Set(tints)) assert.equal(pdf.split(colour).length - 1, tints.filter((t) => t === colour).length, `${colour} only in BEO_PRINT_TINTS`);
  // Black and white: an ink border on every block and an ink rule under its title; backgrounds printed.
  assert.match(html, /\.block \{ border: 1px solid var\(--ink\);/);
  assert.match(html, /\.band \{[^}]*border-bottom: 1px solid var\(--ink\);/);
  assert.match(html, /\.allergy-band, \.allergy \{[^}]*border: 2px solid var\(--ink\);/);
  assert.match(html, /print-color-adjust: exact;/);
  // While they are placeholders, every page's foot says so.
  assert.ok(beoPdfFooterTemplate(normalParty).includes(BEO_PRINT_TINTS_NOTE));
});

await check("the Programme: the one list, Time · Moment · Who · Note, one row per moment; no dish printed there a second time", async () => {
  assert.deepEqual(programmeOfPage(html), [
    "10:00 | Setup ready | ZZ TEST Setup team | ",
    "11:00 | Guests arrive | ZZ TEST Host Noi | ",
    "11:30 | Food and drinks: kids' menu, bar |  | ",
    "12:00 | ZZ TEST Bubble show | ZZ TEST Host Noi | ",
    "12:15 | Adults' menu served |  | ",
    "13:00 | ZZ TEST Treasure hunt | ZZ TEST Floor team | ",
    "13:30 | Cake moment |  | Our cake: Mix flavour",
    "13:30 | ZZ TEST Pinata |  | ",
    "14:00 | Party ends |  | ",
  ]);
  for (const dish of ["Hawaiian", "Fruit skewers", "Mors", "Lemonade", "Smoked Salmon Pizza"]) assert.equal(part(html, "programme").includes(dish), false, dish);
  // The act with no time says so in Entertainment, not a second time under the Programme.
  assert.doesNotMatch(part(html, "programme"), /No time set/);
  assert.match(textOf(part(html, "entertainment")), /No time set ZZ TEST Magic/);
  // The band and the columns' heads are the table's head: they open every page the Programme runs onto.
  assert.match(part(html, "programme"), /<thead>\s*<tr><th colspan="4" class="band-cell"><div class="band"><h2>Programme<\/h2><span class="band-aside">in time order<\/span><\/div><\/th><\/tr>\s*<tr class="cols"><th>Time<\/th><th>Moment<\/th><th>Who<\/th><th>Note<\/th><\/tr>/);
});

await check("the Programme of the board's party: who runs each row (the host, 'Not set', 'Outside company'), its words, whether a show is on the POS bill", async () => {
  assert.deepEqual(programmeOfPage(mila), [
    "13:30 | Setup ready | Not set | ",
    "14:00 | Guests arrive | ZZ TEST Host A | Photo zone, free play",
    "14:30 | Drinks |  | ",
    "14:45 | Kids' menu served |  | ",
    "15:00 | Magician | Outside company | Not on the POS bill",
    "15:30 | Adults' menu served |  | ",
    "15:45 | ZZ TEST Bubble Show |  | On the POS bill",
    "16:00 | Cake moment |  | Own cake: candles",
    "17:00 | Party ends |  | ",
  ]);
  // "Not set" in grey (one open, never a block).
  assert.match(part(mila, "programme"), /<td class="time">13:30<\/td><td>Setup ready<\/td><td class="quiet">Not set<\/td>/);
  // A row hidden from the timeline is not printed; a typed row with no time is listed under it, never given one.
  const { buildBeoProgramme } = await import("../shared/beoProgramme");
  const hidden = await beoPdfHtml({ ...milaParty, programme: buildBeoProgramme({ startTime: "14:00", endTime: "17:00", suppressedSources: ["party_end"], rows: [{ id: "r9", label: "ZZ TEST Speech", offsetFromStartMinutes: Number.NaN, isSystemGenerated: false, sourceKey: null, isCompleted: false, sortOrder: 1, assignedToType: "PARTY_HOST" }] }) });
  assert.deepEqual(programmeOfPage(hidden), ["14:00 | Guests arrive | ZZ TEST Host A | "]);
  assert.match(part(hidden, "programme"), /<p class="notes" data-programme-untimed>No time set: ZZ TEST Speech<\/p>/);
});

// ── 3. Kitchen ───────────────────────────────────────────────────────────────

await check("the kids' menu: one line per dish, 'Margherita (Pizza 2) × 1' while its set menu has no kitchen names; no badge, price or set-menu box", async () => {
  const k = part(html, "kitchen");
  // SCRUM-1098 (F1; BUILD_PLAN 5.1, D13, D16, D18, D19, R6): the Kitchen prints from the one kitchen
  // builder. The party here has no set menu handed to the print (no kitchen names), so its choices keep
  // their labels (R6).
  assert.match(textOf(k), /Kids' menu · 11 kids · served 11:30/);
  assert.equal(/Set Menu|Received|Additional Items|\b1x\b/.test(textOf(k)) || MONEY.test(textOf(k)), false, textOf(k));
  const lines = kitchenLinesOf(k);
  assert.deepEqual(lines.slice(0, 9), [
    "Hawaiian (Pizza 1) × 1", "Margherita (Pizza 2) × 1", "Pepperoni (Pizza 3) × 1", "Fried rice (Rice) × 1", "Fish fingers (Fish) × 1", "French fries (Sides) × 3",
    "Fruit skewers × 2", "Vegetable sticks × 2 · no dip", "Mini waffles × 1",
  ]);
  assert.equal(/\(\(/.test(k), false, "one pair of brackets (SCRUM-958)");
  assert.ok(k.includes("ZZ TEST kitchen note: pizzas cut in eight"));
});

await check("the Kitchen opens with the party's one allergy, before its notes and its menus, and repeats it on every page it runs onto", async () => {
  const k = part(html, "kitchen");
  // SCRUM-1098 (F1, D8; BUILD_PLAN 5.1): the one Allergies value (shared/beoAllergy.ts), in full.
  assert.match(k, /<thead><tr><th><div class="allergy" data-allergy="recorded"><span class="allergy-label">Allergy<\/span><span class="allergy-text">ZZ TEST: one child has a nut allergy<\/span><\/div><\/th><\/tr><\/thead>/);
  assert.ok(k.indexOf('data-allergy="recorded"') < k.indexOf("data-kitchen-notes") && k.indexOf("data-kitchen-notes") < k.indexOf('data-menu="kids"'));
  // Repeated on the next page with the menu's heading: the allergy heads the Kitchen's frame and each
  // menu's heading heads its own table; Chromium prints a table's head again on every page it runs onto.
  assert.match(k, /<table class="kitchen-frame" data-kitchen-frame>\s*<thead>/);
  assert.match(k, /<table class="kitchen-menu" data-menu="kids">\s*<colgroup>.*<\/colgroup>\s*<thead><tr><th colspan="2"><h3 data-menu-heading>Kids' menu/);
  assert.match(html, /\.kitchen-frame > tbody > tr \{ break-inside: auto; page-break-inside: auto; \}/, "the frame's one row may run onto the next page");
  // Its notes sit in the dish's own row: a page never parts a dish from its note.
  assert.match(k, /<tr data-kitchen-line><td class="dish">Vegetable sticks<div class="dish-note" data-kitchen-note>no dip<\/div><\/td><td class="count">× 2<\/td><\/tr>/);
  // Nothing recorded: said, in grey, never "all clear" (BUILD_PLAN 4.6).
  const none = part(await beoPdfHtml({ ...normalParty, allergiesNotes: undefined }), "kitchen");
  assert.match(none, /<div class="allergy none" data-allergy="none_recorded"><span class="allergy-label">Allergy<\/span><span class="allergy-text">No allergy recorded\. Ask the family\.<\/span><\/div>/);
  assert.equal(/all clear/i.test(none), false);
  // The Day-of view's dietary notes and an "Allergy:" line of Special Requests are read too (D8).
  const joined = part(await beoPdfHtml({ ...normalParty, allergiesNotes: "ZZ TEST peanuts", specialRequests: "Allergy: ZZ TEST sesame", kitchenPlan: { ...normalParty.kitchenPlan!, dietaryNotes: "ZZ TEST no pork" } }), "kitchen");
  assert.match(joined, /<span class="allergy-text">ZZ TEST peanuts\nZZ TEST no pork\nZZ TEST sesame<\/span>/);
});

await check("the adults eating differently: their own list with their own counts, no prices, never marks on the kids' rows", async () => {
  const k = part(html, "kitchen");
  assert.match(textOf(k), /Adults' menu · own menu · 10 adults · served 12:15/);
  const adults = kitchenLinesOf(k.slice(k.indexOf('data-adults="own"')));
  assert.deepEqual(adults, ["Smoked Salmon Pizza × 2", "Caesar salad × 3", "Chicken wings × 1"]);
  assert.equal(/kids only|adults only|kids \d+ · adults \d+|Adults eat/.test(textOf(k)), false);
  // The same dish for both at its own count: one row in each list.
  const both = part(await beoPdfHtml(kitchenWith({ kids: [dish("Margherita", 3, { price: 400 })], adults: [dish("Margherita", 2, { price: 450 })], adultsDiffer: true })), "kitchen");
  assert.deepEqual(kitchenLinesOf(both), ["Margherita × 3", "Margherita × 2"]);
  assert.ok(both.indexOf("Adults' menu") > both.indexOf("× 3"), "the adults' row under their own heading");
  // The adults' copy of a kids' line is cooked for the adults too: its own line, no money words (D16).
  const copy = part(await beoPdfHtml(kitchenWith({ kids: [dish("Margherita", 2, { price: 400, productCode: "CF-24" })], adults: [dish("Margherita", 2, { price: 450, productCode: "CF-24" }), dish("Steak", 1, { price: 500 })], adultsDiffer: true })), "kitchen");
  assert.deepEqual(kitchenLinesOf(copy), ["Margherita × 2", "Margherita × 2", "Steak × 1"]);
  // Switched on with no dish of their own: said, not left blank.
  assert.match(textOf(part(await beoPdfHtml(kitchenWith({ kids: [dish("Margherita", 3)], adults: [], adultsDiffer: true })), "kitchen")), /Adults' menu · own menu · 10 adults No dishes listed for the adults\./);
});

await check("the adults eating the kids' menu ('Same as kids'): one line under the kids' rows; 'No adults' food'; in bold, 'not chosen yet'", async () => {
  const k = part(await beoPdfHtml(kitchenWith({ kids: [dish("Nuggets", 8), dish("Fries", 2, { notes: "no salt" })], adults: [], adultsDiffer: false, kidsFoodTime: "11:30", adultsFoodTime: "12:00" })), "kitchen");
  assert.deepEqual(kitchenLinesOf(k), ["Nuggets × 8", "Fries × 2 · no salt"]);
  // SCRUM-1098 (D6, Q14's wording to confirm): the line says the counts are for both.
  assert.match(textOf(k), /Adults eat the kids' menu: the quantities above are for 11 kids and 10 adults · served 12:00/);
  assert.equal(k.includes("Adults' menu"), false);
  // A list saved before the switch that only repeats the kids' dishes is the kids' menu too.
  const copies = part(await beoPdfHtml(kitchenWith({ kids: [dish("Nuggets", 8)], adults: [dish("Nuggets", 8)] })), "kitchen");
  assert.ok(copies.includes('data-adults="same"') && !copies.includes("Adults' menu"));
  // The adults' mode of their own (D6): none, and a new party's "not chosen yet" in bold.
  const none = part(await beoPdfHtml(kitchenWith({ kids: [dish("Nuggets", 8)], adults: [], adultsMode: "none", adultsDiffer: false })), "kitchen");
  assert.match(none, /<p class="adults-line" data-adults="none">No adults' food<\/p>/);
  const unset = part(await beoPdfHtml({ ...kitchenWith({ kids: [dish("Nuggets", 8)], adults: [] }), beoStepsDoneAt: null }), "kitchen");
  assert.match(unset, /<p class="adults-line bold" data-adults="unset">Adults' food not chosen yet: ask the birthday manager<\/p>/);
  // An older party (its steps mark stamped, or not handed to the print) reads as it always has.
  const older = part(await beoPdfHtml({ ...kitchenWith({ kids: [dish("Nuggets", 8)], adults: [] }), beoStepsDoneAt: "2026-12-01T00:00:00.000Z" }), "kitchen");
  assert.ok(older.includes('data-adults="same"'));
});

await check("the kitchen set to Not Needed says so in its old words; no kitchen plan, or nothing on it, prints no Kitchen (nothing inferred)", async () => {
  const notNeeded = await beoPdfHtml(kitchenWith({ kids: [dish("Nuggets", 8)] }, { required: false }));
  // SCRUM-1098 (F1): the heading with the stored fact, then the party's allergy, nothing else.
  assert.match(textOf(part(notNeeded, "kitchen")), /Kitchen Not Needed Allergy ZZ TEST: one child has a nut allergy$/, textOf(part(notNeeded, "kitchen")));
  assert.equal(/data-kitchen-line|data-menu=/.test(part(notNeeded, "kitchen")), false);
  assert.equal(part(notNeeded, "kitchen").includes("ZZ TEST kitchen note"), false, "the kitchen notes print only with the kitchen needed, as before");
  // As before: the cake and the event's own cake notes print only with the kitchen needed (the
  // editor hides the cake when the kitchen is Not Needed); the Programme keeps the cake moment.
  assert.equal(part(notNeeded, "cake"), "", "no Cake part with the kitchen Not Needed");
  assert.equal(part(await beoPdfHtml({ ...normalParty, cakeNotes: "ZZ TEST candles", kitchenPlan: undefined }), "cake"), "", "no kitchen plan: no cake notes, as before");
  // The BEO does not store that no food was ordered: no Kitchen part, and the right column takes the width.
  for (const page of [await beoPdfHtml({ ...normalParty, kitchenPlan: undefined }), await beoPdfHtml(kitchenWith({ kids: [], adults: [] }, { notes: undefined }))]) {
    assert.equal(part(page, "kitchen"), "");
    assert.equal(page.includes('class="col-left"'), false);
    assert.equal(/No food ordered|No food for this party/.test(page), false);
    assert.ok(page.includes('class="col-right"') && page.includes('data-part="setup"'));
  }
  // A needed kitchen with only its notes prints them (SCRUM-1030: under their label, at the top).
  assert.match(textOf(part(await beoPdfHtml(kitchenWith({ kids: [], adults: [] })), "kitchen")), /Kitchen Allergy ZZ TEST: one child has a nut allergy Kitchen notes: ZZ TEST kitchen note: pizzas cut in eight/);
});

await check("the Mila party of the approved boards: with its set menu's kitchen names, the boards' Kitchen exactly; without them, as before", async () => {
  const k = part(mila, "kitchen");
  assert.match(textOf(k), /Kids' menu · 12 kids, 2 more may come · served 14:45/);
  assert.deepEqual(kitchenLinesOf(k), [
    "Margherita × 2", "Hawaiian × 1", "Chicken Fried Rice × 3", "Fish Fingers × 2", "Chicken Schnitzel × 2", "Mini Pancakes × 2", "French Fries × 3", "Fruit Skewers × 2", "Vegetable Sticks × 2",
    "Pad Thai × 4", "Spring Rolls × 2", "Fruit Platter × 1",
  ]);
  assert.match(textOf(k), /Adults' menu · own menu · 10 adults, 3 more may come · served 15:30/);
  assert.match(textOf(k), /Allergy One child is allergic to peanuts\. No nuts at the kids' table\. Kitchen notes: Cut the grapes in half\. No chilli in the kids' food\./);
  // R6: the same party before its set menu's kitchen names are filled.
  const before = part(await beoPdfHtml({ ...milaParty, setMenuItems: milaSetMenuUnnamed }), "kitchen");
  assert.deepEqual(kitchenLinesOf(before).slice(0, 7), [
    "Margherita (Pizza 1) × 1", "Hawaiian (Pizza 2) × 1", "Margherita (Pizza 3) × 1", "Chicken (Fried Rice) × 1", "Fish Fingers (Sea Bass) (Mains 1) × 1", "Chicken schnitzel (Mains 2) × 1", "Mini Pancakes (Sweets) × 2",
  ]);
  // A choice not made prints in bold, never dropped.
  const open = part(await beoPdfHtml({ ...milaParty, kitchenPlan: { ...milaParty.kitchenPlan!, menus: { ...(milaParty.kitchenPlan!.menus as object), kids: milaKids.filter((l) => l.groupId !== "zz_mila_pizza2") } as unknown as Menus } }), "kitchen");
  assert.match(open, /<tr data-open-choice><td colspan="2" class="open-choice">Pizza 2: not chosen yet, ask the birthday manager<\/td><\/tr>/);
  assert.match(html, /\.kitchen-menu td\.open-choice \{ font-weight: 700;/);
});

// ── 4. The right column ──────────────────────────────────────────────────────

await check("Setup: ready by on its band, who sets up ('Not set' in grey), the decoration, the tasks with their notes, the setup notes", async () => {
  const sp = part(html, "setup");
  const t = textOf(sp);
  for (const words of ["Setup ready by 10:00", "Who sets up: ZZ TEST Setup team", "Decoration: ZZ TEST unicorn balloons", "Tasks: ZZ TEST Balloon arch (pink and gold) · ZZ TEST Table cloths", "ZZ TEST one long table for the kids"]) assert.ok(t.includes(words), `${words} in ${t}`);
  assert.match(part(mila, "setup"), /<span class="info-label">Who sets up:<\/span><span class="info-value quiet">Not set<\/span>/);
});

await check("Bar: the serving time on its band; one line per drink with its count, from the one builder; no badge, price or mark (D16)", async () => {
  const b = part(html, "bar");
  assert.ok(textOf(b).startsWith('data-part="bar" style="--tint: var(--tint-bar);"> Bar served 11:30'), textOf(b).slice(0, 80));
  assert.deepEqual(kitchenLinesOf(b), ["Mors × 2", "Lemonade × 2", "Water × 1"]);
  assert.equal(MONEY.test(textOf(b)), false, textOf(b));
  assert.deepEqual(kitchenLinesOf(part(mila, "bar")), ["Lemonade × 6", "Orange Juice × 4"]);
  // A drink of its own time under it, its note under it.
  const timed = part(await beoPdfHtml({ ...normalParty, barPlan: { serviceTime: "11:30", items: [{ itemName: "Mors", quantity: 2, serviceTime: "13:00", notes: "no ice" } as never, { itemName: "Lemonade", quantity: 2 } as never] } }), "bar");
  assert.deepEqual(kitchenLinesOf(timed), ["Lemonade × 2", "At 13:00", "Mors × 2 · no ice"]);
});

await check("Entertainment: each activity of the one list with its time, 'Outside company' or 'On the POS bill', its people; no time says so; the program and the activities text", async () => {
  const e = part(html, "entertainment");
  assert.deepEqual(rowsOf(e), ["12:00 ZZ TEST Bubble show ZZ TEST Host Noi", "13:00 ZZ TEST Treasure hunt ZZ TEST Floor team", "No time set ZZ TEST Magic"]);
  assert.ok(textOf(e).includes("Program: ZZ TEST Basic program") && textOf(e).includes("Activities: ZZ TEST games and dancing"));
  assert.deepEqual(rowsOf(part(mila, "entertainment")), ["15:00 Magician · Outside company", "15:45 ZZ TEST Bubble Show · On the POS bill"]);
  // An act with no name of its own: the list's word for it; a time stored as 9:05: written 09:05.
  const unnamed = part(await beoPdfHtml({ ...normalParty, ...programmeOf({ startTime: "11:00", activities: [{ id: "x", customName: "  ", startTime: "9:05", person: null }] }) }), "entertainment");
  assert.deepEqual(rowsOf(unnamed), ["09:05 Entertainment"]);
  // No act names a person: no empty person's column.
  assert.equal(unnamed.split("<td").length - 1, 2, "time and name only");
  assert.equal(unnamed.includes('<col style="width: 34%;" />'), false);
  assert.equal(part(html, "entertainment").includes('<col style="width: 34%;" />'), true, "with a person: the column");
  // An activity hidden from the timeline still happens: on the Entertainment list, not in the Programme.
  const hidden = await beoPdfHtml({ ...normalParty, ...programmeOf({ startTime: "11:00", suppressedSources: ["entertainment::h1"], activities: [{ id: "h1", customName: "ZZ TEST Face paint", startTime: "12:00", person: null }] }) });
  assert.deepEqual(rowsOf(part(hidden, "entertainment")), ["12:00 ZZ TEST Face paint"]);
  assert.equal(part(hidden, "programme").includes("Face paint"), false);
});

await check("Cake: what it is, how many, its notes; its time on the band; the event's own cake notes; no price, INCL or EXTRA (D12, D16)", async () => {
  const c = textOf(part(html, "cake"));
  assert.match(c, /Cake 13:30 Our cake · Mix flavour$/);
  const own = textOf(part(await beoPdfHtml({ ...normalParty, cakeNotes: "ZZ TEST candles: 6", kitchenPlan: { ...normalParty.kitchenPlan!, cakeMode: "EXTERNAL", cakeQuantity: 2 } }), "cake"));
  assert.match(own, /Own cake · × 2 · Mix flavour/);
  assert.match(own, /Cake notes: ZZ TEST candles: 6/);
  assert.equal(MONEY.test(own), false, own);
  assert.equal(part(await beoPdfHtml({ ...normalParty, kitchenPlan: { ...normalParty.kitchenPlan!, cakeMode: "NONE" } }), "cake"), "", "no cake: no part");
  assert.match(textOf(part(mila, "cake")), /Cake 16:00 Own cake · candles$/);
});

await check("Notes: the special requests as written, an agreed amount included; POS notes; the allergy is not repeated here (it is the band)", async () => {
  const t = textOf(part(html, "notes"));
  assert.ok(t.includes("Special Requests ZZ TEST: Preordered food (฿7,290) agreed with the family"));
  assert.ok(t.includes("POS notes ZZ TEST POS note"));
  assert.equal(t.includes("Allergies"), false, t);
});

await check("a block with nothing in it prints no heading (SCRUM-978), and an old event with only typed rows still prints them", async () => {
  const old = await beoPdfHtml({
    eventTitle: "ZZ TEST old", eventDate: "2099-12-05", startTime: "14:00", status: "confirmed",
    ...programmeOf({ startTime: "14:00", rows: [{ id: "r1", label: "ZZ Speech", offsetFromStartMinutes: 60, isSystemGenerated: false, sourceKey: null, isCompleted: false, sortOrder: 1, assignedToType: "PARTY_HOST" }] }),
  });
  assert.ok(programmeOfPage(old).includes("15:00 | ZZ Speech |  | "), JSON.stringify(programmeOfPage(old)));
  for (const h of ["Setup", "Bar", "Entertainment", "Cake", "Notes"]) assert.equal(old.includes(`<h2>${h}`), false, h);
  // The Party block holds the allergy alone: never left out, no empty facts.
  assert.equal(part(old, "party").includes("info-grid"), false);
  assert.ok(part(old, "party").includes('data-allergy="none_recorded"'));
  assert.equal(part(old, "kitchen"), "", "no kitchen plan: no Kitchen, no inferred words");
});

// ── 5. Counts, names, no money ───────────────────────────────────────────────

await check("a dish with no count prints as 1, never null or undefined; names print as stored", async () => {
  const page = await beoPdfHtml(kitchenWith({ kids: [dish("ZZ TEST no count"), { ...dish("ZZ TEST null count"), quantity: null }, set("ZZ TEST set no count", "Pizza 1")] }, { setMenuEnabled: true }));
  const lines = kitchenLinesOf(part(page, "kitchen"));
  // SCRUM-1050, R13: the set line's group label prints beside it while its set menu has no kitchen
  // names (SCRUM-1098, R6); SCRUM-1098 (D19): the count after the name, "× 1".
  assert.ok(lines.includes("ZZ TEST set no count (Pizza 1) × 1"), JSON.stringify(lines));
  // SCRUM-1098 (BUILD_PLAN 5.1): any other note on a set line is a note for the kitchen, under the dish.
  const noted = kitchenLinesOf(part(await beoPdfHtml(kitchenWith({ kids: [{ ...set("ZZ TEST set dish", "Pizza 1"), notes: "ZZ TEST no olives" }] }, { setMenuEnabled: true })), "kitchen"));
  assert.ok(noted.includes("ZZ TEST set dish × 1 · ZZ TEST no olives"), JSON.stringify(noted));
  assert.ok(lines.includes("ZZ TEST no count × 1") && lines.includes("ZZ TEST null count × 1"));
  assert.equal(/nullx|undefinedx|NaNx|× (?:null|undefined|NaN)/.test(page), false);
});

await check("no money anywhere on the Staff BEO (D16): not a price, badge or mark, not the POS's total, deposit or outstanding", async () => {
  for (const page of [html, mila, await beoPdfHtml(longParty()), await beoPdfHtml(thaiParty)]) {
    // The family's own words in a note may carry an amount (the owner's answer of 19 November): read apart.
    const withoutNotes = page.slice(0, page.indexOf('data-part="notes"') > 0 ? page.indexOf('data-part="notes"') : undefined);
    assert.equal(MONEY.test(textOf(noIcon(withoutNotes.slice(withoutNotes.indexOf("<body>"))))), false, textOf(withoutNotes).slice(0, 300));
  }
  // The print reads no money: none of the money readers or words is in it.
  const pdf = code(read("server/pdf.ts"));
  assert.equal(/beoPdfTillMoneyHtml|beoExtraChargeOf|beoExtraPrintWordsOf|tillFiguresOf|extraBadgeOf|UNRESOLVED_MARK|formatCurrency|cakePrice|cakeIncluded|prepaymentReceived|packageBasePrice/.test(pdf), false);
});

// ── 6. Long orders, pages, Thai ──────────────────────────────────────────────

await check("a long order: every dish, drink and act printed; nothing held whole; headings kept with what follows", async () => {
  const long = longParty();
  const page = await beoPdfHtml(long);
  const k = part(page, "kitchen");
  const adultsAt = k.indexOf('data-adults="own"');
  assert.equal(kitchenLinesOf(k.slice(0, adultsAt)).length, 6 + 34, "every kids' dish");
  assert.equal(kitchenLinesOf(k.slice(adultsAt)).length, 22, "every adults' dish");
  assert.equal(kitchenLinesOf(part(page, "bar")).length, 28, "every drink");
  assert.equal(rowsOf(part(page, "entertainment")).length, 9, "every act");
  assert.ok(page.includes("ZZ TEST adults dish with a long name that has to wrap inside its column 22"));
  // The page's rules: every block may run onto the next page; a row is never cut; a heading is never
  // left alone at a page's foot; table heads repeat; long words wrap.
  assert.match(page, /\.part \{ break-inside: auto; \}/);
  assert.match(page, /\.box \{ break-inside: auto; \}/);
  assert.equal(/\.(?:box|part|block) \{[^}]*break-inside: avoid/.test(page), false);
  assert.match(page, /tr \{ break-inside: avoid; page-break-inside: avoid; \}/);
  assert.match(page, /\.band \{[^}]*break-after: avoid; page-break-after: avoid;/);
  assert.match(page, /h2 \{[^}]*break-after: avoid; page-break-after: avoid;/);
  assert.match(page, /h3 \{[^}]*break-after: avoid; page-break-after: avoid;/);
  assert.match(page, /thead \{ display: table-header-group; \}/);
  assert.match(page, /\.programme-table, \.list-table \{[^}]*table-layout: fixed;/);
  assert.match(page, /\.kitchen-menu \{[^}]*table-layout: fixed;/);
  assert.match(page, /td, p, \.info-value, h3 \{ overflow-wrap: break-word;/);
});

await check("every page's foot names the party, its day and time, and the page: Page n of m", async () => {
  const foot = beoPdfFooterTemplate({ eventTitle: "ZZ TEST <b>Party</b> & co", eventDate: "2099-12-05", startTime: "11:00", endTime: "14:00" });
  assert.ok(foot.includes("Staff BEO &middot; ZZ TEST &lt;b&gt;Party&lt;/b&gt; &amp; co &middot; Sat 5 Dec 2099 · 11:00–14:00 &middot; Block colours are placeholders until the 12 Nov reference"), foot);
  assert.match(foot, /Page <span class="pageNumber"><\/span> of <span class="totalPages"><\/span>/);
  const gen = code(read("server/pdf.ts"));
  const fn = gen.slice(gen.indexOf("async function beoPrintPdf("));
  assert.match(fn, /displayHeaderFooter: true,/);
  assert.match(fn, /format: "A4",/);
  assert.match(fn, /printBackground: true,/);
  assert.match(gen, /export async function generateBeoPdf\(data: BeoPdfData\): Promise<Buffer> \{\n {2}return beoPrintPdf\(await beoPdfHtml\(data\), beoPdfFooterTemplate\(data\)\);/);
});

await check("Thai beside English: printed as written, in fonts that carry Thai", async () => {
  const page = await beoPdfHtml(thaiParty);
  assert.match(page, /<meta charset="UTF-8">/);
  for (const words of ["ZZ TEST งานวันเกิด น้องทดสอบ", "Birthday child:</span><span class=\"info-value\">ZZ TEST น้องทดสอบ, turns 6", "ZZ TEST ขอเค้กช็อกโกแลต และ a quiet corner", "ZZ TEST มายากล magic show"]) assert.ok(page.includes(words), words);
  assert.deepEqual(kitchenLinesOf(part(page, "kitchen")), ["ข้าวผัดไก่ × 4 · ไม่เผ็ด", "French fries × 2"]);
  assert.match(page, /font-family: 'Helvetica Neue', Arial, 'Noto Sans Thai', Loma, Garuda, 'Leelawadee UI', Tahoma, sans-serif;/);
  assert.match(beoPdfFooterTemplate(thaiParty), /ZZ TEST งานวันเกิด น้องทดสอบ/);
  // The app's image installs the Thai fonts the stack names (Loma and Garuda are fonts-thai-tlwg's).
  assert.match(read("Dockerfile"), /fonts-thai-tlwg/);
});

// ── 7. The route ─────────────────────────────────────────────────────────────

await check("both papers' routes read the party in one reader, after the party's own access check; it reads the programme and no money", async () => {
  const routes = code(read("server/beo-routes.ts"));
  const reader = routes.slice(routes.indexOf("async function beoPrintDataOf("), routes.indexOf("\n}\n", routes.indexOf("async function beoPrintDataOf(")));
  assert.match(reader, /const programme = await readBeoProgramme\(eventId, event\.tenantId\);/);
  assert.match(reader, /packageSnapshot: pdfPkgSnapshot \? \{/);
  assert.match(reader, /kidsIncluded: pdfPkgSnapshot\.kidsIncluded,/);
  assert.match(reader, /\.where\(and\(eq\(beoSetMenuTemplates\.id, resolvedSetMenuTemplateId\), eq\(beoSetMenuTemplates\.tenantId, event\.tenantId\)\)\);/);
  // D16: no money is read for a paper.
  assert.equal(/readingFor\(|readFillTillMenu\(|tillMenuIndexOf\(|\.price\b|prepaymentReceived|packageBasePrice|depositDate|cakePrice|cakeIncluded/.test(reader), false);
  for (const [path, maker] of [["/api/events/:eventId/beo/pdf", "generateBeoPdf(pdfData)"], ["/api/events/:eventId/beo/kitchen-pdf", "generateBeoKitchenPdf(pdfData)"]] as const) {
    const route = routes.slice(routes.indexOf(`app.get("${path}", requireAuth,`), routes.indexOf(maker, routes.indexOf(`app.get("${path}", requireAuth,`)));
    assert.ok(route.length > 0 && route.includes("verifyEventAccess(eventId, req.userWithAccess)"), path);
    assert.ok(route.indexOf("verifyEventAccess(eventId, req.userWithAccess)") < route.indexOf("beoPrintDataOf(event)"), `${path}: the party's access first`);
  }
});

console.log(`\n${checks} checks passed${failed.length ? `, ${failed.length} failed` : ""}`);
if (failed.length) {
  console.log(failed.map((f) => `  - ${f}`).join("\n"));
  process.exit(1);
}
process.exit(0);

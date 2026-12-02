// seed: none — no database, no server, no browser. Not a Playwright file.
//
// SCRUM-1028 — the Staff BEO print rebuilt (server/pdf.ts beoPdfHtml), on the
// BEO as it is stored today, from ZZ TEST parties (tests/fixtures/beo-staff-print.ts):
//
//   1. the header: the party's name, day, times, room and park; the child, the
//      contact, the planned guests and the hosts; the package box with what the
//      package includes as its snapshot stores it, its lines and the till's
//      money (or why there is none); nothing for expected extra guests or socks
//      on a party that stores none (SCRUM-1031: tests/beo-print-fields.check.ts);
//   2. the ONE timeline (SCRUM-1027), each step with its person; the dishes and
//      drinks are not printed there a second time;
//   3. KITCHEN on the left, from the one kitchen builder (SCRUM-1098, F1): the
//      party's allergy first, then its notes, then the kids' menu, one line per
//      dish "Margherita × 2" with no badge or price, a set menu's choices with
//      their group label until its kitchen names are filled (R6); the adults as
//      their own list with their own counts, one line when they eat the kids'
//      menu; "Not Needed" when the kitchen is set so, and no Kitchen at all when
//      the BEO holds nothing for it (no "no food" is inferred);
//   4. SETUP, BAR, ENTERTAINMENT (each activity: time, name, person), CAKE and
//      NOTES on the right, each only with something in it; the cake as before,
//      only with the kitchen needed; the person's column only when an act has one;
//   5. a dish with no count prints as 1; names print as stored; prices where the
//      page printed them before; a note's agreed amount as written;
//   6. an old event with only hand-typed timeline rows; a long order that runs
//      onto more pages (no part held whole in either column, headings kept with
//      what follows, every page's foot naming the party and its page); Thai
//      beside English;
//   7. the route hands the print the package snapshot and the activities.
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

const { beoPdfHtml, beoPdfFooterTemplate, beoPdfTimelineOf } = await import("../server/pdf");
const { buildBeoTimeline } = await import("../shared/beoTimeline");
const { normalParty, longParty, thaiParty, dish, set, milaParty, milaSetMenuUnnamed, milaKids } = await import("./fixtures/beo-staff-print");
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

/** One part of the page, from its mark to the next part's. */
const part = (html: string, name: string) => {
  const at = html.indexOf(`data-part="${name}"`);
  if (at < 0) return "";
  const next = html.indexOf("data-part=", at + 10);
  return html.slice(at, next < 0 ? undefined : next);
};
/** The text of each table row of a slice, tags aside ("2x Fruit skewers EXTRA 120฿ each"). */
const rowsOf = (html: string) =>
  html.split("<tr>").slice(1).map((r) => r.slice(0, r.indexOf("</tr>")).replace(/<[^>]+>/g, " ").replace(/&mdash;/g, "—").replace(/\s+/g, " ").trim());
const textOf = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&mdash;/g, "—").replace(/&bull;/g, "•").replace(/\s+/g, " ").trim();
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

const html = await beoPdfHtml(normalParty);

// ── 1. The header ────────────────────────────────────────────────────────────

await check("the header: the party's name, day, times, room, status and park", async () => {
  const head = html.slice(0, html.indexOf('data-part="party"'));
  for (const words of ["ZZ TEST Birthday Party", "5 December '99 &bull; 11:00 – 14:00", "ZZ TEST Party Room A", "confirmed", "ZZ TEST Park", "ZZ TEST address"]) {
    assert.ok(head.includes(words), words);
  }
  // When the page was made: under the park's name, never alone on a last page.
  assert.match(head, /<div class="generated">Generated \d{2}\/\d{2}\/\d{4} &bull; Banquet Event Order<\/div>/);
  assert.equal(html.slice(html.indexOf('class="columns"')).includes("Generated"), false);
});

await check("the header: the child, the contact, the planned guests and the hosts, as printed before", async () => {
  const facts = textOf(part(html, "party"));
  const order = ["Child: ZZ TEST Child", "Kid Turning Age: 6", "Children: 11", "Adults: 10", "Party Host: ZZ TEST Host Noi", "Backup: ZZ TEST Host Ben", "Booking Name: ZZ TEST Booking", "Parent: ZZ TEST Parent", "WhatsApp: ZZ TEST WhatsApp"];
  for (const words of order) assert.ok(facts.includes(words), `${words} in ${facts}`);
  // Read row by row in pairs, as the brief's drawing groups them: child and age, children and
  // adults, host and backup, then the contact.
  const at = order.map((w) => facts.indexOf(w));
  assert.deepEqual([...at].sort((a, b) => a - b), at, facts);
  // A role prints only for a party with no named host; a host with nothing named prints no line.
  const role = textOf(part(await beoPdfHtml({ ...normalParty, partyHost: { roleName: "ZZ TEST Hosts" } }), "party"));
  assert.ok(role.includes("Host role: ZZ TEST Hosts") && !role.includes("Party Host:"));
  const none = textOf(part(await beoPdfHtml({ ...normalParty, partyHost: { assignedName: undefined, backupName: undefined } }), "party"));
  assert.ok(!none.includes("Party Host") && !none.includes("Backup"));
});

await check("the header's package box: the package, what it includes as its snapshot stores it, its lines and the till's money", async () => {
  const pkg = part(html, "package");
  assert.ok(pkg.includes("<h2>POS: ZZ TEST Weekend Birthday</h2>"));
  assert.ok(textOf(pkg).includes("Included: 10 kids + 4 adults, play, basic program, cake (ice cream)"));
  // SCRUM-1029: the BEO editor's Event Info says the same words from the same snapshot (shared/beoPackageLine.ts).
  const { beoPackageIncludedOf } = await import("../shared/beoPackageLine");
  assert.ok(textOf(pkg).includes(`Included: ${beoPackageIncludedOf(normalParty.packageSnapshot)}`), "the editor's line is the print's");
  assert.ok(textOf(part(await beoPdfHtml({ ...normalParty, packageSnapshot: { packageName: "x", kidsIncluded: null, adultsIncluded: 3, includedSummary: " ZZ TEST play " } }), "package")).includes(`Included: ${beoPackageIncludedOf({ kidsIncluded: null, adultsIncluded: 3, includedSummary: " ZZ TEST play " })}`));
  assert.deepEqual(rowsOf(pkg).slice(0, 2), ["ZZ TEST Kids' table INCL", "ZZ TEST Photo zone (PRO) EXTRA"], "the lines as written, no price");
  assert.ok(pkg.includes("Till not reachable"), "no till: the reason, no figure");
  assert.ok(!/฿|\d,\d{3}/.test(textOf(pkg)), "no money of the app's own");
  assert.ok(pkg.includes("ZZ TEST POS note"));
  // A party with only a snapshot: its name and allowance; with none of the three: no box.
  const onlySnapshot = part(await beoPdfHtml({ ...normalParty, partyDetails: undefined, till: undefined, packageSnapshot: { packageName: "ZZ TEST Snapshot package", kidsIncluded: 8, adultsIncluded: null } }), "package");
  assert.ok(onlySnapshot.includes("<h2>POS: ZZ TEST Snapshot package</h2>") && textOf(onlySnapshot).includes("Included: 8 kids"));
  // The till's money line only where it printed before (Party Details or the till's figures).
  assert.equal(/Party money|Till not reachable|No quote|Not settled/i.test(textOf(onlySnapshot)), false, textOf(onlySnapshot));
  assert.equal(part(await beoPdfHtml({ ...normalParty, partyDetails: undefined, till: { status: "not_linked", message: "x" }, packageSnapshot: undefined }), "package"), "");
});

// SCRUM-1031 filled the place this check kept empty: the header says the socks arrangement and the
// expected extra guests when the party stores them (tests/beo-print-fields.check.ts). A party that
// stores neither, as every party saved before them, still prints nothing of them.
await check("a party that stores no expected extra guests and no socks arrangement prints neither", async () => {
  const head = textOf(html.slice(0, html.indexOf('data-part="timeline"')));
  assert.equal(/expected extra|socks/i.test(head), false, head);
  assert.match(code(read("server/pdf.ts")), /const laterHeaderFacts: string\[\] = \[wideFact\(SOCKS_PRINT_LABEL, socksWords\)\];/);
});

// ── 2. The parts in their places ─────────────────────────────────────────────

await check("the order of the page: header, the one timeline, Kitchen on the left; Setup, Bar, Entertainment, Cake, Notes on the right", async () => {
  const at = ["party", "package", "timeline", "kitchen", "setup", "bar", "entertainment", "cake", "notes"].map((p) => html.indexOf(`data-part="${p}"`));
  assert.ok(at.every((i) => i > 0), JSON.stringify(at));
  assert.deepEqual([...at].sort((a, b) => a - b), at);
  const left = html.slice(html.indexOf('class="col-left"'), html.indexOf('class="col-right"'));
  assert.ok(left.includes('data-part="kitchen"') && !left.includes('data-part="setup"'));
  const right = html.slice(html.indexOf('class="col-right"'));
  for (const p of ["setup", "bar", "entertainment", "cake", "notes"]) assert.ok(right.includes(`data-part="${p}"`), p);
  for (const h of ["<h2>Timeline</h2>", "<h2>Kitchen</h2>", "<h2>Setup</h2>", "<h2>Bar</h2>", "<h2>Entertainment</h2>", "<h2>Cake</h2>", "<h2>Notes</h2>"]) assert.ok(html.includes(h), h);
});

await check("the one timeline: every step in time order with its person; the order is not printed a second time; no end step", async () => {
  const tl = rowsOf(part(html, "timeline")).slice(1);
  assert.deepEqual(tl.map((r) => r.split(" ")[0]), ["10:00", "11:00", "11:30", "11:30", "12:00", "12:15", "13:00", "13:30", "13:30"]);
  assert.equal(tl[2], "11:30 Kids' menu served", "the dishes print in the Kitchen, once");
  assert.equal(tl[3], "11:30 Drinks Service", "the drinks print in the Bar, once");
  assert.equal(tl[4], "12:00 ZZ TEST Bubble show · ZZ TEST Host Noi");
  assert.equal(tl[5], "12:15 Adults' menu served");
  assert.equal(tl[7], "13:30 Cake moment Our cake: Mix flavour", "the cake keeps its words");
  assert.equal(tl[8], "13:30 ZZ TEST Pinata", "the hand-typed step at its time");
  for (const dish of ["Hawaiian", "Fruit skewers", "Mors", "Lemonade", "Smoked Salmon Pizza"]) assert.equal(part(html, "timeline").includes(dish), false, dish);
  // The act with no time says so in Entertainment, not a second time under the timeline.
  assert.doesNotMatch(part(html, "timeline"), /No time set/);
  assert.match(textOf(part(html, "entertainment")), /No time set ZZ TEST Magic/);
});

// ── 3. Kitchen ───────────────────────────────────────────────────────────────

await check("the kids' menu: one line per dish, 'Margherita (Pizza 2) × 1' while its set menu has no kitchen names; no badge, price or set-menu box", async () => {
  const k = part(html, "kitchen");
  // SCRUM-1098 (F1; BUILD_PLAN 5.1, D13, D16, D18, D19, R6): the Kitchen prints from the one kitchen
  // builder. This check pinned "1x Margherita (Pizza 2) SET", the set-menu box with its received
  // date and the EXTRA lines' prices; the plan's 5.3 names it among the pins that change. The party
  // here has no set menu handed to the print (no kitchen names), so its choices keep their labels (R6).
  assert.match(textOf(k), /Kids' menu · 11 kids · served 11:30/);
  assert.equal(/Set Menu|Received|Additional Items|SET|EXTRA|฿|\b1x\b/.test(textOf(k)), false, textOf(k));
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
  const said = textOf(part(notNeeded, "kitchen").slice(0, part(notNeeded, "kitchen").lastIndexOf("</div>")));
  // SCRUM-1098 (F1): the heading with the stored fact, then the party's allergy, nothing else.
  assert.match(said, /> Kitchen Not Needed Allergy ZZ TEST: one child has a nut allergy$/, said);
  assert.equal(/data-kitchen-line|data-menu=/.test(part(notNeeded, "kitchen")), false);
  assert.equal(part(notNeeded, "kitchen").includes("ZZ TEST kitchen note"), false, "the kitchen notes print only with the kitchen needed, as before");
  // As before: the cake and the event's own cake notes print only with the kitchen needed (the
  // editor hides the cake when the kitchen is Not Needed); the timeline keeps the cake moment.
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
  const k = part(await beoPdfHtml(milaParty), "kitchen");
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

await check("Setup: ready by, who, the decoration, each task with its note, the setup notes", async () => {
  const sp = part(html, "setup");
  const t = textOf(sp);
  for (const words of ["Ready By: 10:00", "Who: ZZ TEST Setup team", "Decoration: ZZ TEST unicorn balloons", "ZZ TEST one long table for the kids"]) assert.ok(t.includes(words), words);
  assert.deepEqual(rowsOf(sp), ["Task Notes", "ZZ TEST Balloon arch pink and gold", "ZZ TEST Table cloths"]);
});

await check("Bar: the service time and the full order with counts; a SET drink and a drink with no count", async () => {
  const b = part(html, "bar");
  assert.ok(textOf(b).includes("Service Time: 11:30"));
  const rows = rowsOf(b);
  assert.deepEqual(rows.slice(0, 2), ["2x Mors SET", "2x Lemonade EXTRA 90฿ each"]);
  assert.ok(rows[2]!.startsWith("1x Water EXTRA"));
});

await check("Entertainment: each activity with its time and its own person; one with no time says so; the program and the activities text", async () => {
  const e = part(html, "entertainment");
  assert.deepEqual(rowsOf(e), ["12:00 ZZ TEST Bubble show ZZ TEST Host Noi", "13:00 ZZ TEST Treasure hunt ZZ TEST Floor team", "No time set ZZ TEST Magic"]);
  assert.ok(textOf(e).includes("Program: ZZ TEST Basic program") && textOf(e).includes("Activities: ZZ TEST games and dancing"));
  // An act with no name of its own: the timeline's word for it; a time stored as 9:05: written 09:05.
  const unnamed = part(await beoPdfHtml({ ...normalParty, entertainmentActs: [{ id: "x", customName: "  ", startTime: "9:05", person: null }] }), "entertainment");
  assert.deepEqual(rowsOf(unnamed), ["09:05 Entertainment"]);
  // No act names a person (nothing writes one yet, SCRUM-1032): no empty person's column.
  assert.equal(unnamed.split("<td").length - 1, 2, "time and name only");
  assert.equal(unnamed.includes('<col style="width: 34%;" />'), false);
  assert.equal(part(html, "entertainment").includes('<col style="width: 34%;" />'), true, "with a person: the column");
});

await check("Cake: what it is, INCL or EXTRA with the price it printed with, its time and notes; the event's own cake notes", async () => {
  const c = textOf(part(html, "cake"));
  assert.match(c, /Our cake \(provided\) INCL — Time: 13:30 — Mix flavour/);
  const extra = textOf(part(await beoPdfHtml({ ...normalParty, cakeNotes: "ZZ TEST candles: 6", kitchenPlan: { ...normalParty.kitchenPlan!, cakeMode: "EXTERNAL", cakeQuantity: 2, cakeIncluded: false, cakePrice: 500 } }), "cake"));
  assert.match(extra, /Own cake \(guest brings\) x2 EXTRA 500฿ — Time: 13:30/);
  assert.match(extra, /Cake Notes: ZZ TEST candles: 6/);
  assert.equal(part(await beoPdfHtml({ ...normalParty, kitchenPlan: { ...normalParty.kitchenPlan!, cakeMode: "NONE" } }), "cake"), "", "no cake: no part");
});

await check("Notes: the allergies and the special requests as written, an agreed amount included", async () => {
  const t = textOf(part(html, "notes"));
  assert.ok(t.includes("Allergies & Dietary Notes ZZ TEST: one child has a nut allergy"));
  assert.ok(t.includes("Special Requests ZZ TEST: Preordered food (฿7,290) agreed with the family"));
});

await check("a part with nothing in it prints no heading (SCRUM-978), and an old event with only typed rows still prints them", async () => {
  const old = await beoPdfHtml({
    eventTitle: "ZZ TEST old", eventDate: "2099-12-05", startTime: "14:00", status: "confirmed",
    ...beoPdfTimelineOf(buildBeoTimeline({ startTime: "14:00", rows: [{ id: "r1", label: "ZZ Speech", offsetFromStartMinutes: 60, isSystemGenerated: false, sourceKey: null, isCompleted: false, sortOrder: 1, assignedToType: "PARTY_HOST" }] })),
  });
  assert.match(old, /15:00<\/td>\s*<td>ZZ Speech/);
  for (const h of ["Setup", "Bar", "Entertainment", "Cake", "Notes", "POS"]) assert.equal(old.includes(`<h2>${h}`), false, h);
  assert.equal(old.includes('data-part="party"'), false, "no facts: no empty box");
  assert.equal(part(old, "kitchen"), "", "no kitchen plan: no Kitchen, no inferred words");
});

// ── 5. Counts, names, prices ─────────────────────────────────────────────────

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

// ── 6. Long orders, pages, Thai ──────────────────────────────────────────────

await check("a long order: every dish, drink and act printed; nothing held whole; headings kept with what follows", async () => {
  const long = longParty();
  const page = await beoPdfHtml(long);
  const k = part(page, "kitchen");
  const adultsAt = k.indexOf('data-adults="own"');
  assert.equal(kitchenLinesOf(k.slice(0, adultsAt)).length, 6 + 34, "every kids' dish");
  assert.equal(kitchenLinesOf(k.slice(adultsAt)).length, 22, "every adults' dish");
  assert.equal(rowsOf(part(page, "bar")).length, 28, "every drink");
  assert.equal(rowsOf(part(page, "entertainment")).length, 9, "every act");
  assert.ok(page.includes("ZZ TEST adults dish with a long name that has to wrap inside its column 22"));
  // The page's rules: the kitchen and the timeline may run onto the next page; a row is never cut;
  // a heading is never left alone at a page's foot; table heads repeat; long words wrap.
  assert.equal(/class="part (?:kitchen|timeline)-part[^"]*box/.test(page), false);
  // The right column's parts break between rows as the Kitchen does (a part held whole left page 1
  // half empty and moved the allergies away from the kitchen).
  assert.match(page, /\.box \{ break-inside: auto; \}/);
  assert.equal(/\.box \{[^}]*break-inside: avoid/.test(page), false);
  assert.match(page, /tr \{ break-inside: avoid; page-break-inside: avoid; \}/);
  assert.match(page, /h2 \{[^}]*break-after: avoid; page-break-after: avoid;/);
  assert.match(page, /h3 \{[^}]*break-after: avoid; page-break-after: avoid;/);
  assert.match(page, /thead \{ display: table-header-group; \}/);
  assert.match(page, /\.menu-table \{[^}]*table-layout: fixed;/);
  assert.match(page, /\.kitchen-menu \{[^}]*table-layout: fixed;/);
  assert.match(page, /td, p, \.info-value, h3 \{ overflow-wrap: break-word;/);
  assert.equal(/\.section \{[^}]*page-break-inside: avoid/.test(page), false, "no part is held whole any more");
});

await check("every page's foot names the party, its day and time, and the page: Page n of m", async () => {
  const foot = beoPdfFooterTemplate({ eventTitle: "ZZ TEST <b>Party</b> & co", eventDate: "2099-12-05", startTime: "11:00", endTime: "14:00" });
  assert.ok(foot.includes("Staff BEO &bull; ZZ TEST &lt;b&gt;Party&lt;/b&gt; &amp; co &bull; 5 December &#39;99 11:00 – 14:00"), foot);
  assert.match(foot, /Page <span class="pageNumber"><\/span> of <span class="totalPages"><\/span>/);
  const gen = code(read("server/pdf.ts"));
  const fn = gen.slice(gen.indexOf("export async function generateBeoPdf("));
  assert.match(fn, /displayHeaderFooter: true,/);
  assert.match(fn, /footerTemplate: beoPdfFooterTemplate\(data\),/);
  assert.match(fn, /format: "A4",/);
});

await check("Thai beside English: printed as written, in fonts that carry Thai", async () => {
  const page = await beoPdfHtml(thaiParty);
  assert.match(page, /<meta charset="UTF-8">/);
  for (const words of ["ZZ TEST งานวันเกิด น้องทดสอบ", "Child:</span><span class=\"info-value\">ZZ TEST น้องทดสอบ", "ZZ TEST ขอเค้กช็อกโกแลต และ a quiet corner"]) assert.ok(page.includes(words), words);
  assert.deepEqual(kitchenLinesOf(part(page, "kitchen")), ["ข้าวผัดไก่ × 4 · ไม่เผ็ด", "French fries × 2"]);
  assert.match(page, /font-family: 'Helvetica Neue', Arial, 'Noto Sans Thai', Loma, Garuda, 'Leelawadee UI', Tahoma, sans-serif;/);
  assert.match(beoPdfFooterTemplate(thaiParty), /ZZ TEST งานวันเกิด น้องทดสอบ/);
  // The app's image installs the Thai fonts the stack names (Loma and Garuda are fonts-thai-tlwg's).
  assert.match(read("Dockerfile"), /fonts-thai-tlwg/);
});

// ── 7. The route ─────────────────────────────────────────────────────────────

await check("the PDF route hands the print the package snapshot and each activity with its own person", async () => {
  const routes = code(read("server/beo-routes.ts"));
  const route = routes.slice(routes.indexOf('app.get("/api/events/:eventId/beo/pdf"'), routes.indexOf("generateBeoPdf(pdfData)"));
  assert.match(route, /packageSnapshot: pdfPkgSnapshot \? \{/);
  assert.match(route, /kidsIncluded: pdfPkgSnapshot\.kidsIncluded,/);
  assert.match(route, /entertainmentActs: await beoActivitiesOf\(event\.tenantId, entertainmentItems\),/);
  assert.ok(route.indexOf("verifyEventAccess(eventId, req.userWithAccess)") < route.indexOf("beoActivitiesOf("), "the event's access first");
  const reader = code(read("server/lib/beoTimelineRead.ts"));
  assert.match(reader, /export async function beoActivitiesOf\(/);
  assert.match(reader, /\? await beoActivitiesOf\(event\.tenantId, acts\)/, "the timeline reads the same people");
});

console.log(`\n${checks} checks passed${failed.length ? `, ${failed.length} failed` : ""}`);
if (failed.length) {
  console.log(failed.map((f) => `  - ${f}`).join("\n"));
  process.exit(1);
}
process.exit(0);

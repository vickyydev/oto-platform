// seed: none — no database, no server, no browser. Not a Playwright file.
//
// The Staff BEO print (server/pdf.ts beoPdfHtml) with the BEO's new fields and
// the owner's answers of 19 November, from ZZ TEST parties only
// (tests/fixtures/beo-staff-print.ts):
//
//   1. SCRUM-1030, Kitchen Notes: at the top of the Kitchen, after the party's
//      allergy (SCRUM-1098) and before the menus, under their label, as written
//      (Thai beside English, wrapping); empty prints nothing; with the kitchen
//      Not Needed, nothing, as before;
//   2. SCRUM-1031, the socks arrangement and the expected extra guests in the
//      header, in the brief's words; none stored prints nothing;
//   3. SCRUM-1042, the birthday package's waffles read "Adult Waffles"; a dish
//      typed by hand, a drink and any other dish keep their names; the stored
//      lines are not changed by printing;
//   4. SCRUM-1050, as SCRUM-1098 (F1, F2) reads it: a count written in a set
//      line's name is its count, printed once ("French fries × 3"); the set
//      menu's group label beside a dish until its kitchen names are filled (R13,
//      R6); neither the Kitchen nor the Bar carries a price or a mark (D16).
//
// Run from apps/oto-app: npx tsx tests/beo-print-fields.check.ts
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

process.env.APP_ENV ??= "dev";
process.env.STORAGE_ENV_PREFIX ??= "zz-test-1030";
process.env.OBJECT_STORAGE ??= "local";
process.env.DEPLOY_ENV ??= "local";
process.env.SESSION_SECRET ??= randomUUID() + randomUUID();
// The PDF module reads the app's config, which wants a database address; nothing here connects to one.
process.env.DATABASE_URL ??= "postgres://zz-test-1030@127.0.0.1:1/none";

const { beoPdfHtml } = await import("../server/pdf");
const { beoExtraHintOf, beoExtraChargeOf } = await import("../shared/beoExtras");
const { normalParty, thaiParty, dish, set } = await import("./fixtures/beo-staff-print");
type PdfData = import("../server/pdf").BeoPdfData;
type Menus = NonNullable<NonNullable<PdfData["kitchenPlan"]>["menus"]>;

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

const part = (html: string, name: string) => {
  const at = html.indexOf(`data-part="${name}"`);
  if (at < 0) return "";
  const next = html.indexOf("data-part=", at + 10);
  // SCRUM-1098 (F2): to the tag that opens the next part; the allergy's drawing is no words.
  return html.slice(at, next < 0 ? undefined : html.lastIndexOf("<", next)).replace(/<svg[\s\S]*?<\/svg>/g, "");
};
const textOf = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&mdash;/g, "—").replace(/&bull;/g, "•").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
const kitchenWith = (menus: Record<string, unknown>, over: Partial<NonNullable<PdfData["kitchenPlan"]>> = {}, party: Partial<PdfData> = {}): PdfData => ({
  ...normalParty,
  ...party,
  kitchenPlan: { ...normalParty.kitchenPlan!, setMenuEnabled: false, menus: menus as unknown as Menus, ...over },
});
// SCRUM-1098 (F2): the header and the Party block, before the Programme (the one list).
const header = (html: string) => html.slice(0, html.indexOf('data-part="programme"'));
/** SCRUM-1098 (F2): the Party block's package line, its words only. */
const packageLineOf = (html: string) => textOf(/<div class="info-item wide" data-fact="package">[\s\S]*?<\/div>/.exec(html)?.[0] ?? "");
/** SCRUM-1098 (F1): the Kitchen's lines as the kitchen reads them ("Margherita × 2 · no dip"), in the page's order. */
const kitchenLinesOf = (html: string) =>
  [...html.matchAll(/<tr data-kitchen-line>([\s\S]*?)<\/tr>/g)].map(([, row]) => {
    const notes = [...row!.matchAll(/<div class="dish-note" data-kitchen-note>([\s\S]*?)<\/div>/g)].map(([, n]) => ` · ${textOf(n!)}`).join("");
    return `${textOf(row!.replace(/<div class="dish-note"[\s\S]*?<\/div>/g, ""))}${notes}`;
  });
const UNRESOLVED = beoExtraHintOf({ kind: "not_charged", why: "no_price" })!;

// ── 1. Kitchen Notes ─────────────────────────────────────────────────────────

await check("SCRUM-1030: the Kitchen Notes print at the top of the Kitchen, after its allergy and before the menus, under their label", async () => {
  const k = part(await beoPdfHtml(normalParty), "kitchen");
  const t = textOf(k).replace(/^data-part="kitchen"[^>]*>\s*/, "");
  // SCRUM-1098 (F1, D8): the party's one allergy opens the Kitchen, then its notes (the board's order).
  assert.ok(t.startsWith("Kitchen Allergy ZZ TEST: one child has a nut allergy Kitchen notes: ZZ TEST kitchen note: pizzas cut in eight Kids' menu"), t.slice(0, 160));
  assert.ok(k.indexOf("data-kitchen-notes") < k.indexOf("Kids' menu"), "before the kids' menu");
  assert.ok(k.indexOf("data-kitchen-notes") < k.indexOf("Adults' menu"), "before the adults' menu");
  assert.equal(k.split("Kitchen notes:").length - 1, 1, "once");
});

await check("SCRUM-1030: Thai beside English as written; a long note wraps (pre-wrap, words broken only to fit)", async () => {
  const words = "ZZ TEST ทำอาหารเด็กก่อนแขกมา and serve the adults' food in two stages\nZZ TEST second line";
  const page = await beoPdfHtml(kitchenWith(thaiParty.kitchenPlan!.menus as unknown as Record<string, unknown>, { notes: words }, { eventTitle: thaiParty.eventTitle }));
  const k = part(page, "kitchen");
  assert.ok(k.includes("ZZ TEST ทำอาหารเด็กก่อนแขกมา and serve the adults&#39; food in two stages\nZZ TEST second line") || k.includes("ZZ TEST ทำอาหารเด็กก่อนแขกมา and serve the adults' food in two stages\nZZ TEST second line"), k.slice(0, 400));
  assert.match(page, /\.notes \{[^}]*white-space: pre-wrap;/);
  assert.match(page, /td, p, \.info-value, h3 \{ overflow-wrap: break-word;/);
  assert.match(page, /<p class="notes kitchen-notes" data-kitchen-notes>/);
});

await check("SCRUM-1030: empty or blank Kitchen Notes print nothing; with the kitchen Not Needed, nothing, as before", async () => {
  for (const notes of [undefined, "", "   \n  "]) {
    const k = part(await beoPdfHtml(kitchenWith(normalParty.kitchenPlan!.menus as unknown as Record<string, unknown>, { notes, setMenuEnabled: true })), "kitchen");
    assert.equal(k.includes("Kitchen notes"), false, JSON.stringify(notes));
    assert.ok(k.includes("Kids' menu"), "the menus still print");
  }
  const notNeeded = part(await beoPdfHtml(kitchenWith({ kids: [dish("Nuggets", 8)] }, { required: false })), "kitchen");
  assert.equal(notNeeded.includes("Kitchen notes"), false);
});

// ── 2. The socks arrangement and the expected extra guests ──────────────────

await check("SCRUM-1031: each socks arrangement prints in the brief's words in the header's facts", async () => {
  const cases: Array<[Partial<PdfData>, string]> = [
    [{ socksArrangement: "birthday_parent" }, "Socks arrangement: Birthday Parent Pays"],
    [{ socksArrangement: "guests" }, "Socks arrangement: Guests Pay Individually"],
    [{ socksArrangement: "other" }, "Socks arrangement: Other / Custom"],
    [{ socksArrangement: "other", socksNote: "ZZ TEST grandma pays for the cousins" }, "Socks arrangement: Other / Custom: ZZ TEST grandma pays for the cousins"],
    [{ socksArrangement: "other", socksNote: "ZZ TEST ถุงเท้า paid by the school" }, "Socks arrangement: Other / Custom: ZZ TEST ถุงเท้า paid by the school"],
  ];
  for (const [over, words] of cases) {
    const facts = textOf(part(await beoPdfHtml({ ...normalParty, ...over }), "party"));
    assert.ok(facts.includes(words), `${words} in ${facts}`);
  }
  // The note belongs to Other / Custom; an option the party cannot store prints nothing.
  const guestsWithNote = textOf(part(await beoPdfHtml({ ...normalParty, socksArrangement: "guests", socksNote: "ZZ TEST stray" }), "party"));
  assert.ok(guestsWithNote.includes("Socks arrangement: Guests Pay Individually") && !guestsWithNote.includes("ZZ TEST stray"));
  for (const socksArrangement of [null, undefined, "", "pay_at_reception"]) {
    assert.equal(/socks/i.test(textOf(header(await beoPdfHtml({ ...normalParty, socksArrangement })))), false, String(socksArrangement));
  }
});

await check("SCRUM-1031: the expected extra guests print on their own line in the facts box; none, or noughts, print nothing", async () => {
  const cases: Array<[Partial<PdfData>, string]> = [
    [{ expectedExtraKids: 1, expectedExtraAdults: 6 }, "Expected extra (add to POS on arrival): +1 child · +6 adults"],
    [{ expectedExtraKids: 2, expectedExtraAdults: 1 }, "Expected extra (add to POS on arrival): +2 children · +1 adult"],
    [{ expectedExtraKids: 3 }, "Expected extra (add to POS on arrival): +3 children"],
    [{ expectedExtraKids: 0, expectedExtraAdults: 4 }, "Expected extra (add to POS on arrival): +4 adults"],
  ];
  for (const [over, words] of cases) {
    const page = await beoPdfHtml({ ...normalParty, ...over });
    const facts = part(page, "party");
    assert.ok(textOf(facts).includes(words), `${words} in ${textOf(facts)}`);
    assert.equal(facts.split('data-fact="expected-extra"').length - 1, 1, "one line");
    assert.ok(page.indexOf('data-fact="expected-extra"') < page.indexOf('data-part="programme"'), "in the Party block, before the Programme");
  }
  for (const over of [{}, { expectedExtraKids: 0, expectedExtraAdults: 0 }, { expectedExtraKids: null, expectedExtraAdults: null }]) {
    const head = header(await beoPdfHtml({ ...normalParty, ...over }));
    assert.equal(/expected extra/i.test(textOf(head)), false, JSON.stringify(over));
  }
  // A party with nothing else in its facts still prints the two, on one line across the Party block
  // (SCRUM-1098, F2: what reception adds on arrival, then the socks, as the board's line reads).
  const bare = await beoPdfHtml({ eventTitle: "ZZ TEST bare", eventDate: "2099-12-05", startTime: "11:00", status: "confirmed", expectedExtraAdults: 2, socksArrangement: "guests" });
  assert.match(textOf(part(bare, "party")), /Expected extra \(add to POS on arrival\): \+2 adults · Socks arrangement: Guests Pay Individually/);
  // Information only: neither touches the package's line (and the paper carries no money, D16).
  const pkg = packageLineOf(await beoPdfHtml({ ...normalParty, expectedExtraKids: 1, expectedExtraAdults: 6, socksArrangement: "birthday_parent" }));
  assert.ok(pkg.startsWith("Package:"), pkg);
  assert.equal(pkg, packageLineOf(await beoPdfHtml(normalParty)));
});

// ── 3. Adult Waffles ─────────────────────────────────────────────────────────

/** A set menu's choice as the parent's link, AI Fill's approval or the till store it (shared/tillMenu.ts isTemplateSetMenuLine). */
const chosen = (itemName: string, group: string, quantity?: number) => ({ ...set(itemName, group, quantity), groupId: `item_zz_${group.replace(/\W+/g, "_")}` });

await check("SCRUM-1042: the birthday package's waffles read Adult Waffles; a typed dish, a SET line typed by hand and a drink keep their names", async () => {
  const kids = [
    chosen("Mini Waffles", "Sweets x2"),
    dish("Mini waffles", 2),
    { ...dish("Mini Waffles", 1), source: "set_menu", included: true },
    chosen("Mini Pancakes", "Sweets x2"),
  ];
  const adults = [{ ...chosen("Mini Waffles", "Sweets x2"), id: "zz-adult-copy" }, dish("Steak", 1, { price: 500 })];
  const menus = { kids, adults, adultsDiffer: true };
  const before = JSON.stringify(menus);
  const page = await beoPdfHtml(kitchenWith(menus, { setMenuEnabled: true }, {
    barPlan: { serviceTime: "11:30", items: [{ itemName: "Mini Waffles", quantity: 1, source: "set_menu" }] },
  }));
  // SCRUM-1098 (F1, D20): the Kitchen's lines, "Adult Waffles" applied last; two choices of "Sweets x2"
  // share its two as the set menu does (each × 1); the adults' copy is its list's one choice of it (× 2).
  const k = kitchenLinesOf(part(page, "kitchen"));
  assert.ok(k.includes("Adult Waffles (Sweets x2) × 1"), JSON.stringify(k));
  // An extra typed by hand and a SET line typed by hand (no group of the set menu) keep their names,
  // never "Adult Waffles"; as one dish in one list at one time they add up (D17): 2 + 1.
  assert.ok(k.includes("Mini waffles × 3"), "typed by hand: their own name, added up");
  assert.deepEqual(k.filter((l) => l.startsWith("Adult Waffles")), ["Adult Waffles (Sweets x2) × 1", "Adult Waffles (Sweets) × 2"], "only the set menu's own waffles line is renamed, the kids' and the adults' copy");
  assert.ok(k.includes("Mini Pancakes (Sweets x2) × 1"), "the other choice keeps its name");
  const adultsRows = kitchenLinesOf(part(page, "kitchen").slice(part(page, "kitchen").indexOf('data-adults="own"')));
  assert.equal(adultsRows[0], "Adult Waffles (Sweets) × 2", "the adults' copy of the package's item");
  // SCRUM-1098 (F2): the Bar from the same builder, "dish × count"; a drink is never renamed.
  assert.deepEqual(kitchenLinesOf(part(page, "bar")), ["Mini Waffles × 1"], "the bar's lines are never renamed");
  assert.equal(JSON.stringify(menus), before, "printing changes no stored line");
});

// ── 4. SCRUM-1050: the count rule, the group label, the unresolved mark ─────

await check("SCRUM-1050, SCRUM-1098: a count written in a set line's name is its count, printed once; every other line with no count is one", async () => {
  const kids = [
    { ...set("French fries x3", "Sides"), notes: "" },
    { ...set("Fruit skewers x2", "Sides", 1), notes: "" },
    { ...set("Vegetable sticks ×2", "Sides"), notes: "" },
    { ...set("2x Pizza Margherita", "Pizza"), notes: "" },
    { ...set("Chicken nuggets x3", "Mains", 2), notes: "" },
    set("Hawaii", "Pizza 1"),
    dish("Fries x3"),
    dish("Plain fries"),
    { ...set("Box 3", "Mains"), notes: "" },
  ];
  // SCRUM-1098 (F1; BUILD_PLAN 5.1): "A count written in a name or label is read as the portions, never
  // 1": the count moves after the name, once ("French fries × 3"); a line with a count of its own keeps it.
  const rows = kitchenLinesOf(part(await beoPdfHtml(kitchenWith({ kids }, { setMenuEnabled: true })), "kitchen"));
  assert.deepEqual(rows.slice(0, 6), [
    "French fries × 3",
    "Fruit skewers × 2",
    "Vegetable sticks × 2",
    "Pizza Margherita × 2",
    "Chicken nuggets x3 × 2",
    "Hawaii (Pizza 1) × 1",
  ]);
  assert.ok(rows.includes("Fries x3 × 1"), "only a set-menu line: a typed extra's name is never read as its count");
  assert.ok(rows.includes("Plain fries × 1"));
  assert.ok(rows.includes("Box 3 × 1"), "a number that is not a count stays in the name");
});

await check("SCRUM-1050, R13: a set-menu choice prints its group's label beside it, once, in one pair of brackets", async () => {
  // SCRUM-1098 (R6): while the set menu has no kitchen names; with them, the kitchen's names and no label
  // (tests/beo-kitchen-lines.check.ts).
  const rows = kitchenLinesOf(part(await beoPdfHtml(kitchenWith({ kids: [set("Margherita", "Pizza 2"), { ...set("Hawaii", "Pizza 1"), notes: "(Pizza 1)" }] }, { setMenuEnabled: true })), "kitchen"));
  assert.deepEqual(rows, ["Margherita (Pizza 2) × 1", "Hawaii (Pizza 1) × 1"]);
});

await check("SCRUM-1050, R24 with SCRUM-1098 (D16): neither the Kitchen nor the Bar carries a price or a mark; what the till charges is the editor's rule, unchanged", async () => {
  // Two unresolved dishes (one kids', one adults') and one in the bar; a priced dish; a coded one the till did not price.
  const kids = [dish("ZZ TEST cupcakes", 2), dish("Fruit skewers", 2, { price: 120 }), dish("ZZ TEST coded", 1, { productCode: "CF-99" })];
  const adults = [dish("ZZ TEST cheese plate", 1)];
  const page = await beoPdfHtml(kitchenWith({ kids, adults, adultsDiffer: true }, {}, {
    barPlan: { serviceTime: "11:30", items: [{ itemName: "ZZ TEST punch", quantity: 3 }, { itemName: "Mors", quantity: 2, source: "set_menu" }] },
  }));
  const k = part(page, "kitchen");
  // SCRUM-1098 (F1; D16 A: "In every option the Kitchen and Bar blocks carry no money"): this check
  // pinned the mark and the price words on the Kitchen's lines (R24); the Kitchen now prints the dish
  // and its count only. What the till charges is unchanged (the editor's rule, below).
  assert.deepEqual(kitchenLinesOf(k), ["ZZ TEST cupcakes × 2", "Fruit skewers × 2", "ZZ TEST coded × 1", "ZZ TEST cheese plate × 1"]);
  assert.equal(/EXTRA|฿|Price unresolved|data-unresolved-note|class="mark"/.test(k), false, textOf(k));
  // SCRUM-1098 (F2; D16 A): this check pinned the Bar's mark and its words once under the list (R24);
  // the Bar now prints the drink and its count only, from the same builder as the Kitchen.
  const b = part(page, "bar");
  assert.deepEqual(kitchenLinesOf(b), ["ZZ TEST punch × 3", "Mors × 2"]);
  assert.equal(/EXTRA|SET|฿|Price unresolved|data-unresolved-note|class="mark"/.test(b), false, textOf(b));
  assert.equal(page.includes(UNRESOLVED), false, "the words nowhere on the paper");
  // The words and when a line counts so are the editor's own rule, unchanged.
  assert.equal(UNRESOLVED, "Price unresolved - not charged");
  const ctx = { till: { known: false, byCode: new Map() }, partyDate: "2099-12-05" };
  assert.deepEqual(beoExtraChargeOf({ itemName: "ZZ TEST cupcakes", quantity: 2 }, "food", ctx), { kind: "not_charged", why: "no_price" });
  assert.deepEqual(beoExtraChargeOf({ itemName: "Fruit skewers", quantity: 2, price: 120 }, "food", ctx).kind, "charged");
});

console.log(`\n${checks} checks passed${failed.length ? `, ${failed.length} failed` : ""}`);
if (failed.length) {
  console.log(failed.map((f) => `  - ${f}`).join("\n"));
  process.exit(1);
}
process.exit(0);

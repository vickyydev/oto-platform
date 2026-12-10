// seed: its own — one ZZ TEST park group and its set menu, made here. Not a Playwright file: it
// needs a database whose otoapp schema the app's migrator has built (app migration 0068 included),
// and reads the POS's view of a party (otoapp_v.event_packages) as the platform reads it.
//
// SCRUM-1132 (the owner's ruling of 3 December 2026: "print according to right quantity in right
// sections"): with the adults' own menu, the kids' list and the adults' list are two lists. A dish
// on both is two lines, the kids' line with the kids' count and the adults' line with the adults'
// count, and the till charges both; nothing merges a kids' line with an adults' line, whatever
// their names, counts and till codes. Inside one list a repeated line reads as it did.
//
//   1. the fold's own case (the same name, count and till code on both lists): two lines;
//   2. the near cases: another count, another till code, another note, the adults' own serving
//      time, the kids' dish in the package beside the adults' charged one, the family's set-menu
//      choice beside the adults' set line of the same dish (its till code the set menu's);
//   3. Same as kids, No adults' food and a party with no dish on both lists read exactly as app
//      migration 0065 gave them, key for key, and a party with a dish on both differs in its
//      kitchen plan's lines alone; the view's columns and their order are 0065's;
//   4. what the app itself charges and bills follows: the editor's charges and the additional
//      bill's sources take the adults' line as its own; the till's change of a kids' line moves no
//      adults' line.
//
// Run from apps/oto-app:
//   DATABASE_URL=<migrated scratch> npx tsx tests/beo-same-dish.check.ts
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const DATABASE_URL = process.env.DATABASE_URL;
if (!DATABASE_URL) {
  console.error("beo-same-dish.check: DATABASE_URL is not set");
  process.exit(2);
}
process.env.APP_ENV ??= "dev";
process.env.STORAGE_ENV_PREFIX ??= "zz-test-1132";
process.env.OBJECT_STORAGE ??= "local";
process.env.DEPLOY_ENV ??= "local";
process.env.SESSION_SECRET ??= randomUUID() + randomUUID();
process.env.LOG_LEVEL ??= "warn";

const { beoKitchenChargesOf } = await import("../shared/beoExtras");
const { approvedBeoBillingSources } = await import("../shared/beoBillingSource");
const { planTillKitchenEdit } = await import("../server/lib/tillKitchenEdit");

const APP_DIR = join(dirname(fileURLToPath(import.meta.url)), "..");
const pool = new pg.Pool({ connectionString: DATABASE_URL, options: "-c search_path=otoapp", max: 4 });
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- a check reads whatever the row holds
const q = async <T extends pg.QueryResultRow = Record<string, any>>(text: string, params: unknown[] = []) => (await pool.query<T>(text, params)).rows;

let checks = 0;
const check = async (title: string, fn: () => Promise<void> | void) => {
  await fn();
  checks += 1;
  console.log(`  ok  ${title}`);
};

type Line = Record<string, unknown>;
const line = (id: string, itemName: string, quantity: unknown, over: Line = {}): Line => ({ id, itemName, quantity, notes: "", source: "additional", ...over });
const setLine = (id: string, itemName: string, groupId: string, quantity: number, over: Line = {}): Line =>
  line(id, itemName, quantity, { source: "set_menu", groupId, included: true, price: 0, ...over });

const run = randomUUID().slice(0, 8);
const tenant = randomUUID();
const park = randomUUID();
const menu = randomUUID();
const PIZZA = `zz-1132-pizza-${run}`;
const RICE = `zz-1132-rice-${run}`;
const DRINK = `zz-1132-drink-${run}`;
const SET_MENU = [
  { id: PIZZA, type: "choice_group", label: "Pizza", options: ["Margherita", "Hawaiian"], qty: 2, optionProductCodes: { Margherita: "CF-24", Hawaiian: "CF-25" } },
  { id: RICE, type: "choice_group", label: "Fried rice", options: ["Pad Thai", "Veggie"], qty: 1, productCode: "CF-40", optionProductCodes: { "Pad Thai": "CF-42" } },
  { id: DRINK, type: "always_included", label: "Juice", qty: 1, productCode: "CF-90" },
];
const OWN = { adultsDiffer: true, adultsMode: "own" };

interface Shape {
  label: string;
  menus: Record<string, unknown>;
  setMenu?: boolean;
}

/** A party of this park group with a package and the kitchen plan the shape stores. */
async function party(shape: Shape): Promise<string> {
  const id = randomUUID();
  await q(
    `insert into core_events (id, tenant_id, branch_id, event_type, title, event_date, start_time, end_time, num_children, num_adults, status, beo_steps_done_at)
     values ($1, $2, $3, 'birthday', $4, '2099-04-18', '13:00', '16:00', 10, 4, 'upcoming', now())`,
    [id, tenant, park, `ZZ TEST 1132 ${shape.label} ${run}`],
  );
  await q("insert into beo_package_snapshots (id, event_id, package_name, base_price) values ($1, $2, 'ZZ TEST package', 1690000)", [randomUUID(), id]);
  await q(
    `insert into beo_kitchen_plans (id, event_id, set_menu_enabled, set_menu_template_id, menus, kitchen_ready_offset_minutes)
     values ($1, $2, $3, $4, $5::jsonb, 20)`,
    [randomUUID(), id, shape.setMenu === true, shape.setMenu === true ? menu : null, JSON.stringify({ kidsFoodTime: "14:00", adultsFoodTime: "15:30", ...shape.menus })],
  );
  return id;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- a view row read field by field
const linesOf = async (eventId: string): Promise<Record<string, any>[]> =>
  (await q("select kitchen_plan -> 'lines' as lines from otoapp_v.event_packages where event_id = $1", [eventId]))[0]?.lines ?? [];
/** A line as the till reads it: its id, name, chosen option, count, till code, badge, mark. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- a view line read field by field
const brief = (l: Record<string, any>) => [l.line_id ?? null, l.chosen_option ?? l.name, l.qty, l.product_code ?? null, l.source, l.audience ?? null];
const noFoldKeys = (lines: Record<string, unknown>[]) => lines.every((l) => !("adults_note" in l) && !("adult_serving" in l));

const PAD_KIDS = line("k-pad", "Pad Thai", 4, { productCode: "CF-42" });
const PAD_ADULTS = line("a-pad", "Pad Thai", 4, { productCode: "CF-42" });
const FRIES = line("k-fries", "French fries", 2, { productCode: "CF-11" });
const MANGO = line("k-mango", "Mango sticky rice", 2, { price: 120 });
const ROLLS = line("a-rolls", "Spring rolls", 3, { price: 150, notes: "sweet chilli" });

try {
  await q("insert into tenants (id, name, slug) values ($1, $2, $3)", [tenant, `ZZ TEST 1132 ${run}`, `zz-1132-${run}`]);
  await q("insert into branches (id, tenant_id, name, address, timezone, core_branch_id) values ($1, $2, 'ZZ TEST 1132 park', 'ZZ TEST', 'Asia/Bangkok', $3)", [park, tenant, randomUUID()]);
  await q("insert into beo_set_menu_templates (id, tenant_id, name, items) values ($1, $2, 'ZZ TEST 1132 set menu', $3::jsonb)", [menu, tenant, JSON.stringify(SET_MENU)]);

  await check("1. the fold's own case: the same name, count and till code on both lists is two lines, the kids' and the adults'", async () => {
    const id = await party({ label: "fold", menus: { ...OWN, kids: [PAD_KIDS], adults: [PAD_ADULTS] } });
    const lines = await linesOf(id);
    assert.deepEqual(lines.map(brief), [
      ["k-pad", "Pad Thai", 4, "CF-42", "extra", "kids"],
      ["a-pad", "Pad Thai", 4, "CF-42", "extra", "adults"],
    ]);
    assert.ok(noFoldKeys(lines), JSON.stringify(lines));
    // Inside one list a repeated line reads as it did: two kids' lines of one dish are two lines.
    const twice = await party({ label: "kids twice", menus: { ...OWN, kids: [PAD_KIDS, { ...PAD_KIDS, id: "k-pad-2" }], adults: [PAD_ADULTS] } });
    assert.deepEqual((await linesOf(twice)).map(brief), [
      ["k-pad", "Pad Thai", 4, "CF-42", "extra", "kids"],
      ["k-pad-2", "Pad Thai", 4, "CF-42", "extra", "kids"],
      ["a-pad", "Pad Thai", 4, "CF-42", "extra", "adults"],
    ]);
  });

  await check("2. the near cases: another count, code, note or serving time; the kids' dish in the package beside the adults' charged one; the family's choice beside the adults' set line", async () => {
    // Another count: each list's own count; the kids' line is the kids'.
    const counts = await party({ label: "counts", menus: { ...OWN, kids: [{ ...PAD_KIDS, quantity: 10 }], adults: [PAD_ADULTS] } });
    assert.deepEqual((await linesOf(counts)).map(brief), [
      ["k-pad", "Pad Thai", 10, "CF-42", "extra", "kids"],
      ["a-pad", "Pad Thai", 4, "CF-42", "extra", "adults"],
    ]);
    // Another till code.
    const codes = await party({ label: "codes", menus: { ...OWN, kids: [PAD_KIDS], adults: [{ ...PAD_ADULTS, productCode: "CF-43" }] } });
    assert.deepEqual((await linesOf(codes)).map(brief), [
      ["k-pad", "Pad Thai", 4, "CF-42", "extra", "kids"],
      ["a-pad", "Pad Thai", 4, "CF-43", "extra", "adults"],
    ]);
    // Another note: each line its own; nothing carried across.
    const notes = await party({ label: "notes", menus: { ...OWN, kids: [{ ...PAD_KIDS, notes: "no peanuts" }], adults: [{ ...PAD_ADULTS, notes: "spicy" }] } });
    const noted = await linesOf(notes);
    assert.deepEqual(noted.map((l) => [l.line_id, l.note, l.audience]), [["k-pad", "no peanuts", "kids"], ["a-pad", "spicy", "adults"]]);
    assert.ok(noFoldKeys(noted));
    // The adults' own serving time rides on the adults' line; the kids' line has none.
    const timed = await party({ label: "timed", menus: { ...OWN, kids: [PAD_KIDS], adults: [{ ...PAD_ADULTS, serviceTime: "15:45", serviceGroup: "Mains" }] } });
    const served = await linesOf(timed);
    assert.deepEqual(served.map((l) => [l.line_id, l.service_time ?? null, l.service_group ?? null, l.audience]), [
      ["k-pad", null, null, "kids"],
      ["a-pad", "15:45", "Mains", "adults"],
    ]);
    assert.ok(noFoldKeys(served));
    // The kids' Pad Thai in the package (the set menu's choice), the adults' one an extra the till charges.
    const pkg = await party({
      label: "package",
      setMenu: true,
      menus: { ...OWN, kids: [setLine("k-rice", "Pad Thai", RICE, 10)], adults: [PAD_ADULTS] },
    });
    const pkgLines = (await linesOf(pkg)).filter((l) => l.chosen_option === "Pad Thai" || l.name === "Pad Thai");
    assert.deepEqual(pkgLines.map(brief), [
      ["k-rice", "Pad Thai", 10, "CF-42", "set_menu", "kids"],
      ["a-pad", "Pad Thai", 4, "CF-42", "extra", "adults"],
    ]);
    // The family chose Margherita for the kids; the adults' set line of the same dish, stored with no
    // till code (SCRUM-970 took it off): two lines, the adults' reading the code the set menu gives it.
    for (const [label, adultsQty, adultsCode] of [["family", 2, undefined], ["family other count", 1, "CF-24"]] as const) {
      const fam = await party({
        label,
        setMenu: true,
        menus: {
          ...OWN,
          kids: [setLine("k-pizza", "Margherita", PIZZA, 2, { notes: "(Pizza)" })],
          adults: [setLine("a-pizza", "Margherita", PIZZA, adultsQty, adultsCode ? { productCode: adultsCode } : {})],
        },
      });
      const famLines = (await linesOf(fam)).filter((l) => l.chosen_option === "Margherita" || l.name === "Margherita");
      assert.deepEqual(famLines.map(brief), [
        ["k-pizza", "Margherita", 2, "CF-24", "set_menu", "kids"],
        ["a-pizza", "Margherita", adultsQty, "CF-24", "set_menu", "adults"],
      ], label);
    }
    // An adults' set line of a dish the kids do not have keeps what it stored (no code of its own: none).
    const apart = await party({
      label: "apart",
      setMenu: true,
      menus: { ...OWN, kids: [setLine("k-pizza", "Margherita", PIZZA, 2)], adults: [setLine("a-pizza", "Hawaiian", PIZZA, 1)] },
    });
    assert.deepEqual((await linesOf(apart)).filter((l) => l.line_id === "a-pizza").map(brief), [["a-pizza", "Hawaiian", 1, null, "set_menu", "adults"]]);
  });

  await check("3. Same as kids, No adults' food and a party with no dish on both lists read exactly as 0065 gave them; one with a dish on both differs in its lines alone", async () => {
    const unchanged: Shape[] = [
      { label: "own apart", menus: { ...OWN, kids: [FRIES, MANGO], adults: [PAD_ADULTS, ROLLS] } },
      { label: "own empty", menus: { ...OWN, kids: [FRIES, MANGO], adults: [] } },
      { label: "own adults only", menus: { ...OWN, kids: [], adults: [PAD_ADULTS] } },
      { label: "own timed apart", menus: { ...OWN, kids: [{ ...FRIES, serviceTime: "14:15" }], adults: [{ ...PAD_ADULTS, serviceTime: "15:45", serviceGroup: "Mains" }] } },
      { label: "own adults twice", menus: { ...OWN, kids: [FRIES], adults: [PAD_ADULTS, { ...PAD_ADULTS, id: "a-pad-2" }] } },
      { label: "own kids twice", menus: { ...OWN, kids: [PAD_KIDS, { ...PAD_KIDS, id: "k-pad-2" }], adults: [ROLLS] } },
      { label: "own set apart", setMenu: true, menus: { ...OWN, kids: [setLine("k-pizza", "Margherita", PIZZA, 2), setLine("k-rice", "Veggie", RICE, 1)], adults: [setLine("a-pizza", "Hawaiian", PIZZA, 1, { productCode: "CF-25" }), ROLLS] } },
      { label: "own set none answered", setMenu: true, menus: { ...OWN, kids: [FRIES], adults: [ROLLS] } },
      { label: "own set in the adults' list", setMenu: true, menus: { ...OWN, kids: [FRIES], adults: [setLine("a-pizza", "Margherita", PIZZA, 2), ROLLS] } },
      { label: "own switch only", menus: { adultsDiffer: true, kids: [FRIES], adults: [PAD_ADULTS] } },
      // Same as kids, No adults' food, not chosen: no adults' line, even where the stored lists share a dish.
      { label: "same", menus: { adultsDiffer: false, adultsMode: "same", kids: [PAD_KIDS, FRIES], adults: [] } },
      { label: "same with a stored copy", menus: { adultsDiffer: false, adultsMode: "same", kids: [PAD_KIDS], adults: [PAD_ADULTS] } },
      { label: "none", menus: { adultsDiffer: false, adultsMode: "none", kids: [PAD_KIDS], adults: [] } },
      { label: "unset", menus: { adultsDiffer: false, adultsMode: "unset", kids: [PAD_KIDS], adults: [] } },
      { label: "older, no switch, a copy", menus: { kids: [PAD_KIDS, FRIES], adults: [PAD_ADULTS, { ...FRIES, id: "a-fries" }] } },
      { label: "older, switch off, set copy", setMenu: true, menus: { adultsDiffer: false, kids: [setLine("k-pizza", "Margherita", PIZZA, 2)], adults: [setLine("a-pizza", "Margherita", PIZZA, 2)] } },
    ];
    const shared: Shape[] = [
      { label: "shared fold", menus: { ...OWN, kids: [PAD_KIDS, FRIES], adults: [PAD_ADULTS, ROLLS] } },
      { label: "shared counts", menus: { ...OWN, kids: [{ ...PAD_KIDS, quantity: 10 }], adults: [PAD_ADULTS] } },
      { label: "shared set", setMenu: true, menus: { ...OWN, kids: [setLine("k-pizza", "Margherita", PIZZA, 2)], adults: [setLine("a-pizza", "Margherita", PIZZA, 2)] } },
    ];
    const before = new Map<string, string>();
    for (const s of unchanged) before.set(await party(s), "unchanged");
    for (const s of shared) before.set(await party(s), "shared");
    const ids = [...before.keys()];
    const view0065 = readFileSync(join(APP_DIR, "migrations", "0065_otoapp_v_event_packages_adults_mode.sql"), "utf8").replace(
      "CREATE OR REPLACE VIEW otoapp_v.event_packages",
      "CREATE OR REPLACE VIEW otoapp_v.zz_1132_before",
    );
    const client = await pool.connect();
    try {
      await client.query("begin");
      await client.query(view0065);
      const now = new Map((await client.query("select event_id, to_jsonb(v) as row from otoapp_v.event_packages v where event_id = any($1)", [ids])).rows.map((r) => [r.event_id, r.row]));
      const old = new Map((await client.query("select event_id, to_jsonb(o) as row from otoapp_v.zz_1132_before o where event_id = any($1)", [ids])).rows.map((r) => [r.event_id, r.row]));
      assert.equal(now.size, ids.length);
      assert.equal(old.size, ids.length);
      // Two later migrations change the view on purpose, for every party: 0077 says whether the
      // party is a Custom Party (none here is), and 0078 moves the slips' default time from 11:00
      // to 10:00. Each is checked, then set aside, so the rest is compared with 0065 as before.
      const since0065 = (row: any) => { // eslint-disable-line @typescript-eslint/no-explicit-any -- a view row read as json
        const { custom, ...pkg } = row.package;
        assert.equal(custom, false, "no party here is a Custom Party");
        assert.equal(row.kitchen.slips_time, "10:00", "the slips' default time of 0078");
        return { ...row, package: pkg, kitchen: { ...row.kitchen, slips_time: "11:00" } };
      };
      for (const [id, kind] of before) {
        const a = since0065(now.get(id));
        const b = old.get(id);
        if (kind === "unchanged") {
          assert.deepEqual(a, b, `${kind}: ${JSON.stringify(b?.kitchen_plan?.lines)}`);
        } else {
          const { kitchen_plan: kpA, ...restA } = a;
          const { kitchen_plan: kpB, ...restB } = b;
          assert.deepEqual(restA, restB, "every column but the kitchen plan");
          const { lines: linesA, ...keysA } = kpA;
          const { lines: linesB, ...keysB } = kpB;
          assert.deepEqual(keysA, keysB, "every key of the kitchen plan but its lines");
          assert.notDeepEqual(linesA, linesB, "the lines: the adults' line is its own, the kids' line the kids'");
          assert.ok(linesA.length >= linesB.length, "never a line fewer");
        }
      }
      const columnsOf = async (view: string) =>
        (await client.query<{ attname: string; typ: string }>("select attname, format_type(atttypid, atttypmod) as typ from pg_attribute where attrelid = $1::regclass and attnum > 0 and not attisdropped order by attnum", [view])).rows;
      assert.deepEqual(await columnsOf("otoapp_v.event_packages"), await columnsOf("otoapp_v.zz_1132_before"), "the same columns, in the same order");
      // No locale-dependent digit class (the review of story E, 22.8 point 2).
      assert.doesNotMatch(readFileSync(join(APP_DIR, "migrations", "0068_otoapp_v_event_packages_same_dish_two_lines.sql"), "utf8"), /\\d/);
    } finally {
      await client.query("rollback");
      client.release();
    }
  });

  await check("4. what the app charges and bills follows the two lines; the till's change of a kids' line moves no adults' line", () => {
    const ctx = { till: { known: true, byCode: new Map([["CF-42", { priceSatang: 18_000, priceWeekendSatang: 18_000 }]]) }, partyDate: "2099-04-14" };
    const asExtra = (l: Line) => ({ itemName: String(l.itemName), quantity: Number(l.quantity), productCode: (l.productCode as string) ?? null, source: String(l.source) });
    const charges = beoKitchenChargesOf([asExtra(PAD_KIDS)], [asExtra(PAD_ADULTS)], true, ctx);
    assert.deepEqual(
      [...charges.kids, ...charges.adults].map((c) => (c.kind === "charged" ? [c.kind, c.quantity, c.totalSatang] : [c.kind])),
      [["charged", 4, 72_000], ["charged", 4, 72_000]],
      "each list's line charged for its own count",
    );
    assert.deepEqual(beoKitchenChargesOf([asExtra(PAD_KIDS)], [asExtra(PAD_ADULTS)], false, ctx).adults, [], "the adults eat the kids' menu: nothing of theirs");
    const approved = (l: Line) => ({ ...l, chargeApproved: true });
    const sources = approvedBeoBillingSources({ kids: [approved(PAD_KIDS)], adults: [approved(PAD_ADULTS)], adultsDiffer: true }, []);
    assert.deepEqual(sources.map((s) => [s.id, s.billingArea]), [["k-pad", "food"], ["a-pad", "food"]], "the additional bill takes the adults' line too");
    assert.deepEqual(approvedBeoBillingSources({ kids: [approved(PAD_KIDS)], adults: [approved(PAD_ADULTS)], adultsDiffer: false }, []).map((s) => s.id), ["k-pad"], "the switch off: the kids' list alone");

    const state = { kitchen: { menus: { ...OWN, kids: [PAD_KIDS], adults: [PAD_ADULTS] } }, bar: null, template: null };
    const set = planTillKitchenEdit(state, [{ op: "set", lineId: "k-pad", qty: 6, note: "no peanuts" }]);
    assert.ok(set.ok, JSON.stringify(set));
    if (set.ok) {
      assert.deepEqual(set.kitchen!.menus.kids.map((l: Line) => [l.id, l.quantity, l.notes]), [["k-pad", 6, "no peanuts"]]);
      assert.deepEqual(set.kitchen!.menus.adults.map((l: Line) => [l.id, l.quantity, l.notes]), [["a-pad", 4, ""]], "the adults' line is the adults'");
      assert.ok(!set.said.join(" ").includes("the adults' too"), set.said.join(" "));
    }
    const gone = planTillKitchenEdit(state, [{ op: "remove", lineId: "k-pad" }]);
    assert.ok(gone.ok, JSON.stringify(gone));
    if (gone.ok) {
      assert.deepEqual(gone.kitchen!.menus.kids, []);
      assert.deepEqual(gone.kitchen!.menus.adults.map((l: Line) => l.id), ["a-pad"], "removing the kids' line leaves the adults'");
    }
    const adultsSet = planTillKitchenEdit(state, [{ op: "set", lineId: "a-pad", qty: 5 }]);
    assert.ok(adultsSet.ok);
    if (adultsSet.ok) {
      assert.deepEqual(adultsSet.kitchen!.menus.kids.map((l: Line) => l.quantity), [4], "the adults' change leaves the kids' line");
      assert.deepEqual(adultsSet.kitchen!.menus.adults.map((l: Line) => l.quantity), [5]);
    }
  });

  console.log(`beo-same-dish.check: ${checks} checks passed`);
} finally {
  await pool.end();
}
process.exit(checks === 4 ? 0 : 1);

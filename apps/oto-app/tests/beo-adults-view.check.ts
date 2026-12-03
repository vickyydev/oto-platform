// seed: its own — one ZZ TEST park group, made here. Not a Playwright file: it needs a database
// whose otoapp schema the app's migrator has built (app migration 0065 included), and reads the
// POS's view of a party (otoapp_v.event_packages) as the platform reads it.
//
// SCRUM-1097 (BEO redesign story E, E2; BUILD_PLAN.md 1.1 M7, 1.2, 3.1; D6, D36, R7): the POS's
// view publishes the adults' food and the programme rows, and nothing else moves.
//
//   1. `kitchen_plan.adults_mode` is the adults' food exactly as the BEO reads it (`adultsModeOf`
//      on the lists the record reads, the plan's own else its older copy) for every stored shape:
//      a plan written since the mode reads its mode; a plan of before reads as it always has
//      (their own list, or the switch saved on, is Own; else Same as kids), never "not chosen" on
//      an older party; only a party made since the release whose steps are not finished, with
//      nothing chosen, reads 'unset'; a party with no kitchen plan as well;
//   2. `programme`: each activity of the party with its time (HH:MM, null when it has none the
//      BEO reads as a time), its name ("Entertainment" when it has none) and whether an outside
//      company runs it, timed rows in time order then the rest in the BEO's order, an activity
//      hidden from the timeline left out; a party with none an empty list;
//   3. every other column and key reads exactly as app migration 0060 gave it, and the one new
//      column is the last (a platform reading a view without the keys reads the party as before).
//
// Run from apps/oto-app:
//   DATABASE_URL=<migrated scratch> npx tsx tests/beo-adults-view.check.ts
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { adultsModeOf } from "../shared/kitchenAdults";
import { beoClockOf } from "../shared/beoClock";

const DATABASE_URL = process.env.DATABASE_URL;
if (!DATABASE_URL) {
  console.error("beo-adults-view.check: DATABASE_URL is not set");
  process.exit(2);
}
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

const line = (id: string, itemName: string, quantity: unknown = 1, over: Record<string, unknown> = {}) => ({ id, itemName, quantity, notes: "", included: true, price: 0, ...over });
const run = randomUUID().slice(0, 8);
const tenant = randomUUID();
const park = randomUUID();
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- a view row read field by field
const viewOf = async (eventId: string) => (await q<Record<string, any>>("select * from otoapp_v.event_packages where event_id = $1", [eventId]))[0] ?? null;
/** A party of this park group: older (its steps stamped done, as app migration 0064 stamped every party then) or made since. */
async function party(label: string, stepsDone: boolean, withPackage = false): Promise<string> {
  const id = randomUUID();
  await q(
    `insert into core_events (id, tenant_id, branch_id, event_type, title, event_date, start_time, end_time, num_children, num_adults, status, beo_steps_done_at)
     values ($1, $2, $3, 'birthday', $4, '2099-03-14', '13:00', '16:00', 10, 4, 'upcoming', $5)`,
    [id, tenant, park, `ZZ TEST 1097 ${label} ${run}`, stepsDone ? new Date("2026-12-01T00:00:00Z") : null],
  );
  if (withPackage) await q("insert into beo_package_snapshots (id, event_id, package_name, base_price) values ($1, $2, 'ZZ TEST package', 1690000)", [randomUUID(), id]);
  return id;
}

try {
  await q("insert into tenants (id, name, slug) values ($1, $2, $3)", [tenant, `ZZ TEST 1097 view ${run}`, `zz-1097-v-${run}`]);
  await q("insert into branches (id, tenant_id, name, address, timezone, core_branch_id) values ($1, $2, 'ZZ TEST 1097 view park', 'ZZ TEST', 'Asia/Bangkok', $3)", [park, tenant, randomUUID()]);

  await check("1. the POS's view publishes the adults' food exactly as the BEO reads it, for every stored shape; older parties as today", async () => {
    const kids = [line("zz-k1", "Margherita", 2), line("zz-k2", "Chicken Fried Rice", 3, { productCode: "CF-50", notes: "no egg" })];
    const sameAsKids = kids.map((l) => ({ ...l, id: `${l.id}_adults` }));
    const own = [line("zz-o1", "Pad Thai", 4)];
    type Shape = { menus: unknown; simplified?: unknown };
    const shapes: Shape[] = [
      // Plans of before: no mode stored.
      { menus: {} },
      { menus: { kids, adults: [] } },
      { menus: { kids, adults: sameAsKids } },
      { menus: { kids, adults: own } },
      { menus: { kids: [], adults: own } },
      { menus: { kids, adults: [], adultsDiffer: true } },
      { menus: { kids, adults: sameAsKids, adultsDiffer: true } },
      { menus: { kids, adults: [], adultsDiffer: false } },
      { menus: { kids, adults: own, adultsDiffer: false } },
      // Written since the mode.
      { menus: { kids, adults: own, adultsDiffer: true, adultsMode: "own" } },
      { menus: { kids, adults: [], adultsDiffer: true, adultsMode: "own" } },
      { menus: { kids, adults: [], adultsDiffer: false, adultsMode: "same" } },
      { menus: { kids, adults: [], adultsDiffer: false, adultsMode: "none" } },
      { menus: { kids, adults: [], adultsDiffer: false, adultsMode: "unset" } },
      { menus: { kids, adults: [], adultsMode: "none" } },
      { menus: { kids, adults: [], adultsMode: "own" } },
      { menus: { kids, adults: own, adultsDiffer: false, adultsMode: "none" } },
      // A writer of before flipped the switch alone.
      { menus: { kids, adults: sameAsKids, adultsDiffer: true, adultsMode: "same" } },
      { menus: { kids, adults: [], adultsDiffer: true, adultsMode: "unset" } },
      { menus: { kids, adults: [], adultsDiffer: false, adultsMode: "own" } },
      // A stored mode that is no mode is not read; a switch that is no boolean neither.
      { menus: { kids, adults: own, adultsMode: "Own" } },
      { menus: { kids, adults: [], adultsMode: "everything" } },
      { menus: { kids, adults: [], adultsMode: 3 } },
      { menus: { kids, adults: [], adultsDiffer: "true", adultsMode: "same" } },
      // The lists as a cook reads them: case and spacing aside, the count as text, a note, a count or a code of the adults' own.
      { menus: { kids, adults: [line("a1", "  margherita ", 2), line("a2", "Chicken  fried rice", 3, { productCode: " CF-50 ", notes: " no egg " })] } },
      { menus: { kids, adults: [line("a1", "Margherita", "2"), line("a2", "Chicken Fried Rice", 3, { productCode: "CF-50", notes: "no egg" })] } },
      { menus: { kids, adults: [line("a1", "Margherita", 2), line("a2", "Chicken Fried Rice", 3, { productCode: "CF-50" })] } },
      { menus: { kids, adults: [line("a1", "Margherita", 5), line("a2", "Chicken Fried Rice", 3, { productCode: "CF-50", notes: "no egg" })] } },
      { menus: { kids, adults: [line("a1", "Margherita", 2), line("a2", "Chicken Fried Rice", 3, { productCode: "CF-51", notes: "no egg" })] } },
      { menus: { kids, adults: [line("a1", "Margherita", 0), line("a2", "Chicken Fried Rice", 3, { productCode: "CF-50", notes: "no egg" })] } },
      { menus: { kids: [line("k1", "Margherita", 1)], adults: [line("a1", "Margherita", "x")] } },
      { menus: { kids: [...kids, "not a line", null], adults: [null, ...sameAsKids, 7] } },
      { menus: { kids, adults: [sameAsKids[0]] } },
      { menus: { kids, adults: [...sameAsKids, line("a3", "Pad Thai", 4)] } },
      // An older plan whose lists live only in its older copy: read from there, as the record reads them.
      { menus: { kidsFoodTime: "14:00" }, simplified: { kids, adults: own } },
      { menus: { kidsFoodTime: "14:00" }, simplified: { kids, adults: sameAsKids } },
      { menus: { kids, adults: [] }, simplified: { kids, adults: own } },
      // Not an object at all.
      { menus: [] },
      { menus: "a plan" },
    ];
    /** The lists the record reads (`kitchenListsOf`): the plan's own, else its older copy. */
    const listsOf = (s: Shape) => {
      const m = s.menus && typeof s.menus === "object" && !Array.isArray(s.menus) ? (s.menus as Record<string, unknown>) : {};
      const older = s.simplified && typeof s.simplified === "object" ? (s.simplified as Record<string, unknown>) : {};
      return { ...m, kids: Array.isArray(m.kids) ? m.kids : older.kids, adults: Array.isArray(m.adults) ? m.adults : older.adults };
    };
    let compared = 0;
    for (const stepsDone of [true, false]) {
      const bare = await party("no kitchen plan", stepsDone, true);
      assert.equal((await viewOf(bare))!.kitchen_plan.adults_mode, stepsDone ? "same" : "unset", "a party with no kitchen plan");
      assert.equal(adultsModeOf(undefined, { beoStepsDoneAt: stepsDone ? new Date() : null }), stepsDone ? "same" : "unset");
      for (const shape of shapes) {
        const id = await party("shape", stepsDone);
        await q("insert into beo_kitchen_plans (id, event_id, menus, simplified_menus) values ($1, $2, $3::jsonb, $4::jsonb)", [
          randomUUID(), id, JSON.stringify(shape.menus), shape.simplified === undefined ? null : JSON.stringify(shape.simplified),
        ]);
        const expected = adultsModeOf(listsOf(shape), { beoStepsDoneAt: stepsDone ? new Date() : null });
        assert.equal((await viewOf(id))!.kitchen_plan.adults_mode, expected, `${stepsDone ? "older" : "new"} party: ${JSON.stringify(shape)}`);
        // An older party never reads "not chosen" unless that is what was stored (BUILD_PLAN 1.2).
        const storedUnset = !!shape.menus && typeof shape.menus === "object" && (shape.menus as Record<string, unknown>).adultsMode === "unset";
        if (stepsDone && !storedUnset) assert.notEqual(expected, "unset", JSON.stringify(shape));
        compared += 1;
      }
    }
    assert.equal(compared, shapes.length * 2);
    // A party whose kitchen plan says no food ("Kitchen required" off): the record asks nothing of the
    // adults' food then (recordModel: no "Adults' food not chosen" mark), so the POS and the kitchen slip
    // are never told it is not chosen; a mode chosen still reads as chosen.
    for (const [stepsDone, menus, expected] of [
      [false, {}, "same"],
      [false, { kids: [], adults: [], adultsDiffer: false, adultsMode: "unset" }, "same"],
      [true, { kids: [], adults: [], adultsDiffer: false, adultsMode: "unset" }, "same"],
      [false, { kids: [], adults: [], adultsDiffer: false, adultsMode: "none" }, "none"],
      [false, { kids: [], adults: [line("zz-o1", "Pad Thai", 4)], adultsDiffer: true, adultsMode: "own" }, "own"],
    ] as const) {
      const id = await party("no food", stepsDone, true);
      await q("insert into beo_kitchen_plans (id, event_id, food_required, menus) values ($1, $2, false, $3::jsonb)", [randomUUID(), id, JSON.stringify(menus)]);
      assert.equal((await viewOf(id))!.kitchen_plan.adults_mode, expected, `no food: ${JSON.stringify(menus)}`);
    }
  });

  await check("2. the POS's view publishes the programme rows: time, name, outside company, in time order, a hidden row left out", async () => {
    const id = await party("programme", true, true);
    const none = await party("no programme", true, true);
    const acts = [
      { id: randomUUID(), name: "ZZ TEST Magician", time: "15:00", outside: true },
      { id: randomUUID(), name: "ZZ TEST Bubble show", time: "14:30", outside: false },
      { id: randomUUID(), name: "ZZ TEST Face painting", time: null, outside: false },
      { id: randomUUID(), name: "ZZ TEST Hidden piñata", time: "16:00", outside: false },
      { id: randomUUID(), name: "  ", time: " 9:05 ", outside: false },
      { id: randomUUID(), name: "ZZ TEST Not a time", time: "soon", outside: true },
      { id: randomUUID(), name: "ZZ TEST Seconds", time: "15:00:30", outside: false },
      { id: randomUUID(), name: "ZZ TEST Past midnight", time: "24:10", outside: false },
      // Digits that are not 0 to 9 (Thai, full width): no time, as the BEO's clock reads them, and
      // never a cast that fails the whole read of a day's parties on a database whose regex digit
      // class takes them (an ICU locale).
      { id: randomUUID(), name: "ZZ TEST Thai digits", time: "๑๕:๐๐", outside: false },
      { id: randomUUID(), name: "ZZ TEST Full width", time: "１５:３０", outside: false },
    ];
    for (const [sort, a] of acts.entries()) {
      await q("insert into beo_entertainment_items (id, event_id, tenant_id, custom_name, start_time, outside_company, sort_order) values ($1, $2, $3, $4, $5, $6, $7)", [
        a.id, id, tenant, a.name, a.time, a.outside, sort,
      ]);
    }
    await q("update core_events set suppressed_timeline_sources = $2 where id = $1", [id, [`entertainment::${acts[3]!.id}`, "cake"]]);
    assert.deepEqual((await viewOf(id))!.programme, [
      { id: acts[4]!.id, time: "09:05", name: "Entertainment", outside_company: false },
      { id: acts[1]!.id, time: "14:30", name: "ZZ TEST Bubble show", outside_company: false },
      { id: acts[0]!.id, time: "15:00", name: "ZZ TEST Magician", outside_company: true },
      { id: acts[6]!.id, time: "15:00", name: "ZZ TEST Seconds", outside_company: false },
      { id: acts[2]!.id, time: null, name: "ZZ TEST Face painting", outside_company: false },
      { id: acts[5]!.id, time: null, name: "ZZ TEST Not a time", outside_company: true },
      { id: acts[7]!.id, time: null, name: "ZZ TEST Past midnight", outside_company: false },
      { id: acts[8]!.id, time: null, name: "ZZ TEST Thai digits", outside_company: false },
      { id: acts[9]!.id, time: null, name: "ZZ TEST Full width", outside_company: false },
    ]);
    // Each row's time is the BEO's own reading of it (`beoClockOf`, whose digits are 0 to 9).
    for (const row of (await viewOf(id))!.programme as Array<{ id: string; time: string | null }>) {
      assert.equal(row.time, beoClockOf(acts.find((a) => a.id === row.id)!.time)?.time ?? null, row.id);
    }
    // The view reads a clock with the digits 0 to 9 only, as the view of before does (`[0-9]`):
    // a regex `\d` follows the database's locale, and under ICU it takes other scripts' digits,
    // which the integer cast then refuses.
    const viewSql = readFileSync(join(APP_DIR, "migrations", "0065_otoapp_v_event_packages_adults_mode.sql"), "utf8");
    assert.doesNotMatch(viewSql, /\\d/, "no locale-dependent digit class in the view");
    assert.deepEqual((await viewOf(none))!.programme, [], "a party with no activity: an empty list");
  });

  await check("3. nothing else the view publishes moves: every other column and key reads as app migration 0060 gave it; the new column is the last", async () => {
    const before = readFileSync(join(APP_DIR, "migrations", "0060_beo_adult_serving_time.sql"), "utf8").replace(
      "CREATE OR REPLACE VIEW otoapp_v.event_packages",
      "CREATE OR REPLACE VIEW otoapp_v.zz_1097_before",
    );
    // 0065 itself, beside 0060: the view now in place is a later one (0068, SCRUM-1132, compared with 0065
    // by tests/beo-same-dish.check.ts), and this check holds 0065 to what it changed.
    const at0065 = readFileSync(join(APP_DIR, "migrations", "0065_otoapp_v_event_packages_adults_mode.sql"), "utf8").replace(
      "CREATE OR REPLACE VIEW otoapp_v.event_packages",
      "CREATE OR REPLACE VIEW otoapp_v.zz_1097_now",
    );
    const client = await pool.connect();
    try {
      await client.query("begin");
      await client.query(before);
      await client.query(at0065);
      const ids = (await client.query<{ id: string }>("select id::varchar as id from core_events where tenant_id = $1", [tenant])).rows.map((r) => r.id);
      assert.ok(ids.length > 40, "every party of this check");
      const now = (
        await client.query(
          `select event_id, (to_jsonb(v) - 'programme') || jsonb_build_object('kitchen_plan', v.kitchen_plan - 'adults_mode') as held
             from otoapp_v.zz_1097_now v where event_id = any($1) order by event_id`,
          [ids],
        )
      ).rows;
      const old = (await client.query("select event_id, to_jsonb(o) as held from otoapp_v.zz_1097_before o where event_id = any($1) order by event_id", [ids])).rows;
      assert.equal(now.length, old.length);
      assert.ok(now.length > 40, "the view has every party");
      assert.deepEqual(now, old);
      const columnsOf = async (view: string) =>
        (await client.query<{ attname: string; typ: string }>("select attname, format_type(atttypid, atttypmod) as typ from pg_attribute where attrelid = $1::regclass and attnum > 0 and not attisdropped order by attnum", [view])).rows;
      assert.deepEqual(await columnsOf("otoapp_v.zz_1097_now"), [...(await columnsOf("otoapp_v.zz_1097_before")), { attname: "programme", typ: "jsonb" }]);
      assert.deepEqual(await columnsOf("otoapp_v.event_packages"), await columnsOf("otoapp_v.zz_1097_now"), "the view in place keeps 0065's columns, in order");
    } finally {
      await client.query("rollback");
      client.release();
    }
  });

  console.log(`beo-adults-view.check: ${checks} checks passed`);
} finally {
  await pool.end();
}
process.exit(checks === 3 ? 0 : 1);

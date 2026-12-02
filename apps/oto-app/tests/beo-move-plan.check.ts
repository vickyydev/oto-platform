// seed: none: no database, no server, no browser. Not a Playwright file.
//
// SCRUM-1095 (BEO redesign story C, C1; BUILD_PLAN.md 2.1 and 4.4, D25): "Move all" moves the
// whole plan with the start (server/lib/beoMovePlan.ts, `movedPlanOf`), on the rows as stored:
//
//   1. every time of the invented "ZZ TEST Mila turns 6" moves by +60 min: setup ready, the kids'
//      and the adults' food times, each dish's and drink's own serving time, the bar, the cake,
//      an old service block, each activity; the counts say how many; nothing else of a line or a
//      plan changes (a dish's name, count, group and every other key stay);
//   2. an empty time stays empty; a time that is no clock time stays as it was; an older plan's
//      list kept only in its older copy moves there; the slips time is never in the plan;
//   3. a move back (−30 min) moves every time the other way;
//   4. a move that would carry a time past midnight answers the first such time and nothing to
//      write; so does one before 00:00;
//   5. a serving time's key of before ("kids_food::13:00") moves with its time; a stable key
//      ("kids_food::grp:dessert"), a made row's key and an activity's are kept.
//
// Run from apps/oto-app: npx tsx tests/beo-move-plan.check.ts
import assert from "node:assert/strict";

const { movedPlanOf, movedKeyOf, timesMovedOf } = await import("../server/lib/beoMovePlan");

let checks = 0;
const failed: string[] = [];
const check = async (title: string, fn: () => void | Promise<void>) => {
  try {
    await fn();
    checks += 1;
    console.log(`  ok  ${title}`);
  } catch (error) {
    failed.push(title);
    console.log(`  FAIL ${title}\n${error instanceof Error ? error.message : String(error)}`);
  }
};

const mila = () => ({
  kitchenPlan: {
    cakeTime: "16:00",
    serviceSchedule: [{ label: "ZZ TEST snack round", time: "15:15", items: [] }],
    menus: {
      kidsFoodTime: "14:45",
      adultsFoodTime: "15:30",
      adultsMode: "own",
      adultsDiffer: true,
      kids: [
        { id: "k1", itemName: "Margherita", quantity: 2, source: "set_menu", groupId: "g1", notes: "(Pizza 1)" },
        { id: "k2", itemName: "ZZ TEST Brownie", quantity: 12, serviceTime: "16:15", serviceGroup: "Dessert", price: 0 },
      ],
      adults: [{ id: "a1", itemName: "Pad Thai", quantity: 4, serviceTime: "15:45" }],
    },
    simplifiedMenus: null,
  },
  barPlan: { serviceTime: "14:30", items: [{ id: "b1", itemName: "Orange juice", quantity: 12 }, { id: "b2", itemName: "Coffee", quantity: 4, serviceTime: "15:30" }] },
  setupPlan: { setupTasks: { readyBy: "13:30", responsible: "ZZ TEST Host A", simplifiedTasks: [{ id: "t1", itemLabel: "Table cloth" }] } },
  activities: [
    { id: "act-1", startTime: "15:00", customName: "Magician" },
    { id: "act-2", startTime: null, customName: "ZZ TEST free play" },
  ],
  hiddenKeys: ["party_end"],
});

await check("1. Move all +60: every time of the plan moves, and nothing else of a line or a plan changes", () => {
  const moved = movedPlanOf(mila(), 60);
  assert.equal(moved.pastMidnight, null);
  const menus = moved.kitchenPlan!.menus as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any -- the stored JSON is read untyped
  assert.equal(menus.kidsFoodTime, "15:45");
  assert.equal(menus.adultsFoodTime, "16:30");
  assert.deepEqual(menus.kids[0], { id: "k1", itemName: "Margherita", quantity: 2, source: "set_menu", groupId: "g1", notes: "(Pizza 1)" }, "a dish served with its menu has no time of its own to move");
  assert.deepEqual(menus.kids[1], { id: "k2", itemName: "ZZ TEST Brownie", quantity: 12, serviceTime: "17:15", serviceGroup: "Dessert", price: 0 }, "the group stays; only the time moves");
  assert.equal(menus.adults[0].serviceTime, "16:45");
  assert.equal(menus.adultsMode, "own", "the adults' mode is kept");
  assert.equal(menus.adultsDiffer, true);
  assert.equal(moved.kitchenPlan!.cakeTime, "17:00");
  assert.deepEqual(moved.kitchenPlan!.serviceSchedule, [{ label: "ZZ TEST snack round", time: "16:15", items: [] }]);
  assert.equal(moved.barPlan!.serviceTime, "15:30");
  assert.deepEqual(moved.barPlan!.items, [{ id: "b1", itemName: "Orange juice", quantity: 12 }, { id: "b2", itemName: "Coffee", quantity: 4, serviceTime: "16:30" }]);
  assert.deepEqual(moved.setupPlan!.setupTasks, { readyBy: "14:30", responsible: "ZZ TEST Host A", simplifiedTasks: [{ id: "t1", itemLabel: "Table cloth" }] });
  assert.deepEqual(moved.activities, [{ id: "act-1", startTime: "16:00" }], "an activity with no time is not given one");
  assert.equal(moved.hiddenKeys, null, "no hidden key names a time");
  assert.deepEqual(moved.counts, { menuTimes: 2, dishTimes: 2, barTimes: 1, drinkTimes: 1, cakeTimes: 1, setupTimes: 1, serviceBlocks: 1, activities: 1 });
  assert.equal(timesMovedOf(moved.counts), 10);
});

await check("2. empty and unreadable times stay as they were; an older plan's list moves in its older copy; no slips time", () => {
  const plan = mila();
  plan.kitchenPlan.cakeTime = null as unknown as string;
  (plan.kitchenPlan.menus as Record<string, unknown>).adultsFoodTime = "";
  (plan.kitchenPlan.menus as Record<string, unknown>).kidsFoodTime = "after the games";
  delete (plan.kitchenPlan.menus as Record<string, unknown>).kids;
  plan.kitchenPlan.simplifiedMenus = { kids: [{ itemName: "ZZ TEST Nuggets", quantity: 12, serviceTime: "14:15" }] } as unknown as null;
  const moved = movedPlanOf(plan, 60);
  const menus = moved.kitchenPlan!.menus as Record<string, unknown>;
  assert.equal(moved.kitchenPlan!.cakeTime, null);
  assert.equal(menus.adultsFoodTime, "");
  assert.equal(menus.kidsFoodTime, "after the games");
  assert.equal("kids" in menus, false, "a list the plan's menus never held is not made");
  assert.deepEqual((moved.kitchenPlan!.simplifiedMenus as Record<string, unknown>).kids, [{ itemName: "ZZ TEST Nuggets", quantity: 12, serviceTime: "15:15" }]);
  assert.equal(JSON.stringify(moved).includes("slips"), false);
  // A party with nothing planned moves nothing.
  const bare = movedPlanOf({ kitchenPlan: null, barPlan: null, setupPlan: null, activities: [], hiddenKeys: [] }, 60);
  assert.deepEqual([bare.kitchenPlan, bare.barPlan, bare.setupPlan, bare.activities, bare.hiddenKeys, bare.pastMidnight], [null, null, null, [], null, null]);
  assert.equal(timesMovedOf(bare.counts), 0);
  // An older setup plan (a list of tasks, its offsets from the start): nothing of its own to move.
  assert.equal(movedPlanOf({ ...bare, setupPlan: { setupTasks: [{ id: "t1" }] }, kitchenPlan: null, barPlan: null, activities: [], hiddenKeys: [] }, 60).setupPlan, null);
});

await check("3. a move back (−30 min) moves every time the other way", () => {
  const moved = movedPlanOf(mila(), -30);
  const menus = moved.kitchenPlan!.menus as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any -- the stored JSON is read untyped
  assert.deepEqual(
    [menus.kidsFoodTime, menus.adultsFoodTime, menus.kids[1].serviceTime, menus.adults[0].serviceTime, moved.kitchenPlan!.cakeTime, moved.barPlan!.serviceTime, (moved.setupPlan!.setupTasks as { readyBy: string }).readyBy, moved.activities[0]!.startTime],
    ["14:15", "15:00", "15:45", "15:15", "15:30", "14:00", "13:00", "14:30"],
  );
});

await check("4. a time carried past midnight is answered, the first one, with nothing to write", () => {
  const late = mila();
  late.activities[0]!.startTime = "23:30";
  const moved = movedPlanOf(late, 60);
  assert.deepEqual(moved.pastMidnight, { what: "Magician", time: "23:30" });
  assert.deepEqual([moved.kitchenPlan, moved.barPlan, moved.setupPlan, moved.activities, moved.hiddenKeys], [null, null, null, [], null]);
  const early = movedPlanOf(mila(), -14 * 60);
  assert.deepEqual(early.pastMidnight, { what: "Setup ready", time: "13:30" }, "the time that would be before 00:00");
  // Exactly midnight is past it; 23:59 is not.
  const edge = mila();
  edge.kitchenPlan.cakeTime = "22:59";
  assert.equal(movedPlanOf({ ...edge, kitchenPlan: { ...edge.kitchenPlan, menus: {}, serviceSchedule: [] }, barPlan: null, setupPlan: null, activities: [] }, 60).pastMidnight, null);
  assert.deepEqual(movedPlanOf({ ...edge, kitchenPlan: { ...edge.kitchenPlan, menus: {}, serviceSchedule: [] }, barPlan: null, setupPlan: null, activities: [] }, 61).pastMidnight, { what: "The cake", time: "22:59" });
});

await check("5. a serving time's key of before moves with its time; every other key is kept; keys a move apart are moved in an order that never puts two on one key", async () => {
  assert.equal(movedKeyOf("kids_food::13:00", 60), "kids_food::14:00");
  assert.equal(movedKeyOf("bar_service::9:30", -30), "bar_service::09:00");
  assert.equal(movedKeyOf("adults_food::23:30", 60), null, "past midnight");
  for (const key of ["kids_food::grp:dessert", "kids_food::line:k2", "kids_food", "cake", "party_end", "entertainment::act-1", "kitchen_service::0", "setup_task::1"]) {
    assert.equal(movedKeyOf(key, 60), key, key);
  }
  const plan = mila();
  plan.hiddenKeys = ["kids_food::16:15", "cake", "bar_service::grp:coffee"];
  assert.deepEqual(movedPlanOf(plan, 60).hiddenKeys, ["kids_food::17:15", "cake", "bar_service::grp:coffee"]);
  // The review of the lane: the words' key is unique per party, and each row is moved on its own, so two
  // keys of before a move apart ("13:00" and "14:00", +60) are moved in an order where no key takes
  // another's place before that one has moved on (else the Save failed on the database's rule).
  const { moveOrderOf } = await import("../server/lib/beoMovePlan");
  for (const minutes of [60, -60, 30]) {
    const rows = ["kids_food::13:00", "cake", "kids_food::14:00", "bar_service::14:30", "kids_food::12:00", "bar_service::15:00"].map((sourceKey, i) => ({ id: `w${i}`, sourceKey }));
    const held = new Map(rows.map((r) => [r.sourceKey, r.id]));
    for (const row of moveOrderOf(rows, minutes)) {
      const key = movedKeyOf(row.sourceKey, minutes);
      if (!key || key === row.sourceKey) continue;
      assert.equal(held.has(key), false, `${minutes}: ${row.sourceKey} → ${key} while ${key} is still held`);
      held.delete(row.sourceKey);
      held.set(key, row.id);
    }
    assert.equal(held.size, rows.length, "every row kept");
  }
});

if (failed.length > 0) {
  console.log(`\nbeo-move-plan.check: ${failed.length} failed: ${failed.join("; ")}`);
  process.exit(1);
}
console.log(`\nbeo-move-plan.check: ${checks} checks passed`);

// seed: none: no database, no server, no browser. Not a Playwright file.
//
// SCRUM-1096 (BEO redesign story D, its server part; BUILD_PLAN.md 2.2, D22 to D26): the
// programme as ONE list (shared/beoProgramme.ts) and the same-moment guard's word list
// (shared/beoSameMoment.ts):
//
//   1. the list of a full party (the invented "ZZ TEST Mila turns 6"): every row the BEO makes
//      and every activity in time order, "Party ends" from the end time (shown, never stored,
//      never ticked), the words added to a row, the outside company on an activity, a show on
//      the POS bill marking its activity;
//   2. an empty party (no times, nothing planned) and a party with only its start and end;
//   3. one row per moment: food and drinks at the same minute are one row, each stored row
//      keeping its own tick; the cake stays its own moment;
//   4. stable keys for a dish's own serving time (its group, or its line), a re-timed group
//      keeping its key; a party stored the old way (rows and hidden rows keyed by the time,
//      "kids_food::13:00") still finds its row's tick and its hidden state, in the one list
//      and in today's timeline (which reads exactly as before);
//   5. hide and show: a hidden row is listed apart, to be shown again;
//   6. an older typed row: shown, a likely repeat marked, the same words at the same minute
//      shown once as before; no row gets a time the BEO does not store;
//   7. the guard in English, Thai and Russian: "Birthday cake" at the cake's minute is the cake
//      moment; a name at another minute, or of another moment, is not; whole words only.
//
// Run from apps/oto-app: npx tsx tests/beo-programme.check.ts
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const {
  buildBeoProgramme,
  programmeHideKeys,
  programmeKeyLabel,
  programmeMomentRows,
  programmeRowLine,
  programmeWordKeys,
  PARTY_END_KEY,
  PROGRAMME_DRINKS,
  STEP_PARTY_ENDS,
} = await import("../shared/beoProgramme");
const { buildBeoTimeline, beoTimedMadeSteps, STEP_KIDS_MENU, STEP_DRINKS, STEP_CAKE, STEP_GUESTS_ARRIVE, STEP_SETUP_READY, STEP_ADULTS_MENU } = await import("../shared/beoTimeline");
const { namesMoment, sameMomentOf, momentOfKey, SAME_MOMENT_WORDS, SAME_MOMENT_KEYS } = await import("../shared/beoSameMoment");
type Source = import("../shared/beoProgramme").BeoProgrammeSource;
type Programme = import("../shared/beoProgramme").BeoProgramme;

let checks = 0;
const failed: string[] = [];
const check = async (title: string, fn: () => Promise<void> | void) => {
  try {
    await fn();
    checks += 1;
    console.log(`  ok  ${title}`);
  } catch (error) {
    failed.push(title);
    console.log(`  FAIL  ${title}\n${error instanceof Error ? error.stack ?? error.message : String(error)}`);
  }
};

const line = (itemName: string, over: Record<string, unknown> = {}) => ({ id: randomUUID(), itemName, quantity: 1, notes: "", ...over });
const kitchen = (menus: Record<string, unknown> = {}, over: Record<string, unknown> = {}) => ({
  foodRequired: true,
  cakeMode: "NONE",
  cakeTime: null,
  cakeNotes: null,
  cakeQuantity: 1,
  serviceSchedule: [],
  menus: { kids: [], adults: [], adultsDiffer: false, kidsFoodTime: "", adultsFoodTime: "", ...menus },
  ...over,
});
const stored = (sourceKey: string, ticked = false) => ({ id: randomUUID(), label: "stored", offsetFromStartMinutes: 0, isSystemGenerated: true, sourceKey, isCompleted: ticked, sortOrder: 0, assignedToType: "PARTY_HOST" });
const typed = (label: string, offset: number) => ({ id: randomUUID(), label, offsetFromStartMinutes: offset, isSystemGenerated: false, sourceKey: null, isCompleted: false, sortOrder: 0, assignedToType: "PARTY_HOST" });
const at = (p: Programme) => p.rows.map((r) => [r.time, r.label] as const);

// The invented party of the approved board (C-Programme): 12 Dec, 14:00 to 17:00.
const magician = randomUUID();
const bubbles = randomUUID();
const mila = (over: Partial<Source> = {}): Source => ({
  startTime: "14:00",
  endTime: "17:00",
  setupPlan: { setupRequired: true, setupTasks: { readyBy: "13:30", simplifiedTasks: [] } },
  kitchenPlan: kitchen(
    { kids: [line("ZZ Margherita", { quantity: 2 })], kidsFoodTime: "14:45", adults: [line("ZZ Pad Thai", { quantity: 4 })], adultsDiffer: true, adultsMode: "own", adultsFoodTime: "15:30" },
    { cakeMode: "EXTERNAL", cakeTime: "16:00", cakeNotes: "Candles" },
  ),
  barPlan: { serviceTime: "14:30", items: [line("ZZ Lemonade", { quantity: 6 })] },
  activities: [
    { id: magician, customName: "Magician", startTime: "15:00", people: ["ZZ Nok", "2 × Animator"], person: "ZZ Nok, 2 × Animator", notes: "ZZ TEST photo after", outsideCompany: true },
    { id: bubbles, customName: "ZZ TEST Bubble Show", startTime: "15:45", people: [], person: null, outsideCompany: false },
  ],
  stepWords: [{ sourceKey: "guests_arrive", words: "photo zone, free play" }],
  billedShows: [{ id: randomUUID(), name: "ZZ TEST Bubble Show", billable: true }],
  ...over,
});

// ── 1. A full party ─────────────────────────────────────────────────────────

await check("a full party: one list in time order, every row the BEO makes and every activity, Party ends last", () => {
  const p = buildBeoProgramme(mila());
  assert.deepEqual(at(p), [
    ["13:30", STEP_SETUP_READY],
    ["14:00", STEP_GUESTS_ARRIVE],
    ["14:30", PROGRAMME_DRINKS],
    ["14:45", STEP_KIDS_MENU],
    ["15:00", "Magician"],
    ["15:30", STEP_ADULTS_MENU],
    ["15:45", "ZZ TEST Bubble Show"],
    ["16:00", STEP_CAKE],
    ["17:00", STEP_PARTY_ENDS],
  ]);
  assert.deepEqual(p.rows.map((r) => r.origin), ["beo", "beo", "beo", "beo", "activity", "beo", "activity", "beo", "beo"]);
  assert.deepEqual(p.hidden, []);
  assert.deepEqual(p.untimed, []);
});

await check("Party ends: from the end time, shown, never stored and never ticked (the end time stores no step, SCRUM-1027)", () => {
  const p = buildBeoProgramme(mila());
  const end = p.rows.find((r) => r.key === PARTY_END_KEY)!;
  assert.deepEqual([end.time, end.label, end.kind, end.timeFrom, end.ticks, end.isCompleted], ["17:00", STEP_PARTY_ENDS, "party", "event", [], false]);
  assert.equal(beoTimedMadeSteps(mila()).some((s) => s.key === PARTY_END_KEY), false, "the generator stores no row for it");
  assert.equal(buildBeoProgramme({ ...mila(), endTime: null }).rows.some((r) => r.key === PARTY_END_KEY), false, "no end time, no row");
  // An activity at the end minute comes before it.
  const late = buildBeoProgramme(mila({ activities: [{ id: randomUUID(), customName: "ZZ TEST goodbye bags", startTime: "17:00" }] }));
  assert.deepEqual(late.rows.slice(-2).map((r) => r.label), ["ZZ TEST goodbye bags", STEP_PARTY_ENDS]);
});

await check("words on a row the BEO makes; an activity's note, its people and the outside company; a show on the POS bill marks its activity", () => {
  const p = buildBeoProgramme(mila());
  const arrive = p.rows.find((r) => r.key === "guests_arrive")!;
  assert.equal(arrive.words, "photo zone, free play");
  assert.equal(programmeRowLine(arrive), "Guests arrive · photo zone, free play");
  assert.equal(arrive.timeFrom, "event");
  const show = p.rows.find((r) => r.label === "Magician")!;
  assert.deepEqual([show.key, show.origin, show.outsideCompany, show.words, show.people, show.timeFrom], [`entertainment::${magician}`, "activity", true, "ZZ TEST photo after", ["ZZ Nok", "2 × Animator"], "activity"]);
  assert.deepEqual(show.activity && [show.activity.id, show.activity.name, show.activity.time, show.activity.outsideCompany], [magician, "Magician", "15:00", true]);
  assert.equal(programmeRowLine(show), "Magician · ZZ TEST photo after · Outside company · ZZ Nok, 2 × Animator");
  assert.equal(show.billedShow, null, "an activity added by hand is never charged (D26 B)");
  const billed = p.rows.find((r) => r.label === "ZZ TEST Bubble Show")!;
  assert.deepEqual(billed.billedShow && [billed.billedShow.name, billed.billedShow.billable], ["ZZ TEST Bubble Show", true]);
  const cake = p.rows.find((r) => r.key === "cake")!;
  assert.deepEqual([cake.detail, cake.timeFrom], ["Own cake: Candles", "food"]);
  assert.equal(p.rows.find((r) => r.key === "bar_service")!.timeFrom, "food");
  assert.equal(p.rows.find((r) => r.key === "setup_ready")!.timeFrom, "food");
});

await check("a show on the POS bill with no activity of its name is listed with no time; nothing invents one", () => {
  const p = buildBeoProgramme(mila({ billedShows: [{ id: "s1", name: "ZZ TEST Foam Party", billable: true }] }));
  const show = p.untimed.find((r) => r.origin === "billed_show")!;
  assert.deepEqual([show.key, show.label, show.time, show.home, show.ticks], ["show:s1", "ZZ TEST Foam Party", null, "entertainment", []]);
  assert.equal(p.rows.some((r) => r.label === "ZZ TEST Foam Party"), false);
});

// ── 2. An empty party ───────────────────────────────────────────────────────

await check("an empty party: no times, nothing planned, an empty list; with only its start and end: Guests arrive and Party ends", () => {
  assert.deepEqual(buildBeoProgramme({}), { rows: [], hidden: [], untimed: [] });
  assert.deepEqual(buildBeoProgramme({ startTime: null, endTime: null, kitchenPlan: null, barPlan: null, setupPlan: null, activities: [], rows: [] }), { rows: [], hidden: [], untimed: [] });
  const bare = buildBeoProgramme({ startTime: "10:00", endTime: "12:00" });
  assert.deepEqual(at(bare), [["10:00", STEP_GUESTS_ARRIVE], ["12:00", STEP_PARTY_ENDS]]);
});

await check("no row is given a time the BEO does not store: the menu with no time, an activity with no time, a typed row on a party with no start", () => {
  const p = buildBeoProgramme({
    startTime: null,
    kitchenPlan: kitchen({ kids: [line("ZZ Pizza")] }),
    activities: [{ id: "a1", customName: "ZZ TEST Face painting", startTime: null }],
    rows: [typed("ZZ TEST pinata", 30)],
  });
  assert.deepEqual(p.rows, []);
  assert.deepEqual(p.untimed.map((r) => [r.key, r.home, r.time]), [["kids_food", "kitchen", null], ["entertainment::a1", "entertainment", null], [`row:${p.untimed[2]!.ticks[0]!.rowId}`, "timeline", null]]);
});

// ── 3. One row per moment ───────────────────────────────────────────────────

await check("food and drinks at the same minute are one row; each stored row keeps its own tick; the cake stays its own moment", () => {
  const src = mila({
    kitchenPlan: kitchen(
      { kids: [line("ZZ Margherita")], kidsFoodTime: "14:30", adults: [line("ZZ Pad Thai")], adultsDiffer: true, adultsFoodTime: "15:30" },
      { cakeMode: "INTERNAL", cakeTime: "15:30" },
    ),
    barPlan: { serviceTime: "15:30", items: [line("ZZ Lemonade")] },
    rows: [stored("adults_food", true), stored("bar_service", false)],
    stepWords: [{ sourceKey: "adults_food", words: "ZZ TEST at the long table" }],
  });
  const p = buildBeoProgramme(src);
  const food = p.rows.filter((r) => r.time === "15:30");
  assert.deepEqual(food.map((r) => r.label), ["Food and drinks: adults' menu, bar", STEP_CAKE]);
  const joined = food[0]!;
  assert.deepEqual(joined.keys, ["adults_food", "bar_service"]);
  assert.deepEqual(joined.ticks.map((t) => [t.key, t.isCompleted]), [["adults_food", true], ["bar_service", false]]);
  assert.equal(joined.isCompleted, false, "done when every stored row is ticked");
  assert.equal(joined.words, "ZZ TEST at the long table");
  // Each key's own row, so a window reads and adds words key by key (D4), and a record names the row hidden.
  assert.deepEqual(joined.members.map((m) => [m.key, m.label, m.words]), [["adults_food", STEP_ADULTS_MENU, "ZZ TEST at the long table"], ["bar_service", PROGRAMME_DRINKS, null]]);
  assert.deepEqual([programmeKeyLabel(p, "bar_service"), programmeKeyLabel(p, "adults_food"), programmeKeyLabel(p, "setup_task::9")], [PROGRAMME_DRINKS, STEP_ADULTS_MENU, null]);
  assert.deepEqual(p.rows.find((r) => r.time === "14:30")!.label, STEP_KIDS_MENU, "alone at its minute: its own words");
  // Two menus at one minute with no drinks: "Food: …".
  const both = buildBeoProgramme({ startTime: "14:00", kitchenPlan: kitchen({ kids: [line("ZZ Pizza")], kidsFoodTime: "15:00", adults: [line("ZZ Salad")], adultsDiffer: true, adultsFoodTime: "15:00" }) });
  assert.deepEqual(both.rows.map((r) => r.label), [STEP_GUESTS_ARRIVE, "Food: kids' menu, adults' menu"]);
  // Today's timeline still shows each step on its own (nothing a user sees changes in this story).
  assert.deepEqual(buildBeoTimeline(src).steps.filter((s) => s.time === "15:30").map((s) => s.label), [STEP_ADULTS_MENU, STEP_DRINKS, STEP_CAKE]);
});

await check("a dish's own serving time at another menu's minute joins it: \"Food: kids' menu (ZZ Dessert), adults' menu\"", () => {
  const p = buildBeoProgramme({
    startTime: "14:00",
    kitchenPlan: kitchen({
      kids: [line("ZZ Pizza"), line("ZZ Waffles", { serviceTime: "15:30", serviceGroup: "ZZ Dessert" })],
      kidsFoodTime: "14:30",
      adults: [line("ZZ Salad")],
      adultsDiffer: true,
      adultsFoodTime: "15:30",
    }),
  });
  const row = p.rows.find((r) => r.time === "15:30")!;
  assert.equal(row.label, "Food: kids' menu (ZZ Dessert), adults' menu");
  assert.deepEqual(row.keys, ["kids_food::grp:zz dessert", "adults_food"]);
});

// ── 4. Stable keys, and parties stored the old way ──────────────────────────

await check("a dish's own time is keyed by its group, or with no group by its line; a re-timed group keeps its key", () => {
  const waffles = line("ZZ Waffles", { serviceTime: "16:30", serviceGroup: "  ZZ  Dessert " });
  const fries = line("ZZ Fries", { serviceTime: "15:15" });
  const src = (dessertAt: string): Source => ({ startTime: "14:00", kitchenPlan: kitchen({ kids: [line("ZZ Pizza"), { ...waffles, serviceTime: dessertAt }, fries], kidsFoodTime: "14:30" }) });
  const keys = (p: Programme) => p.rows.filter((r) => r.kind === "food").map((r) => [r.time, r.key]);
  assert.deepEqual(keys(buildBeoProgramme(src("16:30"))), [["14:30", "kids_food"], ["15:15", `kids_food::line:${fries.id}`], ["16:30", "kids_food::grp:zz dessert"]]);
  assert.deepEqual(keys(buildBeoProgramme(src("16:45"))), [["14:30", "kids_food"], ["15:15", `kids_food::line:${fries.id}`], ["16:45", "kids_food::grp:zz dessert"]], "the group moved, its key did not");
  // The generator stores the same stable keys, and keeps the time's key of before beside them.
  const made = beoTimedMadeSteps(src("16:30")).filter((s) => s.key.startsWith("kids_food::"));
  assert.deepEqual(made.map((s) => [s.key, s.legacyKey]), [[`kids_food::line:${fries.id}`, "kids_food::15:15"], ["kids_food::grp:zz dessert", "kids_food::16:30"]]);
  // A group stored at two times (nothing older enforced one): one key each, the second by its time.
  const split = buildBeoProgramme({ startTime: "14:00", kitchenPlan: kitchen({ kids: [line("ZZ A", { serviceTime: "15:00", serviceGroup: "ZZ Dessert" }), line("ZZ B", { serviceTime: "16:00", serviceGroup: "ZZ Dessert" })], kidsFoodTime: "14:30" }) });
  assert.deepEqual(split.rows.filter((r) => r.kind === "food").map((r) => r.key), ["kids_food", "kids_food::grp:zz dessert", "kids_food::16:00"]);
  // The bar and the adults' own list alike.
  const bar = buildBeoProgramme({ startTime: "14:00", barPlan: { serviceTime: "14:30", items: [line("ZZ Mors"), line("ZZ Coffee", { serviceTime: "16:00", serviceGroup: "ZZ Coffee & tea" })] } });
  assert.deepEqual(bar.rows.filter((r) => r.kind === "food").map((r) => [r.key, r.label, r.detail]), [["bar_service", PROGRAMME_DRINKS, null], ["bar_service::grp:zz coffee & tea", PROGRAMME_DRINKS, "ZZ Coffee & tea"]]);
});

await check("a party stored the old way: a row and a hidden row keyed by the time (\"kids_food::13:00\") still find their tick and their hidden state, in the one list and in today's timeline", () => {
  const skewers = line("ZZ Skewers", { serviceTime: "13:00", serviceGroup: "ZZ Dessert" });
  const coffee = line("ZZ Coffee", { serviceTime: "13:30" });
  const src: Source = {
    startTime: "11:00",
    endTime: "14:00",
    kitchenPlan: kitchen({ kids: [line("ZZ Pizza"), skewers], kidsFoodTime: "11:30" }),
    barPlan: { serviceTime: "11:30", items: [line("ZZ Mors"), coffee] },
    suppressedSources: ["bar_service::13:30"],
    rows: [stored("kids_food::13:00", true)],
  };
  const p = buildBeoProgramme(src);
  const dessert = p.rows.find((r) => r.time === "13:00")!;
  assert.deepEqual([dessert.key, dessert.isCompleted, dessert.ticks[0]!.rowId !== null], ["kids_food::grp:zz dessert", true, true], "the Day-of tick under the old key is found");
  assert.equal(p.rows.some((r) => r.time === "13:30"), false, "hidden under the old key: still hidden");
  assert.deepEqual(p.hidden.map((r) => r.key), [`bar_service::line:${coffee.id}`]);
  // Today's timeline reads as it did: the same steps, labels and ticks; only the keys are the stable ones.
  const t = buildBeoTimeline(src);
  assert.deepEqual(t.steps.map((s) => [s.time, s.label, s.detail, s.isCompleted]), [
    ["11:00", STEP_GUESTS_ARRIVE, null, false],
    ["11:30", STEP_KIDS_MENU, null, false],
    ["11:30", STEP_DRINKS, null, false],
    ["13:00", STEP_KIDS_MENU, "ZZ Dessert", true],
  ]);
  assert.equal(t.steps.find((s) => s.time === "13:00")!.key, "kids_food::grp:zz dessert");
});

await check("a group at the minute keys its row before a dish with no group, whatever the list's order: that dish moved away leaves the group's tick and words where they are", () => {
  const fries = line("ZZ Fries", { serviceTime: "15:30" });
  const waffles = line("ZZ Waffles", { serviceTime: "15:30", serviceGroup: "ZZ Dessert" });
  const src = (friesAt: string): Source => ({
    startTime: "14:00",
    kitchenPlan: kitchen({ kids: [line("ZZ Pizza"), { ...fries, serviceTime: friesAt }, waffles], kidsFoodTime: "14:30" }),
    rows: [stored("kids_food::grp:zz dessert", true)],
    stepWords: [{ sourceKey: "kids_food::grp:zz dessert", words: "ZZ TEST at the long table" }],
  });
  const together = buildBeoProgramme(src("15:30")).rows.find((r) => r.time === "15:30")!;
  assert.deepEqual([together.key, together.isCompleted, together.words], ["kids_food::grp:zz dessert", true, "ZZ TEST at the long table"], "the fries listed first do not take the dessert's row");
  const apart = buildBeoProgramme(src("16:15"));
  const dessert = apart.rows.find((r) => r.time === "15:30")!;
  const moved = apart.rows.find((r) => r.time === "16:15")!;
  assert.deepEqual([dessert.key, dessert.isCompleted, dessert.words], ["kids_food::grp:zz dessert", true, "ZZ TEST at the long table"], "the dessert keeps its tick and its words");
  assert.deepEqual([moved.key, moved.isCompleted, moved.words], [`kids_food::line:${fries.id}`, false, null], "the fries' new minute starts with no tick and no words");
  assert.equal(buildBeoTimeline(src("16:15")).steps.find((s) => s.time === "15:30")!.isCompleted, true, "today's timeline alike");
  // A dish of before with no id does not take the key either while a dish with one is served then.
  const idless = buildBeoProgramme({ startTime: "14:00", kitchenPlan: kitchen({ kids: [{ itemName: "ZZ Old", quantity: 1, serviceTime: "15:00" }, { ...fries, serviceTime: "15:00" }], kidsFoodTime: "14:30" }) });
  assert.equal(idless.rows.find((r) => r.time === "15:00")!.key, `kids_food::line:${fries.id}`);
});

await check("a line of before with neither a group nor an id keeps the time's key", () => {
  const src: Source = { startTime: "14:00", kitchenPlan: kitchen({ kids: [{ itemName: "ZZ Old", quantity: 1, serviceTime: "15:00" }], kidsFoodTime: "14:30" }) };
  assert.equal(buildBeoProgramme(src).rows.find((r) => r.time === "15:00")!.key, "kids_food::15:00");
});

// ── 5. Hide and show ────────────────────────────────────────────────────────

await check("a hidden row is listed apart (shown again from there); the keys words and hiding may name", () => {
  const p = buildBeoProgramme(mila({ suppressedSources: ["cake", PARTY_END_KEY] }));
  assert.equal(p.rows.some((r) => r.key === "cake" || r.key === PARTY_END_KEY), false);
  assert.deepEqual(p.hidden.map((r) => r.key), ["cake", PARTY_END_KEY]);
  const words = programmeWordKeys(p);
  for (const key of ["setup_ready", "guests_arrive", "bar_service", "kids_food", "adults_food", "cake", PARTY_END_KEY]) assert.ok(words.has(key), key);
  assert.equal(words.has(`entertainment::${magician}`), false, "an activity keeps its own note");
  const hide = programmeHideKeys(p);
  assert.ok(hide.has(`entertainment::${magician}`) && hide.has("cake") && hide.has("kids_food"));
  // A row with no time hidden is listed with the hidden too, to be shown again.
  const untimed = buildBeoProgramme({ startTime: "14:00", kitchenPlan: kitchen({ kids: [line("ZZ Pizza")] }), suppressedSources: ["kids_food"] });
  assert.deepEqual([untimed.hidden.map((r) => r.key), untimed.untimed], [["kids_food"], []]);
});

// ── 6. Older typed rows ─────────────────────────────────────────────────────

await check("an older typed row is shown; one that reads like a row the BEO makes at its minute is marked a likely repeat; the same words at the same minute are shown once, as before", () => {
  const p = buildBeoProgramme(mila({
    rows: [
      typed("ZZ TEST Birthday cake and song", 120), // 16:00, the cake's minute
      typed("Cake moment", 120), // the same words as the BEO's row: shown once
      typed("Drinks Service", 30), // the BEO's own words for the bar, as the timeline of before compared: shown once
      // SCRUM-1096 (review): the list's own words for the bar were not compared before, so an older
      // typed "Drinks" was shown (and ticked) on the Day-of view: it stays, marked (BUILD_PLAN 1.2, D24 A).
      typed("Drinks", 30),
      typed("ZZ TEST Pinata", 90), // 15:30, the adults' minute: no repeat
    ],
  }));
  const typedRows = p.rows.filter((r) => r.origin === "typed");
  assert.deepEqual(typedRows.map((r) => [r.time, r.label, r.repeatOf?.key ?? null]), [
    ["16:00", "ZZ TEST Birthday cake and song", "cake"],
    ["14:30", "Drinks", "bar_service"],
    ["15:30", "ZZ TEST Pinata", null],
  ].sort((a, b) => String(a[0]).localeCompare(String(b[0]))));
  assert.deepEqual(typedRows.find((r) => r.repeatOf?.key === "cake")!.repeatOf, { key: "cake", label: STEP_CAKE });
  assert.deepEqual(typedRows.find((r) => r.label === "Drinks")!.repeatOf, { key: "bar_service", label: PROGRAMME_DRINKS });
  assert.equal(typedRows[0]!.ticks[0]!.key.startsWith("row:"), true, "its tick is its stored row's");
});

// ── 7. The guard in English, Thai and Russian ───────────────────────────────

await check("the same moment in English, Thai and Russian: \"Birthday cake\", \"เค้กวันเกิด\" and \"Торт\" at 16:00 are the Cake moment", () => {
  const p = buildBeoProgramme(mila());
  const moments = programmeMomentRows(p);
  const sixteen = 16 * 60;
  for (const name of ["Birthday cake", "Birthday song and cake", "เค้กวันเกิด", "เป่าเทียน", "Торт", "Торт и свечи", "С днём рождения!"]) {
    const hit = sameMomentOf(name, sixteen, moments);
    assert.ok(hit, name);
    assert.deepEqual([hit.key, hit.row.label, hit.row.time], ["cake", STEP_CAKE, "16:00"], name);
  }
  assert.equal(sameMomentOf("Birthday cake", 15 * 60, moments), null, "another minute: its own activity");
  assert.equal(sameMomentOf("Magician", sixteen, moments), null, "another moment: its own activity");
  assert.equal(sameMomentOf("Birthday cake", null, moments), null, "no time: never the same moment");
});

await check("every moment has words in the three languages; whole words only; the drinks, the arrival, the end, the menus", () => {
  for (const key of SAME_MOMENT_KEYS) {
    const words = SAME_MOMENT_WORDS[key];
    assert.ok(words.en.length > 0 && words.th.length > 0 && words.ru.length > 0, key);
  }
  const p = buildBeoProgramme(mila());
  const moments = programmeMomentRows(p);
  const hit = (name: string, clock: string) => {
    const [h, m] = clock.split(":").map(Number);
    return sameMomentOf(name, h! * 60 + m!, moments)?.key ?? null;
  };
  assert.equal(hit("Drinks", "14:30"), "bar_service");
  assert.equal(hit("น้ำผลไม้และเครื่องดื่ม", "14:30"), "bar_service");
  assert.equal(hit("Напитки", "14:30"), "bar_service");
  assert.equal(hit("Barbie show", "14:30"), null, "\"bar\" is a whole word, never the start of another");
  assert.equal(hit("Guests arrival and welcome", "14:00"), "guests_arrive");
  assert.equal(hit("แขกมาถึง", "14:00"), "guests_arrive");
  assert.equal(hit("Встреча гостей", "14:00"), "guests_arrive");
  assert.equal(hit("Kids' menu", "14:45"), "kids_food");
  assert.equal(hit("อาหารเด็ก", "14:45"), "kids_food");
  assert.equal(hit("Детское меню", "14:45"), "kids_food");
  assert.equal(hit("Детская дискотека", "14:45"), null, "a kids' disco is not the kids' menu");
  assert.equal(hit("Adults' food", "15:30"), "adults_food");
  assert.equal(hit("Party ends, goodbye bags", "17:00"), PARTY_END_KEY);
  assert.equal(hit("จบงาน", "17:00"), PARTY_END_KEY);
  assert.equal(hit("Конец праздника", "17:00"), PARTY_END_KEY);
  assert.equal(hit("Setup and decoration", "13:30"), "setup_ready");
  assert.equal(namesMoment("Cakes for the table", "cake"), true, "a stem matches a word it begins");
  assert.equal(namesMoment("Pancake race", "cake"), false, "but not a word it ends");
});

await check("the Thai and Russian words keep up with the English: lunch, pizza, happy birthday, the candles, check in, goodbye; \"บาร์บี้\" (Barbie) is not the bar", () => {
  const moments = programmeMomentRows(buildBeoProgramme(mila()));
  const hit = (name: string, clock: string) => {
    const [h, m] = clock.split(":").map(Number);
    return sameMomentOf(name, h! * 60 + m!, moments)?.key ?? null;
  };
  for (const name of ["Lunch", "อาหารกลางวัน", "Обед", "Pizza time", "พิซซ่า", "Пицца"]) assert.equal(hit(name, "14:45"), "kids_food", name);
  for (const name of ["Happy birthday", "ร้องเพลงสุขสันต์วันเกิด", "С днём рождения", "Candles", "จุดเทียน", "Свечи"]) assert.equal(hit(name, "16:00"), "cake", name);
  for (const name of ["Check-in", "เช็คอินแขก", "Сбор гостей"]) assert.equal(hit(name, "14:00"), "guests_arrive", name);
  for (const name of ["Goodbye", "ลาก่อนเพื่อนๆ", "До свидания"]) assert.equal(hit(name, "17:00"), PARTY_END_KEY, name);
  for (const name of ["Bar", "บาร์", "บาร์เครื่องดื่ม", "Бар"]) assert.equal(hit(name, "14:30"), "bar_service", name);
  for (const name of ["Barbie show", "โชว์บาร์บี้", "ปาร์ตี้บาร์บีคิว", "Барби шоу", "Барбекю"]) assert.equal(hit(name, "14:30"), null, `${name}: not the bar`);
});

await check("in a joined food row the guard names the row it matches; a hidden row and a dish's own time are compared by their list's words", () => {
  const p = buildBeoProgramme(mila({ barPlan: { serviceTime: "15:30", items: [line("ZZ Lemonade")] } }));
  const moments = programmeMomentRows(p);
  const hit = sameMomentOf("Lemonade for everyone", 15 * 60 + 30, moments)!;
  assert.deepEqual([hit.key, hit.row.label], ["bar_service", "Food and drinks: adults' menu, bar"]);
  const hidden = buildBeoProgramme(mila({ suppressedSources: ["cake"] }));
  assert.equal(sameMomentOf("Birthday cake", 16 * 60, programmeMomentRows(hidden)), null, "a hidden row is no moment shown: the activity is its own");
  assert.equal(momentOfKey("kids_food::grp:zz dessert"), "kids_food");
  assert.equal(momentOfKey("bar_service::line:x"), "bar_service");
  assert.equal(momentOfKey("setup_task::0"), null);
  assert.equal(momentOfKey("entertainment::x"), null);
});

if (failed.length > 0) {
  console.log(`\nbeo-programme.check: ${failed.length} failed: ${failed.join("; ")}`);
  process.exit(1);
}
console.log(`\nbeo-programme.check: ${checks} checks passed`);

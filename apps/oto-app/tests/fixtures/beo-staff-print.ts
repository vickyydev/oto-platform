// SCRUM-1028 — ZZ TEST parties for the Staff BEO print (server/pdf.ts beoPdfHtml): no real
// family, no real number; the dish and drink names are menu words only. Read by
// tests/beo-staff-print.check.ts, and by a local render to a PDF and pictures.
import { buildBeoProgramme, type BeoProgrammeSource } from "../../shared/beoProgramme";
import type { BeoPdfData } from "../../server/pdf";

/** The print's own type of the menus wants a count on every line; a stored line may have none (it prints as 1). */
type Menus = NonNullable<NonNullable<BeoPdfData["kitchenPlan"]>["menus"]>;
/** A line as the BEO stores it. */
type Line = { id: string; itemName: string; quantity?: number; notes?: string; price?: number; included?: boolean; source?: string; productCode?: string; groupId?: string; serviceTime?: string; serviceGroup?: string };
let n = 0;
const id = () => `zz-1028-${++n}`;
export const set = (itemName: string, group: string, quantity?: number): Line => ({ id: id(), itemName, notes: `(${group})`, source: "set_menu", included: true, price: 0, groupId: `g-${group}`, ...(quantity === undefined ? {} : { quantity }) });
export const dish = (itemName: string, quantity?: number, over: Partial<Line> = {}): Line => ({ id: id(), itemName, source: "additional", included: false, ...(quantity === undefined ? {} : { quantity }), ...over });

/**
 * SCRUM-1098 (F2): the stored BEO's parts the programme, the one list, is built from, as the route
 * reads them (server/lib/beoProgrammeRead.ts); the print reads the list (shared/beoProgramme.ts).
 */
export function programmeOf(src: BeoProgrammeSource): Pick<BeoPdfData, "programme"> {
  return { programme: buildBeoProgramme(src) };
}

const kidsSet = [
  set("Hawaiian", "Pizza 1"),
  set("Margherita", "Pizza 2"),
  set("Pepperoni", "Pizza 3"),
  set("Fried rice", "Rice"),
  set("Fish fingers", "Fish"),
  set("French fries", "Sides", 3),
];
const kidsExtra = [
  dish("Fruit skewers", 2, { price: 120 }),
  dish("Vegetable sticks", 2, { price: 90, notes: "no dip" }),
  dish("Mini waffles"),
];
const adults = [
  dish("Smoked Salmon Pizza", 2, { price: 450 }),
  dish("Caesar salad", 3, { price: 220 }),
  dish("Chicken wings", undefined, { price: 180 }),
];
const acts = [
  { id: "act-1", customName: "ZZ TEST Bubble show", startTime: "12:00", person: "ZZ TEST Host Noi" },
  { id: "act-2", customName: "ZZ TEST Treasure hunt", startTime: "13:00", person: "ZZ TEST Floor team" },
  { id: "act-3", customName: "ZZ TEST Magic", startTime: null, person: null },
];
const bar = { serviceTime: "11:30", items: [
  { id: id(), itemName: "Mors", quantity: 2, source: "set_menu" },
  { id: id(), itemName: "Lemonade", quantity: 2, price: 90 },
  { id: id(), itemName: "Water" },
] };
const menus = { kids: [...kidsSet, ...kidsExtra], adults, adultsDiffer: true, kidsFoodTime: "11:30", adultsFoodTime: "12:15" };
const typedRow = { id: "row-1", label: "ZZ TEST Pinata", offsetFromStartMinutes: 150, isSystemGenerated: false, sourceKey: null, isCompleted: false, sortOrder: 1, assignedToType: "PARTY_HOST" };

/** A normal party: every part of the page filled once. */
export const normalParty: BeoPdfData = {
  eventTitle: "ZZ TEST Birthday Party",
  eventDate: "2099-12-05",
  startTime: "11:00",
  endTime: "14:00",
  status: "confirmed",
  childName: "ZZ TEST Child",
  kidTurningAge: 6,
  bookingName: "ZZ TEST Booking",
  parentName: "ZZ TEST Parent",
  whatsappPhone: "ZZ TEST WhatsApp",
  numChildren: 11,
  numAdults: 10,
  programName: "ZZ TEST Basic program",
  activities: "ZZ TEST games and dancing",
  decoration: "ZZ TEST unicorn balloons",
  locationText: "ZZ TEST Party Room A",
  allergiesNotes: "ZZ TEST: one child has a nut allergy",
  specialRequests: "ZZ TEST: Preordered food (฿7,290) agreed with the family",
  partyHost: { assignedName: "ZZ TEST Host Noi", backupName: "ZZ TEST Host Ben" },
  setupPlan: {
    readyBy: "10:00",
    responsible: "ZZ TEST Setup team",
    tasks: [{ itemLabel: "ZZ TEST Balloon arch", notes: "pink and gold" }, { itemLabel: "ZZ TEST Table cloths" }],
    notes: "ZZ TEST one long table for the kids",
  },
  kitchenPlan: {
    required: true,
    menus: menus as unknown as Menus,
    setMenuEnabled: true,
    setMenuTemplateName: "ZZ TEST Set Central",
    setMenuSelectionStatus: { isSubmitted: true, submittedAt: "2099-11-30T05:00:00.000Z" },
    cakeMode: "INTERNAL",
    cakeQuantity: 1,
    cakeTime: "13:30",
    cakeNotes: "Mix flavour",
    notes: "ZZ TEST kitchen note: pizzas cut in eight",
  },
  barPlan: bar,
  partyDetails: {
    packageName: "ZZ TEST Weekend Birthday",
    items: [
      { label: "ZZ TEST Kids' table", type: "included" },
      { label: "ZZ TEST Photo zone", type: "extra", notes: "PRO" },
    ],
    notes: "ZZ TEST POS note",
  },
  packageSnapshot: { packageName: "ZZ TEST Weekend Birthday", kidsIncluded: 10, adultsIncluded: 4, includedSummary: "play, basic program, cake (ice cream)" },
  branchName: "ZZ TEST Park",
  branchAddress: "ZZ TEST address",
  parkTimeZone: "Asia/Bangkok",
  printedAt: "2099-12-05T02:00:00.000Z",
  ...programmeOf({
    startTime: "11:00",
    endTime: "14:00",
    setupPlan: { setupRequired: true, setupTasks: { readyBy: "10:00", simplifiedTasks: [{ itemLabel: "ZZ TEST Balloon arch" }, { itemLabel: "ZZ TEST Table cloths" }] } },
    kitchenPlan: { foodRequired: true, menus, cakeMode: "INTERNAL", cakeTime: "13:30", cakeNotes: "Mix flavour", cakeQuantity: 1, serviceSchedule: [] },
    barPlan: bar,
    activities: acts,
    rows: [typedRow],
  }),
};

/** A long order: enough dishes, drinks, acts and notes for more than one page. */
export function longParty(): BeoPdfData {
  const many = (prefix: string, count: number, over: (i: number) => Partial<Line> = () => ({})) =>
    Array.from({ length: count }, (_, i) => dish(`${prefix} ${String(i + 1).padStart(2, "0")}`, (i % 4) + 1, over(i)));
  const longKids = [...kidsSet, ...many("ZZ TEST kids dish", 34, (i) => (i % 3 === 0 ? { price: 100 + i, notes: "cut small, no chilli, served warm on the side" } : {}))];
  const longAdults = many("ZZ TEST adults dish with a long name that has to wrap inside its column", 22, (i) => ({ price: 300 + i * 5 }));
  const longBar = { serviceTime: "11:30", items: many("ZZ TEST drink", 28, (i) => ({ price: 60 + i })) };
  const longActs = Array.from({ length: 9 }, (_, i) => ({ id: `long-act-${i}`, customName: `ZZ TEST activity ${i + 1}`, startTime: `${String(11 + Math.floor(i / 3)).padStart(2, "0")}:${["00", "20", "40"][i % 3]}`, person: i % 2 ? "ZZ TEST Host Noi" : null }));
  const longMenus = { kids: longKids, adults: longAdults, adultsDiffer: true, kidsFoodTime: "11:30", adultsFoodTime: "12:00" };
  return {
    ...normalParty,
    eventTitle: "ZZ TEST Long Order Party",
    kitchenPlan: { ...normalParty.kitchenPlan!, menus: longMenus as unknown as Menus },
    barPlan: longBar,
    specialRequests: Array.from({ length: 6 }, (_, i) => `ZZ TEST request ${i + 1}: a long note written by the team that runs over more than one line of the column.`).join("\n"),
    ...programmeOf({
      startTime: "11:00",
      endTime: "14:00",
      setupPlan: { setupRequired: true, setupTasks: { readyBy: "10:00", simplifiedTasks: [] } },
      kitchenPlan: { foodRequired: true, menus: longMenus, cakeMode: "INTERNAL", cakeTime: "13:30", cakeNotes: "Mix flavour", cakeQuantity: 1, serviceSchedule: [] },
      barPlan: longBar,
      activities: longActs,
      rows: [typedRow],
    }),
  };
}

// ── SCRUM-1098: the ZZ TEST Mila party of the approved boards (boards/Print-Staff, Print-KitchenSheet) ──
//
// Its set menu as Settings stores it (beo_set_menu_templates.items) with the kitchen's names and
// portions filled (D14 C, Q18 placeholders: invented here, never the park's own), and its kids'
// list as the parent's link writes it (server/lib/setMenuResolve.ts: a choice's note is its
// group's label, an item always included its own name), so the print reads the boards' list:
// Margherita × 2, Hawaiian × 1, Chicken Fried Rice × 3, Fish Fingers × 2, Chicken Schnitzel × 2,
// Mini Pancakes × 2, French Fries × 3, Fruit Skewers × 2, Vegetable Sticks × 2.
type TemplateItem = Record<string, unknown> & { id: string; type: "always_included" | "choice_group"; label: string };
const pizzaOptions = ["Margherita", "Hawaiian", "Pepperoni"];
const pizza = (id: string, label: string): TemplateItem => ({
  id, type: "choice_group", label, options: pizzaOptions, allowMultiple: false,
  optionKitchenNames: { Margherita: "Margherita", Hawaiian: "Hawaiian", Pepperoni: "Pepperoni" },
  optionPortions: { Margherita: 1, Hawaiian: 1, Pepperoni: 1 },
});
const mains = (id: string, label: string): TemplateItem => ({
  id, type: "choice_group", label, options: ["Fish Fingers (Sea Bass)", "Chicken schnitzel"], allowMultiple: false,
  optionKitchenNames: { "Fish Fingers (Sea Bass)": "Fish Fingers", "Chicken schnitzel": "Chicken Schnitzel" },
  optionPortions: { "Fish Fingers (Sea Bass)": 2, "Chicken schnitzel": 2 },
});
const always = (id: string, label: string, kitchenName: string, portions: number): TemplateItem => ({ id, type: "always_included", label, kitchenName, portions });

/** The Mila party's set menu, every choice with its kitchen name and portions. */
export const milaSetMenu: TemplateItem[] = [
  pizza("zz_mila_pizza1", "Pizza 1"),
  pizza("zz_mila_pizza2", "Pizza 2"),
  pizza("zz_mila_pizza3", "Pizza 3"),
  {
    id: "zz_mila_rice", type: "choice_group", label: "Fried Rice", options: ["Chicken", "Pork"], allowMultiple: false,
    optionProductCodes: { Chicken: "ZZ-CFR" },
    optionKitchenNames: { Chicken: "Chicken Fried Rice", Pork: "Pork Fried Rice" },
    optionPortions: { Chicken: 3, Pork: 3 },
  },
  mains("zz_mila_mains1", "Mains 1"),
  mains("zz_mila_mains2", "Mains 2"),
  {
    id: "zz_mila_sweets", type: "choice_group", label: "Sweets x2", options: ["Mini Pancakes", "Mini Waffles"], allowMultiple: true,
    optionKitchenNames: { "Mini Pancakes": "Mini Pancakes", "Mini Waffles": "Mini Waffles" },
    optionPortions: { "Mini Pancakes": 2, "Mini Waffles": 2 },
  },
  always("zz_mila_fries", "French fries x3", "French Fries", 3),
  always("zz_mila_skewers", "Fruit skewers x2", "Fruit Skewers", 2),
  always("zz_mila_sticks", "Vegetable sticks x2", "Vegetable Sticks", 2),
];

/** The same set menu before the operations lead names it (R6): no kitchen names, no portions. */
export const milaSetMenuUnnamed: TemplateItem[] = milaSetMenu.map((item) => {
  const { optionKitchenNames: _n, optionPortions: _p, kitchenName: _k, portions: _q, ...rest } = item;
  return rest as TemplateItem;
});

/** A choice as the parent's link writes it, and an item always included. */
export const chosenLine = (groupId: string, option: string, label: string, over: Partial<Line> = {}): Line =>
  ({ id: `set_${groupId}_${option.replace(/\s+/g, "_")}`, itemName: option, quantity: 1, notes: `(${label})`, included: true, price: 0, source: "set_menu", groupId, ...over });
export const alwaysLine = (groupId: string, label: string, over: Partial<Line> = {}): Line =>
  ({ id: `set_${groupId}`, itemName: label, quantity: 1, notes: "", included: true, price: 0, source: "set_menu", groupId, ...over });

export const milaKids: Line[] = [
  chosenLine("zz_mila_pizza1", "Margherita", "Pizza 1"),
  chosenLine("zz_mila_pizza2", "Hawaiian", "Pizza 2"),
  chosenLine("zz_mila_pizza3", "Margherita", "Pizza 3"),
  chosenLine("zz_mila_rice", "Chicken", "Fried Rice"),
  chosenLine("zz_mila_mains1", "Fish Fingers (Sea Bass)", "Mains 1"),
  chosenLine("zz_mila_mains2", "Chicken schnitzel", "Mains 2"),
  chosenLine("zz_mila_sweets", "Mini Pancakes", "Sweets x2"),
  alwaysLine("zz_mila_fries", "French fries x3"),
  alwaysLine("zz_mila_skewers", "Fruit skewers x2"),
  alwaysLine("zz_mila_sticks", "Vegetable sticks x2"),
];
export const milaAdults: Line[] = [
  dish("Pad Thai", 4, { price: 180 }),
  dish("Spring Rolls", 2, { price: 120 }),
  dish("Fruit Platter", 1, { price: 230 }),
];
const milaMenus = { kids: milaKids, adults: milaAdults, adultsDiffer: true, adultsMode: "own", kidsFoodTime: "14:45", adultsFoodTime: "15:30" };
const milaBar = { serviceTime: "14:30", items: [dish("Lemonade", 6), dish("Orange Juice", 4)] };
const milaActs = [
  { id: "zz-mila-act-1", customName: "Magician", startTime: "15:00", person: null, outsideCompany: true },
  { id: "zz-mila-act-2", customName: "ZZ TEST Bubble Show", startTime: "15:45", person: null },
];
/** The show AI approval put on the POS bill (D26 B): the activity of its name is marked so. */
const milaShows = [{ id: "zz-mila-show-1", name: "ZZ TEST Bubble Show", billable: true }];
/** Words a manager added to a row the BEO makes (D23). */
const milaWords = [{ sourceKey: "guests_arrive", words: "Photo zone, free play" }];

/** The ZZ TEST Mila party: Sat 12 Dec 2026, 14:00 to 17:00, as the approved print boards draw it. */
export const milaParty: BeoPdfData = {
  eventTitle: "ZZ TEST Mila turns 6",
  eventDate: "2026-12-12",
  startTime: "14:00",
  endTime: "17:00",
  status: "confirmed",
  childName: "ZZ TEST Mila",
  kidTurningAge: 6,
  bookingName: "ZZ TEST Family",
  whatsappPhone: "ZZ TEST WhatsApp",
  numChildren: 12,
  numAdults: 10,
  expectedExtraKids: 2,
  expectedExtraAdults: 3,
  socksArrangement: "guests",
  decoration: "ZZ TEST 20 blue and silver balloons",
  locationText: "ZZ TEST Party Room A",
  allergiesNotes: "One child is allergic to peanuts. No nuts at the kids' table.",
  specialRequests: "The family asks for a photo with the magician.",
  partyHost: { assignedName: "ZZ TEST Host A", backupName: "ZZ TEST Host B" },
  setupPlan: { readyBy: "13:30", tasks: [{ itemLabel: "Balloon arch" }, { itemLabel: "Table cloths" }] },
  kitchenPlan: {
    required: true,
    menus: milaMenus as unknown as Menus,
    setMenuEnabled: true,
    setMenuTemplateName: "ZZ TEST Set Central",
    setMenuSelectionStatus: { isSubmitted: true, submittedAt: "2026-11-23T05:00:00.000Z" },
    cakeMode: "EXTERNAL",
    cakeQuantity: 1,
    cakeTime: "16:00",
    cakeNotes: "candles",
    notes: "Cut the grapes in half. No chilli in the kids' food.",
  },
  setMenuItems: milaSetMenu,
  barPlan: milaBar,
  packageSnapshot: { packageName: "ZZ TEST Gold Birthday", kidsIncluded: 12, adultsIncluded: 4, includedSummary: "play, programme, cake" },
  branchName: "OTO Central Floresta",
  parkTimeZone: "Asia/Bangkok",
  // 09:00 at the park on the party's day, as the boards print it.
  printedAt: "2026-12-12T02:00:00.000Z",
  ...programmeOf({
    startTime: "14:00",
    endTime: "17:00",
    setupPlan: { setupRequired: true, setupTasks: { readyBy: "13:30", simplifiedTasks: [{ itemLabel: "Balloon arch" }, { itemLabel: "Table cloths" }] } },
    kitchenPlan: { foodRequired: true, menus: milaMenus, cakeMode: "EXTERNAL", cakeTime: "16:00", cakeNotes: "candles", cakeQuantity: 1, serviceSchedule: [] },
    barPlan: milaBar,
    activities: milaActs,
    stepWords: milaWords,
    billedShows: milaShows,
  }),
};

/** Thai and English side by side: names, dishes, an activity and notes. */
const thaiMenus = { kids: [dish("ข้าวผัดไก่", 4, { notes: "ไม่เผ็ด" }), dish("French fries", 2)], adults: [], adultsDiffer: false, kidsFoodTime: "11:30" };
const thaiActs = [{ id: "act-th", customName: "ZZ TEST มายากล magic show", startTime: "12:30", person: "ZZ TEST พี่โฮสต์" }];
export const thaiParty: BeoPdfData = {
  ...normalParty,
  eventTitle: "ZZ TEST งานวันเกิด น้องทดสอบ",
  childName: "ZZ TEST น้องทดสอบ",
  kitchenPlan: { ...normalParty.kitchenPlan!, setMenuEnabled: false, menus: thaiMenus as unknown as Menus },
  specialRequests: "ZZ TEST ขอเค้กช็อกโกแลต และ a quiet corner",
  ...programmeOf({
    startTime: "11:00",
    endTime: "14:00",
    kitchenPlan: { foodRequired: true, menus: thaiMenus, cakeMode: "INTERNAL", cakeTime: "13:30", cakeNotes: "Mix flavour", cakeQuantity: 1, serviceSchedule: [] },
    barPlan: bar,
    activities: thaiActs,
  }),
};

/**
 * SCRUM-1095 (BEO redesign story C, C2; BUILD_PLAN.md 4.4, 2.1, 2.3, 2.4, D6, D8, D10, D12, D16;
 * PART_ROUTES.md 5; boards/C-Food "Edit Food & Drinks"): WHAT THE FOOD & DRINKS WINDOW HOLDS AND
 * WHAT ITS SAVE SENDS.
 *
 * Pure, as eventWindowModel.ts is, so the checks hold every rule without a browser:
 *
 *   - the draft is seeded from the record's read once, when the window opens (PART_ROUTES.md
 *     14.3); a menu line is held whole, every key it stores kept as it is (its billing marks, its
 *     POS code, its own serving time), and only the keys a person changes are changed;
 *   - the Save sends **only the Food & Drinks part** (`PUT …/beo/parts/food`) with the part's
 *     version and only what changed: a field left out is not changed (PART_ROUTES.md 5);
 *   - **the allergy box is the one Allergies value** (D8): it is read from the read's `allergy`
 *     (the box's own words among its sources) and written as `allergies`; the older places it
 *     also reads (the Day-of view's dietary notes, an "Allergy:" line of the requests) are shown,
 *     never copied into the box (story K1 moves them);
 *   - **the adults' food is its own** (D6): Own menu, Same as kids, No adults' food, or not
 *     chosen yet. Own starts with the adults' own dishes only: nothing ever copies the kids' menu
 *     into it (the sales team's report);
 *   - **no money is typed but a dish's price that the POS menu does not have** (BUILD_PLAN 4.4,
 *     D16): a dish picked from the POS menu takes the POS's name, code and price; the cake has
 *     no price (D12);
 *   - **a line the POS has taken money for is never lowered, removed or put in the set**
 *     (SCRUM-1002): the window refuses it and says why, in today's words;
 *   - **a settled party asks the additional-bill question before the Save** exactly as today's
 *     editor asks it (`mayBillAtSave`, SCRUM-1001).
 */
import { adultsModeOf, kitchenLinesOf, type AdultsMode } from "@shared/kitchenAdults";
import { beoQuantityOf } from "@shared/beoQuantity";
import { beoDishNameOf } from "@shared/beoAdultWaffles";
import { lineServingTagOf } from "@shared/beoServingTimes";
import { beoExtraChargeOf, type BeoExtraContext } from "@shared/beoExtras";
import { ADDITIONAL_BILL_LINKED, NOTHING_NEW_TO_BILL, mayBillAtSave } from "@shared/beoBillingSource";
import { BEO_PAID_LINE_REFUSAL, paidLinesKeptWords, paidLinesOf, paidQuantitiesOf, type BeoPaidLineKept } from "@shared/beoPaidLines";
import { lineWithTillItem, type TillMenuItem } from "@shared/tillMenu";
import { missingAlwaysIncludedOf, setMenuListOf } from "@shared/setMenuAlwaysIncluded";
import { isLineOfSetMenu, setMenuChangeWords, setMenuChanges } from "@shared/setMenuChange";
import type { TillBillingReading } from "@shared/tillBilling";
import type { BeoAllergy } from "@shared/beoAllergy";
import { sameValue, type PartVersions } from "../useWindowDraft";
import { clockText, typedClockOf } from "./eventWindowModel";

// ─── What the window reads ──────────────────────────────────────────────────

/** A set menu's item as Settings keeps it (only what the window reads). */
export interface SetMenuItemRead {
  id?: unknown;
  type?: unknown;
  label?: unknown;
  options?: unknown;
  qty?: unknown;
}

/** A set menu of the park (`GET /api/beo/set-menu-templates`). */
export interface SetMenuTemplateRead {
  id: string;
  name?: string | null;
  isActive?: boolean | null;
  items?: unknown;
}

/** The Food & Drinks part of `GET /api/events/:eventId/beo`, as far as the window reads it. */
export interface FoodRead {
  eventDate?: string | null;
  beoStepsDoneAt?: string | null;
  decoration?: string | null;
  allergy?: BeoAllergy | null;
  kitchenPlan?: {
    foodRequired?: boolean | null;
    menus?: unknown;
    simplifiedMenus?: unknown;
    kitchenNotes?: string | null;
    setMenuEnabled?: boolean | null;
    setMenuTemplateId?: string | null;
    setMenuTemplate?: { id?: string | null; name?: string | null; items?: unknown } | null;
    setMenuSelectionStatus?: { isSubmitted?: boolean | null; submittedAt?: string | null } | null;
    cakeMode?: string | null;
    cakeTime?: string | null;
    cakeNotes?: string | null;
    cakeQuantity?: number | null;
  } | null;
  barPlan?: { serviceTime?: string | null; items?: unknown } | null;
  setupPlan?: { setupNotes?: string | null; setupTasks?: unknown } | null;
  packageSnapshot?: { slipsTime?: string | null } | null;
  partVersions?: PartVersions | null;
}

// ─── The draft ──────────────────────────────────────────────────────────────

export type FoodList = "kids" | "adults" | "bar";

/** A menu line as the plan keeps it: held whole, so every key it stores is sent back as it was. */
export type FoodLine = Record<string, unknown> & { id: string };

export interface SetupTaskDraft {
  id: string;
  itemLabel: string;
  notes: string;
}

export type CakeMode = "NONE" | "INTERNAL" | "EXTERNAL";

export interface FoodDraft {
  /** The Allergies box's own words (D8): the one value's home, `core_events.allergies_notes`. */
  allergy: string;
  kitchenNotes: string;
  /** False: "No food for this party" (the menus and the cake are kept, not deleted). */
  food: boolean;
  setMenuOn: boolean;
  /** The set menu's id, or "" for none. */
  setMenuId: string;
  kids: FoodLine[];
  kidsTime: string;
  adultsMode: AdultsMode;
  /** The adults' own dishes: sent only with Own (D6). */
  adults: FoodLine[];
  adultsTime: string;
  bar: FoodLine[];
  barTime: string;
  readyBy: string;
  /** Who sets up, as the editor keeps it: the words shown, and the person or department they name ("" for none). */
  who: string;
  whoId: string;
  whoType: string;
  decoration: string;
  tasks: SetupTaskDraft[];
  setupNotes: string;
  cake: CakeMode;
  cakeQty: string;
  cakeTime: string;
  cakeNote: string;
  /** The kitchen and bar slips' time of a party with a package ("" for a party with none). */
  slipsTime: string;
}

const text = (value: unknown): string => (typeof value === "string" ? value : "");
const trimmed = (value: unknown): string => text(value).trim();
const asObject = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

/** A fresh id for a line, a task or a dish the window adds ("menu_…", "bar_…", as today's editor names them). */
export function freshId(prefix: string): string {
  const uuid = typeof globalThis.crypto?.randomUUID === "function" ? globalThis.crypto.randomUUID() : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${uuid}`;
}

/** A list's lines as held: each a whole line; a line of before with no id gets one, so it can be told apart. */
function linesOfList(value: unknown, list: FoodList): FoodLine[] {
  return kitchenLinesOf(value).map((line, index) => ({ ...line, id: typeof line.id === "string" && line.id ? line.id : `${list === "bar" ? "bar" : "menu"}_held_${index}` }));
}

/** The kitchen plan's two lists as every reader reads them: `menus`' own, else the older copy (`simplifiedMenus`). */
export function kitchenListsOf(kp: FoodRead["kitchenPlan"]): { kids: unknown; adults: unknown; menus: Record<string, unknown> } {
  const menus = asObject(kp?.menus);
  const older = asObject(kp?.simplifiedMenus);
  return { menus, kids: Array.isArray(menus.kids) ? menus.kids : older.kids, adults: Array.isArray(menus.adults) ? menus.adults : older.adults };
}

/** The Food & Drinks window's draft from the read of the moment it opens (seeded once). */
export function foodDraftOf(beo: FoodRead): FoodDraft {
  const kp = beo.kitchenPlan ?? null;
  const lists = kitchenListsOf(kp);
  const kids = linesOfList(lists.kids, "kids");
  const storedAdults = linesOfList(lists.adults, "adults");
  const adultsMode = adultsModeOf({ ...lists.menus, kids, adults: storedAdults }, "beoStepsDoneAt" in beo ? { beoStepsDoneAt: beo.beoStepsDoneAt } : undefined);
  const setup = beo.setupPlan ?? null;
  const tasksRaw = setup?.setupTasks;
  const plan = asObject(tasksRaw);
  const taskList: unknown[] = Array.isArray(tasksRaw) ? tasksRaw : Array.isArray(plan.simplifiedTasks) ? plan.simplifiedTasks : [];
  const cake = trimmed(kp?.cakeMode);
  return {
    allergy: (beo.allergy?.sources ?? []).find((s) => s.source === "allergies")?.text ?? "",
    kitchenNotes: text(kp?.kitchenNotes),
    food: kp?.foodRequired !== false,
    setMenuOn: !!kp?.setMenuEnabled,
    setMenuId: trimmed(kp?.setMenuTemplateId) || trimmed(kp?.setMenuTemplate?.id),
    kids,
    kidsTime: clockText(lists.menus.kidsFoodTime),
    adultsMode,
    // The adults' own dishes only: a list that is not their own (a copy of the kids' of before) never shows as theirs.
    adults: adultsMode === "own" ? storedAdults : [],
    adultsTime: clockText(lists.menus.adultsFoodTime),
    bar: linesOfList(beo.barPlan?.items, "bar"),
    barTime: clockText(beo.barPlan?.serviceTime),
    readyBy: clockText(plan.readyBy),
    who: text(plan.responsible),
    whoId: trimmed(plan.responsibleId),
    whoType: trimmed(plan.responsibleType),
    decoration: text(beo.decoration),
    tasks: taskList.map((raw, index) => {
      const t = asObject(raw);
      return { id: trimmed(t.id) || `task_held_${index}`, itemLabel: text(t.itemLabel) || text(t.itemKey), notes: text(t.notes) };
    }),
    setupNotes: text(setup?.setupNotes),
    cake: cake === "INTERNAL" || cake === "EXTERNAL" ? cake : "NONE",
    cakeQty: String(beoQuantityOf(kp?.cakeQuantity)),
    cakeTime: clockText(kp?.cakeTime),
    cakeNote: text(kp?.cakeNotes),
    slipsTime: clockText(beo.packageSnapshot?.slipsTime),
  };
}

/** The draft's fields in the words a person knows them by ("Your changes are on top: kids' menu, bar"). */
export const FOOD_FIELD_WORDS: Readonly<Record<keyof FoodDraft, string>> = {
  allergy: "allergy",
  kitchenNotes: "kitchen notes",
  food: "no food for this party",
  setMenuOn: "set menu",
  setMenuId: "set menu",
  kids: "kids' menu",
  kidsTime: "kids' serving time",
  adultsMode: "adults' food",
  adults: "adults' dishes",
  adultsTime: "adults' serving time",
  bar: "bar",
  barTime: "bar time",
  readyBy: "setup ready time",
  who: "who sets up",
  whoId: "who sets up",
  whoType: "who sets up",
  decoration: "decoration",
  tasks: "setup tasks",
  setupNotes: "setup notes",
  cake: "cake",
  cakeQty: "cakes",
  cakeTime: "cake time",
  cakeNote: "cake note",
  slipsTime: "slips time",
};

// ─── A line, as the window shows it ─────────────────────────────────────────

/** The set menu's dishes (and a drink in the package) are not charged; every other line is an extra. */
export const inTheSet = (line: FoodLine): boolean => line.source === "set_menu";
export const codeOf = (line: FoodLine): string | null => (typeof line.productCode === "string" && line.productCode.trim() ? line.productCode.trim() : null);
/** A line's price in baht as stored; null for none (0 is none, as the POS reads it). */
export const priceOf = (line: FoodLine): number | null => (typeof line.price === "number" && Number.isFinite(line.price) && line.price > 0 ? line.price : null);
export const nameOf = (line: FoodLine): string =>
  beoDishNameOf({ itemName: trimmed(line.itemName), source: typeof line.source === "string" ? line.source : null, groupId: typeof line.groupId === "string" ? line.groupId : null });

/** "฿220", "฿1,500.50". */
export const bahtWords = (baht: number): string => `฿${baht.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;

/** The group a set-menu choice line is of: by its group id, else (a line of before) by its note "(Pizza 1)". */
export function groupOfLine(line: FoodLine, items: readonly SetMenuItemRead[]): SetMenuItemRead | null {
  if (!inTheSet(line)) return null;
  const id = trimmed(line.groupId);
  if (id) return items.find((i) => i.id === id) ?? null;
  const note = trimmed(line.notes);
  return items.find((i) => i.type === "choice_group" && typeof i.label === "string" && note === `(${i.label})`) ?? null;
}

/** A slot label kept as the line's note ("(Pizza 1)"): a label of the set, not a note for the kitchen (D13). */
export const isSlotNote = (line: FoodLine): boolean => inTheSet(line) && /^\(.+\)$/.test(trimmed(line.notes));

/**
 * The muted words under a dish's name (boards/C-Food): "In the set · Pizza 1", "Extra · ฿180 each on
 * the POS", "Extra · no price yet · not charged" (R24), then "at 16:15", the note, and for a drink
 * who drinks it (B20, waiting for the owner).
 */
export function dishSubOf(line: FoodLine, list: FoodList, ctx: { items: readonly SetMenuItemRead[]; menuTime: string; charge: BeoExtraContext; paid?: number }): string {
  let base: string;
  if (inTheSet(line)) {
    const group = groupOfLine(line, ctx.items);
    base = list === "bar" ? "In the package" : `In the set${typeof group?.label === "string" && group.label.trim() ? ` · ${group.label.trim()}` : ""}`;
  } else {
    const charge = beoExtraChargeOf({ itemName: nameOf(line) || "dish", quantity: beoQuantityOf(line.quantity), price: priceOf(line), source: typeof line.source === "string" ? line.source : null, productCode: codeOf(line), chargeApproved: line.chargeApproved === true }, list === "bar" ? "bar" : "food", ctx.charge);
    base = charge.kind === "charged"
      ? charge.unitSatang === 0 ? "Extra · free on the POS" : `Extra · ${bahtWords(charge.unitSatang / 100)} each on the POS`
      : charge.kind === "not_charged" ? "Extra · no price yet · not charged" : "Extra · priced at the POS";
  }
  const more: string[] = [];
  if (list === "bar") more.push(line.audience === "kids" ? "for the kids" : line.audience === "adults" ? "for the adults" : "for everyone");
  const tag = lineServingTagOf(line, ctx.menuTime);
  if (tag) more.push(`at ${tag}`);
  const note = isSlotNote(line) ? "" : trimmed(line.notes);
  if (note) more.push(note);
  if (ctx.paid) more.push(`${ctx.paid} paid at the POS`);
  return [base, ...more].join(" · ");
}

/** Whether an extra is not charged by the POS: no price entered and no POS code (R24). */
export function isUnpriced(line: FoodLine): boolean {
  return !inTheSet(line) && !!nameOf(line) && priceOf(line) === null && codeOf(line) === null;
}

/** "1 extra has no price yet. The POS does not charge it until a price is set." (boards/C-Food). */
export function unpricedWords(count: number): string | null {
  if (count <= 0) return null;
  return `${count} ${count === 1 ? "extra has" : "extras have"} no price yet. The POS does not charge ${count === 1 ? "it" : "them"} until a price is set.`;
}

// ─── New lines ──────────────────────────────────────────────────────────────

/** A dish or drink picked from the POS menu: the POS's name, code and price (D16), as today's editor's pick writes it. */
export function lineFromMenu(item: Pick<TillMenuItem, "code" | "name" | "priceSatang">, list: FoodList): FoodLine {
  const base = { id: freshId(list === "bar" ? "bar" : "menu"), itemName: "", quantity: 1, notes: "", included: false, chargeApproved: true, price: 0, ...(list === "bar" ? {} : { source: "additional" }) };
  return lineWithTillItem(base as FoodLine & { itemName: string; price: number }, item) as FoodLine;
}

/** A dish or drink the POS menu does not have, with the price the POS charges for it (BUILD_PLAN 4.4). */
export function lineWithItsPrice(name: string, priceBaht: number, list: FoodList): FoodLine {
  return { id: freshId(list === "bar" ? "bar" : "menu"), itemName: name.trim(), quantity: 1, notes: "", included: false, chargeApproved: true, price: priceBaht, ...(list === "bar" ? {} : { source: "additional" }) };
}

/**
 * A set-menu choice made in the window for a group with none, as the family's link writes a choice
 * (server/lib/setMenuResolve.ts). Only the choice: the dishes the set always includes are not stored
 * by the window; every reader lists them from the set menu (SCRUM-1138, shared/setMenuAlwaysIncluded.ts).
 */
export function choiceLineOf(group: SetMenuItemRead, option: string): FoodLine {
  const portions = typeof group.qty === "number" && Number.isInteger(group.qty) && group.qty > 0 ? group.qty : 1;
  return { id: freshId("menu"), itemName: option, quantity: portions, notes: `(${trimmed(group.label)})`, included: true, price: 0, source: "set_menu", groupId: String(group.id) };
}

/** Typed baht ("1,500", "120.50") as a price; null when it is no amount. */
export function bahtOfTyped(typed: string): number | null {
  const raw = typed.replace(/[฿,\s]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(raw)) return null;
  const baht = Number(raw);
  return baht <= 1_000_000 ? baht : null;
}

/** A count as typed: a whole number from 1 to 999,999, else null. */
export function countOfTyped(typed: string): number | null {
  const raw = typed.trim();
  if (!/^\d{1,6}$/.test(raw)) return null;
  const n = Number(raw);
  return n >= 1 ? n : null;
}

// ─── The set menu ───────────────────────────────────────────────────────────

/** The set menu's items: the read's for the set menu the party holds, else the park's list's for one chosen in the window. */
export function setMenuItemsOf(draft: FoodDraft, beo: FoodRead, templates: readonly SetMenuTemplateRead[] | null | undefined): SetMenuItemRead[] {
  if (!draft.setMenuOn || !draft.setMenuId) return [];
  const held = beo.kitchenPlan?.setMenuTemplate;
  const items = held && held.id === draft.setMenuId ? held.items : templates?.find((t) => t.id === draft.setMenuId)?.items;
  return Array.isArray(items) ? (items.filter((i) => i && typeof i === "object") as SetMenuItemRead[]) : [];
}

/** The set menu's choice groups with no dish chosen in the window's kids' list ("Pizza 2: not chosen yet"). */
export function openChoicesOf(items: readonly SetMenuItemRead[], kids: readonly FoodLine[]): SetMenuItemRead[] {
  return items.filter((group) => group.type === "choice_group" && typeof group.id === "string" && !kids.some((line) => nameOf(line) && groupOfLine(line, items) === group));
}

/** The options of a choice group, as Settings lists them. */
export const optionsOf = (group: SetMenuItemRead | null): string[] => (Array.isArray(group?.options) ? group!.options.filter((o): o is string => typeof o === "string" && o.trim().length > 0) : []);

/** The set menu's always-included dishes (shown read-only under "Always included"). */
export function isAlwaysIncluded(line: FoodLine, items: readonly SetMenuItemRead[]): boolean {
  const group = groupOfLine(line, items);
  return !!group && group.type === "always_included";
}

/**
 * SCRUM-1138 (fault 1): "Always included" as the window lists it: the stored lines of those dishes,
 * then each one no stored line answers, as the family's link would write it (a line of before that
 * names the dish stays among the dishes, as it was, and answers it). Listed only: the window's Save
 * never sends a dish it did not store (every reader lists them the same way). Answered in the list
 * that keeps the set (`setMenuListOf`): a plan of before that keeps it in the adults' list shows each
 * dish once, among the adults' lines when stored there.
 */
export function alwaysIncludedOf(kids: readonly FoodLine[], items: readonly SetMenuItemRead[], adults: readonly FoodLine[] = []): FoodLine[] {
  const setList = setMenuListOf(kids, adults, items) === "adults" ? adults : kids;
  return [...kids.filter((line) => isAlwaysIncluded(line, items)), ...(missingAlwaysIncludedOf(items, setList) as FoodLine[])];
}

// ─── A set menu changed or switched off (SCRUM-1138, fault 2) ───────────────

/** The set menus the window reads a change against: the one the part was opened with, the one the draft holds, the park's others. */
export interface SetMenusAround {
  /** The items of the set menu the part was opened with ([] for none). */
  seed: readonly SetMenuItemRead[];
  /** The items of the set menu the draft holds ([] for none, or switched off). */
  current: readonly SetMenuItemRead[];
  /** The items of each of the park's other set menus. */
  others: ReadonlyArray<readonly SetMenuItemRead[]>;
}

/** Whether the draft holds another set menu than the part was opened with, or switched it off. */
export const setMenuChangedIn = (draft: FoodDraft, seed: FoodDraft): boolean =>
  setMenuChanges({ enabled: seed.setMenuOn, templateId: seed.setMenuId }, { enabled: draft.setMenuOn, templateId: draft.setMenuId });

/**
 * The ids of the lines the window takes out because the set menu changed (shared/setMenuChange.ts): with
 * another set menu chosen, or none, the lines of the one the part was opened with; and a choice made in
 * this window for a set menu since left. Never a line of the set menu the draft holds, never one the POS
 * has taken money for (the paid-line rule decides: `held`), never an extra. Changed back to the set menu
 * the part was opened with, its lines are all there again.
 */
export function linesOfOtherSetMenus(draft: FoodDraft, seed: FoodDraft, sets: SetMenusAround, held: ReadonlyMap<string, number>): Set<string> {
  const seedIds = new Set([...seed.kids, ...seed.adults].map((line) => line.id));
  const gone = [...(setMenuChangedIn(draft, seed) ? [sets.seed] : []), ...sets.others];
  const out = new Set<string>();
  for (const line of [...draft.kids, ...draft.adults]) {
    if (held.has(line.id) || isLineOfSetMenu(line, sets.current)) continue;
    const ofSeed = setMenuChangedIn(draft, seed) && isLineOfSetMenu(line, sets.seed);
    // A line the part was opened with goes only as a line of the set menu left; one made in this window,
    // as a choice of any other set menu (its group id: a dish put "in the set" by hand has none and stays).
    if (ofSeed || (!seedIds.has(line.id) && trimmed(line.groupId) !== "" && gone.some((items) => isLineOfSetMenu(line, items)))) out.add(line.id);
  }
  return out;
}

/** The draft without the lines `linesOfOtherSetMenus` names: what the window shows and what its Save sends. */
export function withoutLines(draft: FoodDraft, ids: ReadonlySet<string>): FoodDraft {
  if (ids.size === 0) return draft;
  return { ...draft, kids: draft.kids.filter((line) => !ids.has(line.id)), adults: draft.adults.filter((line) => !ids.has(line.id)) };
}

/**
 * The one plain line the window says before Save when the set menu changed or was switched off and the
 * part holds lines of the set menu it was opened with: "Changing the set menu removes the choices made
 * for <set menu>". Null otherwise.
 */
export function setMenuChangeWordsOf(draft: FoodDraft, seed: FoodDraft, seedItems: readonly SetMenuItemRead[], seedName: string | null): string | null {
  if (!setMenuChangedIn(draft, seed)) return null;
  const holds = [...seed.kids, ...seed.adults].some((line) => isLineOfSetMenu(line, seedItems));
  return holds ? setMenuChangeWords(seedName?.trim() || "the set menu") : null;
}

// ─── Lines the POS has taken money for (SCRUM-1002) ─────────────────────────

/** Each line the POS has billed and paid, with its paid count, as the plan was read (the seed): what may not be lowered. */
export function paidLinesHeldOf(seed: FoodDraft, reading: TillBillingReading | null | undefined): Map<string, number> {
  const paid = paidQuantitiesOf(reading?.status === "ok" ? reading.billing.beoLines : undefined);
  return paidLinesOf({ kids: seed.kids, adults: seed.adults, adultsDiffer: seed.adultsMode === "own" }, seed.bar, paid);
}

/** Today's words when a paid line would be lowered or removed: "Already billed and paid: …", then which line and how many. */
export function paidRefusalWords(line: FoodLine, paid: number): string {
  return `${BEO_PAID_LINE_REFUSAL} ${nameOf(line) || "This item"}: ${paid} billed and paid at the POS.`;
}

/**
 * Why a change to a line may not be made (a lower count, the line removed, put in the set), in
 * today's words; null when it may. `next` null is the line removed.
 */
export function paidChangeRefusal(line: FoodLine, next: FoodLine | null, held: ReadonlyMap<string, number>): string | null {
  const paid = held.get(line.id);
  if (!paid) return null;
  if (next === null || inTheSet(next) || beoQuantityOf(next.quantity) < paid) return paidRefusalWords(line, paid);
  return null;
}

// ─── The adults' food (D6) ──────────────────────────────────────────────────

/** Why the adults' food may not move from Own to another mode: a dish of theirs the POS has taken money for (SCRUM-1002). */
export function adultsModeRefusal(draft: FoodDraft, to: AdultsMode, held: ReadonlyMap<string, number>): string | null {
  if (draft.adultsMode !== "own" || to === "own") return null;
  const paidDish = draft.adults.find((line) => held.has(line.id));
  return paidDish ? paidRefusalWords(paidDish, held.get(paidDish.id)!) : null;
}

/** The words under the adults' food when they hold no list of their own (boards/C-Food). */
export function adultsLineOf(mode: AdultsMode): string | null {
  if (mode === "same") return "Adults eat the kids' menu. Nothing is copied into a second list; the print says so in one line.";
  // SCRUM-1097: the POS reads the mode now (it says "No adults' food" and the slip prints nothing for them).
  if (mode === "none") return "No food for the adults. The POS and the print say so.";
  if (mode === "unset") return "Not chosen yet: choose Own menu, Same as kids or No adults' food.";
  return null;
}

/**
 * "Adults' preorder: 3 dishes, 7 portions · priced at the POS" (D7). In the window the dishes are a
 * draft the POS has not priced yet, so it names no figure; the record shows the POS's total once
 * saved (SCRUM-1097 E4, paneModel's `foodPaneOf`).
 */
export function adultsPreorderOf(adults: readonly FoodLine[]): string | null {
  const dishes = adults.filter((line) => nameOf(line));
  if (dishes.length === 0) return null;
  const portions = dishes.reduce((sum, line) => sum + beoQuantityOf(line.quantity), 0);
  return `Adults' preorder: ${dishes.length} ${dishes.length === 1 ? "dish" : "dishes"}, ${portions} ${portions === 1 ? "portion" : "portions"} · priced at the POS`;
}

// ─── The Save ───────────────────────────────────────────────────────────────

const clockNow = (value: string): string => typedClockOf(value) ?? value.trim();
const textOrNull = (value: string): string | null => (value.trim() ? value.trim() : null);
/** A box of several lines: its own line breaks kept, the blanks around it taken off. */
const notesOrNull = (value: string): string | null => {
  const kept = value.replace(/^\s*\n|\n\s*$/g, "").replace(/[ \t]+$/gm, "");
  return kept.trim() ? kept.trim() : null;
};

/** Why the draft cannot be sent, in words; null when it can. */
export function foodRefusalOf(draft: FoodDraft, seed: FoodDraft): string | null {
  for (const [value, what] of [
    [draft.kidsTime, "The kids' serving time"],
    [draft.adultsTime, "The adults' serving time"],
    [draft.barTime, "The bar's time"],
    [draft.readyBy, "The setup's ready time"],
    [draft.cakeTime, "The cake time"],
  ] as const) {
    if (value.trim() && !typedClockOf(value)) return `${what} is a time such as 14:00, or empty.`;
  }
  if (draft.slipsTime !== seed.slipsTime && !typedClockOf(draft.slipsTime)) return "The slips time is a time such as 11:00.";
  if (draft.cake === "INTERNAL" && (!/^\d{1,2}$/.test(draft.cakeQty.trim()) || Number(draft.cakeQty) < 1)) return "The number of cakes is a whole number from 1 to 99.";
  for (const task of draft.tasks) if (!task.itemLabel.trim()) return "A setup task has no words: type them, or remove the task.";
  return null;
}

/**
 * The body of `PUT /api/events/:eventId/beo/parts/food` (PART_ROUTES.md 5): the Food & Drinks
 * part's version and only what changed; null when nothing did. Never a field of another part, a
 * deposit or a cake price.
 */
export function foodBodyOf(input: { draft: FoodDraft; seed: FoodDraft; versions: PartVersions }): Record<string, unknown> | null {
  const { draft, seed, versions } = input;
  const differs = (key: keyof FoodDraft) => !sameValue(draft[key], seed[key]);
  const clockDiffers = (key: "kidsTime" | "adultsTime" | "barTime" | "readyBy" | "cakeTime" | "slipsTime") => clockNow(draft[key]) !== clockNow(seed[key]);
  const body: Record<string, unknown> = { version: versions.food ?? "" };

  const notesDiffer = (key: "allergy" | "kitchenNotes") => (notesOrNull(draft[key]) ?? "") !== (notesOrNull(seed[key]) ?? "");
  if (notesDiffer("allergy")) body.allergies = notesOrNull(draft.allergy);
  if (notesDiffer("kitchenNotes")) body.kitchenNotes = notesOrNull(draft.kitchenNotes);
  if (differs("food")) body.foodRequired = draft.food;
  if (differs("setMenuOn") || (draft.setMenuOn && differs("setMenuId"))) body.setMenu = { enabled: draft.setMenuOn, templateId: draft.setMenuOn && draft.setMenuId ? draft.setMenuId : null };

  const kids: Record<string, unknown> = {};
  if (differs("kids")) kids.lines = draft.kids;
  if (clockDiffers("kidsTime")) kids.foodTime = typedClockOf(draft.kidsTime);
  if (Object.keys(kids).length > 0) body.kids = kids;

  // The adults' food (D6): the mode always goes with it; their dishes only with Own, never the kids'.
  const adultsDishes = draft.adultsMode === "own" && (differs("adults") || seed.adultsMode !== "own");
  if (differs("adultsMode") || adultsDishes || clockDiffers("adultsTime")) {
    body.adults = {
      mode: draft.adultsMode,
      ...(adultsDishes ? { lines: draft.adults } : {}),
      ...(clockDiffers("adultsTime") ? { foodTime: typedClockOf(draft.adultsTime) } : {}),
    };
  }

  const bar: Record<string, unknown> = {};
  if (differs("bar")) bar.items = draft.bar;
  if (clockDiffers("barTime")) bar.serviceTime = typedClockOf(draft.barTime);
  if (Object.keys(bar).length > 0) body.bar = bar;

  const setup: Record<string, unknown> = {};
  if (clockDiffers("readyBy")) setup.readyBy = typedClockOf(draft.readyBy);
  if (differs("who") || differs("whoId") || differs("whoType")) {
    setup.responsible = textOrNull(draft.who);
    setup.responsibleId = draft.whoId || null;
    setup.responsibleType = draft.whoType || null;
  }
  if (differs("tasks")) setup.tasks = draft.tasks.map((t) => ({ id: t.id, itemLabel: t.itemLabel.trim(), ...(t.notes.trim() ? { notes: t.notes.trim() } : {}) }));
  if (differs("setupNotes")) setup.notes = notesOrNull(draft.setupNotes);
  if (differs("decoration")) setup.decoration = notesOrNull(draft.decoration);
  if (Object.keys(setup).length > 0) body.setup = setup;

  // The cake has no price here (D12): a stored one stays as it is.
  const cake: Record<string, unknown> = {};
  if (differs("cake")) cake.mode = draft.cake;
  if (differs("cakeQty") && /^\d{1,2}$/.test(draft.cakeQty.trim()) && Number(draft.cakeQty) >= 1) cake.quantity = Number(draft.cakeQty);
  if (clockDiffers("cakeTime")) cake.time = typedClockOf(draft.cakeTime);
  if (differs("cakeNote")) cake.notes = notesOrNull(draft.cakeNote);
  if (Object.keys(cake).length > 0) body.cake = cake;

  if (clockDiffers("slipsTime") && typedClockOf(draft.slipsTime)) body.slipsTime = typedClockOf(draft.slipsTime);
  return Object.keys(body).length > 1 ? body : null;
}

/** The phone's sheet (D3, PART_ROUTES.md 5): the allergy alone, `{ version, allergies }`; null when it did not change. */
export function allergyBodyOf(input: { draft: FoodDraft; seed: FoodDraft; versions: PartVersions }): Record<string, unknown> | null {
  const { draft, seed, versions } = input;
  if ((notesOrNull(draft.allergy) ?? "") === (notesOrNull(seed.allergy) ?? "")) return null;
  return { version: versions.food ?? "", allergies: notesOrNull(draft.allergy) };
}

/** The Save writes the kitchen or the bar, so the POS's additional-bill sync runs after it (PART_ROUTES.md 2). */
export const bodyBillsAtSave = (body: Record<string, unknown>): boolean =>
  ["kitchenNotes", "foodRequired", "setMenu", "kids", "adults", "cake", "bar"].some((key) => key in body);

/** Today's question before a Save that may bill (SCRUM-1001, beo-event-editor.tsx), word for word. */
export const BILL_AT_SAVE_QUESTION = "Save the BEO and bill newly added priced items to this same party if its main receipt is already paid? Included/free items stay included. The original receipt stays unchanged.";

/** Whether the Save may put a new charge on the party's bills at the POS: only then is the question asked (`mayBillAtSave`). */
export function mayBillOf(draft: FoodDraft, reading: TillBillingReading | null | undefined): boolean {
  const approved = [...draft.kids, ...(draft.adultsMode === "own" ? draft.adults : []), ...draft.bar].filter((line) => line.chargeApproved === true && line.source !== "set_menu");
  return mayBillAtSave(approved, reading);
}

/** The words after a Save, from the route's answer: the paid lines kept, the additional bill's answer, else "Saved." */
export function foodSavedWordsOf(answer: Record<string, unknown> | null): string {
  const kept = Array.isArray(answer?.paidLinesKept) ? (answer!.paidLinesKept as BeoPaidLineKept[]) : [];
  if (kept.length > 0) return paidLinesKeptWords(kept);
  const billing = asObject(answer?.additionalBilling);
  if (billing.status === "pending" && typeof billing.message === "string") return `Saved. ${billing.message.replace(/\btill\b/g, "POS")}`;
  if (billing.status === "synced") return `Saved. ${billing.added === 0 ? NOTHING_NEW_TO_BILL : ADDITIONAL_BILL_LINKED}`;
  return "Saved. The POS uses this plan now.";
}


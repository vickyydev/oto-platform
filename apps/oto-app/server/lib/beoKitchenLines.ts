/**
 * SCRUM-1098 (BEO redesign story F, F1; BUILD_PLAN.md 2.7, 5.1, 5.2; DECISIONS.md D13, D14 C,
 * D17, D18, D19, D20, D6, D8): THE ONE KITCHEN BUILDER.
 *
 * The Staff BEO's Kitchen block and the Kitchen sheet print the party's food from this one
 * builder, so the two papers can never name the same food differently. It reads the stored BEO
 * and the party's set menu (Settings) and answers what the kitchen reads: no prices, no badges,
 * no slot labels once the set menu has its kitchen names, one line per dish.
 *
 *   - **One line per dish** (D19): its name and its count, "Margherita × 2". The same dish in the
 *     same list at the same time is one line with the total (D17), a set dish and an extra of it
 *     included: the same printed name, case and spacing aside. Two names of one till code stay
 *     two lines, so no word a person typed into a dish's name is lost ("Margherita no cheese").
 *     A dish's own note prints under it, with how many it is for when it is not all of them
 *     ("3 of them: no chilli").
 *   - **A dish with a time of its own** (SCRUM-1033) is listed under that time ("At 16:00",
 *     with the group's name when it has one), after the menu's own dishes.
 *   - **Slot labels** (D13): a set-menu line is matched to its group by its `groupId` (an older
 *     line with none: by its stored note "(<label>)", as `setMenuChoicesOfKitchenPlan` matches
 *     it; an item always included: by its name). Once every choice of the set menu has a
 *     kitchen name (D14 C, R6), the line prints its option's kitchen name with no label, and
 *     its count is the option's portions. Until then the set menu prints as before: the dish's
 *     own name and its label in brackets ("Margherita (Pizza 2)"). A choice whose option has
 *     no kitchen name (an option since removed) prints as before too.
 *   - **A count written in a name or a label** ("French fries x3", "Sweets x2") is the line's
 *     count when the line holds none of its own (1), never 1 (BUILD_PLAN 5.1); it is taken out
 *     of the words so the count prints once. A label's count is read only for its group's one
 *     choice: two choices of "Sweets x2" share the two in a way the set menu does not say, as
 *     `resolveSetMenuLines` already reads it.
 *   - **A count a person changed** from what the set menu gives a line, raised or lowered,
 *     stands as typed, as the POS's slip prints it: the portions replace the set menu's own
 *     count, never a person's.
 *   - **A choice not made** prints as its own line, never dropped: "Pizza 2: not chosen yet,
 *     ask the birthday manager".
 *   - **The dishes every set includes** (SCRUM-1138) print once each with the set menu on,
 *     whoever made the choices and before any is made, as the family's link stores them (its
 *     label, the set's portions rule): read through `menusWithAlwaysIncluded`, never stored here.
 *   - **The adults** (D6, `adultsModeOf`): their own list; or "Adults eat the kids' menu: the
 *     quantities above are for 12 kids and 10 adults" (wording to confirm, Q14); or "No adults'
 *     food"; or, in bold, "Adults' food not chosen yet: ask the birthday manager".
 *   - **"Adult Waffles"** (D20, `shared/beoAdultWaffles.ts`) is applied last, whatever the name
 *     source; drinks are never renamed.
 *   - **The allergy** (D8) is the party's one Allergies value (`beoAllergyOf`): its full text, or
 *     "No allergy recorded. Ask the family." Never "all clear".
 *   - The serving time stays with each menu (D18) until the operations lead says otherwise (Q10).
 *
 * Pure: nothing here reads a database or writes anything; the stored lines are never changed.
 */
import { BEO_ADULT_WAFFLES, isPackageWafflesLine } from "@shared/beoAdultWaffles";
import { NO_ALLERGY_RECORDED, beoAllergyOf, type BeoAllergyState } from "@shared/beoAllergy";
import { beoClockOf } from "@shared/beoClock";
import { beoQuantityOf } from "@shared/beoQuantity";
import { lineServingOf, sameServingGroup } from "@shared/beoServingTimes";
import { adultsModeOf, foldDishName, kitchenLinesOf, type AdultsMode, type KitchenLineLike } from "@shared/kitchenAdults";
import { menusWithAlwaysIncluded } from "@shared/setMenuAlwaysIncluded";
import {
  foldOptionText,
  kitchenNameOf,
  optionOfItem,
  portionsOf,
  setMenuKitchenNamesOf,
  type SetMenuKitchenItem,
} from "@shared/setMenuKitchenNames";

/** What a choice not made says, after its slot label. */
export const CHOICE_NOT_MADE = "not chosen yet, ask the birthday manager";
/** A set menu on with no choice stored and no set menu to name its groups by. */
export const SET_MENU_NOT_CHOSEN = `Set menu: ${CHOICE_NOT_MADE}`;
/** The adults' lines (D6; Q14 for the wording of "Same as kids"). */
export const ADULTS_NO_FOOD = "No adults' food";
export const ADULTS_NOT_CHOSEN = "Adults' food not chosen yet: ask the birthday manager";
export const ADULTS_EAT_KIDS_MENU = "Adults eat the kids' menu";
/** An own adults' menu with no dish in it (the words the print had before). */
export const ADULTS_NO_DISHES = "No dishes listed for the adults.";
/** The kitchen set to Not Needed. */
export const NO_FOOD_FOR_PARTY = "No food for this party";

/** The stored BEO as the builder reads it; the Staff BEO's data (`BeoPdfData`) is one. */
export interface BeoKitchenSource {
  numChildren?: number | null;
  numAdults?: number | null;
  expectedExtraKids?: number | null;
  expectedExtraAdults?: number | null;
  /** The one Allergies box and Special Requests (its "Allergy:" lines), for `beoAllergyOf`. */
  allergiesNotes?: string | null;
  specialRequests?: string | null;
  /**
   * The party's `beo_steps_done_at`, only when the reader knows it: a party made after the
   * release whose steps are not finished reads its adults' food "not chosen yet" (`adultsModeOf`).
   * Left out, the party reads as an older one.
   */
  beoStepsDoneAt?: unknown;
  /** The items of the party's set menu (`beo_set_menu_templates.items`), when it has one. */
  setMenuItems?: readonly unknown[] | null;
  kitchenPlan?: {
    required?: boolean | null;
    menus?: unknown;
    simplifiedMenus?: unknown;
    setMenuEnabled?: boolean | null;
    /** The Kitchen Notes. */
    notes?: string | null;
    /** The Day-of view's "Dietary Notes", one of the places the allergy is read from (D8). */
    dietaryNotes?: string | null;
    cakeMode?: string | null;
    cakeQuantity?: number | null;
    cakeTime?: string | null;
    cakeNotes?: string | null;
  } | null;
  barPlan?: { serviceTime?: string | null; items?: readonly unknown[] | null } | null;
}

/** A dish's note under its line: for all of the line (`count` null) or "3 of them". */
export interface KitchenNote {
  count: number | null;
  text: string;
}

/** One printed line: "Margherita × 2". */
export interface KitchenLine {
  name: string;
  count: number;
  notes: KitchenNote[];
  /** How many stored lines it adds up. */
  from: number;
}

/** The dishes served at one time of a list: the menu's own (`time` null), or "At 16:00". */
export interface KitchenTimeGroup {
  time: string | null;
  /** The serving groups named at that time ("Dessert"). */
  groups: string[];
  lines: KitchenLine[];
}

export interface KitchenList {
  /** The menu's own dishes first (always present, maybe empty), then each time of its own in clock order. */
  times: KitchenTimeGroup[];
  /** A choice not made, each its own line ("Pizza 2: not chosen yet, ask the birthday manager"). */
  openChoices: string[];
  /** Every printed count added up. */
  portions: number;
}

export interface KitchenMenu extends KitchenList {
  audience: "kids" | "adults";
  /** "Kids' menu", "Adults' menu". */
  title: string;
  /** What the heading says after the title, in order: "own menu", "12 kids, 2 more may come", "served 14:45". */
  facts: string[];
  servedAt: string | null;
  /** Said in place of the lines when the list holds none (an own adults' menu with no dish). */
  emptyWords: string | null;
}

/** The adults: their own menu, or one line (bold when their food is not chosen). */
export type KitchenAdults =
  | { mode: "own"; menu: KitchenMenu }
  | { mode: Exclude<AdultsMode, "own">; line: string; bold: boolean; servedAt: string | null };

export interface KitchenBar extends KitchenList {
  servedAt: string | null;
}

export interface KitchenCake {
  kind: "own" | "ours";
  /** "Own cake", "Our cake". */
  words: string;
  quantity: number;
  time: string | null;
  notes: string | null;
}

/** A serving time for the Kitchen sheet's strip, in clock order. */
export interface KitchenTime {
  key: "bar" | "kids" | "adults" | "cake";
  label: string;
  time: string;
  /** "12 kids", "Own menu · 7 portions", "Own cake · candles" ("Our cake · × 2 · candles" for two). */
  detail: string | null;
}

export interface BeoKitchenBlock {
  /** `no_plan`: the BEO holds no kitchen plan (nothing is inferred); `not_needed`: set so. */
  food: "needed" | "not_needed" | "no_plan";
  allergy: { text: string | null; state: BeoAllergyState; words: string };
  kitchenNotes: string | null;
  kids: KitchenMenu | null;
  adults: KitchenAdults | null;
  bar: KitchenBar | null;
  cake: KitchenCake | null;
  times: KitchenTime[];
  /**
   * The party's set menu, when its kids' list holds set-menu dishes or the set menu is on:
   * `complete` (printed with kitchen names), `missing` (printed as before), `no_set_menu` (no
   * set menu to read: printed as before). Null when no set menu is in play.
   */
  setMenu: { kitchenNames: "complete" | "missing" | "no_set_menu" } | null;
  /** Whether the Kitchen block has anything to print (a plan with nothing on it prints none). */
  printsKitchen: boolean;
}

// ── Words and counts ──────────────────────────────────────────────────────────────────────────

const textOf = (value: unknown): string => (typeof value === "string" ? value.trim() : "");
const spaced = (value: string): string => value.replace(/\s+/g, " ").trim();

/** A count at the front ("2x Pizza", "2 × Pizza") or at the end ("French fries x3", "Sweets x 2"). */
const COUNT_FRONT = /^(\d{1,6})\s?[x×]\s+(\S.*)$/i;
const COUNT_END = /^(.*\S)\s+[x×]\s?(\d{1,6})$/i;

/** The count written in a name or a label, and the words without it; null when none is written. */
export function countInWords(words: string): { count: number; rest: string } | null {
  const t = spaced(words);
  const front = COUNT_FRONT.exec(t);
  const end = front ? null : COUNT_END.exec(t);
  const [count, rest] = front ? [Number(front[1]), front[2]!] : end ? [Number(end[2]), end[1]!] : [0, ""];
  return count >= 1 && count <= 999_999 && rest.trim() ? { count, rest: rest.trim() } : null;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "12 kids, 2 more may come": the planned guests and the extra ones the family expects. */
function guestsWords(planned: number | null | undefined, extra: number | null | undefined, one: string, many: string): string | null {
  const p = typeof planned === "number" && planned > 0 ? planned : null;
  const x = typeof extra === "number" && extra > 0 ? extra : null;
  if (p === null && x === null) return null;
  if (p === null) return `${x} more may come`;
  return `${plural(p, one, many)}${x ? `, ${x} more may come` : ""}`;
}

// ── The set menu ──────────────────────────────────────────────────────────────────────────────

type TemplateItem = SetMenuKitchenItem & { id: string; label: string };

/** The set menu's items by id, and its choice groups by the note "(<label>)" an older line carries. */
function templateIndexOf(items: readonly unknown[] | null | undefined) {
  const list: TemplateItem[] = [];
  for (const raw of Array.isArray(items) ? items : []) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const item = raw as SetMenuKitchenItem;
    if (typeof item.id !== "string" || !item.id.trim()) continue;
    if (item.type !== "always_included" && item.type !== "choice_group") continue;
    list.push({ ...item, id: item.id, label: textOf(item.label) });
  }
  return list;
}

/** A set-menu line's group of the set menu: by its `groupId`; else by its stored note; an item always included by its name. */
function groupOfLine(template: TemplateItem[], line: KitchenLineLike): TemplateItem | null {
  const groupId = textOf(line.groupId);
  if (groupId) return template.find((item) => item.id === groupId) ?? null;
  const note = textOf(line.notes);
  const byNote = template.find((item) => item.type === "choice_group" && item.label && note === `(${item.label})`);
  if (byNote) return byNote;
  const name = foldOptionText(line.itemName);
  return template.find((item) => item.type === "always_included" && name !== "" && foldOptionText(item.label) === name) ?? null;
}

/**
 * A set-menu line's note: its slot label (the "(<label>)" the parent's link, AI approval and the
 * POS write in front) and the rest, a real note. A note that opens with one pair of brackets is
 * the label, also one of before that the group no longer has.
 */
function splitSetNote(note: string): { label: string | null; rest: string } {
  const m = /^\(([^()]*)\)\s*(.*)$/s.exec(note.trim());
  if (!m) return { label: null, rest: note.trim() };
  const label = spaced(m[1]!);
  // "(Fried rice) · no onion": the words after the label, without the mark that joined them.
  return { label: label || null, rest: m[2]!.replace(/^[·•:;,–-]+\s*/, "").trim() };
}

/** The count the set menu itself gives a line, as `resolveSetMenuLines` writes it. */
function setMenuOwnCount(group: TemplateItem | null, chosenInGroup: number): number {
  const qty = group && typeof group.qty === "number" && Number.isInteger(group.qty) && group.qty > 0 ? group.qty : 1;
  if (!group) return 1;
  return group.type === "always_included" || chosenInGroup === 1 ? qty : 1;
}

// ── One list ──────────────────────────────────────────────────────────────────────────────────

interface Printed {
  name: string;
  count: number;
  note: string;
  keys: string[];
  kitchenNamed: boolean;
  time: { minute: number; time: string; group: string | null } | null;
}

interface ListContext {
  area: "food" | "bar";
  menuTime: string | null;
  template: TemplateItem[];
  /** Whether the set menu prints with its kitchen names. */
  kitchenNames: boolean;
}

function printedOf(line: KitchenLineLike, ctx: ListContext, choicesWith: (line: KitchenLineLike) => number): Printed | null {
  const q = beoQuantityOf(line.quantity);
  const own = lineServingOf(line);
  const menuMinute = beoClockOf(ctx.menuTime)?.minute;
  const time = own && (own.minute !== menuMinute || own.group) ? own : null;
  const isSet = line.source === "set_menu";

  if (!isSet || ctx.area === "bar") {
    // A dish or a drink as stored: its name ("Adult Waffles" for the package's waffles, food
    // only), its count, its note. A set-menu drink keeps the count its name carries (SCRUM-1050).
    let name = spaced(ctx.area === "food" ? (isPackageWafflesLine(line) ? BEO_ADULT_WAFFLES : textOf(line.itemName)) : textOf(line.itemName));
    let count = q;
    if (isSet && q === 1) {
      const inName = countInWords(name);
      if (inName) [name, count] = [inName.rest, inName.count];
    }
    if (!name) return null;
    return { name, count, note: textOf(line.notes), keys: [`n:${foldDishName(name)}`], kitchenNamed: false, time };
  }

  const group = groupOfLine(ctx.template, line);
  const { label: storedLabel, rest: note } = splitSetNote(textOf(line.notes));
  const onlyChoice = group?.type === "always_included" ? true : choicesWith(line) === 1;
  const option = group?.type === "choice_group" ? optionOfItem(group, line.itemName) : null;
  const kitchenName = ctx.kitchenNames && group ? kitchenNameOf(group, group.type === "choice_group" ? option : null) : null;
  const setOwn = setMenuOwnCount(group, choicesWith(line));

  if (kitchenName) {
    // The kitchen's way (D13, D14 C): the option's kitchen name, no label; its portions in place of
    // the set menu's own count only. A count a person changed from it, raised or lowered (a smaller
    // order, one choice of a group left), stands as typed: the count the POS's slip prints. With no
    // portions named, a count written in the words.
    let name = kitchenName;
    let count = q;
    const portions = portionsOf(group!, group!.type === "choice_group" ? option : null);
    if (q !== setOwn) count = q;
    else if (portions !== null) count = portions;
    else if (q === 1) {
      const inKitchenName = countInWords(name);
      const inName = countInWords(textOf(line.itemName));
      const inLabel = onlyChoice && group!.type === "choice_group" ? countInWords(group!.label) : null;
      if (inKitchenName) [name, count] = [inKitchenName.rest, inKitchenName.count];
      else count = inName?.count ?? inLabel?.count ?? 1;
    }
    if (isPackageWafflesLine(line)) name = BEO_ADULT_WAFFLES;
    return { name, count, note, keys: [`n:${foldDishName(name)}`], kitchenNamed: true, time };
  }

  // As before (R6): the dish's own name and its slot label in brackets; a count written in the
  // name, or in its group's one choice's label, read as the count and printed once.
  let name = spaced(isPackageWafflesLine(line) ? BEO_ADULT_WAFFLES : textOf(line.itemName));
  let label = storedLabel;
  let count = q;
  if (q === 1) {
    const inName = countInWords(name);
    const inLabel = !inName && label && onlyChoice ? countInWords(label) : null;
    if (inName) [name, count] = [inName.rest, inName.count];
    else if (inLabel) [label, count] = [inLabel.rest, inLabel.count];
  }
  if (!name) return null;
  const printed = label ? `${name} (${label})` : name;
  // A line printed with its label is its slot's: it adds up only with a line printed the same.
  return { name: printed, count, note, keys: [`n:${foldDishName(printed)}`], kitchenNamed: false, time };
}

interface Building {
  line: KitchenLine;
  keys: Set<string>;
  kitchenNamed: boolean;
  notes: Map<string, KitchenNote & { count: number }>;
}

/** One list (the kids', the adults' own, the bar's) as the kitchen reads it. */
function kitchenListOf(lines: readonly KitchenLineLike[], ctx: ListContext): KitchenList {
  // How many choices each group holds in this list: by the set menu's group, else by the line's own
  // group id, else by its stored label, so two choices of "Sweets x2" are known as two even when the
  // set menu is not at hand.
  const groupKeyOf = (line: KitchenLineLike): string | null => {
    const group = groupOfLine(ctx.template, line);
    if (group) return `t:${group.id}`;
    const id = textOf(line.groupId);
    if (id) return `g:${id}`;
    const label = splitSetNote(textOf(line.notes)).label;
    return label ? `l:${foldOptionText(label)}` : null;
  };
  const chosen = new Map<string, number>();
  for (const line of lines) {
    if (line.source !== "set_menu" || ctx.area === "bar") continue;
    const key = groupKeyOf(line);
    if (key) chosen.set(key, (chosen.get(key) ?? 0) + 1);
  }
  const choicesWith = (line: KitchenLineLike) => {
    const key = groupKeyOf(line);
    return key ? chosen.get(key) ?? 0 : 1;
  };

  const main: { time: null; groups: string[]; rows: Building[] } = { time: null, groups: [], rows: [] };
  const at = new Map<number, { time: string; groups: string[]; rows: Building[] }>();
  for (const line of lines) {
    const printed = printedOf(line, ctx, choicesWith);
    if (!printed) continue;
    let bucket: { groups: string[]; rows: Building[] } = main;
    if (printed.time) {
      const b = at.get(printed.time.minute) ?? { time: printed.time.time, groups: [], rows: [] };
      at.set(printed.time.minute, b);
      if (printed.time.group && !b.groups.some((g) => sameServingGroup(g, printed.time!.group))) b.groups.push(printed.time.group);
      bucket = b;
    }
    const into = bucket.rows.find((row) => printed.keys.some((k) => row.keys.has(k)));
    if (into) {
      into.line.count += printed.count;
      into.line.from += 1;
      for (const k of printed.keys) into.keys.add(k);
      if (printed.kitchenNamed && !into.kitchenNamed) [into.line.name, into.kitchenNamed] = [printed.name, true];
    } else {
      bucket.rows.push({ line: { name: printed.name, count: printed.count, notes: [], from: 1 }, keys: new Set(printed.keys), kitchenNamed: printed.kitchenNamed, notes: new Map() });
    }
    const row = into ?? bucket.rows[bucket.rows.length - 1]!;
    if (printed.note) {
      const key = foldDishName(printed.note);
      const held = row.notes.get(key);
      if (held) held.count += printed.count;
      else row.notes.set(key, { text: printed.note, count: printed.count });
    }
  }

  const done = (rows: Building[]): KitchenLine[] =>
    rows.map(({ line, notes }) => ({
      ...line,
      notes: [...notes.values()].map((n) => ({ text: n.text, count: n.count >= line.count ? null : n.count })),
    }));
  const times: KitchenTimeGroup[] = [
    { time: null, groups: [], lines: done(main.rows) },
    ...[...at.entries()].sort(([a], [b]) => a - b).map(([, b]) => ({ time: b.time, groups: b.groups, lines: done(b.rows) })),
  ];
  const portions = times.reduce((sum, t) => sum + t.lines.reduce((s, l) => s + l.count, 0), 0);
  return { times, openChoices: [], portions };
}

/** Each choice group of the set menu with no choice in the kids' list: "Pizza 2: not chosen yet, …". */
function openChoicesOf(template: TemplateItem[], lines: readonly KitchenLineLike[], setMenuEnabled: boolean): string[] {
  if (!setMenuEnabled) return [];
  const setLines = lines.filter((l) => l.source === "set_menu");
  // No set menu to read its groups from: one line when nothing of it is stored yet.
  if (template.length === 0) return setLines.length === 0 ? [SET_MENU_NOT_CHOSEN] : [];
  const groups = template.filter((item) => item.type === "choice_group");
  return groups
    .filter((group) => !setLines.some((line) => groupOfLine(template, line)?.id === group.id))
    .map((group) => `${group.label || "A choice of the set menu"}: ${CHOICE_NOT_MADE}`);
}

const hasLines = (list: KitchenList) => list.openChoices.length > 0 || list.times.some((t) => t.lines.length > 0);

// ── The block ─────────────────────────────────────────────────────────────────────────────────

/** The party's food as both kitchen papers print it. */
export function beoKitchenBlockOf(source: BeoKitchenSource): BeoKitchenBlock {
  const kp = source.kitchenPlan ?? null;
  const food: BeoKitchenBlock["food"] = !kp ? "no_plan" : kp.required === false ? "not_needed" : "needed";
  const allergyValue = beoAllergyOf({ allergiesNotes: source.allergiesNotes, dietaryNotes: kp?.dietaryNotes, specialRequests: source.specialRequests });
  const allergy = { text: allergyValue.text, state: allergyValue.state, words: allergyValue.text ?? NO_ALLERGY_RECORDED };
  const needed = food === "needed";

  const menus = kp?.menus && typeof kp.menus === "object" && !Array.isArray(kp.menus) ? (kp.menus as Record<string, unknown>) : {};
  const simplified = kp?.simplifiedMenus && typeof kp.simplifiedMenus === "object" ? (kp.simplifiedMenus as Record<string, unknown>) : {};
  const kidsLines = kitchenLinesOf(Array.isArray(menus.kids) ? menus.kids : simplified.kids);
  const adultsLines = kitchenLinesOf(menus.adults);
  const setMenuEnabled = kp?.setMenuEnabled === true;
  const templateItems = Array.isArray(source.setMenuItems) ? source.setMenuItems : [];
  // SCRUM-1138 (fault 1): every dish the party's set menu always includes is listed once, whoever
  // made the choices and before any is made; a line the family's link or AI Fill stored stands as
  // stored (shared/setMenuAlwaysIncluded.ts). The adults' food is read from the stored lists.
  const listed = menusWithAlwaysIncluded({ kids: kidsLines, adults: adultsLines }, templateItems, setMenuEnabled);
  const template = templateIndexOf(templateItems);
  const inPlay = setMenuEnabled || kidsLines.some((l) => l.source === "set_menu");
  const names = setMenuKitchenNamesOf(templateItems);
  const setMenu: BeoKitchenBlock["setMenu"] = inPlay
    ? { kitchenNames: template.length === 0 ? "no_set_menu" : names.state === "complete" ? "complete" : "missing" }
    : null;
  const listCtx = (area: "food" | "bar", menuTime: string | null): ListContext => ({
    area,
    menuTime,
    template,
    kitchenNames: names.state === "complete",
  });

  const kidsTime = beoClockOf(menus.kidsFoodTime)?.time ?? null;
  const adultsTime = beoClockOf(menus.adultsFoodTime)?.time ?? null;

  let kids: KitchenMenu | null = null;
  if (needed && (listed.kids.length > 0 || setMenuEnabled)) {
    const list = kitchenListOf(listed.kids, listCtx("food", kidsTime));
    list.openChoices = openChoicesOf(template, listed.kids, setMenuEnabled);
    const facts = [guestsWords(source.numChildren, source.expectedExtraKids, "kid", "kids"), kidsTime ? `served ${kidsTime}` : null].filter((f): f is string => !!f);
    kids = { ...list, audience: "kids", title: "Kids' menu", facts, servedAt: kidsTime, emptyWords: null };
  }

  let adults: KitchenAdults | null = null;
  if (needed) {
    const party = "beoStepsDoneAt" in source ? { beoStepsDoneAt: source.beoStepsDoneAt } : undefined;
    const mode = adultsModeOf({ ...menus, kids: kidsLines, adults: adultsLines }, party);
    if (mode === "own") {
      const list = kitchenListOf(listed.adults, listCtx("food", adultsTime));
      const facts = ["own menu", guestsWords(source.numAdults, source.expectedExtraAdults, "adult", "adults"), adultsTime ? `served ${adultsTime}` : null].filter((f): f is string => !!f);
      adults = { mode, menu: { ...list, audience: "adults", title: "Adults' menu", facts, servedAt: adultsTime, emptyWords: hasLines(list) ? null : ADULTS_NO_DISHES } };
    } else if (mode === "same") {
      if (kids) {
        const k = typeof source.numChildren === "number" && source.numChildren > 0 ? source.numChildren : null;
        const a = typeof source.numAdults === "number" && source.numAdults > 0 ? source.numAdults : null;
        const line = k !== null && a !== null
          ? `${ADULTS_EAT_KIDS_MENU}: the quantities above are for ${plural(k, "kid", "kids")} and ${plural(a, "adult", "adults")}`
          : ADULTS_EAT_KIDS_MENU;
        adults = { mode, line, bold: false, servedAt: adultsTime };
      }
    } else if (mode === "none") {
      adults = { mode, line: ADULTS_NO_FOOD, bold: false, servedAt: null };
    } else {
      adults = { mode, line: ADULTS_NOT_CHOSEN, bold: true, servedAt: null };
    }
  }

  const barPlan = source.barPlan ?? null;
  const barItems = kitchenLinesOf(barPlan?.items);
  const barTime = beoClockOf(barPlan?.serviceTime)?.time ?? null;
  const bar: KitchenBar | null = barPlan && (barTime || barItems.length > 0) ? { ...kitchenListOf(barItems, listCtx("bar", barTime)), servedAt: barTime } : null;

  const cakeMode = textOf(kp?.cakeMode).toUpperCase();
  const cake: KitchenCake | null = needed && cakeMode && cakeMode !== "NONE"
    ? {
        kind: cakeMode === "EXTERNAL" ? "own" : "ours",
        words: cakeMode === "EXTERNAL" ? "Own cake" : "Our cake",
        quantity: beoQuantityOf(kp?.cakeQuantity),
        time: beoClockOf(kp?.cakeTime)?.time ?? null,
        notes: textOf(kp?.cakeNotes) || null,
      }
    : null;

  const times: KitchenTime[] = [];
  if (bar?.servedAt) times.push({ key: "bar", label: "Drinks", time: bar.servedAt, detail: null });
  if (kids?.servedAt) times.push({ key: "kids", label: "Kids' menu", time: kids.servedAt, detail: guestsWords(source.numChildren, null, "kid", "kids") });
  if (adults?.mode === "own" && adults.menu.servedAt) {
    times.push({ key: "adults", label: "Adults' menu", time: adults.menu.servedAt, detail: `Own menu · ${plural(adults.menu.portions, "portion", "portions")}` });
  } else if (adults?.mode === "same" && adults.servedAt) {
    times.push({ key: "adults", label: "Adults' menu", time: adults.servedAt, detail: "Same as kids" });
  }
  if (cake?.time) times.push({ key: "cake", label: "Cake", time: cake.time, detail: kitchenCakeWords(cake) });
  times.sort((a, b) => (beoClockOf(a.time)?.minute ?? 0) - (beoClockOf(b.time)?.minute ?? 0));

  const kitchenNotes = needed ? textOf(kp?.notes) || null : null;
  // "Same as kids" is only said under a kids' menu; "No adults' food" and "not chosen yet" are the
  // party's own stored word, so they print even with nothing else.
  const printsKitchen = food === "not_needed" || !!kids || !!adults || !!kitchenNotes;
  return { food, allergy, kitchenNotes, kids, adults, bar, cake, times, setMenu, printsKitchen };
}

/** "× 2": how a count prints beside its dish. */
export const kitchenCountWords = (count: number): string => `× ${count}`;

/**
 * The cake as both papers say it: "Own cake · candles", with its count when there is more than one
 * ("Our cake · × 2 · candles"), the count the kitchen slip prints for it.
 */
export const kitchenCakeWords = (cake: KitchenCake): string =>
  [cake.words, cake.quantity > 1 ? kitchenCountWords(cake.quantity) : null, cake.notes].filter(Boolean).join(" · ");

/** A dish's note as printed under it: "3 of them: no chilli", or the note alone for all of them. */
export const kitchenNoteWords = (note: KitchenNote): string => (note.count === null ? note.text : `${note.count} of them: ${note.text}`);

/** A time of its own as printed over its dishes: "At 16:00", "At 16:00 · Dessert". */
export const kitchenTimeWords = (group: KitchenTimeGroup): string | null =>
  group.time === null ? null : `At ${group.time}${group.groups.length ? ` · ${group.groups.join(", ")}` : ""}`;

/** A menu's heading: "Kids' menu · 12 kids, 2 more may come · served 14:45". */
export const kitchenMenuHeading = (menu: KitchenMenu): string => [menu.title, ...menu.facts].join(" · ");

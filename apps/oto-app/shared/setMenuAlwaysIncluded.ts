/**
 * SCRUM-1138 (fault 1): THE SET MENU'S ALWAYS-INCLUDED DISHES, WHOEVER MADE THE CHOICES.
 *
 * Every set of a set menu includes some dishes whatever the family chooses (the park's birthday
 * set: French fries, Veggie sticks, Fruit skewers). The family's link and AI Fill store them as
 * lines of the kitchen plan (`resolveSetMenuLines`, server/lib/setMenuResolve.ts); the record's
 * Food & Drinks window stores only the choice it makes, and before any choice is made nothing of
 * the set is stored. The POS's view lists each of them either way (app migration 0068: a set-menu
 * item no stored line answers is the set menu's own line).
 *
 * So every reader that lists the party's food (the Kitchen sheet and the Staff BEO through the one
 * kitchen builder, the record's Food & Drinks part and the phone, the window, the Day-of view)
 * reads the plan's lists through `menusWithAlwaysIncluded`: with the party's set menu on, each
 * item always included that no stored set-menu line answers is listed once, as the family's link
 * writes it (its label, the set's portions rule, not charged). Nothing is written: a party saved
 * through the window before this reads right without being opened again, and a party that holds
 * the dishes already (the family's link, AI Fill) reads exactly as it did.
 *
 * A stored line answers an item when it is a set-menu line of the set's list carrying the item's
 * id as its group, or the item's name (case and spacing aside): a line written before a group id
 * was kept, or under an id the set menu no longer has, still counts, so a dish is never listed
 * twice. A line of another item of the set (its group id, or a choice's slot note "(Sides)") is
 * that item's, whatever its name: a choice "French fries" of a Sides group never stands for the
 * French fries the set always includes, as the POS's view reads it.
 */

/** A set menu's item as Settings stores it (`beo_set_menu_templates.items`): only the keys read here. */
export interface SetMenuItemLike {
  id?: unknown;
  type?: unknown;
  label?: unknown;
  qty?: unknown;
}

/** A kitchen plan line: only the keys read here. */
export interface SetLineLike {
  itemName?: unknown;
  source?: unknown;
  groupId?: unknown;
  notes?: unknown;
}

/** An item always included as the family's link writes it (`resolveSetMenuLines`). */
export interface AlwaysIncludedLine {
  [key: string]: unknown;
  id: string;
  itemName: string;
  quantity: number;
  notes: string;
  included: true;
  price: 0;
  source: "set_menu";
  groupId: string;
}

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");
const fold = (value: unknown): string => (typeof value === "string" ? value.normalize("NFC").trim().toLowerCase().replace(/\s+/g, " ") : "");
const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const linesOf = <T>(value: unknown): T[] => (Array.isArray(value) ? (value.filter(isRecord) as T[]) : []);

/** The set's portions rule, as `resolveSetMenuLines` writes it: the item's whole `qty` above 0, else 1. */
export function setItemPortionsOf(item: SetMenuItemLike): number {
  return typeof item.qty === "number" && Number.isInteger(item.qty) && item.qty > 0 ? item.qty : 1;
}

/** The items of a set menu that every set includes, each with its id and its name. */
export function alwaysIncludedItemsOf(templateItems: unknown): Array<SetMenuItemLike & { id: string; label: string }> {
  return linesOf<SetMenuItemLike>(templateItems)
    .filter((item) => item.type === "always_included" && text(item.id) !== "" && text(item.label) !== "")
    .map((item) => ({ ...item, id: text(item.id), label: text(item.label) }));
}

/** The line the family's link writes for an item always included. */
export function alwaysIncludedLineOf(item: SetMenuItemLike & { id: string; label: string }): AlwaysIncludedLine {
  return { id: `set_${item.id}`, itemName: item.label, quantity: setItemPortionsOf(item), notes: "", included: true, price: 0, source: "set_menu", groupId: item.id };
}

/** A set menu's marks: its items' ids, its choice groups' slot notes "(Pizza)", the names of the dishes it always includes. */
function marksOf(templateItems: unknown): { ids: Set<string>; slots: Set<string>; always: Set<string> } {
  const items = linesOf<SetMenuItemLike>(templateItems);
  return {
    ids: new Set(items.map((item) => text(item.id)).filter(Boolean)),
    slots: new Set(items.filter((item) => item.type === "choice_group" && text(item.label) !== "").map((item) => `(${text(item.label)})`)),
    always: new Set(alwaysIncludedItemsOf(templateItems).map((item) => fold(item.label))),
  };
}

/** The reading of `answersAlwaysIncluded` for one set menu, its marks read once. */
function answererOf(templateItems: unknown): (line: SetLineLike, item: { id: string; label: string }) => boolean {
  const marks = marksOf(templateItems);
  return (line, item) => {
    if (!isRecord(line) || line.source !== "set_menu") return false;
    const groupId = text(line.groupId);
    if (groupId === item.id) return true;
    // A line of another item of the set: that item's, whatever its name.
    if ((groupId && marks.ids.has(groupId)) || marks.slots.has(text(line.notes))) return false;
    return fold(line.itemName) !== "" && fold(line.itemName) === fold(item.label);
  };
}

/**
 * Whether a stored line answers an item always included of the set menu `templateItems`: a set-menu
 * line of its group id; else, when it is no other item's line of the set (by group id or slot note),
 * a set-menu line of its name.
 */
export function answersAlwaysIncluded(line: SetLineLike, item: { id: string; label: string }, templateItems: unknown): boolean {
  return answererOf(templateItems)(line, item);
}

/**
 * The list the set menu's lines are kept in: the kids', unless the kids' holds no set-menu line and
 * the adults' holds a line of this set menu (one of its items' group ids, a choice's slot note, or the
 * name of a dish it always includes: a plan of before that kept the set there). A dish the team put
 * "in the set" by hand in the adults' own menu is theirs: the set's dishes stay the kids'.
 */
export function setMenuListOf(kids: unknown, adults: unknown, templateItems: unknown): "kids" | "adults" {
  if (linesOf<SetLineLike>(kids).some((line) => line.source === "set_menu")) return "kids";
  const marks = marksOf(templateItems);
  const ofTheSet = (line: SetLineLike) =>
    line.source === "set_menu" && (marks.ids.has(text(line.groupId)) || marks.slots.has(text(line.notes)) || marks.always.has(fold(line.itemName)));
  return linesOf<SetLineLike>(adults).some(ofTheSet) ? "adults" : "kids";
}

/** The items always included that no line of `lines` answers, as the family's link would write them. */
export function missingAlwaysIncludedOf(templateItems: unknown, lines: unknown): AlwaysIncludedLine[] {
  const held = linesOf<SetLineLike>(lines);
  const answers = answererOf(templateItems);
  return alwaysIncludedItemsOf(templateItems)
    .filter((item) => !held.some((line) => answers(line, item)))
    .map(alwaysIncludedLineOf);
}

/**
 * Each item always included once, in the set menu's order: the first stored line that answers it,
 * else the line the family's link would write (the Day-of view's "Included").
 */
export function alwaysIncludedListedOf<T extends SetLineLike>(templateItems: unknown, lines: readonly T[]): Array<T | AlwaysIncludedLine> {
  const answers = answererOf(templateItems);
  return alwaysIncludedItemsOf(templateItems).map((item) => lines.find((line) => answers(line, item)) ?? alwaysIncludedLineOf(item));
}

/**
 * `lines` with each missing item always included listed once: after the list's set-menu lines, so
 * the set's dishes read together (at the top when the list holds none of them yet).
 */
export function withAlwaysIncludedLines<T>(lines: readonly T[], templateItems: unknown): Array<T | AlwaysIncludedLine> {
  const missing = missingAlwaysIncludedOf(templateItems, lines);
  if (missing.length === 0) return [...lines];
  let after = -1;
  lines.forEach((line, index) => {
    if (isRecord(line) && line.source === "set_menu") after = index;
  });
  return [...lines.slice(0, after + 1), ...missing, ...lines.slice(after + 1)];
}

/**
 * The kitchen plan's two lists as every reader lists the party's food: with the party's set menu on,
 * the set's list holds each of its items always included once. With the set menu off, or no set menu
 * to read, the lists as stored. The lists are never changed: new arrays are answered.
 */
export function menusWithAlwaysIncluded<K, A>(
  lists: { kids: readonly K[]; adults: readonly A[] },
  templateItems: unknown,
  setMenuEnabled: boolean,
): { kids: Array<K | AlwaysIncludedLine>; adults: Array<A | AlwaysIncludedLine> } {
  if (!setMenuEnabled || alwaysIncludedItemsOf(templateItems).length === 0) return { kids: [...lists.kids], adults: [...lists.adults] };
  return setMenuListOf(lists.kids, lists.adults, templateItems) === "adults"
    ? { kids: [...lists.kids], adults: withAlwaysIncludedLines(lists.adults, templateItems) }
    : { kids: withAlwaysIncludedLines(lists.kids, templateItems), adults: [...lists.adults] };
}

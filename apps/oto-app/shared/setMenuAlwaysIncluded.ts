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
 * twice.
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

/** Whether a stored line answers an item always included: a set-menu line of its group id, or of its name. */
export function answersAlwaysIncluded(line: SetLineLike, item: { id: string; label: string }): boolean {
  if (line.source !== "set_menu") return false;
  return text(line.groupId) === item.id || (fold(line.itemName) !== "" && fold(line.itemName) === fold(item.label));
}

/**
 * The list the set menu's lines are kept in, as the family's link and the POS's view read it: the
 * kids', unless only the adults' holds set-menu lines (a plan of before that kept them there).
 */
export function setMenuListOf(kids: unknown, adults: unknown): "kids" | "adults" {
  const holdsSet = (list: unknown) => linesOf<SetLineLike>(list).some((line) => line.source === "set_menu");
  return !holdsSet(kids) && holdsSet(adults) ? "adults" : "kids";
}

/** The items always included that no line of `lines` answers, as the family's link would write them. */
export function missingAlwaysIncludedOf(templateItems: unknown, lines: unknown): AlwaysIncludedLine[] {
  const held = linesOf<SetLineLike>(lines);
  return alwaysIncludedItemsOf(templateItems)
    .filter((item) => !held.some((line) => answersAlwaysIncluded(line, item)))
    .map(alwaysIncludedLineOf);
}

/**
 * Each item always included once, in the set menu's order: the first stored line that answers it,
 * else the line the family's link would write (the Day-of view's "Included").
 */
export function alwaysIncludedListedOf<T extends SetLineLike>(templateItems: unknown, lines: readonly T[]): Array<T | AlwaysIncludedLine> {
  return alwaysIncludedItemsOf(templateItems).map((item) => lines.find((line) => isRecord(line) && answersAlwaysIncluded(line, item)) ?? alwaysIncludedLineOf(item));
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
  return setMenuListOf(lists.kids, lists.adults) === "adults"
    ? { kids: [...lists.kids], adults: withAlwaysIncludedLines(lists.adults, templateItems) }
    : { kids: withAlwaysIncludedLines(lists.kids, templateItems), adults: [...lists.adults] };
}

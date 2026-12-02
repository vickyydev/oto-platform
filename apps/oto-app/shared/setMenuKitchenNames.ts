/**
 * SCRUM-1098 (BEO redesign story F, F1 and F4; BUILD_PLAN.md 5.1, M6, R6; DECISIONS.md D14 C):
 * THE KITCHEN'S OWN NAME AND PORTIONS FOR EACH SET-MENU CHOICE.
 *
 * A set menu's choices are named for the family ("Chicken" in the group "Fried Rice", "Mini
 * Pancakes" in "Sweets x2"), and a choice's slot label ("Pizza 1") is part of how the set is
 * sold. The kitchen cooks from dish names and portions. So beside each choice Settings keeps,
 * for the kitchen's papers only (`beo_set_menu_templates.items`, JSON keys, no migration):
 *
 *   - on a choice group: `optionKitchenNames` (option → the kitchen's name, "Chicken Fried
 *     Rice") and `optionPortions` (option → how many portions one choice of it is);
 *   - on an item always included: `kitchenName` and `portions`.
 *
 * Nothing is renamed: the options, their till codes (looked up by the option's text), the
 * parent's menu link and every booked party's stored lines stay as they are. A set menu prints
 * the kitchen's way only once ALL its choices and items have a kitchen name (R6: "Chicken" for
 * "Chicken Fried Rice" would be wrong); until then it prints as before and Settings says
 * "Kitchen names missing". One reader for Settings and the print: this file.
 */

/** The longest kitchen name Settings stores. */
export const KITCHEN_NAME_MAX = 120;
/** The most portions one choice can be (the set menu's `qty` keeps the same bound). */
export const KITCHEN_PORTIONS_MAX = 1000;

/** What Settings and the editor say of a set menu not every choice of which has a kitchen name. */
export const KITCHEN_NAMES_MISSING = "Kitchen names missing";

/** One set-menu item as the template stores it; only the keys read here. */
export interface SetMenuKitchenItem {
  id?: unknown;
  type?: unknown;
  label?: unknown;
  options?: unknown;
  qty?: unknown;
  kitchenName?: unknown;
  portions?: unknown;
  optionKitchenNames?: unknown;
  optionPortions?: unknown;
}

/** A choice or an item still without its kitchen name. */
export interface SetMenuKitchenGap {
  itemId: string;
  /** The item's label (the group's question, or the always-included dish). */
  label: string;
  /** The option of a choice group; null for an item always included. */
  option: string | null;
}

export interface SetMenuKitchenNames {
  /**
   * `complete`: every item always included and every option of every choice group has a
   * kitchen name, so the print uses them; `missing`: at least one has none, so the set menu
   * prints as before; `empty`: the set menu has nothing to name.
   */
  state: "complete" | "missing" | "empty";
  /** How many of the names the set menu needs are filled, and how many it needs. */
  named: number;
  total: number;
  missing: SetMenuKitchenGap[];
}

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");
const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

/** An option's words as Settings and a stored line compare them: case and spacing aside. */
export const foldOptionText = (value: unknown): string =>
  typeof value === "string" ? value.normalize("NFC").trim().toLowerCase().replace(/\s+/g, " ") : "";

/** The kitchen's name as stored, trimmed and single-spaced; null for none. */
export function kitchenNameText(value: unknown): string | null {
  const t = text(value).replace(/\s+/g, " ");
  return t ? t : null;
}

/** A stored count of portions: a whole number from 1 to KITCHEN_PORTIONS_MAX, else none. */
export function portionsCount(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= KITCHEN_PORTIONS_MAX ? value : null;
}

/** The value a per-option record keeps for an option: by its exact text, else by its words folded. */
function optionValue(map: unknown, option: string): unknown {
  const m = record(map);
  if (Object.prototype.hasOwnProperty.call(m, option)) return m[option];
  const folded = foldOptionText(option);
  if (!folded) return undefined;
  const key = Object.keys(m).find((k) => foldOptionText(k) === folded);
  return key === undefined ? undefined : m[key];
}

/** The choice group's option a stored line names (the option's own text), or null when it names none of them. */
export function optionOfItem(item: SetMenuKitchenItem, name: unknown): string | null {
  const options = Array.isArray(item.options) ? item.options.filter((o): o is string => typeof o === "string") : [];
  if (typeof name !== "string") return null;
  if (options.includes(name)) return name;
  const folded = foldOptionText(name);
  return folded ? options.find((o) => foldOptionText(o) === folded) ?? null : null;
}

/** The kitchen's name of a choice group's option, or of an item always included (option null). */
export function kitchenNameOf(item: SetMenuKitchenItem, option: string | null): string | null {
  if (item.type === "always_included") return kitchenNameText(item.kitchenName);
  if (item.type !== "choice_group" || option === null) return null;
  return kitchenNameText(optionValue(item.optionKitchenNames, option));
}

/** The portions Settings names for one choice of an option, or for an item always included (option null). */
export function portionsOf(item: SetMenuKitchenItem, option: string | null): number | null {
  if (item.type === "always_included") return portionsCount(item.portions);
  if (item.type !== "choice_group" || option === null) return null;
  return portionsCount(optionValue(item.optionPortions, option));
}

/** Whether every item and every option of a set menu has its kitchen name, and which have none. */
export function setMenuKitchenNamesOf(items: unknown): SetMenuKitchenNames {
  const missing: SetMenuKitchenGap[] = [];
  let total = 0;
  for (const raw of Array.isArray(items) ? items : []) {
    const item = record(raw) as SetMenuKitchenItem;
    const itemId = text(item.id);
    const label = text(item.label);
    if (item.type === "always_included") {
      total += 1;
      if (!kitchenNameOf(item, null)) missing.push({ itemId, label, option: null });
    } else if (item.type === "choice_group") {
      const options = Array.isArray(item.options) ? item.options.filter((o): o is string => typeof o === "string" && o.trim() !== "") : [];
      for (const option of options) {
        total += 1;
        if (!kitchenNameOf(item, option)) missing.push({ itemId, label, option });
      }
    }
  }
  const state = total === 0 ? "empty" : missing.length === 0 ? "complete" : "missing";
  return { state, named: total - missing.length, total, missing };
}

/**
 * The words Settings shows under a set menu whose kitchen names are not all filled: how many
 * are missing, and what the print does meanwhile. Null when nothing is missing.
 */
export function kitchenNamesMissingWords(names: SetMenuKitchenNames): string | null {
  if (names.state !== "missing") return null;
  const n = names.missing.length;
  return `${KITCHEN_NAMES_MISSING}: ${n} of ${names.total} ${names.total === 1 ? "choice" : "choices"} ${n === 1 ? "has" : "have"} no kitchen name yet. Until each has one, the kitchen print shows this set menu as before, with its slot labels.`;
}

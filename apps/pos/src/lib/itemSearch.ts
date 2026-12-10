/**
 * SCRUM-1236 — THE SEARCH BOX ON THE F&B MENU AND THE SHOP.
 *
 * The owner's design of 11 December puts a search box above the F&B menu
 * ("Search dish…") and above the Shop ("Search shop items…"), and his word the
 * same night: "make sure you add logic for search in shop tabs". The matching
 * is this one pure function, so both tabs find an item the same way.
 *
 * It filters the items the till has already loaded, across every category of
 * the tab, with no request: it works offline. What it reads of an item is its
 * name, the names it carries in other languages, and its code (a dish's
 * catalogue code, a shop item's SKU) when it has one. Case is ignored, and so
 * are the spaces around and between the words typed: every word typed must be
 * found in one of those, in any order, so "rice chicken" finds "Grilled
 * Chicken Rice" and "127" finds the dish coded "00127". Nothing typed (or only
 * spaces) is no search: every item is kept.
 */

/** What the search reads of an item: its name, its other-language names, its code. */
export interface SearchableItem {
  name: string;
  /** A dish's catalogue code (`MenuItem.code`). */
  code?: string | null;
  /** A shop item's stock-keeping code (`MerchItem.sku`). */
  sku?: string | null;
  /** Display names in other languages (`MenuItem.translations`). */
  translations?: Partial<Record<string, { name?: string | null } | undefined>> | null;
}

/** The words of what was typed: lower case, without the spaces. Empty means no search. */
export function searchWords(query: string): string[] {
  return query.toLocaleLowerCase().split(/\s+/).filter((word) => word.length > 0);
}

/** Everything the search may match on, in lower case. */
function textsOf(item: SearchableItem): string[] {
  const texts = [item.name, item.code, item.sku];
  for (const translation of Object.values(item.translations ?? {})) texts.push(translation?.name);
  return texts.flatMap((text) => (text && text.trim() ? [text.toLocaleLowerCase()] : []));
}

/** Whether an item answers what was typed. */
export function matchesSearch(item: SearchableItem, query: string): boolean {
  const words = searchWords(query);
  if (words.length === 0) return true;
  const texts = textsOf(item);
  return words.every((word) => texts.some((text) => text.includes(word)));
}

/** The items that answer what was typed, in their own order; all of them when nothing is typed. */
export function searchItems<T extends SearchableItem>(items: readonly T[], query: string): T[] {
  if (searchWords(query).length === 0) return [...items];
  return items.filter((item) => matchesSearch(item, query));
}

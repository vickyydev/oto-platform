/**
 * SCRUM-1138 (fault 2): A SET MENU'S CHOICES BELONG TO THAT SET MENU.
 *
 * A line that exists only as a choice of a set menu (a choice of one of its groups, or one of the
 * dishes it always includes) belongs to that set menu. When the party's set menu is changed to
 * another, or switched off, the old set menu's lines go: the papers and the POS's slips never
 * print an old set's dish beside the new set's choices. Everything else stays: a dish the team
 * added themselves (an extra, or a dish they put "in the set" by hand that no group of the set
 * names), the adults' own dishes, the bar. A line the POS has billed and paid is never removed:
 * the paid-line rule decides (SCRUM-1002: a set-menu dish is never held as paid, so this never
 * meets a paid line; the writers keep their paid-line check after it all the same).
 *
 * One reading for every writer: the record's Food & Drinks window and the older editor say so
 * before Save and send the lists without them; the server takes them out again on every Save that
 * changes the set menu (the window's part route, the older editor's Save, the Day-of view's
 * kitchen-plan write), so a client of before cannot keep them.
 */

/** What the window and the older editor say before Save when the set menu changes or is switched off. */
export const setMenuChangeWords = (oldSetName: string): string => `Changing the set menu removes the choices made for ${oldSetName}`;

/** A set menu as the kitchen plan names it. */
export interface PlanSetMenu {
  enabled?: unknown;
  templateId?: unknown;
}

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");
const fold = (value: unknown): string => (typeof value === "string" ? value.normalize("NFC").trim().toLowerCase().replace(/\s+/g, " ") : "");
const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const itemsOf = (value: unknown): Record<string, unknown>[] => (Array.isArray(value) ? value.filter(isRecord) : []);

/** The set menu a plan holds: its template id with the set menu on, else "" (none). */
export function heldSetMenuId(plan: PlanSetMenu | null | undefined): string {
  return plan?.enabled === true ? text(plan.templateId) : "";
}

/** What the family's menu page says when its link was made for a set menu the party no longer has. */
export const SET_MENU_LINK_STALE = "This menu link is for a set menu the party no longer has. Please ask the park for a new link.";

/**
 * Whether the family's link (made for `linkTemplateId`) is for a set menu the party no longer has: the
 * party's set menu switched off, or another one chosen since. A plan of before that names no set menu
 * of its own takes the link's, as it always has.
 */
export function setMenuLinkIsStale(plan: PlanSetMenu, linkTemplateId: unknown): boolean {
  if (plan.enabled === false) return true;
  const held = heldSetMenuId(plan);
  return held !== "" && held !== text(linkTemplateId);
}

/** Whether the party's set menu changes (or is switched off) from the one the plan held; a plan that held none never changes. */
export function setMenuChanges(was: PlanSetMenu | null | undefined, next: PlanSetMenu | null | undefined): boolean {
  const before = heldSetMenuId(was);
  return before !== "" && heldSetMenuId(next) !== before;
}

/**
 * Whether a stored line is a line of a set menu: a set-menu line carrying one of its items' ids as
 * its group; a line of before with no group id, by its slot note "(<group>)" or by the name of a dish
 * the set always includes (as the readers match it).
 */
export function isLineOfSetMenu(line: unknown, templateItems: unknown): boolean {
  if (!isRecord(line) || line.source !== "set_menu") return false;
  const items = itemsOf(templateItems);
  const groupId = text(line.groupId);
  if (groupId) return items.some((item) => text(item.id) === groupId);
  const note = text(line.notes);
  const name = fold(line.itemName);
  return items.some(
    (item) =>
      (item.type === "choice_group" && text(item.label) !== "" && note === `(${text(item.label)})`) ||
      (item.type === "always_included" && name !== "" && fold(item.label) === name),
  );
}

/**
 * The plan's lists without the lines of the set menus that go (`gone`: the old set menu's items, and
 * any other set menu's a client may have chosen meanwhile) that are not lines of the set menu the
 * party keeps (`kept`, none when it is switched off); and the lines taken out.
 */
export function withoutSetMenuLines<T>(
  lists: { kids: readonly T[]; adults: readonly T[] },
  gone: readonly unknown[],
  kept: unknown,
): { kids: T[]; adults: T[]; removed: T[] } {
  const removed: T[] = [];
  const goes = (line: T) => gone.some((items) => isLineOfSetMenu(line, items)) && !isLineOfSetMenu(line, kept);
  const keep = (list: readonly T[]) =>
    list.filter((line) => {
      if (!goes(line)) return true;
      removed.push(line);
      return false;
    });
  return { kids: keep(lists.kids), adults: keep(lists.adults), removed };
}

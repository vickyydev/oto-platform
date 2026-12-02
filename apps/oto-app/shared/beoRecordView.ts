/**
 * SCRUM-1094 (BEO redesign story B, B7; BUILD_PLAN.md 4.1, R9): THE SETTING
 * `beo_record_view`.
 *
 * The BEO record (direction C: a page of its own over the Events calendar)
 * replaces today's side-sheet editor park by park, on the owner's word. Until
 * a park's switch is on, every way into a party's BEO opens the side sheet
 * exactly as today. With it on, those ways open the record, and the side
 * sheet stays reachable from the record's More menu until story C's edit
 * windows replace it.
 *
 * Kept as one row of the park group's settings (`settings`, key
 * `beo_record_view`): the value is JSON naming the parks (branch ids) whose
 * switch is on, `{"parks":["<branch id>", …]}`. No row, an empty list, or a
 * value that cannot be read: off everywhere. A park of another park group in
 * the list is never read as on (the route answers only the reader's own parks).
 *
 * No Express, database or React import: the server's route, the client's hook
 * and the checks read the same words from here.
 */

/** The settings key. */
export const BEO_RECORD_VIEW_KEY = "beo_record_view";

/** What `GET /api/beo/record-view` answers and `PUT` answers after a change. */
export interface BeoRecordViewAnswer {
  /** The parks (branch ids) of the reader's park group whose BEOs open as the record. */
  parks: string[];
}

/** The parks a stored value names, each once, in the order stored; [] for anything unreadable. */
export function recordViewParksOf(value: unknown): string[] {
  if (typeof value !== "string" || !value.trim()) return [];
  let read: unknown;
  try {
    read = JSON.parse(value);
  } catch {
    return [];
  }
  const parks = read && typeof read === "object" && !Array.isArray(read) ? (read as { parks?: unknown }).parks : undefined;
  if (!Array.isArray(parks)) return [];
  const seen = new Set<string>();
  for (const park of parks) {
    if (typeof park !== "string") continue;
    const id = park.trim();
    if (id) seen.add(id);
  }
  return [...seen];
}

/** The stored value after one park's switch is set on or off; the other parks are kept as they were. */
export function recordViewValueWith(stored: unknown, branchId: string, on: boolean): string {
  const parks = recordViewParksOf(stored).filter((park) => park !== branchId);
  if (on) parks.push(branchId);
  return JSON.stringify({ parks });
}

/** Whether a party of this park opens as the record. A party with no park never does. */
export function recordViewOn(parks: readonly string[] | null | undefined, branchId: string | null | undefined): boolean {
  return !!branchId && !!parks && parks.includes(branchId);
}

/** The words of the switch on the BEO settings page, and its refusals. */
export const RECORD_VIEW_SWITCH_LABEL = "Open parties in the new BEO record";
export const RECORD_VIEW_SWITCH_HINT =
  "Off: a party opens in today's side panel. On: it opens as the new record page, and today's form stays one tap away in its More menu.";
export const RECORD_VIEW_ADMINS_ONLY = "Only an administrator can switch the BEO record on or off.";
export const RECORD_VIEW_PARK_NOT_FOUND = "The park was not found.";

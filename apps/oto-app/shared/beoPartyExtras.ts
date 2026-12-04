/**
 * A PARTY'S OWN EXTRAS (SCRUM-1170): the charges of a party that are no dish, no drink, no show
 * and no add-on of a package: entry tickets, a ticket promotion, an extra guest, a table
 * reservation, a cake service fee. Each is a line typed on the party with its name, how many
 * and its price, as many as the party has, on a party with a package or without one.
 *
 * Where they are kept: the party's billing row, `beo_event_billing.add_ons.extras`, beside the
 * reminders (`add_ons.partyDetails.items`). A package's add-ons stay the package's own lines
 * (`beo_package_snapshot_items`), which need a package: a party sold by the ticket has none, so
 * its charges could be kept nowhere with their price.
 *
 * Money is satang, as the package's lines keep it. `total` is the line's own total, the figure
 * a confirmation writes ("Entry for 11 adults: 2,750"); `unitPrice` is the price of one when it
 * is known, never worked out from a total that does not divide.
 *
 * The POS does not read these lines yet (its view of a party reads the package's add-ons): they
 * are the party's record, shown under the Event's "Add-ons and extras" and said so there.
 */

export const PARTY_EXTRAS_MAX = 100;
export const PARTY_EXTRA_MONEY_MAX = 10_000_000_000;

export interface BeoPartyExtra {
  id: string;
  confirmationLineKey?: string;
  label: string;
  qty: number;
  /** Satang for one; null when only the line's total is known. */
  unitPrice: number | null;
  /** Satang for the line. */
  total: number;
  notes?: string;
}

const recordOf = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
const wholeFrom = (value: unknown, min: number, max: number): number | null =>
  typeof value === "number" && Number.isInteger(value) && value >= min && value <= max ? value : null;

/** The party's extras as stored on its billing row's `add_ons`, read defensively: a line no reader can read is left out. */
export function partyExtrasOf(addOns: unknown): BeoPartyExtra[] {
  const stored = recordOf(addOns).extras;
  if (!Array.isArray(stored)) return [];
  return stored.flatMap((raw): BeoPartyExtra[] => {
    const line = recordOf(raw);
    const id = typeof line.id === "string" ? line.id : "";
    const label = typeof line.label === "string" ? line.label.trim() : "";
    const total = wholeFrom(line.total, 0, PARTY_EXTRA_MONEY_MAX);
    if (!id || !label || total === null) return [];
    const notes = typeof line.notes === "string" && line.notes.trim() ? line.notes.trim() : null;
    return [{ id, label, ...(typeof line.confirmationLineKey === "string" ? { confirmationLineKey: line.confirmationLineKey } : {}), qty: wholeFrom(line.qty, 1, 9999) ?? 1, unitPrice: wholeFrom(line.unitPrice, 0, PARTY_EXTRA_MONEY_MAX), total, ...(notes ? { notes } : {}) }];
  });
}

/** The sum of the extras' totals, satang. */
export const partyExtrasTotal = (extras: readonly Pick<BeoPartyExtra, "total">[]): number => extras.reduce((sum, e) => sum + e.total, 0);

const fold = (text: string): string => text.normalize("NFC").trim().toLowerCase().replace(/\s+/g, " ");

/** Each original charge matches at most once by its terms. A reread can also identify
 * the same source line after the model or the reviewer changes its wording. */
export function mergePartyExtras(held: readonly BeoPartyExtra[], said: readonly BeoPartyExtra[]): { lines: BeoPartyExtra[]; changed: number } {
  const lines = [...held];
  const used = new Set<number>();
  const incomingKeys = new Set(said.map(line => line.confirmationLineKey).filter(Boolean));
  let changed = 0;
  for (const line of said) {
    const sameTerms = (saved: BeoPartyExtra) => fold(saved.label) === fold(line.label) && saved.qty === line.qty && saved.total === line.total
      && saved.unitPrice === line.unitPrice && fold(saved.notes ?? "") === fold(line.notes ?? "");
    const sameId = lines.findIndex(saved => saved.id === line.id || (!!line.confirmationLineKey && saved.confirmationLineKey === line.confirmationLineKey));
    if (sameId >= 0) {
      used.add(sameId);
      if (!sameTerms(lines[sameId]!)) {
        lines[sameId] = { ...line, id: lines[sameId]!.id };
        changed++;
      }
      continue;
    }
    const byTerms = held.findIndex((saved, i) => !used.has(i) && !incomingKeys.has(saved.confirmationLineKey)
      && (!line.confirmationLineKey || !saved.confirmationLineKey || saved.confirmationLineKey.split("-")[0] !== line.confirmationLineKey.split("-")[0]) && sameTerms(saved));
    if (byTerms >= 0) {
      used.add(byTerms);
      if (line.confirmationLineKey && held[byTerms]!.confirmationLineKey !== line.confirmationLineKey) {
        lines[byTerms] = { ...held[byTerms]!, confirmationLineKey: line.confirmationLineKey };
        changed++;
      }
    } else {
      lines.push(line);
      changed++;
    }
  }
  return { lines, changed };
}

/** "Entry for adults × 11 · ฿2,750" as the record reads a line (`baht` formats satang). */
export function partyExtraWords(extra: BeoPartyExtra, baht: (satang: number) => string): string {
  return `${extra.label}${extra.qty > 1 ? ` × ${extra.qty}` : ""}${extra.qty > 1 && extra.unitPrice !== null ? ` at ${baht(extra.unitPrice)} each` : ""} · ${baht(extra.total)}${extra.notes ? ` · ${extra.notes}` : ""}`;
}

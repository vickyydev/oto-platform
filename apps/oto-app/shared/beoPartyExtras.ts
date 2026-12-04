import { z } from "zod";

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
export const PARTY_EXTRA_NAME_MAX = 200;
export const PARTY_EXTRA_NOTE_MAX = 500;
const MONEY_MAX = 10_000_000_000;

export interface BeoPartyExtra {
  id: string;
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
    const total = wholeFrom(line.total, 0, MONEY_MAX);
    if (!id || !label || total === null) return [];
    const notes = typeof line.notes === "string" && line.notes.trim() ? line.notes.trim() : null;
    return [{ id, label, qty: wholeFrom(line.qty, 1, 9999) ?? 1, unitPrice: wholeFrom(line.unitPrice, 0, MONEY_MAX), total, ...(notes ? { notes } : {}) }];
  });
}

/** The sum of the extras' totals, satang. */
export const partyExtrasTotal = (extras: readonly Pick<BeoPartyExtra, "total">[]): number => extras.reduce((sum, e) => sum + e.total, 0);

/** One extra as a part's Save or an approval sends it (satang). */
export const partyExtraSchema = z
  .object(
    {
      id: z.string({ invalid_type_error: "an extra is not an extra" }).min(1, "an extra is not an extra").max(100, "an extra is not an extra"),
      label: z.string({ invalid_type_error: "the extra's name is text" }).trim().min(1, "the extra's name is empty").max(PARTY_EXTRA_NAME_MAX, `the extra's name is at most ${PARTY_EXTRA_NAME_MAX} characters`),
      qty: z.number({ invalid_type_error: "the extra's count is a whole number" }).int("the extra's count is a whole number").min(1, "the extra's count is 1 or more").max(9999, "the extra's count is at most 9,999"),
      unitPrice: z.number({ invalid_type_error: "the extra's price is an amount" }).int("the extra's price is an amount").min(0, "the extra's price is 0 or more").max(MONEY_MAX, "the extra's price is too large").nullable(),
      total: z.number({ invalid_type_error: "the extra's total is an amount" }).int("the extra's total is an amount").min(0, "the extra's total is 0 or more").max(MONEY_MAX, "the extra's total is too large"),
      notes: z.string({ invalid_type_error: "the extra's note is text" }).max(PARTY_EXTRA_NOTE_MAX, `the extra's note is at most ${PARTY_EXTRA_NOTE_MAX} characters`).optional(),
    },
    { invalid_type_error: "an extra is not an extra" },
  )
  .strict();

export const partyExtrasSchema = z.array(partyExtraSchema, { invalid_type_error: "the extras are a list" }).max(PARTY_EXTRAS_MAX, `the extras are at most ${PARTY_EXTRAS_MAX}`);

const fold = (text: string): string => text.normalize("NFC").trim().toLowerCase().replace(/\s+/g, " ");

/** Match each saved charge once, so an intentional pair survives a repeat approval. */
export function extrasAdded(held: readonly BeoPartyExtra[], said: readonly BeoPartyExtra[]): BeoPartyExtra[] {
  const unmatched = [...held];
  return said.filter(line => {
    const match = unmatched.findIndex(saved =>
      fold(saved.label) === fold(line.label) && saved.qty === line.qty && saved.total === line.total
      && saved.unitPrice === line.unitPrice && fold(saved.notes ?? "") === fold(line.notes ?? ""));
    if (match < 0) return true;
    unmatched.splice(match, 1);
    return false;
  });
}

/** "Entry for adults × 11 · ฿2,750" as the record reads a line (`baht` formats satang). */
export function partyExtraWords(extra: BeoPartyExtra, baht: (satang: number) => string): string {
  return `${extra.label}${extra.qty > 1 ? ` × ${extra.qty}` : ""}${extra.qty > 1 && extra.unitPrice !== null ? ` at ${baht(extra.unitPrice)} each` : ""} · ${baht(extra.total)}${extra.notes ? ` · ${extra.notes}` : ""}`;
}

import type { PartyChargeItem } from './events';
import { PREP_TICKET_TITLE, groupPrepTickets, type PrintingPrepStation } from './print';

/**
 * SCRUM-1200 (wave 2) — A PARTY GUEST'S ORDER REACHES THE KITCHEN AND THE BAR.
 *
 * At the food station a party guest's wristband is scanned and, when the host
 * pays, the order goes on the party bill (`POST /parties/:id/charges` with the
 * band) instead of being sold. A charge prints nothing by itself — the party
 * page's charges never have and still do not — but an order taken at the food
 * station is a live food order: without a ticket the kitchen never sees it.
 *
 * So a charge that carries a band, and items that name their preparation
 * station, gives each station the ticket a food sale gives it: the same
 * grouping (`groupPrepTickets` — kitchen before bar, `none` prints nothing),
 * the same lines (quantity, name with its options, the item's own note), the
 * band holder and their allergy line, and the order's note. What sets it apart
 * from a sale's ticket is the head: "Party guest order" over the party's
 * booking number (or its name, as the kitchen plan names it), then the party's
 * name and the guest's band. It carries no `variant`, so the renderer draws no
 * VOID or UPDATED band: it reads as a new order, not as a change to the party's
 * planned menu.
 *
 * An item with no station named — every item of a party page's charge, which
 * the food station did not send — is left off, so such a charge prints nothing
 * even with a band on it.
 */

/** The word the ticket is headed with (the renderer prints it in capitals). */
export const PARTY_ORDER_HEADING = 'Party guest order';

/** What the ticket says beside the band: nothing is collected at the counter. */
export const PARTY_ORDER_ON_BILL = 'On the party bill';

export interface PartyOrderTicketInput {
  items: readonly PartyChargeItem[];
  /** The party's name as the kitchen plan shows it (the OTO App's title). */
  partyName: string;
  bookingNumber: string | null;
  /** The band in words: its wearer and short code (`partyBandLabelOf`). */
  bandLabel: string;
  /** Whom the order is for, printed "For …" where the template shows it. */
  holderName: string | null;
  /** The wearer's own allergy line; null for an adult's band or nothing recorded. */
  allergiesMedical: string | null;
  orderNote: string | null;
  /** When the order was taken, "HH:MM" on the park's clock. */
  time: string;
}

/** The prep ticket's document (`PrepTicketData` in `@oto/print`) for a party guest's order. */
export interface PartyOrderTicketDocument {
  title: string;
  heading: string;
  orderRef: string;
  time: string;
  holderName?: string;
  allergiesMedical?: string;
  details: string[];
  lines: { qty: number; name: string; note?: string }[];
  orderNote?: string;
}

/** One ticket per station with items, kitchen first; empty when no item names a station that prints. */
export function partyOrderTickets(
  input: PartyOrderTicketInput,
): { station: PrintingPrepStation; document: PartyOrderTicketDocument }[] {
  const named = input.items.filter((item) => item.prepStation !== undefined && item.qty > 0);
  if (named.length === 0) return [];
  const booking = input.bookingNumber?.trim() || null;
  const party = input.partyName.trim();
  const orderRef = booking ?? (party || 'Party');
  const details = [...(booking && party ? [party] : []), `Band ${input.bandLabel}`, PARTY_ORDER_ON_BILL];
  const holder = input.holderName?.trim() || undefined;
  const allergy = input.allergiesMedical?.trim() || undefined;
  const orderNote = input.orderNote?.trim() || undefined;
  return groupPrepTickets(named).map((ticket) => ({
    station: ticket.station,
    document: {
      title: PREP_TICKET_TITLE[ticket.station],
      heading: PARTY_ORDER_HEADING,
      orderRef,
      time: input.time,
      ...(holder ? { holderName: holder } : {}),
      ...(allergy ? { allergiesMedical: allergy } : {}),
      details,
      lines: ticket.lines.map((item) => ({
        qty: item.qty,
        name: item.name,
        ...(item.note?.trim() ? { note: item.note.trim() } : {}),
      })),
      ...(orderNote ? { orderNote } : {}),
    },
  }));
}

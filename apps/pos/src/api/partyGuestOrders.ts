// SCRUM-1200 (wave 2) — GUESTS' ORDERS DURING A PARTY, BY THE HOST'S CHOICE.
//
//   GET  /parties/band                 a scanned wristband, resolved to its party
//   POST /parties/:id/charges          the host pays: the order on the party bill, with the band
//   POST /parties/:id/guest-orders     the guest paid: their own food sale, recorded under the party
//
// The charge is the party page's own path (`partiesApi.charge`); only the band
// is added. Each write carries ids minted for its press and kept for a retry.

import { newId, type PartyBandAnswer, type PartyGuestOrderAnswer, type PrepStation } from '@oto/shared';
import { api, ApiError, NetworkError } from './client';
import { partiesApi } from './parties';

const satang = (baht: number): number => Math.round(baht * 100);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A scanned code, resolved to its party at this branch; `not_party` for any other band. */
export function resolvePartyBand(branchId: string, code: string): Promise<PartyBandAnswer> {
  const q = new URLSearchParams({ branchId, band: code.trim() });
  return api.get<PartyBandAnswer>(`/parties/band?${q}`);
}

/** `notes` (SCRUM-1200): why a kitchen or bar ticket of the order did not print; empty when they all went. */
export type PartyOrderOutcome = { ok: true; notes?: string[] } | { ok: false; message: string; retryable: boolean };

function failureOf(err: unknown): { ok: false; message: string; retryable: boolean } {
  const retryable =
    err instanceof NetworkError || !(err instanceof ApiError) || err.status >= 500 || err.code === 'IDEMPOTENCY_IN_FLIGHT';
  const message =
    err instanceof ApiError || err instanceof NetworkError ? err.message : err instanceof Error ? err.message : String(err);
  return { ok: false, message, retryable };
}

/** One line of the order as the till lists it, in baht. */
export interface PartyOrderLine {
  name: string;
  qty: number;
  lineTotal: number;
  /** Where the item is made, as its food sale line says: the kitchen and the bar print it. */
  prepStation?: PrepStation;
  /** The item's own note for the kitchen. */
  note?: string;
}

/**
 * The host pays: the order on the party bill, the band that ordered recorded on
 * the charge. Its kitchen and bar items print at their stations, once, as a
 * food sale's do (the platform's `party-order-tickets.ts`).
 */
export async function chargeOrderToParty(args: {
  branchId: string;
  eventId: string;
  bandId: string;
  items: PartyOrderLine[];
  total: number;
  /** The order's note for the kitchen and the bar. */
  orderNote?: string;
  stationId?: string | null;
  ids: { id: string; actionId: string };
}): Promise<PartyOrderOutcome> {
  const orderNote = args.orderNote?.trim().slice(0, 500);
  try {
    const answer = await partiesApi.charge(args.eventId, {
      branchId: args.branchId,
      chargeId: args.ids.id,
      actionId: args.ids.actionId,
      kind: 'fnb',
      items: args.items.map((it) => {
        const note = it.note?.trim().slice(0, 500);
        return {
          name: it.name.trim() || 'Item',
          qty: Math.max(0, Math.round(it.qty)),
          lineTotalSatang: Math.max(0, satang(it.lineTotal)),
          ...(it.prepStation ? { prepStation: it.prepStation } : {}),
          ...(note ? { note } : {}),
        };
      }),
      totalSatang: satang(args.total),
      bandId: args.bandId,
      ...(orderNote ? { orderNote } : {}),
      ...(args.stationId && UUID.test(args.stationId) ? { stationId: args.stationId } : {}),
    });
    return { ok: true, notes: answer.receiptNotes ?? [] };
  } catch (err) {
    return failureOf(err);
  }
}

/** The guest paid: their own food sale, recorded under the party (never on its bill). */
export async function linkGuestOrderToParty(args: {
  branchId: string;
  eventId: string;
  bandId: string;
  saleId: string;
  stationId?: string | null;
  linkId?: string;
}): Promise<PartyOrderOutcome> {
  const linkId = args.linkId ?? newId();
  try {
    await api.post<PartyGuestOrderAnswer>(
      `/parties/${encodeURIComponent(args.eventId)}/guest-orders`,
      {
        branchId: args.branchId,
        linkId,
        saleId: args.saleId,
        bandId: args.bandId,
        ...(args.stationId && UUID.test(args.stationId) ? { stationId: args.stationId } : {}),
      },
      { idempotencyKey: `party-guest-order:${linkId}` },
    );
    return { ok: true };
  } catch (err) {
    return failureOf(err);
  }
}

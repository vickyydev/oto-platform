import { walkUpsOnTab } from './party-settlement-walkups';
import { and, asc, eq, inArray, isNull, ne } from 'drizzle-orm';
import { band, eventAttendeeLink, eventCheckin, partySettlement } from '@oto/db';
import { bandShortCode, type PartyRefundGuestOnTab, type PartyRefundNotice } from '@oto/shared';
import { bandChargeState, bandDiscardBalance, depositQrsWaiting, waitingOn } from './parties';
import { AppError } from '../lib/errors';
import { partyLedgersOf } from './party-tab';
import type { Exec } from './tx';

/**
 * SCRUM-1200 — WHAT A SETTLEMENT'S REFUND WINDOW NEEDS TO KNOW ABOUT THE
 * PARTY'S GUESTS. Null for a sale that is no party's settlement.
 *
 *   - `bandsIssued`: the wristbands issued to the party's guests as they
 *     arrived — every band of the party's check-ins (an arrival's, a named
 *     guest's; not one the OTO App took back), a replaced band counted once,
 *     through the band that replaced it. The settlement sale's own bands are
 *     not arrivals: a party settled with none sees the refund as before;
 *   - `bandsActive`: of those, the ones still active: a guest checked in on a
 *     band nobody stopped. The refund itself stops none of the arrivals' bands;
 *   - `onTab`: the party's guests on its tab (`billing = 'party_tab'`), each
 *     with the band they wear and whether the tab still owes their charge — read
 *     as a discard and a cancelled settlement read it (`band-discard.ts`,
 *     `party-tab-release.ts`): the tab's charges less its payments and less
 *     what a payment still waiting holds, oldest guest first.
 *
 * Read only: nothing is locked or written.
 */
export async function partyRefundNoticeOf(db: Exec, saleId: string, options: { forDisplay?: boolean } = {}): Promise<PartyRefundNotice | null> {
  const [settlement] = await db
    .select({ id: partySettlement.id, branchId: partySettlement.branchId, eventId: partySettlement.otoappEventId })
    .from(partySettlement)
    .where(eq(partySettlement.saleId, saleId))
    .limit(1);
  if (!settlement) return null;
  const { branchId, eventId } = settlement;

  const bands = await db
    .select({ id: band.id, status: band.status, kind: band.kind, code: band.code, checkinId: band.eventCheckinId, createdAt: band.createdAt })
    .from(band)
    .innerJoin(eventCheckin, eq(eventCheckin.id, band.eventCheckinId))
    .where(
      and(eq(eventCheckin.otoappEventId, eventId.toLowerCase()), isNull(eventCheckin.undoneAt), ne(band.status, 'replaced')),
    );

  const links = await db
    .select()
    .from(eventAttendeeLink)
    .where(
      and(
        eq(eventAttendeeLink.branchId, branchId),
        eq(eventAttendeeLink.otoappEventId, eventId),
        eq(eventAttendeeLink.billing, 'party_tab'),
        isNull(eventAttendeeLink.archivedAt),
      ),
    )
    .orderBy(asc(eventAttendeeLink.createdAt), asc(eventAttendeeLink.id));

  const onTab: PartyRefundGuestOnTab[] = [];
  if (links.length > 0) {
    const arrivals = await db
      .select({ id: eventCheckin.id, linkId: eventCheckin.linkId, childName: eventCheckin.childName, parentName: eventCheckin.parentName })
      .from(eventCheckin)
      .where(and(inArray(eventCheckin.linkId, links.map((l) => l.id)), isNull(eventCheckin.undoneAt)));
    // A historical refund can still be recorded when the current HR party is no longer available.
    const balance = options.forDisplay ? await bandDiscardBalance(db, branchId, eventId).catch((error: unknown) => {
      if (error instanceof AppError && (error.statusCode === 404 || error.code === 'EVENTS_SEAM_NOT_GRANTED' || error.code === 'PARTY_DEPOSIT_REVIEW_REQUIRED')) return null;
      throw error;
    }) : null;
    let room = balance ? balance.outstandingSatang - balance.reservedSatang : 0;
    if (!options.forDisplay) {
      // The refund audit records the allocation against the tab ledger as it stood when the refund was made.
      const ledgers = (await partyLedgersOf(db, { branchId, eventIds: [eventId] })).get(eventId);
      const charges = links.reduce((sum, l) => sum + l.priceSnapshotSatang, 0)
        + (ledgers?.charges ?? []).reduce((sum, c) => sum + c.totalSatang, 0);
      const paid = (ledgers?.payments ?? []).reduce((sum, p) => sum + p.amountSatang, 0);
      const waiting = (await waitingOn(db, branchId, eventId)).filter(a => (a.additionalBillId ?? null) === null);
      const reserved = [...waiting, ...await depositQrsWaiting(db, branchId, eventId)].reduce((sum, a) => sum + a.amountSatang, 0);
      room = charges - paid - reserved;
    }
    const retained = options.forDisplay ? (await walkUpsOnTab(db, branchId, eventId)).paidLinkIds : undefined;
    for (const link of links) {
      const arrival = arrivals.find((a) => a.linkId === link.id) ?? null;
      const worn = arrival ? bands.filter((b) => b.checkinId === arrival.id) : [];
      // The live band first, else the newest one stopped.
      const b = worn.find((w) => w.status === 'active') ?? worn.sort((x, y) => y.createdAt.getTime() - x.createdAt.getTime())[0] ?? null;
      const unpaid = !retained?.has(link.id) && link.priceSnapshotSatang > 0 && room >= link.priceSnapshotSatang;
      if (unpaid) room -= link.priceSnapshotSatang;
      onTab.push({
        linkId: link.id,
        guestName: arrival ? ((b?.kind === 'adult' ? arrival.parentName : arrival.childName) ?? arrival.childName ?? null) : null,
        bandId: b?.id ?? null,
        bandKind: b ? (b.kind === 'adult' ? 'adult' : 'kid') : null,
        bandShortCode: b ? bandShortCode(b.code) : null,
        bandStatus: b?.status ?? null,
        priceSatang: link.priceSnapshotSatang,
        unpaid,
        ...(options.forDisplay ? { discardChargeState: retained?.has(link.id) ? 'paid' : balance ? bandChargeState(link.priceSnapshotSatang, balance) : 'unavailable' } : {}),
      });
    }
  }

  return {
    eventId,
    settlementId: settlement.id,
    bandsIssued: bands.length,
    bandsActive: bands.filter((b) => b.status === 'active').length,
    onTab,
  };
}

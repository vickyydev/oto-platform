import { and, eq, inArray, isNull } from 'drizzle-orm';
import { auditLog, eventAttendeeLink, eventCheckin, partySettlement } from '@oto/db';
import { audit } from './audit';
import { depositQrsWaiting, waitingOn } from './parties';
import { lockParty, partyLedgersOf } from './party-tab';
import type { Tx } from './tx';

/**
 * SCRUM-1200 — A CANCELLED SETTLEMENT LETS GO OF THE TAB CHARGES IT CAUSED.
 *
 * A guest banded while a party's settlement is open, beyond the counts it
 * settled, goes on the party's tab at the package's extra price under THAT
 * settlement (`party-arrivals.ts`; the arrival's audit names the settlement).
 * When the settlement's open sale is voided (Cancel settlement), those guests
 * go back to free at ฿0 in the same transaction, each audited, so the next
 * Settle party counts them from the arrivals and is not refused for walk-ups
 * on the tab.
 *
 * Under the party's lock (the one Take balance takes), and only for what the
 * tab has not been paid for: its charges less its payments and less what a
 * payment still waiting holds (the rule a discard keeps, `band-discard.ts`).
 * A charge already collected stays on the tab, as before.
 *
 * A walk-up the check-in board put on the tab, or a guest billed under another
 * settlement, is never touched. Answers the links released.
 */
export async function releaseSettlementTabArrivals(
  tx: Tx,
  q: {
    saleId: string;
    actor: { accountId: string | null; operatorId: string; requestId?: string | undefined };
    now: Date;
  },
): Promise<string[]> {
  const [settlement] = await tx
    .select({ id: partySettlement.id, branchId: partySettlement.branchId, eventId: partySettlement.otoappEventId })
    .from(partySettlement)
    .where(eq(partySettlement.saleId, q.saleId))
    .limit(1);
  if (!settlement) return [];
  const { branchId, eventId } = settlement;
  await lockParty(tx, eventId);
  const onTab = await tx
    .select()
    .from(eventAttendeeLink)
    .where(
      and(
        eq(eventAttendeeLink.branchId, branchId),
        eq(eventAttendeeLink.otoappEventId, eventId),
        eq(eventAttendeeLink.billing, 'party_tab'),
        isNull(eventAttendeeLink.archivedAt),
      ),
    );
  if (onTab.length === 0) return [];
  const arrivals = await tx
    .select({ id: eventCheckin.id, linkId: eventCheckin.linkId })
    .from(eventCheckin)
    .where(inArray(eventCheckin.linkId, onTab.map((l) => l.id)));
  if (arrivals.length === 0) return [];
  const billed = await tx
    .select({ entityId: auditLog.entityId, after: auditLog.after })
    .from(auditLog)
    .where(
      and(
        eq(auditLog.entityType, 'event_checkin'),
        eq(auditLog.action, 'party.arrival'),
        inArray(auditLog.entityId, arrivals.map((a) => a.id)),
      ),
    );
  const underThis = new Set(
    billed
      .filter((a) => (a.after as { settlementId?: unknown } | null)?.settlementId === settlement.id)
      .map((a) => a.entityId),
  );
  const linkIds = new Set(arrivals.filter((a) => underThis.has(a.id)).map((a) => a.linkId));
  const links = onTab.filter((l) => linkIds.has(l.id) && l.priceSnapshotSatang > 0);
  if (links.length === 0) return [];

  // What the tab has not been paid for, and no payment still waiting holds.
  const ledgers = (await partyLedgersOf(tx, { branchId, eventIds: [eventId] })).get(eventId)!;
  const charges =
    onTab.reduce((sum, l) => sum + l.priceSnapshotSatang, 0) + ledgers.charges.reduce((sum, c) => sum + c.totalSatang, 0);
  const paid = ledgers.payments.reduce((sum, p) => sum + p.amountSatang, 0);
  const waiting = (await waitingOn(tx, branchId, eventId)).filter((a) => (a.additionalBillId ?? null) === null);
  const reserved = [...waiting, ...(await depositQrsWaiting(tx, branchId, eventId))].reduce((sum, a) => sum + a.amountSatang, 0);
  let room = charges - paid - reserved;

  const released: string[] = [];
  for (const link of links) {
    if (room < link.priceSnapshotSatang) continue;
    room -= link.priceSnapshotSatang;
    await tx
      .update(eventAttendeeLink)
      .set({ billing: 'free', priceSnapshotSatang: 0, updatedAt: q.now })
      .where(and(eq(eventAttendeeLink.id, link.id), eq(eventAttendeeLink.billing, 'party_tab')));
    await audit.record(tx, {
      actorAccountId: q.actor.accountId,
      operatorId: q.actor.operatorId,
      branchId,
      action: 'party.tab_arrival_released',
      entityType: 'event_attendee_link',
      entityId: link.id,
      requestId: q.actor.requestId ?? null,
      before: { billing: link.billing, priceSnapshotSatang: link.priceSnapshotSatang },
      after: { billing: 'free', priceSnapshotSatang: 0, eventId, settlementId: settlement.id, saleId: q.saleId },
    });
    released.push(link.id);
  }
  return released;
}

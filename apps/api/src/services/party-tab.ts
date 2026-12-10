import { additionalBillsOf } from "./party-additional-bills";
import { guestOrdersOf, partyBandLabelOf } from './party-guest-order-read';
import { receiptsOfBills } from './party-additional-bill-receipt';
import { partyDepositHistoriesOf, type PartyDepositHistory } from './party-deposit-balance';
import { partyCancellationsOf } from './party-cancellation-read';
import { and, asc, eq, inArray, or, sql } from 'drizzle-orm';
import {
  account,
  band,
  employee,
  eventCheckin,
  partyAdditionalBill,
  partyCharge,
  partyDepositRequest,
  partyEdit,
  partyPayment,
  partySettlement,
  paymentAttempt,
  sale,
} from '@oto/db';
import {
  PARTY_DEPOSIT_CARRY,
  PAYMENT_ATTEMPT_TAKEN_STATUSES,
  PartyChargeItemSchema,
  deriveId,
  isPartyDepositFact,
  partyBillOf,
  partySettlementLive,
  type PartyBill,
  type PartyChargeItem,
  type PartyChargeView,
  type PartyEditFields,
  type PartyEditState,
  type PartyStoredEditFields,
  type PartyPaymentView,
  type PartySettlementState,
  type PartySettlementView,
} from '@oto/shared';
import type { SeamEvent } from './otoapp-events';
import type { Exec, Tx } from './tx';

/**
 * S2-20 E4 — THE PARTY TAB, READ (SCRUM-217; plan
 * docs/progress/plans/events-kiosk/PLAN.md §3, §8 and the E4 row of §9).
 *
 * A party's bill is two halves (`PartyBooking`, types.ts:1344):
 *
 *   - the OTO App's — the booking, its base price and its deposit — read
 *     through the seam (`otoapp-events.ts`), never copied here;
 *   - the POS's own — the charges and payments the till added, and the edits a
 *     till made that the OTO App has not taken yet — read from `pos`.
 *
 * This file puts the two together: the till's pending edits laid over the
 * app's event (`overlayPartyEdits`), the POS's ledgers as the prototype's
 * `PartyExtraCharge` and `PartyPayment` rows, and the bill worked out as
 * `lib/party.ts` works it out (`partyBillOf`). It names no OTO App table and
 * no view (H1): the event arrives from the seam.
 */

type EditRow = typeof partyEdit.$inferSelect;

/** A till's edit, with the name of whoever made it. */
export type PartyEditWithStaff = EditRow & { staffName: string | null };

/** The POS's half of one party. */
export interface PartyLedgers {
  depositHistory?: PartyDepositHistory;
  charges: PartyChargeView[];
  payments: PartyPaymentView[];
  /**
   * SCRUM-1100 (H1) — the deposits taken at the POS, oldest first: part of the
   * party's one deposit (laid over the app's figure by their write-back's fact),
   * never tab money, so never in `payments`.
   */
  deposits: PartyPaymentView[];
  /** Every edit a till made, oldest first, whatever the OTO App made of it. */
  edits: PartyEditWithStaff[];
  /** SCRUM-804 — the party's settlement sale, the one not taken over by a later one; null when none. */
  settlement: PartySettlementView | null;
  additionalBills?: import("@oto/shared").PartyAdditionalBill[];
  /** SCRUM-1200 — the guests' own paid food sales recorded under the party: never on its bill. */
  guestOrders?: import('@oto/shared').PartyGuestOrderView[];
  /** SCRUM-1200 — the party cancelled at the till, with what happened to its deposits. */
  cancellation?: import('@oto/shared').PartyCancellationView | null;
}

/** A settlement's state, from its sale's. */
export function partySettlementStateOf(status: string): PartySettlementState {
  if (status === 'finalised') return 'settled';
  if (status === 'voided') return 'voided';
  if (status === 'refunded') return 'refunded';
  return 'open';
}

/**
 * SCRUM-1200 — the deposit a settlement carried onto the party's tab, off its
 * stored quote (`depositCarriedSatang`); 0 for one that carried none or was
 * stored before the carry existed.
 */
export function depositCarriedOf(plan: unknown): number {
  const carried = (plan as { quote?: { depositCarriedSatang?: unknown } } | null)?.quote?.depositCarriedSatang;
  return typeof carried === 'number' && Number.isSafeInteger(carried) && carried > 0 ? carried : 0;
}

/** What the park calls a member of staff: their nickname, then their name. */
const nameOf = (r: { name: string | null; nickname: string | null }): string | null =>
  r.nickname?.trim() || r.name?.trim() || null;

/** A stored breakdown, read defensively: the column is checked to be an array, its lines are not. */
function itemsOf(value: unknown): PartyChargeItem[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    const parsed = PartyChargeItemSchema.safeParse(item);
    return parsed.success ? [parsed.data] : [];
  });
}

/** One transaction at a time per party: a charge, a payment and an edit of the same party queue. */
export async function lockParty(tx: Tx, eventId: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`party-tab:${eventId.toLowerCase()}`}, 0))`);
}

/**
 * The POS's half of some parties, in three reads for all of them — never a
 * round per party. Every party asked about has an entry, empty when the till
 * has done nothing to it.
 */
export async function partyLedgersOf(
  db: Exec,
  q: { branchId: string; eventIds: readonly string[] },
): Promise<Map<string, PartyLedgers>> {
  const out = new Map<string, PartyLedgers>();
  for (const id of q.eventIds) out.set(id, { charges: [], payments: [], deposits: [], edits: [], settlement: null });
  if (q.eventIds.length === 0) return out;
  const ids = [...q.eventIds];

  const charges = await db
    .select({
      row: partyCharge,
      name: employee.name,
      nickname: employee.nickname,
      // SCRUM-1200 — the party wristband a guest ordered with, in words.
      bandKind: band.kind,
      bandCode: band.code,
      bandChild: eventCheckin.childName,
      bandParent: eventCheckin.parentName,
    })
    .from(partyCharge)
    .leftJoin(account, eq(account.id, partyCharge.accountId))
    .leftJoin(employee, eq(employee.id, account.employeeId))
    .leftJoin(band, eq(band.id, partyCharge.bandId))
    .leftJoin(eventCheckin, eq(eventCheckin.id, band.eventCheckinId))
    .where(and(eq(partyCharge.branchId, q.branchId), inArray(partyCharge.otoappEventId, ids)))
    .orderBy(asc(partyCharge.chargedAt), asc(partyCharge.id));
  for (const c of charges) {
    out.get(c.row.otoappEventId)?.charges.push({
      id: c.row.id,
      additionalBillId: c.row.additionalBillId,
      kind: c.row.kind,
      items: itemsOf(c.row.items),
      totalSatang: c.row.totalSatang,
      chargedBy: nameOf(c),
      chargedById: c.row.accountId,
      chargedAt: c.row.chargedAt.toISOString(),
      ...(c.row.bandId && c.bandKind && c.bandCode
        ? {
            bandId: c.row.bandId,
            bandLabel: partyBandLabelOf({ kind: c.bandKind, code: c.bandCode }, { childName: c.bandChild, parentName: c.bandParent }),
          }
        : {}),
    });
  }

  const payments = await db
    .select({
      row: partyPayment,
      amountSatang: paymentAttempt.amountSatang,
      method: paymentAttempt.method,
      methodCode: paymentAttempt.methodCode,
      businessDate: paymentAttempt.businessDate,
      paidAt: paymentAttempt.paidAt,
      createdAt: paymentAttempt.createdAt,
      name: employee.name,
      nickname: employee.nickname,
      // SCRUM-1100 (H1) — a deposit's write-back to the OTO App, as it stands.
      writeBackState: partyEdit.syncState,
      writeBackError: partyEdit.syncError,
    })
    .from(partyPayment)
    .innerJoin(paymentAttempt, eq(paymentAttempt.id, partyPayment.paymentAttemptId))
    .leftJoin(partyEdit, eq(partyEdit.id, partyPayment.writeBackEditId))
    .leftJoin(account, eq(account.id, partyPayment.accountId))
    .leftJoin(employee, eq(employee.id, account.employeeId))
    .where(
      and(
        eq(partyPayment.branchId, q.branchId),
        inArray(partyPayment.otoappEventId, ids),
        // The money that was taken. Every party payment is settled as it is
        // recorded today; a tender that is reversed one day stops counting here.
        inArray(paymentAttempt.status, [...PAYMENT_ATTEMPT_TAKEN_STATUSES]),
      ),
    )
    .orderBy(asc(partyPayment.createdAt), asc(partyPayment.id));
  for (const p of payments) {
    const entry = out.get(p.row.otoappEventId);
    if (!entry) continue;
    const view: PartyPaymentView = {
      id: p.row.id,
      additionalBillId: p.row.additionalBillId,
      amountSatang: p.amountSatang,
      method: p.methodCode ?? p.method,
      kind: p.method,
      takenBy: nameOf(p),
      takenById: p.row.accountId,
      takenAt: (p.paidAt ?? p.createdAt).toISOString(),
      businessDate: p.businessDate,
      attemptId: p.row.paymentAttemptId,
    };
    if (p.row.kind === 'deposit') {
      entry.deposits.push({
        ...view,
        writeBack: p.row.writeBackEditId && p.writeBackState
          ? { editId: p.row.writeBackEditId, syncState: p.writeBackState, syncError: p.writeBackError ?? null }
          : null,
      });
    } else {
      entry.payments.push(view);
    }
  }

  const edits = await db
    .select({ row: partyEdit, name: employee.name, nickname: employee.nickname })
    .from(partyEdit)
    .leftJoin(account, eq(account.id, partyEdit.accountId))
    .leftJoin(employee, eq(employee.id, account.employeeId))
    .where(
      and(
        inArray(partyEdit.otoappEventId, ids),
        // SCRUM-1100 review — a deposit FACT is the party's money wherever it was
        // taken: one taken at a park the party has since left, whose write-back
        // still waits, is laid over the deposit here too, as the settle quote and
        // a link payment's confirmation lay it (`waitingDepositFactsOf`).
        or(eq(partyEdit.branchId, q.branchId), sql`${partyEdit.fields} ? 'fact'`),
      ),
    )
    .orderBy(asc(partyEdit.createdAt), asc(partyEdit.id));
  for (const e of edits) {
    out.get(e.row.otoappEventId)?.edits.push({ ...e.row, staffName: nameOf(e) });
  }

  // SCRUM-804 — the settlement each party holds: its sale's state, what has
  // been taken on it (the deposit included), and whether the OTO App has its id.
  const settlements = await db
    .select({
      row: partySettlement,
      status: sale.status,
      receiptNumber: sale.receiptNumber,
      grossSatang: sale.grossSatang,
      businessDate: sale.businessDate,
      writeBack: partyEdit.syncState,
      // SCRUM-1200 — who settled it: the name on a deposit carried to the tab.
      name: employee.name,
      nickname: employee.nickname,
    })
    .from(partySettlement)
    .innerJoin(sale, eq(sale.id, partySettlement.saleId))
    .leftJoin(partyEdit, eq(partyEdit.id, partySettlement.writeBackEditId))
    .leftJoin(account, eq(account.id, partySettlement.accountId))
    .leftJoin(employee, eq(employee.id, account.employeeId))
    .where(
      and(
        eq(partySettlement.branchId, q.branchId),
        inArray(partySettlement.otoappEventId, ids),
        sql`${partySettlement.releasedAt} is null`,
      ),
    );
  if (settlements.length > 0) {
    const taken = await db
      .select({ saleId: paymentAttempt.saleId, satang: sql<string>`sum(${paymentAttempt.amountSatang})` })
      .from(paymentAttempt)
      .where(
        and(
          inArray(paymentAttempt.saleId, settlements.map((s) => s.row.saleId)),
          inArray(paymentAttempt.status, [...PAYMENT_ATTEMPT_TAKEN_STATUSES]),
        ),
      )
      .groupBy(paymentAttempt.saleId);
    const paidOf = new Map(taken.map((t) => [t.saleId, Number(t.satang)]));
    for (const st of settlements) {
      const paid = paidOf.get(st.row.saleId) ?? 0;
      const state = partySettlementStateOf(st.status);
      const entry = out.get(st.row.otoappEventId);
      if (!entry) continue;
      const carried = depositCarriedOf(st.row.plan);
      entry.settlement = {
        id: st.row.id,
        saleId: st.row.saleId,
        state,
        receiptNumber: st.receiptNumber,
        grossSatang: st.grossSatang,
        paidSatang: paid,
        outstandingSatang: state === 'open' ? Math.max(0, st.grossSatang - paid) : 0,
        depositSatang: st.row.depositSatang,
        kids: st.row.kids,
        adults: st.row.adults,
        createdAt: st.row.createdAt.toISOString(),
        settledAt: st.row.settledAt?.toISOString() ?? null,
        writeBack: st.writeBack ?? null,
        ...(carried > 0 ? { depositCarriedSatang: carried } : {}),
      };
      // SCRUM-1200 — the deposit beyond the sale's total is a payment on the party's tab while this
      // settlement holds the party; a voided or refunded one carries nothing, so the deposit is the
      // party's again. Read off the settlement, never a tender: End of Day and Performance count none.
      if (carried > 0 && partySettlementLive(entry.settlement)) {
        entry.payments.push({
          id: deriveId(st.row.id, 'party-settlement:deposit-carry'),
          additionalBillId: null,
          amountSatang: carried,
          method: PARTY_DEPOSIT_CARRY.code,
          kind: 'deposit_carry',
          takenBy: nameOf(st),
          takenById: st.row.accountId,
          takenAt: st.row.createdAt.toISOString(),
          businessDate: st.businessDate,
          attemptId: st.row.depositAttemptId ?? st.row.id,
        });
      }
    }
  }
  const histories = await partyDepositHistoriesOf(db, q);
  for (const [id, history] of histories) {
    const entry = out.get(id);
    if (entry) entry.depositHistory = history;
  }
  const billRows = await db.select().from(partyAdditionalBill).where(and(eq(partyAdditionalBill.branchId, q.branchId), inArray(partyAdditionalBill.otoappEventId, ids))).orderBy(asc(partyAdditionalBill.createdAt), asc(partyAdditionalBill.id));
  // SCRUM-1002 — each paid bill's own receipt, read once for all of them.
  const receipts = await receiptsOfBills(db, billRows.map((row) => row.id));
  for (const eventId of ids) {
    const held = out.get(eventId)!;
    held.additionalBills = await additionalBillsOf(db, q.branchId, eventId, held.charges, held.payments, billRows.filter((row) => row.otoappEventId === eventId), receipts);
  }

  // SCRUM-1200 — the guests' own orders: their own sales, read beside the bill, never in it.
  const guests = await guestOrdersOf(db, q);
  for (const [id, orders] of guests) {
    const entry = out.get(id);
    if (entry) entry.guestOrders = orders;
  }

  // SCRUM-1200 — a cancellation at the till: what went back and what was kept.
  for (const [id, cancellation] of await partyCancellationsOf(db, q)) {
    const entry = out.get(id);
    if (entry) entry.cancellation = cancellation;
  }

  return out;
}

/** A party's own fields, in the words a till's edit uses — the "before" of an edit. */
export function partyFieldsOf(e: SeamEvent): Required<PartyEditFields> {
  return {
    title: e.title,
    status: e.status as Required<PartyEditFields>['status'],
    date: e.startDate,
    startTime: e.startTime,
    endTime: e.endTime,
    location: e.location,
    expectedKids: e.expectedKids ?? 0,
    expectedAdults: e.expectedAdults ?? 0,
    childName: e.childName,
    kidAge: e.kidTurningAge,
    parentName: e.parentName,
    whatsapp: e.parentPhone,
    decoration: e.decoration,
    basePriceSatang: e.totalValueSatang ?? 0,
    depositSatang: e.depositSatang ?? 0,
    depositDate: e.depositDate,
  };
}

/**
 * One till edit, laid over the event as the OTO App will hold it once it takes it.
 * SCRUM-1100 (H3): an edit stored before the Activities box left the till may
 * still name it (`PartyStoredEditFields`); no new one does.
 */
export function applyPartyFields(e: SeamEvent, f: PartyEditFields & Pick<PartyStoredEditFields, 'activities'>): SeamEvent {
  const out: SeamEvent = { ...e };
  if (f.title !== undefined) out.title = f.title;
  if (f.status !== undefined) out.status = f.status;
  if (f.date !== undefined) {
    out.startDate = f.date;
    // A party is one day: the view gives it its own date as its last.
    if (out.type !== 'camp') out.endDate = f.date;
  }
  if (f.startTime !== undefined) out.startTime = f.startTime;
  if (f.endTime !== undefined) out.endTime = f.endTime;
  if (f.location !== undefined) out.location = f.location;
  if (f.expectedKids !== undefined) out.expectedKids = f.expectedKids;
  if (f.expectedAdults !== undefined) out.expectedAdults = f.expectedAdults;
  if (f.childName !== undefined) out.childName = f.childName;
  if (f.kidAge !== undefined) out.kidTurningAge = f.kidAge;
  if (f.parentName !== undefined) out.parentName = f.parentName;
  if (f.whatsapp !== undefined) out.parentPhone = f.whatsapp;
  if (f.decoration !== undefined) out.decoration = f.decoration;
  if (f.activities !== undefined) out.activities = f.activities;
  if (f.basePriceSatang !== undefined) out.totalValueSatang = f.basePriceSatang;
  if (f.depositSatang !== undefined) out.depositSatang = f.depositSatang;
  if (f.depositDate !== undefined) out.depositDate = f.depositDate;
  return out;
}

/**
 * Whether a till's edit is still to be shown over the event: the OTO App has
 * not taken it yet (`pending`), and has not changed the event since it was
 * made — an edit older than the app's own latest change is refused by the
 * app when it arrives (`edit_superseded`), so it is not shown over it either.
 * A refused edit (`failed`) is never shown: the app said no.
 */
export function editStillShown(edit: Pick<EditRow, 'syncState' | 'createdAt'>, e: Pick<SeamEvent, 'updatedAt'>): boolean {
  if (edit.syncState !== 'pending') return false;
  return !e.updatedAt || edit.createdAt.getTime() >= e.updatedAt.getTime();
}

/**
 * SCRUM-1100 (H1) — A DEPOSIT FACT THE OTO APP HAS NOT CONFIRMED: the platform
 * took or confirmed the money (a deposit at the POS, a link paid through the
 * gateway) and the new figure waits to be written back, or the app refused it.
 * The app writes such a fact whatever it changed since, and never lowers a
 * deposit for a POS one; until it confirms, the figure stands here as never
 * less than the fact says, so the money is never dropped from the bill or the
 * settlement while its write-back waits (or sits on the Failures page).
 */
const depositFactWaiting = (edit: Pick<EditRow, 'syncState' | 'fields'>): number | null =>
  edit.syncState !== 'synced' && isPartyDepositFact(edit.fields) ? edit.fields.depositSatang : null;

/** The deposit facts of one party the OTO App has not confirmed: what `depositWithFacts` lays over. */
export async function waitingDepositFactsOf(db: Exec, eventId: string): Promise<Pick<EditRow, 'syncState' | 'fields'>[]> {
  const rows = await db
    .select({ syncState: partyEdit.syncState, fields: partyEdit.fields })
    .from(partyEdit)
    .where(and(eq(partyEdit.otoappEventId, eventId), sql`${partyEdit.syncState} <> 'synced'`, sql`${partyEdit.fields} ? 'fact'`));
  return rows.filter((row) => depositFactWaiting(row) !== null);
}

/**
 * SCRUM-1100 review — WHAT THE FAMILY HAS PAID TOWARDS THE DEPOSIT, the floor
 * a till's edit of the deposit may not go below: every deposit taken at the POS
 * (its tender taken) and every payment link paid. The BEO's own Save keeps the
 * same floor (SCRUM-840, the app's `depositSaveGuard.ts`); without it here a
 * manager's Edit party could set the deposit under money End of Day has already
 * counted, and the settlement would bill the family for it again.
 */
export async function paidDepositFloorOf(
  db: Exec,
  q: { operatorId: string; eventId: string },
): Promise<{ atPosSatang: number; byLinkSatang: number }> {
  const [pos] = await db
    .select({ satang: sql<string | null>`sum(${paymentAttempt.amountSatang})` })
    .from(partyPayment)
    .innerJoin(paymentAttempt, eq(paymentAttempt.id, partyPayment.paymentAttemptId))
    .where(
      and(
        eq(partyPayment.operatorId, q.operatorId),
        eq(partyPayment.otoappEventId, q.eventId),
        eq(partyPayment.kind, 'deposit'),
        inArray(paymentAttempt.status, [...PAYMENT_ATTEMPT_TAKEN_STATUSES]),
      ),
    );
  const [link] = await db
    .select({ satang: sql<string | null>`sum(${partyDepositRequest.amountSatang})` })
    .from(partyDepositRequest)
    .where(
      and(
        eq(partyDepositRequest.operatorId, q.operatorId),
        eq(partyDepositRequest.otoappEventId, q.eventId),
        eq(partyDepositRequest.state, 'paid'),
      ),
    );
  return { atPosSatang: Number(pos?.satang ?? 0), byLinkSatang: Number(link?.satang ?? 0) };
}

/** A deposit figure with every unconfirmed deposit fact laid over it: never less than the newest says. */
export function depositWithFacts(recordedSatang: number, edits: readonly Pick<EditRow, 'syncState' | 'fields'>[]): number {
  let out = recordedSatang;
  for (const edit of edits) {
    const fact = depositFactWaiting(edit);
    if (fact !== null && fact > out) out = fact;
  }
  return out;
}

/** The event with every till edit the OTO App has not taken yet laid over it, oldest first. */
export function overlayPartyEdits(e: SeamEvent, edits: readonly EditRow[]): SeamEvent {
  let out = e;
  for (const edit of edits) {
    const fact = depositFactWaiting(edit);
    if (fact !== null) {
      // Laid over whatever the app changed since (see `depositFactWaiting`).
      if (fact > (out.depositSatang ?? 0)) {
        const f = edit.fields as PartyEditFields;
        out = { ...out, depositSatang: fact, ...(f.depositDate !== undefined ? { depositDate: f.depositDate } : {}) };
      }
      continue;
    }
    if (editStillShown(edit, e)) out = applyPartyFields(out, edit.fields as PartyStoredEditFields);
  }
  return out;
}

/** The newest edit the OTO App has not taken, as the party screen marks it; null when there is none. */
export function editSyncOf(edits: readonly EditRow[]): PartyEditState | null {
  const waiting = edits.filter((e) => e.syncState !== 'synced');
  const newest = waiting[waiting.length - 1];
  if (!newest) return null;
  return {
    editId: newest.id,
    state: newest.syncState === 'failed' ? 'failed' : 'pending',
    error: newest.syncError,
    at: newest.createdAt.toISOString(),
  };
}

/** The `updateParty` stamp: the newest edit a till made that the OTO App did not refuse. */
export function lastEditedOf(edits: readonly PartyEditWithStaff[]): { by: string | null; byId: string | null; at: string } | null {
  const taken = edits.filter((e) => e.syncState !== 'failed');
  const newest = taken[taken.length - 1];
  return newest ? { by: newest.staffName, byId: newest.accountId, at: newest.createdAt.toISOString() } : null;
}

/**
 * The party's bill (`computePartyTotal`, `computePartyOutstanding`): the OTO
 * App's bill total as the base (its line items are inside it), the walk-ups and
 * the till's charges on top, less the deposit and the payments taken.
 *
 * SCRUM-804 — once the party is settled (its settlement sale open or paid),
 * the package and its deposit are that sale's: the tab is then its own charges
 * less its own payments, so nothing takes the package twice.
 */
export function billOfParty(
  e: SeamEvent,
  walkUpsSatang: number,
  ledgers: Pick<PartyLedgers, 'charges' | 'payments' | 'depositHistory'> & { settlement?: PartySettlementView | null },
): PartyBill {
  const settled = partySettlementLive(ledgers.settlement);
  return { ...partyBillOf({
    baseSatang: settled ? 0 : (e.totalValueSatang ?? 0),
    chargesSatang: walkUpsSatang + ledgers.charges.reduce((sum, c) => sum + c.totalSatang, 0),
    depositSatang: settled || ledgers.depositHistory?.reviewRequired ? 0 : Math.max(0, (e.depositSatang ?? 0) - (ledgers.depositHistory?.returnedSatang ?? 0)),
    paidSatang: ledgers.payments.reduce((sum, p) => sum + p.amountSatang, 0),
  }), ...(ledgers.depositHistory?.reviewRequired ? { depositReviewRequired: true } : {}), ...(ledgers.depositHistory?.returnedSatang ? { depositReturnedSatang: ledgers.depositHistory.returnedSatang } : {}) };
}

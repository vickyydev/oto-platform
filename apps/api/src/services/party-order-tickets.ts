import { and, eq } from 'drizzle-orm';
import { auditLog, prepSlipPrint, type station } from '@oto/db';
import {
  clockOf,
  newId,
  partyOrderTickets,
  wallClockMinutesInTz,
  type PartyChargeItem,
} from '@oto/shared';
import { AppError } from '../lib/errors';
import { audit } from './audit';
import { partyBandLabelOf, partyBandRowOf } from './party-guest-order-read';
import { KIND_OF_STATION } from './prep-slips';
import { writeJob, type JobScope, type SalePrintJobView } from './sale-printing';
import type { Exec, Tx } from './tx';

/**
 * SCRUM-1200 (wave 2) — THE KITCHEN AND BAR TICKETS OF A PARTY GUEST'S ORDER
 * THE HOST PAYS (composed in `@oto/shared` `party-order-tickets.ts`).
 *
 * Called by `chargeParty` inside the charge's transaction, once, when a NEW
 * charge carries a band: a retried charge answers what it made before it gets
 * here, and the record refuses a second ticket per charge and station
 * regardless (`prep_slip_print_party_charge_unique`). A charge from the party
 * page carries no band and never reaches here.
 *
 * Put on paper as a refund's void slips are (`prep-slips.ts`): one
 * `pos.prep_slip_print` row per ticket — `source = 'party_order'`,
 * `variant = 'order'`, naming the charge and no event, day or run, so the
 * party's planned-menu slips never read it as theirs — and for each a print
 * job of the subject the box already prints (`prep_slip`, the document read
 * from the row by `buildPrintDocument`), written by `writeJob` on the food
 * station that took the order, which routes it to that station's kitchen or
 * bar printer exactly as the station's own sales are routed. A station with no
 * box, or no printer of the kind, gets the row as `no_printer`.
 *
 * Under a savepoint and never throwing: the charge stands whatever the
 * tickets do, as a sale stands whatever its printing does
 * (`routeSalePrinting`).
 */

type StationRow = typeof station.$inferSelect;
type SlipRow = typeof prepSlipPrint.$inferSelect;

export interface PartyOrderTicketsInput {
  charge: {
    id: string;
    operatorId: string;
    branchId: string;
    bandId: string;
    items: readonly PartyChargeItem[];
  };
  party: { title: string; bookingNumber?: string | null };
  orderNote: string | null;
  /** The food station that took the order; null when the charge named none. */
  stationRow: StationRow | null;
  timezone: string;
  actor: { accountId: string; operatorId: string; requestId?: string };
  actionId: string | null;
  now: Date;
}

export interface PartyOrderTicketsResult {
  rows: SlipRow[];
  jobs: SalePrintJobView[];
  /** SCRUM-1200 — why a ticket did not go to a printer, in the till's words; empty when all did. */
  notes: string[];
}

/** SCRUM-1200 — the till's words when the tickets could not be made at all. */
export const PARTY_ORDER_TICKETS_FAILED =
  'The order is on the party bill, but its kitchen and bar tickets could not be sent. Tell the kitchen and the bar.';

/**
 * SCRUM-1200 — what the food station says of a guest order's tickets that did
 * not go to a printer, as a food sale's printing notes say it: a station with
 * no box, or no printer for that ticket's station.
 */
export function partyOrderTicketNotes(rows: readonly Pick<SlipRow, 'station' | 'status'>[], attachedToBox: boolean): string[] {
  return rows
    .filter((r) => r.status === 'no_printer')
    .map((r) => {
      const word = r.station === 'kitchen' ? 'Kitchen' : r.station === 'bar' ? 'Bar' : 'Order';
      return attachedToBox
        ? `${word} ticket not printed — no ${r.station} printer at this station`
        : `${word} ticket not printed — this station is not attached to a box`;
    });
}

/**
 * SCRUM-1200 — the same notes for a charge read again (a retried press): from
 * its stored tickets, or the failure its audit recorded.
 */
export async function partyOrderTicketNotesOf(db: Exec, charge: { id: string; operatorId: string; boxId: string | null }): Promise<string[]> {
  const rows = await db
    .select({ station: prepSlipPrint.station, status: prepSlipPrint.status })
    .from(prepSlipPrint)
    .where(and(eq(prepSlipPrint.partyChargeId, charge.id), eq(prepSlipPrint.source, 'party_order')));
  if (rows.length > 0) return partyOrderTicketNotes(rows, charge.boxId !== null);
  const [failed] = await db
    .select({ id: auditLog.id })
    .from(auditLog)
    .where(
      and(
        eq(auditLog.operatorId, charge.operatorId),
        eq(auditLog.action, 'party.order_tickets_failed'),
        eq(auditLog.entityType, 'party_charge'),
        eq(auditLog.entityId, charge.id),
      ),
    )
    .limit(1);
  return failed ? [PARTY_ORDER_TICKETS_FAILED] : [];
}

export async function queuePartyOrderTickets(tx: Tx, input: PartyOrderTicketsInput): Promise<PartyOrderTicketsResult> {
  const { charge, actor, now } = input;
  // Nothing at the kitchen or the bar: nothing to print, nothing to record.
  if (!charge.items.some((item) => item.prepStation === 'kitchen' || item.prepStation === 'bar')) {
    return { rows: [], jobs: [], notes: [] };
  }
  try {
    return await tx.transaction(async (sp) => {
      // A check-in's band names its wearer; a settlement's band names nobody.
      const held = await partyBandRowOf(sp, charge.operatorId, charge.branchId, charge.bandId);
      const kid = held?.band.kind === 'kid';
      const wearer = held?.checkin
        ? kid
          ? held.checkin.childName?.trim() || null
          : held.checkin.parentName?.trim() || null
        : null;
      const bandLabel = held ? partyBandLabelOf(held.band, held.checkin) : 'party wristband';
      const tickets = partyOrderTickets({
        items: charge.items,
        partyName: input.party.title,
        bookingNumber: input.party.bookingNumber ?? null,
        bandLabel,
        holderName: wearer,
        allergiesMedical: kid ? (held?.checkin?.allergy ?? null) : null,
        orderNote: input.orderNote,
        time: clockOf(wallClockMinutesInTz(now, input.timezone)),
      });
      if (tickets.length === 0) return { rows: [], jobs: [], notes: [] };

      const actionId = input.actionId ?? newId();
      const rows: SlipRow[] = [];
      const jobs: SalePrintJobView[] = [];
      for (const [index, ticket] of tickets.entries()) {
        const id = newId();
        let job: SalePrintJobView | null = null;
        if (input.stationRow?.boxId) {
          const scope: JobScope = {
            operatorId: charge.operatorId,
            branchId: charge.branchId,
            // Not a sale's paper: no sale id rides on the command.
            saleId: null,
            stationRow: input.stationRow,
            actorAccountId: actor.accountId,
            actionId,
            requestId: actor.requestId,
            now,
          };
          job = await writeJob(sp, scope, { kind: KIND_OF_STATION[ticket.station], subjectType: 'prep_slip', subjectId: id }, index);
          jobs.push(job);
        }
        const printed = job?.status === 'queued';
        const [row] = await sp
          .insert(prepSlipPrint)
          .values({
            id,
            operatorId: charge.operatorId,
            branchId: charge.branchId,
            source: 'party_order',
            partyChargeId: charge.id,
            station: ticket.station,
            variant: 'order',
            status: printed ? 'printed' : 'no_printer',
            printJobId: printed && job ? job.id : null,
            document: ticket.document,
            printedAt: printed ? now : null,
            requestedByAccountId: actor.accountId,
            actionId,
          })
          .returning();
        if (!row) throw new Error('the party order ticket was not written');
        rows.push(row);
      }
      await audit.record(sp, {
        actorAccountId: actor.accountId,
        operatorId: actor.operatorId,
        branchId: charge.branchId,
        action: 'party.order_tickets',
        entityType: 'party_charge',
        entityId: charge.id,
        actionId: input.actionId,
        requestId: actor.requestId,
        after: {
          tickets: rows.map((r) => ({ id: r.id, station: r.station, status: r.status, printJobId: r.printJobId })),
        },
      });
      return { rows, jobs, notes: partyOrderTicketNotes(rows, !!input.stationRow?.boxId) };
    });
  } catch (err) {
    const code = err instanceof AppError ? err.code : 'PARTY_ORDER_TICKETS_FAILED';
    await audit.record(tx, {
      actorAccountId: actor.accountId,
      operatorId: actor.operatorId,
      branchId: charge.branchId,
      action: 'party.order_tickets_failed',
      entityType: 'party_charge',
      entityId: charge.id,
      actionId: input.actionId,
      requestId: actor.requestId,
      after: { error: code },
    });
    return { rows: [], jobs: [], notes: [PARTY_ORDER_TICKETS_FAILED] };
  }
}

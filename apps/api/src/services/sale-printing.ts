import { firstBandEntries } from './band-entry-times';
import { assertPartyDepositHistory, partyRefundBalanceOf } from './party-deposit-balance';
import { and, asc, desc, eq, inArray, isNotNull, isNull, ne, or } from 'drizzle-orm';
import {
  account,
  band,
  boxCommand,
  branch,
  checkin,
  child,
  device,
  employee,
  eventCheckin,
  member,
  nanny,
  operator,
  partySettlement,
  partySlipPrint,
  paymentAttempt,
  prepSlipPrint,
  printJob,
  printTemplate,
  product,
  refund,
  sale,
  saleDiscount,
  saleExtension,
  saleExtensionBand,
  saleLine,
  station,
  ticketPackage,
  visitChild,
} from '@oto/db';
import {
  PAYMENT_ATTEMPT_TAKEN_STATUSES,
  bandShortCode,
  extraCreditForOf,
  isPartyDepositAttempt,
  eventBandDocument,
  foodPickupOptionsOf,
  groupPrepTickets,
  missedPrepJobs,
  isPartyTicketLine,
  owesPartyBands,
  newId,
  partyDepositSlipCopy,
  reprintRootOf,
  deriveId,
  pendingBillDocument,
  salePrintDocumentOf,
  salePrintRequests,
  supervisionBadgeOf,
  type EventBandDocument,
  type PrintKind,
  type SalePrintRequest,
  type SalePrintSnapshot,
  type SaleReceiptDocument,
  type SaleReprintKind,
  type TaxBreakdown,
} from '@oto/shared';
import type { PrintJob as RenderJob } from '@oto/print';
import { AppError, errors } from '../lib/errors';
import { audit } from './audit';
import { boxSettings } from './box';
import { childOfMember, familyProfilesMode } from './family';
import {
  BandKeyMissingError,
  bandsOfSale,
  mintSaleBands,
  recordBandReprint,
  type BandView,
} from './bands';
import { routeOnBox, templateTypeFor } from './print';
import { testPageDocumentOf } from './test-page';
import { attachSaleBandKeys, creditVoucherDocumentOf, creditVoucherWalletsOf, saleCreditsOf, saleWalletsLeftOf } from './wallet';
import { bandHolderOfSale, isPrepaidSetAside } from './band-food';
import { endOfDayReceiptDocumentOf } from './end-of-day-receipt';
import { PARTY_DEPOSIT_SLIP_SUBJECT, storedDepositSlipOf } from './party-deposit-slip-store';
import { refundReceiptDocumentOf } from './refund-receipt-document';
import {
  PARTY_CANCEL_DRAWER_SUBJECT,
  PARTY_CANCEL_RECEIPT_SUBJECT,
  partyCancelReceiptDocumentOf,
} from './party-cancel-receipt-document';
import { tillVoucherDocumentOf } from './voucher-promotions';
import { maskedVoucherLineLabel, saleVoucherCodes } from './vouchers';
import { issuedVouchersOfSale } from './voucher-sale-issue';
import type { Exec, Tx } from './tx';
import { effectiveSaleLines } from './sale-free-socks';
import { checkInNow } from './checkin';
import type { SaleLinePayload } from './sale';

/**
 * S2-11 — what a finalised sale puts on paper, and the paper History asks for
 * again.
 *
 * THE ROUTING IS THE PROTOTYPE'S, `lib/printRouting.tsx`, ported rule by rule:
 *
 *   - a TICKET sale (`ticketPrintJobs`): one receipt; a kids band per child
 *     and an adult band per adult (`sale.bracelets`, minted in `bands.ts`);
 *     one item voucher per socks / add-on / free-item grant, aggregated by
 *     label (`buildCreditGrants`), on the receipt printer. S2-14a's credit —
 *     one wallet per person the tickets pay credit to, each with its ONE QR
 *     (`services/wallet.ts`) — prints ON the receipt, a section per wallet
 *     before its cut, where the prototype printed a credit voucher per wallet
 *     as a slip of its own (`printRouting.tsx:86-119`);
 *   - an F&B order (`fnbPrintJobs`): one receipt carrying only the whole-order
 *     note, and one prep ticket per station that has items — kitchen, then
 *     bar (`groupPrepTickets`) — each with the allergy line, its own items'
 *     notes and the order note;
 *   - a SHOP sale: the receipt.
 *
 * A job whose station has no printer for its role is SKIPPED, not failed — the
 * prototype's "No printer assigned — Kitchen ticket not printed" note — and
 * the row says so (`NO_DEVICE_FOR_ROLE`), which is the `recordSkippedPrint`
 * shape (`services/print.ts`) written inside this transaction.
 *
 * PRINTING NEVER STOPS A SALE. Everything here runs under a SAVEPOINT inside
 * finalisation: a failure rolls back the printing and nothing else, the sale
 * closes with its money and its receipt number, and the answer carries a note
 * saying what did not print. The jobs themselves are rows and box commands
 * the box collects on its next poll; a printer out of paper is the box's
 * retry, long after this request has answered.
 *
 * NOTHING RENDERED IS STORED, and neither is anything a printout says. The job
 * row names its subject (`sale`, `band`, `sale_line`) and the command names
 * the job; the box asks `GET /box/v1/print-jobs/:id/document` for the content
 * when it prints (`buildPrintDocument` below). A receipt carries a member's
 * name, a kids band a child's allergy and a gate credential, and the command
 * history is a stored table rendered on a Console page — the reason
 * `edge.print_job` itself keeps no document (`schema/print.ts`). It is also
 * what makes a reprint pick up a correction: the document is built from the
 * ledger at the moment it prints.
 */

type SaleRow = typeof sale.$inferSelect;
type SaleLineRow = typeof saleLine.$inferSelect;
type StationRow = typeof station.$inferSelect;
type PrintJobRow = typeof printJob.$inferSelect;

/**
 * The station-device role each kind prints on (`ROLE_FOR_KIND` in the box
 * agent). A kids band is the one kind with a second answer: a dropped-off
 * child's goes to `dropoff_band` when the station has that printer
 * (`routeJob` below).
 */
const ROLE_OF: Record<PrintKind, string> = {
  receipt: 'receipt',
  kitchen_ticket: 'kitchen',
  bar_ticket: 'bar',
  kids_wristband: 'kids_band',
  adult_wristband: 'adult_band',
  credit_voucher: 'receipt',
  item_voucher: 'receipt',
  booth_voucher: 'receipt',
  test_page: 'receipt',
};

/** What each printout is called on the till's "not printed" note. */
const LABEL_OF: Record<PrintKind, string> = {
  receipt: 'Receipt',
  kitchen_ticket: 'Kitchen ticket',
  bar_ticket: 'Bar ticket',
  kids_wristband: 'Kids band',
  adult_wristband: 'Adult band',
  credit_voucher: 'Credit voucher',
  item_voucher: 'Item voucher',
  booth_voucher: 'Voucher',
  test_page: 'Test page',
};

// --- The jobs -------------------------------------------------------------------

/** One print job as the finalise answer, a reprint and the sale detail show it. */
export interface SalePrintJobView {
  id: string;
  kind: PrintKind;
  role: string | null;
  status: string;
  stationId: string | null;
  deviceId: string | null;
  deviceLabel: string | null;
  subjectType: string | null;
  subjectId: string | null;
  /** The ORIGINAL job this is a copy of, flattened (`reprintRootOf`). Null on a first print. */
  reprintOf: string | null;
  reprintReason: string | null;
  /**
   * Who asked for this printout, as a display name. A reprint carries the
   * account that requested it; a first print queued by the sale itself carries
   * none, so this is null there.
   */
  requestedByName: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  queuedAt: string;
  finishedAt: string | null;
}

function jobViewOf(
  row: PrintJobRow,
  deviceLabel: string | null = null,
  requestedByName: string | null = null,
): SalePrintJobView {
  return {
    id: row.id,
    kind: row.kind,
    role: row.role,
    status: row.status,
    stationId: row.stationId,
    deviceId: row.deviceId,
    deviceLabel,
    subjectType: row.subjectType,
    subjectId: row.subjectId,
    reprintOf: row.reprintOf,
    reprintReason: row.reprintReason,
    requestedByName,
    errorCode: row.errorCode,
    errorMessage: row.errorMessage,
    queuedAt: row.queuedAt.toISOString(),
    finishedAt: row.finishedAt?.toISOString() ?? null,
  };
}

/** What printing a sale did, for the finalise answer. */
export interface SalePrintingResult {
  jobs: SalePrintJobView[];
  bands: BandView[];
  /**
   * The non-blocking sentences the till shows, as the prototype's
   * `dispatchPrintJobs` does: "Kitchen ticket not printed — no kitchen printer
   * at this station". Empty when everything was queued.
   */
  notes: string[];
  /** Set when printing itself failed and was rolled back; the sale is unaffected. */
  failed: { code: string; message: string } | null;
}

export interface JobRequest {
  kind: PrintKind;
  /**
   * SCRUM-805 — `party_slip`: one row of `pos.party_slip_print`, a party's kitchen or bar slip.
   * SCRUM-1200 — `booking`: a party deposit's slip, naming its `party_payment` (`party-deposit-slip.ts`).
   * SCRUM-1209 — `refund`: a refund's own receipt, naming its refund; `refund_drawer`: a cash refund's drawer copy.
   */
  pendingBill?: { id: string; document: SaleReceiptDocument };
  subjectType:
    | 'station'
    | 'sale'
    | 'band'
    | 'sale_line'
    | 'wallet'
    | 'end_of_day'
    | 'party_slip'
    | 'prep_slip'
    | 'booking'
    | 'refund'
    | 'refund_drawer'
    | 'party_cancel'
    | 'party_cancel_drawer';
  subjectId: string;
  reprintOf?: string | null;
  reprintReason?: string | null;
}

export interface JobScope {
  operatorId: string;
  branchId: string;
  /**
   * The sale these jobs print, carried on every command (offline plan §2.5):
   * a box that already printed this sale from its own queue while it was
   * offline refuses a late FIRST print of it, and needs the sale's id to know.
   * Null for paper that is not a sale's (the End of Day receipt).
   */
  saleId: string | null;
  stationRow: StationRow;
  actorAccountId: string | null;
  actionId: string;
  requestId?: string;
  now: Date;
  /**
   * S2-20 K1 — who puts these jobs on paper. `box` (the default): a box
   * command per routed job, collected on the box's next poll. `caller`: the
   * BANDS are rows alone, `queued`, for a caller that prints them itself
   * before its transaction commits — the self-service kiosk, which calls its
   * whole redemption off when a band does not come out, so no command may be
   * left to print a band of a redemption that never happened.
   *
   * SCRUM-504 — everything else (the receipt, a credit voucher, an item
   * voucher) is queued to the box as at a till, in the caller's transaction:
   * it prints after the redemption commits, so it can never carry a receipt
   * number or a wallet that a rollback took back, and a fault on it is a
   * reprint from History, never a redemption called off.
   */
  dispatch?: 'box' | 'caller';
}

/** The station-device role of the printer loaded with drop-off band stock (SCRUM-861). */
export const DROPOFF_BAND_ROLE = 'dropoff_band';

/**
 * SCRUM-1246 - THE STAFF'S CHECK PRINTER. A station that carries a printer in
 * this role gets a second copy of every kitchen and bar slip on it, whichever
 * printer the slip itself belongs to, so staff can tick orders off as they are
 * taken out or collected (`writeOrderCheckCopy` below).
 */
export const ORDER_CHECK_ROLE = 'order_check';

/**
 * A job that is NOT a check copy. The till's own reads of a sale's paper keep
 * to this: a check copy is nobody's kitchen ticket, so it never counts as the
 * original a reprint is chained to, never as the copy that makes a missed
 * ticket whole, and never as a ticket that was missed. Its fate is on the
 * check printer's own row of the Printing panel.
 */
export const notOrderCheckCopy = or(isNull(printJob.role), ne(printJob.role, ORDER_CHECK_ROLE));

/**
 * SCRUM-861 — WHICH PRINTER A JOB GOES TO, and the role the row records.
 *
 * Every kind prints on `ROLE_OF`'s role, as before, except a dropped-off
 * child's band: "drop-off children and everyone else use separate bracelets",
 * so a `kids_wristband` whose band is a drop-off stay's goes to the station's
 * `dropoff_band` printer. Three things are deliberate about how:
 *
 *   - THE BAND, NOT THE SALE, SAYS WHAT IT IS. The stay that owns the band
 *     (`checkin.band_id`, the same join the band's paper reads its badge
 *     through in `salePrintSnapshotOf`) is read at the moment the job is
 *     written, so a reprint from History after the stay changed — a drop-off
 *     child moved to a nanny, say — goes where the band's CURRENT type says,
 *     which is the owner's "each operation must select the correct person,
 *     type and category".
 *   - ONLY DROP-OFF. A nanny child's band keeps the kids band printer: the
 *     code has always told the two services apart (`SUPERVISION_SERVICES`,
 *     the DROP-OFF and NANNY badges), and the owner named drop-off alone.
 *     Whether a nanny child's band belongs on the same stock is his to say.
 *   - THE FALLBACK IS THE KIDS PRINTER. A station with no `dropoff_band`
 *     assignment prints the band on `kids_band`, as it did before this role
 *     existed, with the same document and the same badge: the second printer
 *     is connected later, and a demo must never lose a band to a role nobody
 *     has filled yet. A `dropoff_band` printer that IS assigned but does not
 *     answer is the box's business, exactly as for the other two roles: the
 *     job is queued to it and retried (`queue.ts` in the box agent), never
 *     redirected.
 *
 * The box is told nothing new: the command carries `role` and `deviceId` as
 * strings, as it always has, and routes by the role against the bundle the
 * platform sends it (`routeTo`). A box from before this role prints the band
 * on the printer the command names; a station without the printer never sees
 * the role at all.
 */
async function routeJob(
  tx: Tx,
  boxId: string,
  stationId: string,
  request: JobRequest,
): Promise<{ role: string; routed: { deviceId: string; stationId: string } | null }> {
  if (request.kind === 'kids_wristband' && request.subjectType === 'band' && (await isDropOffBand(tx, request.subjectId))) {
    const dropoff = await routeOnBox(tx, boxId, DROPOFF_BAND_ROLE, stationId);
    if (dropoff) return { role: DROPOFF_BAND_ROLE, routed: dropoff };
  }
  const role = ROLE_OF[request.kind];
  return { role, routed: await routeOnBox(tx, boxId, role, stationId) };
}

/** Whether a band is a dropped-off child's: the stay it was issued for says `drop_off` today. */
async function isDropOffBand(db: Exec, bandId: string): Promise<boolean> {
  const [stay] = await db.select({ service: checkin.service }).from(checkin).where(eq(checkin.bandId, bandId)).limit(1);
  return stay?.service === 'drop_off';
}

/**
 * Write one job: the row, and — when the station has a printer for its role —
 * the box command that makes the box print it. With no printer the row is
 * `skipped` and no command is written, which is `recordSkippedPrint`'s rule:
 * there is nothing for the box to try and no reason to wake it.
 *
 * The command is `test_print`, the box's one print command, carrying
 * `document: 'platform'`: the box fetches the content for this job id before it
 * prints (`GET /box/v1/print-jobs/:id/document`). Written with the CALLER'S
 * transaction handle, as the terminal's commands are (`payments/terminal.ts`),
 * so a box can never collect a command for a sale that rolled back.
 *
 * Exported for a party's kitchen and bar slips (SCRUM-805, `party-slips.ts`),
 * which queue to a station's prep printers exactly as a sale's tickets do.
 */
export async function writeJob(tx: Tx, scope: JobScope, request: JobRequest, offsetMs: number): Promise<SalePrintJobView> {
  const boxId = scope.stationRow.boxId;
  if (!boxId) throw new Error('the station has no box');
  const { role, routed } = await routeJob(tx, boxId, scope.stationRow.id, request);
  const templateType = templateTypeFor(request.kind);
  const [template] = templateType
    ? await tx
        .select({ id: printTemplate.id, version: printTemplate.version })
        .from(printTemplate)
        .where(
          and(
            eq(printTemplate.branchId, scope.branchId),
            eq(printTemplate.type, templateType as never),
            isNull(printTemplate.archivedAt),
          ),
        )
        .limit(1)
    : [];
  const at = new Date(scope.now.getTime() + offsetMs);
  const id = request.pendingBill?.id ?? newId();
  const [row] = await tx
    .insert(printJob)
    .values({
      id,
      operatorId: scope.operatorId,
      branchId: scope.branchId,
      boxId,
      stationId: scope.stationRow.id,
      deviceId: routed?.deviceId ?? null,
      role,
      kind: request.kind,
      templateId: template?.id ?? null,
      templateVersion: template?.version ?? null,
      copies: 1,
      status: routed ? 'queued' : 'skipped',
      ...(routed
        ? {}
        : {
            errorCode: 'NO_DEVICE_FOR_ROLE',
            errorMessage: `No ${role} printer is assigned to this station`,
            finishedAt: at,
          }),
      subjectType: request.subjectType,
      subjectId: request.subjectId,
      reprintOf: request.reprintOf ?? null,
      reprintReason: request.reprintReason ?? null,
      requestedByAccountId: scope.actorAccountId,
      actionId: scope.actionId,
      queuedAt: at,
    })
    .returning();
  if (!row) throw new Error('the print job was not written');
  // A band the caller prints itself has no command (`JobScope.dispatch`).
  const callerPrints = scope.dispatch === 'caller' && request.subjectType === 'band';
  if (routed && !callerPrints) {
    await tx.insert(boxCommand).values({
      id: request.pendingBill?.id ?? newId(),
      boxId,
      kind: 'test_print',
      payload: {
        printJobId: id,
        kind: request.kind,
        role,
        stationId: scope.stationRow.id,
        deviceId: routed.deviceId,
        copies: 1,
        /** The box fetches this job's content from the platform before it prints. */
        document: 'platform',
        ...(request.pendingBill ? { pendingBill: request.pendingBill.document } : {}),
        subjectType: request.subjectType,
        ...(scope.saleId ? { saleId: scope.saleId } : {}),
        ...(request.reprintOf ? { reprintOf: request.reprintOf } : {}),
        /**
         * A copy somebody asked for. Said on its own because a sale the box
         * printed offline has no platform job for a reprint to name, and the
         * box refuses a first print of a sale it already printed — never a
         * reprint.
         */
        ...(request.reprintReason ? { reprint: true } : {}),
      } as never,
      requestedByAccountId: scope.actorAccountId,
      actionId: scope.actionId,
      expiresAt: new Date(at.getTime() + boxSettings().commandTtlS * 1000),
      // Created in the order the jobs were asked for, so a box that polls the
      // oldest first prints the receipt before the vouchers behind it.
      createdAt: at,
      updatedAt: at,
    });
  }
  if (request.kind === 'kitchen_ticket' || request.kind === 'bar_ticket') {
    await writeOrderCheckCopy(tx, scope, request, { boxId, at, template: template ?? null });
  }
  return jobViewOf(row);
}

/**
 * SCRUM-1246 - the check printer's copy of one kitchen or bar slip.
 *
 * Written beside every such job `writeJob` writes - a sale's tickets, a
 * reprint from History, a re-send of a missed ticket, a refund's void slips,
 * a party's slips and its guest orders - because they all pass through that
 * one function. Four things are deliberate:
 *
 *   - ONLY WHERE THE PRINTER IS. A station with no `order_check` assignment
 *     gets no row and no command: nothing is "skipped", so no till is told
 *     about a printer it never had.
 *   - WHETHER OR NOT THE SLIP ITSELF PRINTS. The copy is what staff check an
 *     order against; a kitchen printer that is missing or out of paper is the
 *     till's note about the slip, not a reason to keep the order off the check
 *     printer too.
 *   - THE SAME PAPER. The job names the same kind and the same subject, so the
 *     box is handed the document the kitchen's or the bar's slip is built from
 *     (`buildPrintDocument`), and prints it on the printer the command names.
 *     The box is told nothing new: `role` and `deviceId` are strings to it and
 *     it routes by the role against its bundle (`routeTo`).
 *   - NEVER THE TILL'S BUSINESS. The copy's fate is its own row; every read
 *     the till makes of a sale's tickets leaves it out (`notOrderCheckCopy`),
 *     so a check printer out of paper can never ask anybody to send an order
 *     to the kitchen a second time.
 */
async function writeOrderCheckCopy(
  tx: Tx,
  scope: JobScope,
  request: JobRequest,
  written: { boxId: string; at: Date; template: { id: string; version: number } | null },
): Promise<void> {
  const routed = await routeOnBox(tx, written.boxId, ORDER_CHECK_ROLE, scope.stationRow.id);
  if (!routed) return;
  const id = newId();
  await tx.insert(printJob).values({
    id,
    operatorId: scope.operatorId,
    branchId: scope.branchId,
    boxId: written.boxId,
    stationId: scope.stationRow.id,
    deviceId: routed.deviceId,
    role: ORDER_CHECK_ROLE,
    kind: request.kind,
    templateId: written.template?.id ?? null,
    templateVersion: written.template?.version ?? null,
    copies: 1,
    status: 'queued',
    subjectType: request.subjectType,
    subjectId: request.subjectId,
    reprintOf: request.reprintOf ?? null,
    reprintReason: request.reprintReason ?? null,
    requestedByAccountId: scope.actorAccountId,
    actionId: scope.actionId,
    queuedAt: written.at,
  });
  await tx.insert(boxCommand).values({
    id: newId(),
    boxId: written.boxId,
    kind: 'test_print',
    payload: {
      printJobId: id,
      kind: request.kind,
      role: ORDER_CHECK_ROLE,
      stationId: scope.stationRow.id,
      deviceId: routed.deviceId,
      copies: 1,
      document: 'platform',
      subjectType: request.subjectType,
      ...(scope.saleId ? { saleId: scope.saleId } : {}),
      ...(request.reprintOf ? { reprintOf: request.reprintOf } : {}),
      ...(request.reprintReason ? { reprint: true } : {}),
    } as never,
    requestedByAccountId: scope.actorAccountId,
    actionId: scope.actionId,
    expiresAt: new Date(written.at.getTime() + boxSettings().commandTtlS * 1000),
    createdAt: written.at,
    updatedAt: written.at,
  });
}

function noteFor(job: SalePrintJobView): string | null {
  if (job.status !== 'skipped') return null;
  const role = job.role ?? 'printer';
  return `${LABEL_OF[job.kind]} not printed — no ${role.replace('_', ' ')} printer at this station`;
}

async function linesOf(db: Exec, saleId: string): Promise<SaleLineRow[]> {
  return effectiveSaleLines(db, saleId);
}

export async function queueConfirmedBill(
  tx: Tx,
  row: SaleRow,
  stationRow: StationRow,
  outstanding: number,
  scope: Pick<JobScope, 'actorAccountId' | 'actionId' | 'requestId' | 'now'>,
): Promise<void> {
  if (!stationRow.boxId || outstanding <= 0) return;
  const snapshot = await salePrintSnapshotOf(tx, row);
  const document = pendingBillDocument(snapshot, outstanding);
  await writeJob(
    tx,
    { ...scope, stationRow, operatorId: row.operatorId, branchId: row.branchId, saleId: null },
    {
      kind: 'receipt',
      subjectType: 'station',
      subjectId: stationRow.id,
      pendingBill: { id: deriveId(row.id, 'pending-bill'), document },
    },
    0,
  );
}

/**
 * THE FINALISATION HOOK: mint the sale's bands and queue everything it prints.
 *
 * Called by `finaliseSale` and by `commitSale`'s ฿0 close, inside their
 * transaction, after the receipt number is allocated. Runs under a savepoint
 * and never throws: whatever goes wrong comes back in `failed` and `notes`,
 * and an audit row records it beside the sale.
 */
export async function routeSalePrinting(
  tx: Tx,
  saleRow: SaleRow,
  opts: {
    actorAccountId: string | null;
    operatorId: string;
    actionId?: string | null;
    requestId?: string;
    now?: Date;
    /** S2-20 K1 — `caller`: write the band jobs, queue no box command for them (`JobScope.dispatch`). */
    dispatch?: JobScope['dispatch'];
  },
): Promise<SalePrintingResult> {
  const now = opts.now ?? new Date();
  try {
    return await tx.transaction(async (sp) => {
      const [stationRow] = await sp.select().from(station).where(eq(station.id, saleRow.stationId)).limit(1);
      if (!stationRow?.boxId) {
        return {
          jobs: [],
          bands: [],
          notes: ['Nothing printed — this station is not attached to a box'],
          failed: null,
        };
      }
      const lines = await linesOf(sp, saleRow.id);
      const scope: JobScope = {
        operatorId: saleRow.operatorId,
        branchId: saleRow.branchId,
        saleId: saleRow.id,
        stationRow,
        actorAccountId: opts.actorAccountId,
        actionId: opts.actionId ?? newId(),
        requestId: opts.requestId,
        now,
        dispatch: opts.dispatch ?? 'box',
      };
      const notes: string[] = [];

      const arrivals = lines.flatMap(line => {
        const door = (line.payload as SaleLinePayload | null)?.doorChoice;
        return line.kind === 'kids' && door?.arrival === 'now' && (door.service === 'drop_off' || door.service === 'nanny')
          ? [{ checkinId: line.cartLineId, service: door.service, nannyId: door.nannyId }] : [];
      });
      if (arrivals.length) {
        const accountId = opts.actorAccountId ?? saleRow.createdByAccountId;
        if (accountId) {
          try {
            await sp.transaction(inner => checkInNow(inner, { accountId, operatorId: saleRow.operatorId, actionId: opts.actionId },
              { saleId: saleRow.id, entries: arrivals }, now, { issueForEntrance: true }));
          } catch (error) {
            const reason = error instanceof AppError && ['CONSENT_REQUIRED', 'NANNY_REQUIRED', 'NANNY_NOT_ON_SHIFT', 'NANNY_NOT_ON_ROSTER'].includes(error.code)
              ? error.message : 'The supervised wristbands still need to be issued at reception.';
            notes.push(`Payment received. ${reason}`);
          }
        } else notes.push('Reception must issue the supervised wristbands for this sale.');
      }

      // SCRUM-804 — a party's admission lines owe bands as a ticket line does.
      // SCRUM-1200 (wave 2): a party line whose guests were banded on arrival owes none.
      const ticketLines = lines.filter((l) => l.ticketPackageId !== null || owesPartyBands(l.payload));
      let bandRows: (typeof band.$inferSelect)[] = [];
      if (ticketLines.length > 0) {
        try {
          bandRows = (
            await mintSaleBands(sp, saleRow, stationRow.codePrefix ?? '', {
              stationId: stationRow.id,
              boxId: stationRow.boxId,
              now,
            })
          ).bands;
        } catch (err) {
          // Band minting must never take the receipt and the prep tickets down
          // with it. A missing key is the known case; anything else — a station
          // prefix from before the prefix rule, a band row refused — is noted
          // the same way, and the sale closes with its other printouts intact.
          if (err instanceof BandKeyMissingError) {
            notes.push('Bands not issued — this deployment has no band key');
          } else {
            const reason = err instanceof Error ? err.message : String(err);
            notes.push(`Bands not issued — ${reason}. Reprint them from History once it is put right`);
          }
        }
      }

      // What it prints, in order — the receipt, the bands, the item vouchers,
      // the prep tickets — decided by the composer a box with no internet
      // prints from too (`salePrintRequests` in `@oto/shared`). The F&B credit
      // each wallet was granted is not a job of its own: it prints on the
      // receipt (`SalePrintSnapshot.credits`), so the guest gets one slip with
      // one cut where the prototype cut a credit voucher per wallet after it.
      const requests: JobRequest[] = salePrintRequests(await salePrintSnapshotOf(sp, saleRow))
        .filter(request => !saleRow.fnbTabBill || request.kind === 'receipt');
      // S2-14a — each grant wallet goes on its person's band, now the band
      // exists. Under its own savepoint: a pairing that cannot be written
      // leaves the wallet on its voucher QR and the bands as minted.
      if (bandRows.length > 0) {
        try {
          await sp.transaction((inner) => attachSaleBandKeys(inner, saleRow, bandRows, now));
        } catch {
          notes.push('Credit not linked to the bands — it still spends by the QR on the receipt');
        }
      }
      const jobs: SalePrintJobView[] = [];
      for (const [index, request] of requests.entries()) {
        const job = await writeJob(sp, scope, request, index);
        jobs.push(job);
        const note = noteFor(job);
        if (note) notes.push(note);
        if (request.subjectType === 'band') {
          await sp
            .update(band)
            .set({ printedJobId: job.id, updatedAt: now })
            .where(eq(band.id, request.subjectId));
        }
      }

      await audit.record(sp, {
        actorAccountId: opts.actorAccountId,
        operatorId: opts.operatorId,
        branchId: saleRow.branchId,
        action: 'sale.print',
        entityType: 'sale',
        entityId: saleRow.id,
        actionId: scope.actionId,
        requestId: opts.requestId,
        after: {
          jobs: jobs.map((j) => ({ id: j.id, kind: j.kind, status: j.status, subjectType: j.subjectType })),
          bandIds: bandRows.map((b) => b.id),
          notes,
        },
      });
      return { jobs, bands: await bandsOfSale(sp, saleRow.id), notes, failed: null };
    });
  } catch (err) {
    const code = err instanceof AppError ? err.code : 'PRINT_ROUTING_FAILED';
    const message = 'Printing could not be queued for this sale — reprint it from History';
    await audit.record(tx, {
      actorAccountId: opts.actorAccountId,
      operatorId: opts.operatorId,
      branchId: saleRow.branchId,
      action: 'sale.print_failed',
      entityType: 'sale',
      entityId: saleRow.id,
      actionId: opts.actionId ?? null,
      requestId: opts.requestId,
      after: { error: code },
    });
    return { jobs: [], bands: [], notes: [message], failed: { code, message } };
  }
}

/**
 * S2-13 — THE KIDS BANDS "CHECK IN NOW" ISSUES, queued after the sale closed.
 *
 * Finalisation leaves a supervised child's band for the check-in choice
 * (`bands.ts`, `supervisedCheckinsOf`), so the receipt and the other bands are
 * already queued; these are the supervised children's bands alone, one
 * `kids_wristband` job each, written exactly as finalisation writes its own
 * (`writeJob`). The prototype dispatched them the same way, by themselves
 * (`pages/Till.tsx:handleCheckInGroupNow`, `braceletPrintJobs`).
 *
 * Under a savepoint, like `routeSalePrinting`: a print that cannot be queued
 * never undoes the check-in — the child is in the park with a band minted, and
 * the note says to reprint from History.
 */
export async function queueCheckinBandPrints(
  tx: Tx,
  saleRow: SaleRow,
  bandIds: readonly string[],
  opts: {
    actorAccountId: string;
    actionId?: string | null;
    requestId?: string;
    now?: Date;
    /**
     * S2-20 K1 — where to print, when it is not where the sale was rung up: a
     * child whose booking the self-service kiosk redeemed is checked in at the
     * desk, and the band comes out at the desk's till, not in the kiosk's tray.
     */
    stationId?: string | null;
  },
): Promise<{ jobs: SalePrintJobView[]; notes: string[] }> {
  const now = opts.now ?? new Date();
  if (bandIds.length === 0) return { jobs: [], notes: [] };
  try {
    return await tx.transaction(async (sp) => {
      const [stationRow] = await sp
        .select()
        .from(station)
        .where(eq(station.id, opts.stationId ?? saleRow.stationId))
        .limit(1);
      if (!stationRow?.boxId) {
        return { jobs: [], notes: ['Bands not printed — this station is not attached to a box'] };
      }
      const scope: JobScope = {
        operatorId: saleRow.operatorId,
        branchId: saleRow.branchId,
        saleId: saleRow.id,
        stationRow,
        actorAccountId: opts.actorAccountId,
        actionId: opts.actionId ?? newId(),
        requestId: opts.requestId,
        now,
      };
      const jobs: SalePrintJobView[] = [];
      const notes: string[] = [];
      for (const [index, bandId] of bandIds.entries()) {
        const job = await writeJob(sp, scope, { kind: 'kids_wristband', subjectType: 'band', subjectId: bandId }, index);
        jobs.push(job);
        const note = noteFor(job);
        if (note) notes.push(note);
        await sp.update(band).set({ printedJobId: job.id, updatedAt: now }).where(eq(band.id, bandId));
      }
      return { jobs, notes };
    });
  } catch {
    return { jobs: [], notes: ['Bands could not be queued for printing — reprint them from History'] };
  }
}

/**
 * S2-20 E3 — THE BANDS AN EVENT CHECK-IN PRINTS, or prints again.
 *
 * A kid band, and a parent band when the parent is attending, written exactly
 * as a sale's bands are (`writeJob`): a job row per band and the box command
 * that makes the station's box print it, the content fetched from the
 * platform when it prints (`buildPrintDocument`, `eventBandDocumentOf`). There
 * is no sale: the check-in issued them.
 *
 *   - `first` — the check-in's own paper, under a savepoint like a sale's: a
 *     print that cannot be queued never undoes the check-in, and the note says
 *     to reprint (the prototype's "Checked in — no printer … bracelet not
 *     printed": the check-in stands);
 *   - `reprint` — fresh paper for the same bands, a copy that names the
 *     original job (`reprintRootOf`), and a `reprinted` band event; the band,
 *     its id and its code are unchanged (`recordBandReprint`).
 */
export async function queueEventBandPrints(
  tx: Tx,
  input: {
    operatorId: string;
    branchId: string;
    stationId: string;
    bands: ReadonlyArray<typeof band.$inferSelect>;
    actorAccountId: string | null;
    actionId: string;
    requestId?: string;
    now?: Date;
    reprint?: { reason: string; accountId: string };
    /**
     * S2-20 E5 — `caller`: the jobs are written and no box command is queued
     * for them (`JobScope.dispatch`); the self-service kiosk prints a booked
     * pass's bands itself, before its redemption commits.
     */
    dispatch?: JobScope['dispatch'];
  },
): Promise<{ jobs: SalePrintJobView[]; notes: string[] }> {
  const now = input.now ?? new Date();
  if (input.bands.length === 0) return { jobs: [], notes: [] };
  const queueBands = async (sp: Tx) => {
    const [stationRow] = await sp
      .select()
      .from(station)
      .where(and(eq(station.id, input.stationId), eq(station.operatorId, input.operatorId)))
      .limit(1);
    if (!stationRow || stationRow.branchId !== input.branchId) {
      throw new AppError(404, 'STATION_NOT_FOUND', 'No such station at this park');
    }
    if (!stationRow.boxId) {
      if (input.reprint) {
        throw new AppError(409, 'STATION_HAS_NO_BOX', `${stationRow.name} is not attached to a box, so nothing on it can print`);
      }
      return { jobs: [], notes: ['Bands not printed — this station is not attached to a box'] };
    }
    const scope: JobScope = {
      operatorId: input.operatorId,
      branchId: input.branchId,
      saleId: null,
      stationRow,
      actorAccountId: input.actorAccountId,
      actionId: input.actionId,
      requestId: input.requestId,
      now,
      ...(input.dispatch ? { dispatch: input.dispatch } : {}),
    };
    const jobs: SalePrintJobView[] = [];
    const notes: string[] = [];
    // The kid band first, then the parent's — the prototype's order.
    const ordered = [...input.bands].sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'kid' ? -1 : 1));
    for (const [index, b] of ordered.entries()) {
      const kind: PrintKind = b.kind === 'kid' ? 'kids_wristband' : 'adult_wristband';
      let reprintOf: string | null = null;
      if (input.reprint && b.printedJobId) {
        const [original] = await sp.select().from(printJob).where(eq(printJob.id, b.printedJobId)).limit(1);
        reprintOf = original ? reprintRootOf({ id: original.id, reprintOf: original.reprintOf }) : null;
      }
      const job = await writeJob(
        sp,
        scope,
        {
          kind,
          subjectType: 'band',
          subjectId: b.id,
          ...(input.reprint ? { reprintOf, reprintReason: input.reprint.reason } : {}),
        },
        index,
      );
      jobs.push(job);
      const note = noteFor(job);
      if (note) notes.push(note);
      if (input.reprint) {
        await recordBandReprint(sp, b, {
          printJobId: job.id,
          reason: input.reprint.reason,
          stationId: stationRow.id,
          boxId: stationRow.boxId,
          accountId: input.reprint.accountId,
        });
      } else {
        await sp.update(band).set({ printedJobId: job.id, updatedAt: now }).where(eq(band.id, b.id));
      }
    }
    return { jobs, notes };
  };
  if (input.reprint) return queueBands(tx);
  try {
    return await tx.transaction(queueBands);
  } catch {
    return { jobs: [], notes: ['Bands could not be queued for printing — reprint them from the roster'] };
  }
}

/**
 * SCRUM-861 — THE BANDS AN ADD TIME PRINTS AGAIN, with their new leave time.
 *
 * A band prints "2 hours · valid until 16:05" (`saleBandDocument`), so once
 * extra play is paid for it (SCRUM-797) the band on the child's wrist reads a
 * time that is no longer true, and a band with the wrong time is a wrong
 * band. Every band the extension named is printed again here, inside the
 * charge's finalisation, at the station that took the money: a copy that
 * names the original job (`reprintRootOf`) and a `reprinted` band event, the
 * band itself, its id and its code unchanged (`recordBandReprint`). Each
 * copy goes to its own printer — adult band, kids band, or the drop-off band
 * printer for a dropped-off child (`routeJob`) — and its paper, built from
 * the ledger when it prints, carries the added minutes
 * (`SalePrintBand.extraMinutes`).
 *
 * The bands are read from the extension's ledger (`sale_extension_band`),
 * which a band replacement rewrites, never from `selection`, which keeps the
 * bands as first chosen: a replaced band's successor gets the copy.
 *
 * An extension by COUNT names no band (`selection.mode === 'count'`), so
 * there is nothing to print again and the till's own words say nothing
 * either; the owner has the question. Under a savepoint like a sale's own
 * printing: a copy that cannot be queued never undoes the paid extension,
 * and the note says to reprint from History.
 */
export async function queueExtensionBandReprints(
  tx: Tx,
  input: {
    extension: typeof saleExtension.$inferSelect;
    /** The charge sale that paid the extension: where the copies print. */
    charge: SaleRow;
    actorAccountId: string | null;
    requestId?: string | null;
    now?: Date;
  },
): Promise<{ jobs: SalePrintJobView[]; notes: string[] }> {
  const now = input.now ?? new Date();
  const { extension, charge } = input;
  const selection = extension.selection;
  if (selection.mode !== 'bands' || selection.bandIds.length === 0) return { jobs: [], notes: [] };
  const reason = `Extra time added (+${extension.minutesAdded} min)`;
  try {
    return await tx.transaction(async (sp) => {
      const [source] = await sp.select().from(sale).where(eq(sale.id, extension.sourceSaleId)).limit(1);
      const [stationRow] = await sp.select().from(station).where(eq(station.id, charge.stationId)).limit(1);
      if (!source || !stationRow?.boxId) {
        return { jobs: [], notes: ['Bands not printed again — this station is not attached to a box'] };
      }
      // The ledger, not the selection: a band replaced after the extension was
      // taken (the till's "Choose the replacement bracelets", the offline
      // replacement) moves its `sale_extension_band` row to the new band and
      // leaves `selection` as first taken, so the copy follows the row.
      const bands = (
        await sp
          .select({ band })
          .from(saleExtensionBand)
          .innerJoin(band, eq(band.id, saleExtensionBand.bandId))
          .where(
            and(
              eq(saleExtensionBand.extensionId, extension.id),
              isNull(saleExtensionBand.revokedAt),
              eq(band.saleId, source.id),
              eq(band.status, 'active'),
            ),
          )
          .orderBy(asc(band.createdAt), asc(band.id))
      ).map((row) => row.band);
      const scope: JobScope = {
        operatorId: source.operatorId,
        branchId: source.branchId,
        saleId: source.id,
        stationRow,
        actorAccountId: input.actorAccountId,
        actionId: charge.actionId ?? newId(),
        requestId: input.requestId ?? undefined,
        now,
      };
      const jobs: SalePrintJobView[] = [];
      const notes: string[] = [];
      for (const [index, b] of bands.entries()) {
        const original = b.printedJobId
          ? await sp.select().from(printJob).where(eq(printJob.id, b.printedJobId)).limit(1)
          : [];
        const root = original[0] ? reprintRootOf({ id: original[0].id, reprintOf: original[0].reprintOf }) : null;
        // Queued a second behind the charge's own receipt, so a box that polls
        // the oldest first hands the receipt over before the bands.
        const job = await writeJob(
          sp,
          scope,
          {
            kind: b.kind === 'kid' ? 'kids_wristband' : 'adult_wristband',
            subjectType: 'band',
            subjectId: b.id,
            reprintOf: root,
            reprintReason: reason,
          },
          1_000 + index,
        );
        jobs.push(job);
        const note = noteFor(job);
        if (note) notes.push(note);
        if (input.actorAccountId) {
          await recordBandReprint(sp, b, {
            printJobId: job.id,
            reason,
            stationId: stationRow.id,
            boxId: stationRow.boxId,
            accountId: input.actorAccountId,
          });
        } else {
          await sp.update(band).set({ printedJobId: job.id, updatedAt: now }).where(eq(band.id, b.id));
        }
      }
      await audit.record(sp, {
        actorAccountId: input.actorAccountId,
        operatorId: source.operatorId,
        branchId: source.branchId,
        action: 'sale.extension.reprint',
        entityType: 'sale_extension',
        entityId: extension.id,
        actionId: scope.actionId,
        requestId: input.requestId ?? undefined,
        after: {
          sourceSaleId: source.id,
          chargeSaleId: charge.id,
          minutesAdded: extension.minutesAdded,
          jobs: jobs.map((j) => ({ id: j.id, kind: j.kind, role: j.role, status: j.status, subjectId: j.subjectId })),
          notes,
        },
      });
      return { jobs, notes };
    });
  } catch {
    return { jobs: [], notes: ['Bands could not be printed again with the new time — reprint them from History'] };
  }
}

/**
 * S2-20 E3 — what an event band's paper says (`eventBandDocument` in
 * `@oto/shared`, the composer a box with no internet prints from too): the
 * event's title, the day and its times, and on the kid band the child's
 * allergy and diet lines. No name since 1 December 2026 (SCRUM-1109). Read
 * from the check-in, which froze what the roster showed when the child
 * arrived. Null when the band is not an event band.
 */
export async function eventBandDocumentOf(
  db: Exec,
  bandRow: typeof band.$inferSelect,
): Promise<EventBandDocument | null> {
  if (!bandRow.eventCheckinId) return null;
  const [c] = await db.select().from(eventCheckin).where(eq(eventCheckin.id, bandRow.eventCheckinId)).limit(1);
  if (!c) return null;
  return eventBandDocument({
    kind: bandRow.kind,
    code: bandRow.code,
    eventTitle: c.eventTitle,
    date: c.attendanceDate,
    startTime: c.startTime,
    endTime: c.endTime,
    childName: c.childName,
    parentName: c.parentName,
    allergy: c.allergy,
    dietary: c.dietary,
  });
}

function prepStationOf(line: SaleLineRow): string | null {
  const payload = (line.payload ?? {}) as { prepStation?: string };
  return payload.prepStation ?? null;
}

// --- Reprints --------------------------------------------------------------------

export interface ReprintSaleInput {
  kind: SaleReprintKind;
  /** The one issued child band the care board offers after a nanny assignment. */
  bandId?: string;
  /** Where to print: the station the reprint was asked at; the sale's own when none. */
  stationId?: string | null;
  reason?: string | null;
  actionId: string;
}

export interface ReprintSaleResult {
  jobs: SalePrintJobView[];
  bands: BandView[];
  notes: string[];
}

/** The most recent job of these kinds for this subject — the original a reprint copies. */
async function latestJob(
  db: Exec,
  subjectType: string,
  subjectId: string,
  kinds: readonly PrintKind[],
): Promise<PrintJobRow | null> {
  const [row] = await db
    .select()
    .from(printJob)
    .where(
      and(
        eq(printJob.subjectType, subjectType),
        eq(printJob.subjectId, subjectId),
        inArray(printJob.kind, [...kinds]),
        notOrderCheckCopy,
      ),
    )
    .orderBy(desc(printJob.queuedAt))
    .limit(1);
  return row ?? null;
}

/**
 * History's Reprint (`TransactionDetail.tsx:171-212`, `mockApi.ts:recordReprint`).
 *
 * The prototype only logged a reprint against the transaction; here it is the
 * print job itself, a NEW row whose `reprint_of` names the original — never the
 * copy it was made from (`reprintRootOf`) — with an audit row per job, which
 * is the history the prototype's `reprints` list was standing in for.
 *
 * A BAND reprint keeps the band: same row, same id, same code, fresh paper. The
 * band's `printed_job_id` moves to the new job and a `reprinted` event names
 * the job it replaced; `band.status` stays `active`, because it describes the
 * credential and the credential has not changed (a band that should stop
 * admitting is `revoked`, and a re-issued one is a new band that `replaced`
 * it). A ticket sale finalised while this deployment had no band key is issued
 * its bands here, by the same idempotent mint.
 */
export async function reprintSale(
  tx: Tx,
  actor: { accountId: string; operatorId: string; requestId?: string; stationId: string | null },
  saleRow: SaleRow,
  input: ReprintSaleInput,
  now: Date = new Date(),
): Promise<ReprintSaleResult> {
  if (input.bandId && input.kind !== 'kids_bands') {
    throw errors.badRequest('Choose a child band for this reprint.');
  }
  if (!saleRow.receiptNumber || (saleRow.status !== 'finalised' && saleRow.status !== 'refunded')) {
    throw new AppError(409, 'SALE_NOT_FINALISED', 'Only a finalised sale has anything to reprint');
  }
  if (saleRow.fnbTabBill && (input.kind === 'prep' || input.kind === 'missed_prep')) {
    throw new AppError(409, 'FNB_TAB_PREP_ON_ORDER', 'Reprint the individual order from F&B tabs.');
  }
  const stationId = input.kind === 'missed_prep' ? saleRow.stationId : input.stationId ?? actor.stationId ?? saleRow.stationId;
  const [stationRow] = await tx
    .select()
    .from(station)
    .where(and(eq(station.id, stationId), eq(station.operatorId, saleRow.operatorId)))
    .limit(1);
  if (!stationRow || stationRow.branchId !== saleRow.branchId) {
    throw new AppError(404, 'STATION_NOT_FOUND', 'No such station at this sale’s park');
  }
  if (!stationRow.boxId) {
    throw new AppError(409, 'STATION_HAS_NO_BOX', `${stationRow.name} is not attached to a box, so nothing on it can print`);
  }
  const reason = input.reason?.trim() || 'Reprint from History';
  const lines = await linesOf(tx, saleRow.id);
  const scope: JobScope = {
    operatorId: saleRow.operatorId,
    branchId: saleRow.branchId,
    saleId: saleRow.id,
    stationRow,
    actorAccountId: actor.accountId,
    actionId: input.actionId,
    requestId: actor.requestId,
    now,
  };

  const requests: { request: JobRequest; bandRow?: typeof band.$inferSelect }[] = [];
  const copyOf = async (subjectType: JobRequest['subjectType'], subjectId: string, kind: PrintKind) => {
    const original = await latestJob(tx, subjectType, subjectId, [kind]);
    return original ? reprintRootOf({ id: original.id, reprintOf: original.reprintOf }) : null;
  };

  if (input.kind === 'receipt' || input.kind === 'merch_receipt') {
    requests.push({
      request: {
        kind: 'receipt',
        subjectType: 'sale',
        subjectId: saleRow.id,
        reprintOf: await copyOf('sale', saleRow.id, 'receipt'),
        reprintReason: reason,
      },
    });
  } else if (input.kind === 'missed_prep') {
    // Serialize repeat taps and recovery from another cashier. Re-read the queued copies under this lock.
    await tx.select({ id: sale.id }).from(sale).where(eq(sale.id, saleRow.id)).for('update');
    const prep = await tx.select().from(printJob).where(and(eq(printJob.subjectType, 'sale'),
      eq(printJob.subjectId, saleRow.id), inArray(printJob.kind, ['kitchen_ticket', 'bar_ticket']), notOrderCheckCopy));
    const missing = missedPrepJobs(prep);
    if (!missing.length) throw new AppError(409, 'NOTHING_TO_REPRINT', 'No missed kitchen or bar ticket remains. Refresh the receipt.');
    for (const job of missing) requests.push({ request: { kind: job.kind, subjectType: 'sale', subjectId: saleRow.id,
      reprintOf: job.id, reprintReason: 'Missed prep ticket' } });
  } else if (input.kind === 'prep') {
    // A prepaid line set aside at the close was never served: no prep ticket names it.
    const fnb = foodPickupOptionsOf(lines).noServe ? [] : lines.filter((l) => l.kind === 'fnb_item' && !isPrepaidSetAside(l));
    for (const ticket of groupPrepTickets(fnb.map((l) => ({ id: l.id, prepStation: prepStationOf(l) })))) {
      const kind: PrintKind = ticket.station === 'kitchen' ? 'kitchen_ticket' : 'bar_ticket';
      requests.push({
        request: {
          kind,
          subjectType: 'sale',
          subjectId: saleRow.id,
          reprintOf: await copyOf('sale', saleRow.id, kind),
          reprintReason: reason,
        },
      });
    }
  } else {
    const kind = input.kind === 'kids_bands' ? 'kid' : 'adult';
    // SCRUM-1203 — one press at a time per sale, so a double press or a second
    // till issuing a band-less sale's bands mints them once: the later press
    // waits here, then finds them and only reprints.
    await tx.select({ id: sale.id }).from(sale).where(eq(sale.id, saleRow.id)).for('update');
    let bands = await tx
      .select()
      .from(band)
      .where(and(eq(band.saleId, saleRow.id), eq(band.kind, kind),
        ...(input.bandId ? [eq(band.id, input.bandId)] : [])))
      .orderBy(asc(band.createdAt), asc(band.id));
    if (input.bandId && (!bands.length || bands[0]!.status === 'revoked')) {
      throw new AppError(409, 'BAND_UNAVAILABLE', 'This child’s band is no longer available. Refresh the board.');
    }
    if (
      bands.length === 0 &&
      // A refunded sale's bands stay off: nothing is issued for it.
      saleRow.status === 'finalised' &&
      lines.some((l) => l.ticketPackageId !== null || owesPartyBands(l.payload))
    ) {
      // A sale finalised with no band key, or a group sale made before group
      // sales were banded (SCRUM-1203): issue what it owes now.
      const minted = await mintSaleBands(tx, saleRow, stationRow.codePrefix ?? '', {
        stationId: stationRow.id,
        boxId: stationRow.boxId,
        now,
      }).catch((err: unknown) => {
        if (err instanceof BandKeyMissingError) {
          throw new AppError(503, 'BAND_KEY_MISSING', 'This deployment has no band key, so no band can be issued');
        }
        throw err;
      });
      bands = minted.bands.filter((b) => b.kind === kind);
      // S2-14a — the sale's credit goes on the bands it is issued now.
      await attachSaleBandKeys(tx, saleRow, minted.bands, now);
    }
    for (const b of bands.filter((row) => row.status === 'active')) {
      const original = b.printedJobId
        ? await tx.select().from(printJob).where(eq(printJob.id, b.printedJobId)).limit(1)
        : [];
      const root = original[0]
        ? reprintRootOf({ id: original[0].id, reprintOf: original[0].reprintOf })
        : null;
      requests.push({
        request: {
          kind: kind === 'kid' ? 'kids_wristband' : 'adult_wristband',
          subjectType: 'band',
          subjectId: b.id,
          reprintOf: root,
          reprintReason: reason,
        },
        bandRow: b,
      });
    }
  }
  if (requests.length === 0) {
    throw new AppError(409, 'NOTHING_TO_REPRINT', `This sale has no ${input.kind.replace('_', ' ')} to reprint`);
  }

  const jobs: SalePrintJobView[] = [];
  const notes: string[] = [];
  for (const [index, { request, bandRow }] of requests.entries()) {
    const job = await writeJob(tx, scope, request, index);
    jobs.push(job);
    const note = noteFor(job);
    if (note) notes.push(note);
    if (bandRow) {
      await recordBandReprint(tx, bandRow, {
        printJobId: job.id,
        reason,
        stationId: stationRow.id,
        boxId: stationRow.boxId,
        accountId: actor.accountId,
      });
    }
    await audit.record(tx, {
      actorAccountId: actor.accountId,
      operatorId: actor.operatorId,
      branchId: saleRow.branchId,
      action: 'print_job.reprint',
      entityType: 'print_job',
      entityId: job.id,
      actionId: input.actionId,
      requestId: actor.requestId,
      after: {
        reprintOf: job.reprintOf,
        reason,
        kind: job.kind,
        saleId: saleRow.id,
        subjectType: job.subjectType,
        subjectId: job.subjectId,
        status: job.status,
      },
    });
  }
  return { jobs, bands: await bandsOfSale(tx, saleRow.id), notes };
}

/**
 * Every print job for a sale, its bands, its lines and — S2-14a — the credit
 * vouchers of the wallets it granted, newest first. A credit voucher's subject
 * is the WALLET, so without the last the sale read would leave out the slips
 * a sale printed before its credit moved onto the receipt.
 */
export async function printJobsOfSale(db: Exec, saleId: string): Promise<SalePrintJobView[]> {
  const bandIds = (await db.select({ id: band.id }).from(band).where(eq(band.saleId, saleId))).map((b) => b.id);
  const lineIds = (await db.select({ id: saleLine.id }).from(saleLine).where(eq(saleLine.saleId, saleId))).map(
    (l) => l.id,
  );
  const walletIds = await creditVoucherWalletsOf(db, saleId);
  // SCRUM-1209 — each refund's own receipt, and its copies, beside the sale's paper.
  const refundIds = (await db.select({ id: refund.id }).from(refund).where(eq(refund.saleId, saleId))).map((r) => r.id);
  const subjects = [and(eq(printJob.subjectType, 'sale'), eq(printJob.subjectId, saleId))];
  if (refundIds.length) {
    subjects.push(
      and(inArray(printJob.subjectType, ['refund', 'refund_drawer']), eq(printJob.kind, 'receipt'), inArray(printJob.subjectId, refundIds)),
    );
  }
  if (bandIds.length) subjects.push(and(eq(printJob.subjectType, 'band'), inArray(printJob.subjectId, bandIds)));
  if (lineIds.length) {
    subjects.push(and(eq(printJob.subjectType, 'sale_line'), inArray(printJob.subjectId, lineIds)));
  }
  if (walletIds.length) {
    // Only the credit voucher: a wallet is spent on later sales, whose paper is theirs.
    subjects.push(
      and(
        eq(printJob.subjectType, 'wallet'),
        eq(printJob.kind, 'credit_voucher'),
        inArray(printJob.subjectId, walletIds),
      ),
    );
  }
  const rows = await db
    .select({ job: printJob, deviceLabel: device.label })
    .from(printJob)
    .leftJoin(device, eq(device.id, printJob.deviceId))
    // SCRUM-1246 - the check printer's copies are not the sale's tickets (`notOrderCheckCopy`).
    .where(and(or(...subjects), notOrderCheckCopy))
    .orderBy(desc(printJob.queuedAt));
  // Attribution: reprints carry the account that asked for them. Resolve those
  // to display names in one lookup rather than per row.
  const requesterIds = [
    ...new Set(rows.map((r) => r.job.requestedByAccountId).filter((id): id is string => !!id)),
  ];
  const names = new Map<string, string>();
  if (requesterIds.length) {
    const staff = await db
      .select({ id: account.id, name: employee.name, nickname: employee.nickname })
      .from(account)
      .leftJoin(employee, eq(employee.id, account.employeeId))
      .where(inArray(account.id, requesterIds));
    for (const s of staff) {
      const label = s.nickname ?? s.name;
      if (label) names.set(s.id, label);
    }
  }
  return rows.map((r) =>
    jobViewOf(
      r.job,
      r.deviceLabel,
      r.job.requestedByAccountId ? names.get(r.job.requestedByAccountId) ?? null : null,
    ),
  );
}

// --- The End of Day receipt (S2-15a round 2) ------------------------------------

export interface EndOfDayReceiptJobInput {
  operatorId: string;
  branchId: string;
  endOfDayId: string;
  stationRow: StationRow;
  actorAccountId: string;
  actionId: string;
  requestId?: string;
  now: Date;
  /** A reprint's reason; the original is found here and named on the copy. */
  reprintReason?: string | null;
}

/**
 * Queue the End of Day receipt: one `receipt` job about the closed day, on the
 * counter's receipt printer, written as every sale's job is (`writeJob`).
 * Under a savepoint and never throws: a receipt that cannot be queued is a
 * note, and the close it belongs to stands.
 */
export async function queueEndOfDayReceipt(
  tx: Tx,
  input: EndOfDayReceiptJobInput,
): Promise<{ job: SalePrintJobView | null; note: string | null }> {
  if (!input.stationRow.boxId) {
    return { job: null, note: `End of Day receipt not printed — ${input.stationRow.name} is not attached to a box` };
  }
  try {
    const job = await tx.transaction(async (sp) => {
      const original = input.reprintReason ? await latestJob(sp, 'end_of_day', input.endOfDayId, ['receipt']) : null;
      return writeJob(
        sp,
        {
          operatorId: input.operatorId,
          branchId: input.branchId,
          saleId: null,
          stationRow: input.stationRow,
          actorAccountId: input.actorAccountId,
          actionId: input.actionId,
          requestId: input.requestId,
          now: input.now,
        },
        {
          kind: 'receipt',
          subjectType: 'end_of_day',
          subjectId: input.endOfDayId,
          reprintOf: original ? reprintRootOf({ id: original.id, reprintOf: original.reprintOf }) : null,
          reprintReason: input.reprintReason ?? null,
        },
        0,
      );
    });
    const note = job.status === 'skipped' ? 'End of Day receipt not printed — no receipt printer at this station' : null;
    return { job, note };
  } catch {
    return { job: null, note: 'The End of Day receipt could not be queued — reprint it from the closed day' };
  }
}

/** Every print of one closed day's receipt, oldest first. */
export async function endOfDayReceiptJobs(db: Exec, endOfDayId: string): Promise<SalePrintJobView[]> {
  const rows = await db
    .select({ job: printJob, deviceLabel: device.label })
    .from(printJob)
    .leftJoin(device, eq(device.id, printJob.deviceId))
    .where(and(eq(printJob.subjectType, 'end_of_day'), eq(printJob.subjectId, endOfDayId)))
    .orderBy(asc(printJob.queuedAt), asc(printJob.id));
  return rows.map((r) => jobViewOf(r.job, r.deviceLabel));
}

// --- The document the box prints ------------------------------------------------

/** Null for a sale a paired device rang up (S2-20 K1): nobody to name on the receipt. */
async function staffNameOf(db: Exec, accountId: string | null): Promise<string | undefined> {
  if (!accountId) return undefined;
  const [row] = await db
    .select({ name: employee.name, nickname: employee.nickname })
    .from(account)
    .leftJoin(employee, eq(employee.id, account.employeeId))
    .where(eq(account.id, accountId))
    .limit(1);
  return row?.nickname ?? row?.name ?? undefined;
}

/**
 * The children on the order, for the kitchen's allergy line: the visit's, or —
 * with no visit — every child of the member the order is for. An order taken
 * against a band prints the band holder instead (`bandHolderOfSale`), as the
 * design's `buildPrepTickets` reads it off the scanned band.
 */
async function orderChildren(db: Exec, saleRow: SaleRow) {
  if (saleRow.visitId) {
    return db
      .select({ name: child.name, allergies: child.allergies, medicalNotes: child.medicalNotes })
      .from(visitChild)
      .innerJoin(child, eq(child.id, visitChild.childId))
      .where(eq(visitChild.visitId, saleRow.visitId))
      .orderBy(asc(child.name));
  }
  if (!saleRow.memberId) return [];
  // SCRUM-1024 (step F3) — the member's children by the switch, read once for
  // this slip: the same scope as the counter's lookup, and no wider. The
  // member's own state not asked, as before: a reprint of an old sale keeps
  // its allergy line.
  const familyMode = await familyProfilesMode(db, saleRow.operatorId);
  return db
    .select({ name: child.name, allergies: child.allergies, medicalNotes: child.medicalNotes })
    .from(child)
    .where(and(
      childOfMember(familyMode, { operatorId: saleRow.operatorId, memberId: saleRow.memberId, memberLive: false }),
      isNull(child.archivedAt),
    ))
    .orderBy(asc(child.name));
}

/**
 * THE SALE AS THE COMPOSER READS IT, from the ledger (offline plan §2.5).
 *
 * Everything a printout says comes out of this one snapshot and the shared
 * composer (`@oto/shared` `sale-print.ts`), which a box with no internet feeds
 * from its own finalise instead — so the paper is the same whichever end made
 * it. Built at the moment the box asks, so a reprint picks up a correction.
 */
/**
 * SCRUM-1200 — on a party's settlement sale, the deposit beyond its total that
 * the settlement carried onto the party's tab (its stored quote), for the
 * receipt's "Deposit carried to the party's tab" row. Read only for a sale
 * with party lines; nothing on any other sale.
 */
async function partyDepositCarriedOfSale(
  db: Exec,
  saleId: string,
  lines: readonly { payload: unknown }[],
): Promise<{ partyDepositCarriedSatang: number } | Record<string, never>> {
  if (!lines.some((l) => !!(l.payload as { party?: unknown } | null)?.party)) return {};
  const [held] = await db.select({ plan: partySettlement.plan }).from(partySettlement).where(eq(partySettlement.saleId, saleId)).limit(1);
  const carried = (held?.plan as { quote?: { depositCarriedSatang?: unknown } } | null)?.quote?.depositCarriedSatang;
  return typeof carried === 'number' && Number.isSafeInteger(carried) && carried > 0 ? { partyDepositCarriedSatang: carried } : {};
}

export async function salePrintSnapshotOf(db: Exec, saleRow: SaleRow): Promise<SalePrintSnapshot> {
  // SCRUM-494 — a prepaid line set aside at the close (settled at pickup, or
  // beyond what was left for the child) was not served, so no paper lists it:
  // not the prep ticket, not the receipt (it is ฿0, the totals stand).
  const lines = (await linesOf(db, saleRow.id)).filter((l) => !isPrepaidSetAside(l));
  // SCRUM-1204 — a Drop-Off added inside: the fee line on its own charge names the stay, with no kids line beside it.
  const addedStayLines = lines.filter(line => line.kind === 'service_fee'
    && !lines.some(other => other.kind === 'kids' && other.cartLineId === line.cartLineId));
  const kids = [...lines.filter(line => line.kind === 'kids' && line.ticketPackageId), ...addedStayLines].map(line => line.cartLineId);
  const careStays = kids.length ? await db.select({ id: checkin.id, service: checkin.service, checkedInAt: checkin.checkedInAt,
    bookedMinutes: checkin.bookedMinutes, scheduledFor: checkin.scheduledFor })
    .from(checkin).where(and(inArray(checkin.id, kids), inArray(checkin.service, ['drop_off', 'nanny']),
      eq(checkin.operatorId, saleRow.operatorId), eq(checkin.branchId, saleRow.branchId))) : [];
  const timing = new Map(careStays.map(stay => [stay.id, { service: stay.service === 'nanny' ? 'nanny' as const : 'drop_off' as const, checkedInAt: stay.checkedInAt?.toISOString() ?? null,
    bookedMinutes: stay.bookedMinutes, scheduledFor: stay.scheduledFor?.toISOString() ?? null }]));
  // SCRUM-765 — each line's product code, so socks picked from the add-ons
  // (`AO-SOCKS`) print on the receipt only, as the socks count's lines do.
  const productIds = [...new Set(lines.map((l) => l.productId).filter((id): id is string => !!id))];
  const productCodes = new Map(
    productIds.length > 0
      ? (
          await db
            .select({ id: product.id, code: product.code })
            .from(product)
            .where(inArray(product.id, productIds))
        ).map((row) => [row.id, row.code] as const)
      : [],
  );
  // SCRUM-1109 — the ticket package each line sold, by name: the plan its
  // bands print ("2 Hours Play"). Read as the box asks, like the rest.
  const packageIds = [...new Set(lines.map((l) => l.ticketPackageId).filter((id): id is string => !!id))];
  const packageNames = new Map(
    packageIds.length > 0
      ? (
          await db
            .select({ id: ticketPackage.id, name: ticketPackage.name })
            .from(ticketPackage)
            .where(inArray(ticketPackage.id, packageIds))
        ).map((row) => [row.id, row.name] as const)
      : [],
  );
  const [names] = await db
    .select({ operatorName: operator.name, branchName: branch.name, legalName: branch.legalName, taxBranchNumber: branch.taxBranchNumber, taxId: branch.taxId })
    .from(branch)
    .innerJoin(operator, eq(operator.id, branch.operatorId))
    .where(eq(branch.id, saleRow.branchId))
    .limit(1);
  // SCRUM-1208 — the till the sale was rung up on, named on its kitchen and bar slips.
  const [till] = await db
    .select({ name: station.name })
    .from(station)
    .where(eq(station.id, saleRow.stationId))
    .limit(1);
  const [memberRow] = saleRow.memberId
    ? await db
        .select({ nickname: member.nickname, phone: member.phone })
        .from(member)
        .where(eq(member.id, saleRow.memberId))
        .limit(1)
    : [];
  const attempts = await db
    .select()
    .from(paymentAttempt)
    .where(eq(paymentAttempt.saleId, saleRow.id))
    .orderBy(asc(paymentAttempt.createdAt));
  // A receipt copy describes the original paid sale. Releasing its deposit
  // allocation back to the party must not erase that original coverage.
  const retained = saleRow.status === 'refunded' ? await partyRefundBalanceOf(db, saleRow.id) : null;
  if (retained && retained.retainedSatang > 0) assertPartyDepositHistory(retained);
  const taken = attempts.filter((a) => PAYMENT_ATTEMPT_TAKEN_STATUSES.includes(a.status)
    || (retained && retained.retainedSatang > 0 && a.id === retained.depositAttemptId && a.status === 'cancelled' && isPartyDepositAttempt(a)));
  const bandRows = await db
    .select({
      band,
      childName: child.name,
      allergies: child.allergies,
      medicalNotes: child.medicalNotes,
      dietary: child.dietary,
      // S2-13 — a supervised child's band: the stay it was issued for, and
      // the nanny assigned (R-50: the badge prints; the nanny's name printed
      // until 1 December 2026, when no band prints a name — SCRUM-1109).
      stay: {
        service: checkin.service,
        checkedInAt: checkin.checkedInAt,
        bookedMinutes: checkin.bookedMinutes,
        scheduledFor: checkin.scheduledFor,
        childName: checkin.childName,
        allergies: checkin.allergies,
        foodRestrictions: checkin.foodRestrictions,
      },
      nannyName: nanny.name,
      nannyNickname: employee.nickname,
    })
    .from(band)
    .leftJoin(child, eq(child.id, band.childId))
    .leftJoin(checkin, and(eq(checkin.bandId, band.id), eq(checkin.operatorId, saleRow.operatorId), eq(checkin.branchId, saleRow.branchId)))
    .leftJoin(nanny, eq(nanny.id, checkin.nannyId))
    .leftJoin(employee, and(eq(employee.id, nanny.employeeId), eq(employee.operatorId, saleRow.operatorId)))
    .where(eq(band.saleId, saleRow.id))
    .orderBy(asc(band.createdAt), asc(band.id));
  /**
   * SCRUM-861 — the extra play each band was paid after the sale (Add time,
   * SCRUM-797): the applied extensions that name it, less any taken back.
   * The band's "valid until" moves by it (`saleBandDocument`).
   */
  const extraMinutesByBand = new Map<string, number>();
  if (bandRows.length > 0) {
    const paid = await db
      .select({ bandId: saleExtensionBand.bandId, minutes: saleExtensionBand.minutesAdded })
      .from(saleExtensionBand)
      .where(
        and(
          inArray(saleExtensionBand.bandId, bandRows.map((r) => r.band.id)),
          isNotNull(saleExtensionBand.appliedAt),
          isNull(saleExtensionBand.revokedAt),
        ),
      );
    for (const row of paid) extraMinutesByBand.set(row.bandId, (extraMinutesByBand.get(row.bandId) ?? 0) + row.minutes);
  }
  const extraOf = (bandId: string): { extraMinutes: number } | Record<string, never> => {
    const minutes = extraMinutesByBand.get(bandId) ?? 0;
    return minutes > 0 ? { extraMinutes: minutes } : {};
  };
  /**
   * SCRUM-798 — the gift vouchers this sale sold, by the item that sold them,
   * so each code prints under its own item's line, a line's quantity at a time.
   */
  const codesByItem = new Map<string, string[]>();
  for (const sold of await issuedVouchersOfSale(db, saleRow.id)) {
    // SCRUM-1203 — a Golden Ticket used on the sale that sold it gives nothing to print.
    if (!sold.productId || sold.usedOnIssuingSale) continue;
    codesByItem.set(sold.productId, [...(codesByItem.get(sold.productId) ?? []), sold.code]);
  }
  const voucherCodesOf = (l: SaleLineRow): string[] | undefined => {
    const left = l.productId ? codesByItem.get(l.productId) : undefined;
    if (!left || left.length === 0) return undefined;
    return left.splice(0, Math.max(1, l.quantity));
  };
  /**
   * SCRUM-1048 — the band each extra food credit line's credit is on, so the
   * receipt says which wrist holds it: the kid band paired with its child by
   * the pairing `attachSaleBandKeys` uses (the i-th kid on a cart line takes
   * the i-th kid band minted on that line, oldest first).
   */
  const cartLineOf = new Map(lines.map((l) => [l.id, l.cartLineId?.toLowerCase() ?? null]));
  const entryTimes = await firstBandEntries(db, bandRows.map(row => row.band.id));
  const kidBandsByCartLine = new Map<string, (typeof bandRows)[number][]>();
  for (const row of bandRows) {
    const cartLineId = row.band.kind === 'kid' && row.band.saleLineId ? cartLineOf.get(row.band.saleLineId) : null;
    if (!cartLineId) continue;
    kidBandsByCartLine.set(cartLineId, [...(kidBandsByCartLine.get(cartLineId) ?? []), row]);
  }
  const creditBandOf = (l: SaleLineRow): { shortCode: string; childName: string | null } | undefined => {
    const target = extraCreditForOf(l.payload);
    const row = target ? kidBandsByCartLine.get(target.cartLineId.toLowerCase())?.[target.kidOrdinal] : undefined;
    const shortCode = row && row.band.status === 'active' ? bandShortCode(row.band.code) : null;
    return shortCode ? { shortCode, childName: row!.band.childId ? (row!.childName ?? null) : null } : undefined;
  };
  return {
    saleId: saleRow.id,
    receiptNumber: saleRow.receiptNumber,
    at: (saleRow.finalisedAt ?? saleRow.occurredAt).toISOString(),
    timezone: saleRow.timezone,
    legalName: names?.legalName ?? null,
    taxBranchNumber: names?.taxBranchNumber ?? null,
    taxId: names?.taxId ?? null,
    operatorName: names?.operatorName ?? null,
    branchName: names?.branchName ?? null,
    staffName: (await staffNameOf(db, saleRow.createdByAccountId)) ?? null,
    stationName: till?.name ?? null,
    memberNickname: memberRow?.nickname ?? null,
    // SCRUM-762 — the number the family gave, else the member's own: on a
    // child's band when an adult stays with the child.
    customerPhone: saleRow.customerPhone ?? memberRow?.phone ?? null,
    lines: lines.map((l) => {
      const voucherCodes = voucherCodesOf(l);
      const creditBand = creditBandOf(l);
      const round = (l.payload as { fnbTabOrderNumber?: number } | null)?.fnbTabOrderNumber;
      return {
        id: l.id,
        kind: l.kind,
        label: saleRow.fnbTabBill && round ? `Order ${round} · ${l.label}` : l.label,
        quantity: l.quantity,
        grossSatang: l.grossSatang,
        // SCRUM-804 — a party's admission lines print as a ticket line's do.
        ticket: l.ticketPackageId !== null || isPartyTicketLine(l.payload),
        ...((l.kind === 'kids' || addedStayLines.includes(l)) && timing.has(l.cartLineId) ? { pickupStay: timing.get(l.cartLineId) } : {}),
        payload: (l.payload ?? null) as SalePrintSnapshot['lines'][number]['payload'],
        stayHours: l.stayHours,
        stayDurationLabel: l.stayDurationLabel,
        packageName: l.ticketPackageId ? (packageNames.get(l.ticketPackageId) ?? null) : null,
        productCode: l.productId ? (productCodes.get(l.productId) ?? null) : null,
        ...(voucherCodes ? { voucherCodes } : {}),
        ...(creditBand ? { creditBand } : {}),
      };
    }),
    subtotalSatang: saleRow.subtotalSatang,
    grossSatang: saleRow.grossSatang,
    taxBreakdown: saleRow.taxBreakdown as TaxBreakdown,
    tenders: taken.map((a) => ({
      method: a.methodCode ?? a.method,
      last4: a.last4,
      amountSatang: a.amountSatang,
      tenderedSatang: a.tenderedSatang,
      changeSatang: a.changeSatang,
    })),
    ...(await partyDepositCarriedOfSale(db, saleRow.id, lines)),
    bands: bandRows.map(({ band: b, childName, allergies, medicalNotes, dietary, stay, nannyName, nannyNickname }) => {
      // A supervised child's band reads what the guardian told the counter for
      // THIS stay — the check-in's snapshot — and falls back to the saved
      // record for anything the stay left blank. A walk-in whose guardian left
      // no number has no saved record, and the stay is all there is.
      const timing = { issuedAt: b.createdAt.toISOString(), entryStartedAt: entryTimes.get(b.id)?.toISOString() ?? null };
      const badge = stay?.service ? supervisionBadgeOf(stay.service) : null;
      if (b.kind === 'kid' && stay?.childName) {
        return {
          id: b.id,
          kind: b.kind,
          code: b.code,
          saleLineId: b.saleLineId,
          childName: stay.childName,
          allergies: stay.allergies ?? (b.childId ? allergies : null),
          medicalNotes: b.childId ? medicalNotes : null,
          dietary: stay.foodRestrictions ?? (b.childId ? dietary : null),
          supervisionBadge: badge,
          ...(stay.service === 'nanny' ? { pickupStay: { service: 'nanny' as const, bookedMinutes: stay.bookedMinutes,
            checkedInAt: stay.checkedInAt?.toISOString() ?? null, scheduledFor: stay.scheduledFor?.toISOString() ?? null } } : {}),
          ...timing,
          nannyName: badge === 'NANNY' ? (nannyName ?? null) : null,
          nannyNickname: badge === 'NANNY' ? nannyNickname : null,
          ...extraOf(b.id),
        };
      }
      return {
        id: b.id,
        kind: b.kind,
        code: b.code,
        saleLineId: b.saleLineId,
        ...timing,
        childName: b.childId ? childName : null,
        allergies: b.childId ? allergies : null,
        medicalNotes: b.childId ? medicalNotes : null,
        dietary: b.childId ? dietary : null,
        ...extraOf(b.id),
      };
    }),
    orderChildren: await orderChildren(db, saleRow),
    // SCRUM-494 — an order taken against a band prints that child's own line.
    bandHolder: await bandHolderOfSale(db, saleRow, lines),
    note: saleRow.note,
    discounts: await discountsOf(db, saleRow),
    // S2-14a — the credit each grant wallet carries, for the receipt's credit
    // sections: read as the box asks, so the band paired after minting is on it.
    // A sale the box filed (`origin = 'box'`) printed its receipt from the
    // box's own snapshot, which knows no wallet — they are granted when the
    // sale lands — so that paper carries no credit, and the platform's copy of
    // it carries none either: one paper from either end, and History reprints
    // what the guest was handed.
    credits: saleRow.origin === 'box' ? [] : await saleCreditsOf(db, saleRow.id),
    // SCRUM-1021 — what each band the sale was paid from held after it. A
    // sale the box filed printed from the box's own snapshot, so its copy
    // here carries none either, for the reason the credits above give.
    walletsLeft: saleRow.origin === 'box' ? [] : await saleWalletsLeftOf(db, saleRow.id),
  };
}

/**
 * SCRUM-527 — the sale's discounts as the receipt prints them: every row in
 * the order it was applied, worded from the same columns History's money card
 * reads (`saleDetail` in `sale.ts`). A voucher's label is masked to its last
 * four exactly as the screen masks it — a receipt is not a second credential.
 */
async function discountsOf(db: Exec, saleRow: SaleRow): Promise<SalePrintSnapshot['discounts']> {
  const rows = await db
    .select()
    .from(saleDiscount)
    .where(eq(saleDiscount.saleId, saleRow.id))
    .orderBy(asc(saleDiscount.sequence));
  if (rows.length === 0) return [];
  const voucherCodes = await saleVoucherCodes(db, saleRow.operatorId, saleRow.id);
  return rows.map((d) => {
    const voucherCode =
      d.kind === 'promo' && d.code !== null && voucherCodes.has(d.code) ? d.code : null;
    return {
      kind: d.kind,
      label: voucherCode && d.label !== null ? maskedVoucherLineLabel(d.label, voucherCode) : d.label,
      targetLabel: d.targetLabel,
      ...(d.targetLineId ? { targetLineId: d.targetLineId } : {}),
      ...(d.percentBp !== null ? { percentBp: d.percentBp } : {}),
      amountSatang: d.amountSatang,
      reason: d.reason,
      note: d.note,
      appliedByName: d.appliedByName,
    };
  });
}

/** The receipt's extra rows ride beside the template's own: `taxRows` and `copy`. */
export type ReceiptDocument = SaleReceiptDocument;
/** What `GET /box/v1/print-jobs/:id/document` answers. */
export interface PrintDocumentView {
  printJobId: string;
  kind: PrintKind;
  role: string | null;
  stationId: string | null;
  templateId: string | null;
  templateVersion: number | null;
  reprintOf: string | null;
  /** The renderer's job: `{ kind, data }`, exactly `PrintJob` in `@oto/print`. */
  job: RenderJob;
}

/**
 * Build the content of one print job, for the box that is about to print it.
 *
 * Scoped to the asking box: a job on another box is 404, not 403, so an id
 * cannot be confirmed by probing — `recordPrintJobResult`'s rule. A station's
 * test page is composed here for the printer it is routed to (SCRUM-952); a
 * test print of any other kind has no document, and the box prints its own
 * sample for it.
 */
export async function buildPrintDocument(
  db: Exec,
  boxAuth: { boxId: string; operatorId: string },
  jobId: string,
): Promise<PrintDocumentView> {
  const [row] = await db
    .select()
    .from(printJob)
    .where(and(eq(printJob.id, jobId), eq(printJob.boxId, boxAuth.boxId)))
    .limit(1);
  if (!row || row.operatorId !== boxAuth.operatorId) {
    throw new AppError(404, 'PRINT_JOB_NOT_FOUND', 'No such print job on this box');
  }
  const base = {
    printJobId: row.id,
    kind: row.kind,
    role: row.role,
    stationId: row.stationId,
    templateId: row.templateId,
    templateVersion: row.templateVersion,
    reprintOf: row.reprintOf,
  };
  const noDocument = () =>
    new AppError(404, 'PRINT_DOCUMENT_NOT_FOUND', 'This print job has no document on the platform');
  /**
   * SCRUM-952 — a test page asked for at a station prints the printer it is
   * routed to — its name, model, address, station, box and the time — rather
   * than the renderer's fixed sample (`testPageDocumentOf`).
   */
  if (row.subjectType === 'station' && row.kind === 'receipt') {
    const [command] = await db.select({ payload: boxCommand.payload }).from(boxCommand)
      .where(and(eq(boxCommand.id, row.id), eq(boxCommand.boxId, boxAuth.boxId))).limit(1);
    const data = (command?.payload as { pendingBill?: SaleReceiptDocument } | undefined)?.pendingBill;
    if (!data?.amountDue) throw noDocument();
    return { ...base, job: { kind: 'receipt', data } };
  }
  if (row.subjectType === 'station' && row.kind === 'test_page') {
    const data = await testPageDocumentOf(db, row);
    if (!data) throw noDocument();
    return { ...base, job: { kind: 'test_page', data } as RenderJob };
  }
  /**
   * S2-14a — a credit voucher prints one wallet: its QR, the credit it was
   * issued with and its holder (`creditVoucherDocumentOf`). The job row names
   * the wallet; the box and operator check is the job's own, above.
   */
  if (row.subjectType === 'wallet' && row.kind === 'credit_voucher' && row.subjectId) {
    const data = await creditVoucherDocumentOf(db, row.subjectId);
    if (!data) throw noDocument();
    return { ...base, job: { kind: 'credit_voucher', data } as RenderJob };
  }
  /**
   * S2-14a round 5 — a voucher issued and printed at a till prints on the
   * booth voucher's slip (`tillVoucherDocumentOf`). The job row names the
   * voucher; the box and operator check is the job's own, above.
   */
  if (row.subjectType === 'voucher' && row.kind === 'booth_voucher' && row.subjectId) {
    const data = await tillVoucherDocumentOf(db, row.subjectId, row.stationId);
    if (!data) throw noDocument();
    return { ...base, job: { kind: 'booth_voucher', data } as RenderJob };
  }
  /**
   * A copy is a job History asked for: it names the original, or — for a sale
   * whose first paper came out of a box with no internet, which left no
   * platform job to name — it carries the reason it was asked for.
   */
  const copy = row.reprintOf !== null || row.reprintReason !== null;
  /** S2-15a round 2 — the End of Day receipt prints one closed day, as it was locked. */
  if (row.subjectType === 'end_of_day' && row.kind === 'receipt' && row.subjectId) {
    const data = await endOfDayReceiptDocumentOf(db, row.subjectId, copy);
    if (!data) throw noDocument();
    return { ...base, job: data as RenderJob };
  }
  /** SCRUM-1209 — a refund receipt prints one refund, as it was recorded (`refundReceiptDocumentOf`). */
  // A cash refund's drawer copy is the same refund, headed DRAWER COPY with lines to sign.
  if ((row.subjectType === 'refund' || row.subjectType === 'refund_drawer') && row.kind === 'receipt' && row.subjectId) {
    const data = await refundReceiptDocumentOf(db, row.operatorId, row.subjectId, copy, row.subjectType === 'refund_drawer');
    if (!data) throw noDocument();
    return { ...base, job: data as RenderJob };
  }
  /** SCRUM-1200 — the money handed back when a party is cancelled, and its drawer copy when cash went back. */
  if ((row.subjectType === PARTY_CANCEL_RECEIPT_SUBJECT || row.subjectType === PARTY_CANCEL_DRAWER_SUBJECT) && row.kind === 'receipt' && row.subjectId) {
    const data = await partyCancelReceiptDocumentOf(db, row.operatorId, row.subjectId, copy, row.subjectType === PARTY_CANCEL_DRAWER_SUBJECT);
    if (!data) throw noDocument();
    return { ...base, job: data as RenderJob };
  }
  /**
   * SCRUM-1200 — a party deposit's slip prints the slip composed when the
   * deposit was recorded (`party-deposit-slip-store.ts`), on the receipt
   * template; a copy from the party page says so in its title.
   */
  if (row.subjectType === PARTY_DEPOSIT_SLIP_SUBJECT && row.kind === 'receipt' && row.subjectId) {
    const stored = await storedDepositSlipOf(db, row.operatorId, row.subjectId);
    if (!stored) throw noDocument();
    return { ...base, job: (copy ? partyDepositSlipCopy(stored.document) : stored.document) as RenderJob };
  }
  /**
   * SCRUM-861 — a void or updated-items slip prints the slip its record keeps
   * (`pos.prep_slip_print`, composed when the refund was made or the party's
   * change was seen), as a party's slip does below.
   */
  if (
    row.subjectType === 'prep_slip' &&
    row.subjectId &&
    (row.kind === 'kitchen_ticket' || row.kind === 'bar_ticket')
  ) {
    const [slip] = await db
      .select({ document: prepSlipPrint.document })
      .from(prepSlipPrint)
      .where(and(eq(prepSlipPrint.id, row.subjectId), eq(prepSlipPrint.operatorId, row.operatorId)))
      .limit(1);
    if (!slip?.document) throw noDocument();
    return { ...base, job: { kind: row.kind, data: copy ? { ...slip.document, copy: true } : slip.document } as RenderJob };
  }
  /**
   * SCRUM-805 — a party's kitchen or bar slip prints the slip its record keeps:
   * composed from the OTO App's plan when the run was made, which is what the
   * kitchen was given whatever the plan says later.
   */
  if (
    row.subjectType === 'party_slip' &&
    row.subjectId &&
    (row.kind === 'kitchen_ticket' || row.kind === 'bar_ticket')
  ) {
    const [slip] = await db
      .select({ document: partySlipPrint.document })
      .from(partySlipPrint)
      .where(and(eq(partySlipPrint.id, row.subjectId), eq(partySlipPrint.operatorId, row.operatorId)))
      .limit(1);
    if (!slip?.document) throw noDocument();
    return { ...base, job: { kind: row.kind, data: slip.document } as RenderJob };
  }
  /** S2-20 E3 — an event band has no sale: its paper is the check-in's (`eventBandDocumentOf`). */
  if (row.subjectType === 'band' && row.subjectId && (row.kind === 'kids_wristband' || row.kind === 'adult_wristband')) {
    const [bandRow] = await db.select().from(band).where(eq(band.id, row.subjectId)).limit(1);
    if (bandRow?.eventCheckinId) {
      const data = await eventBandDocumentOf(db, bandRow);
      if (!data) throw noDocument();
      return { ...base, job: { kind: row.kind, data } as RenderJob };
    }
  }
  const saleIdOf = async (): Promise<string | null> => {
    if (!row.subjectId) return null;
    if (row.subjectType === 'sale') return row.subjectId;
    if (row.subjectType === 'band') {
      const [found] = await db.select({ saleId: band.saleId }).from(band).where(eq(band.id, row.subjectId)).limit(1);
      return found?.saleId ?? null;
    }
    if (row.subjectType === 'sale_line') {
      const [found] = await db
        .select({ saleId: saleLine.saleId })
        .from(saleLine)
        .where(eq(saleLine.id, row.subjectId))
        .limit(1);
      return found?.saleId ?? null;
    }
    return null;
  };
  const saleId = await saleIdOf();
  const [saleRow] = saleId ? await db.select().from(sale).where(eq(sale.id, saleId)).limit(1) : [];
  if (!saleRow || !row.subjectId) throw noDocument();
  const snapshot = await salePrintSnapshotOf(db, saleRow);
  const request = {
    kind: row.kind,
    subjectType: row.subjectType,
    subjectId: row.subjectId,
  } as SalePrintRequest;
  const shaped =
    (row.subjectType === 'sale' &&
      (row.kind === 'receipt' || row.kind === 'kitchen_ticket' || row.kind === 'bar_ticket')) ||
    (row.subjectType === 'band' && (row.kind === 'kids_wristband' || row.kind === 'adult_wristband')) ||
    (row.subjectType === 'sale_line' && row.kind === 'item_voucher');
  const document = shaped ? salePrintDocumentOf(snapshot, request, copy, new Date()) : null;
  if (!document) throw noDocument();
  return { ...base, job: document as RenderJob };
}

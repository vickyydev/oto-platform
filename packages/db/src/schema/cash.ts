import { sql } from 'drizzle-orm';
import { bigint, boolean, check, date, index, integer, jsonb, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import type { CashMovementKind, EodLine, EodStrandedRow, StrandedKind, StrandedResolutionReason } from '@oto/shared';
import { checkin } from './checkin';
import { device, station } from './fleet';
import { idPk, pos, timestamps } from './helpers';
import { band, paymentAttempt } from './sales';
import { account, branch, operator } from './tenancy';
import { boxCommand } from './edge';

// --- The End of Day (schema `pos`) — S2-15a round 1 (migration 0052) ----------
//
// The plan is docs/progress/plans/cash/PLAN.md §6 (revised 2 Oct, the owner's
// ruling on SCRUM-488): ONE combined cash count for the whole branch per
// business day, as the prototype's Today > End of Day has it. No drawer
// sessions, no per-drawer counts, no correction rows.

/**
 * ONE CLOSED DAY of one branch — written only at Close Day, never before.
 *
 * An open day is worked out fresh from the records every time it is read
 * (`services/end-of-day.ts`); only a closed day is stored, and it is read back
 * exactly as it was saved (the prototype's `closedEndOfDays`, kept in memory
 * there and lost on reload). `lines` is the snapshot of every channel as it
 * stood at close — expected, actual and difference — so a sale or a refund
 * recorded later never rewrites a closed day. A trigger refuses any UPDATE,
 * and a DELETE except under the demo reset's purge flag.
 */
export const endOfDay = pos.table(
  'end_of_day',
  {
    id: idPk(),
    operatorId: uuid('operator_id')
      .notNull()
      .references(() => operator.id, { onDelete: 'restrict' }),
    branchId: uuid('branch_id')
      .notNull()
      .references(() => branch.id, { onDelete: 'restrict' }),
    /** The branch's business date the figures cover (`businessDate` in @oto/shared). */
    businessDate: date('business_date', { mode: 'string' }).notNull(),
    lines: jsonb('lines').$type<EodLine[]>().notNull(),
    /** The one combined count of every drawer at the branch. */
    countedSatang: bigint('counted_satang', { mode: 'number' }),
    /** The start-of-day float: the previous close's float left, or the standard float. */
    floatSatang: bigint('float_satang', { mode: 'number' }).notNull(),
    /** The close the float was carried from; null = the standard float. */
    floatFromDate: date('float_from_date', { mode: 'string' }),
    /** Cash left in the drawers for tomorrow; the next day's float. */
    floatLeftSatang: bigint('float_left_satang', { mode: 'number' }),
    vouchersHandedOut: integer('vouchers_handed_out'),
    vouchersRedeemed: integer('vouchers_redeemed'),
    notes: text('notes'),
    totalExpectedSatang: bigint('total_expected_satang', { mode: 'number' }).notNull(),
    totalActualSatang: bigint('total_actual_satang', { mode: 'number' }).notNull(),
    totalDifferenceSatang: bigint('total_difference_satang', { mode: 'number' }).notNull(),
    closedByAccountId: uuid('closed_by_account_id')
      .notNull()
      .references(() => account.id, { onDelete: 'restrict' }),
    closedAt: timestamp('closed_at', { withTimezone: true, mode: 'date' }).notNull(),
    /**
     * Round 2 (0058): the manager who closed the day while people were still
     * counted inside, why, and who those rows were as they stood at close.
     * All three null on a day closed with nobody stranded.
     */
    overrideByAccountId: uuid('override_by_account_id').references(() => account.id, { onDelete: 'restrict' }),
    overrideReason: text('override_reason'),
    overrideStranded: jsonb('override_stranded').$type<EodStrandedRow[]>(),
    /** The End of Day receipt's number on the closing counter's `end_of_day` series; null when no counter closed it. */
    receiptNumber: text('receipt_number'),
    receiptStationId: uuid('receipt_station_id').references(() => station.id, { onDelete: 'restrict' }),
    ...timestamps,
  },
  (t) => [
    /** One close per branch per day: a second Close Day is refused. */
    uniqueIndex('end_of_day_branch_date_unique').on(t.branchId, t.businessDate),
    index('end_of_day_operator_idx').on(t.operatorId),
    index('end_of_day_closed_by_idx').on(t.closedByAccountId),
    index('end_of_day_override_by_idx').on(t.overrideByAccountId),
    index('end_of_day_receipt_station_idx').on(t.receiptStationId),
    check(
      'end_of_day_override_check',
      sql`(${t.overrideByAccountId} is null and ${t.overrideReason} is null and ${t.overrideStranded} is null)
          or (${t.overrideByAccountId} is not null
              and ${t.overrideReason} is not null and length(trim(${t.overrideReason})) > 0
              and ${t.overrideStranded} is not null and jsonb_typeof(${t.overrideStranded}) = 'array')`,
    ),
    check('end_of_day_receipt_check', sql`(${t.receiptNumber} is null) = (${t.receiptStationId} is null)`),
    check(
      'end_of_day_amounts_check',
      sql`${t.floatSatang} >= 0
          and (${t.countedSatang} is null or ${t.countedSatang} >= 0)
          and (${t.floatLeftSatang} is null or ${t.floatLeftSatang} >= 0)`,
    ),
    check(
      'end_of_day_vouchers_check',
      sql`(${t.vouchersHandedOut} is null or ${t.vouchersHandedOut} >= 0)
          and (${t.vouchersRedeemed} is null or ${t.vouchersRedeemed} >= 0)`,
    ),
    check('end_of_day_lines_check', sql`jsonb_typeof(${t.lines}) = 'array'`),
  ],
);

// One generation identifies the stop that each counter must persist and acknowledge.
export const tradingDayStop = pos.table('trading_day_stop', {
  id: idPk(),
  operatorId: uuid('operator_id').notNull().references(() => operator.id),
  branchId: uuid('branch_id').notNull().references(() => branch.id),
  businessDate: date('business_date', { mode: 'string' }).notNull(),
  generation: integer('generation').notNull(),
  blocked: boolean('blocked').notNull(),
  counterBoxIds: uuid('counter_box_ids').array().notNull(),
  changedBy: uuid('changed_by').notNull().references(() => account.id),
}, t => [uniqueIndex('trading_day_stop_branch_date').on(t.branchId, t.businessDate)]);

/** A manager's exception belongs to one signed close. The signed cash record stays immutable. */
export const closedDaySalesAccess = pos.table('closed_day_sales_access', {
  endOfDayId: uuid('end_of_day_id').primaryKey().references(() => endOfDay.id, { onDelete: 'cascade' }),
  allowed: boolean('allowed').notNull(),
  reason: text('reason').notNull(),
  changedBy: uuid('changed_by').notNull().references(() => account.id, { onDelete: 'restrict' }),
  changedAt: timestamp('changed_at', { withTimezone: true }).notNull().defaultNow(),
});

/**
 * CASH TAKEN OUT OF THE BRANCH'S DRAWERS during a business day (SCRUM-215;
 * the prototype has none): a paid-out, which somebody else approves, or a
 * safe drop, which somebody else witnesses. Both reduce the cash the day's one
 * combined count expects.
 *
 * Append-only: a trigger refuses any UPDATE, and a DELETE except under the
 * demo reset's purge flag. A wrong entry is explained in the day's notes, not
 * rewritten. `action_id` is one press of Record, so a retry records once.
 */
export const cashMovement = pos.table(
  'cash_movement',
  {
    id: idPk(),
    operatorId: uuid('operator_id')
      .notNull()
      .references(() => operator.id, { onDelete: 'restrict' }),
    branchId: uuid('branch_id')
      .notNull()
      .references(() => branch.id, { onDelete: 'restrict' }),
    /** The branch's business day it was taken out on. */
    businessDate: date('business_date', { mode: 'string' }).notNull(),
    kind: text('kind').$type<CashMovementKind>().notNull(),
    amountSatang: bigint('amount_satang', { mode: 'number' }).notNull(),
    reason: text('reason').notNull(),
    /** Who took the cash out — the account signed in at the till. */
    actorAccountId: uuid('actor_account_id')
      .notNull()
      .references(() => account.id, { onDelete: 'restrict' }),
    /** A paid-out's approver: holds `pos:cash:approve` at the branch, never the actor. */
    approverAccountId: uuid('approver_account_id').references(() => account.id, { onDelete: 'restrict' }),
    /** A safe drop's witness: staff of the branch, never the actor. */
    witnessAccountId: uuid('witness_account_id').references(() => account.id, { onDelete: 'restrict' }),
    actionId: text('action_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('cash_movement_action_unique').on(t.operatorId, t.actionId),
    index('cash_movement_branch_date_idx').on(t.branchId, t.businessDate),
    index('cash_movement_operator_idx').on(t.operatorId),
    index('cash_movement_actor_idx').on(t.actorAccountId),
    index('cash_movement_approver_idx').on(t.approverAccountId),
    index('cash_movement_witness_idx').on(t.witnessAccountId),
    check('cash_movement_kind_check', sql`${t.kind} in ('paid_out','safe_drop')`),
    check('cash_movement_amount_check', sql`${t.amountSatang} > 0`),
    check('cash_movement_reason_check', sql`length(trim(${t.reason})) > 0`),
    check('cash_movement_action_check', sql`length(${t.actionId}) between 1 and 200`),
    /** The second person is the right one for the kind, and never the actor. */
    check(
      'cash_movement_second_person_check',
      sql`(${t.kind} = 'paid_out' and ${t.approverAccountId} is not null and ${t.witnessAccountId} is null
             and ${t.approverAccountId} <> ${t.actorAccountId})
          or (${t.kind} = 'safe_drop' and ${t.witnessAccountId} is not null and ${t.approverAccountId} is null
             and ${t.witnessAccountId} <> ${t.actorAccountId})`,
    ),
  ],
);

/** A terminal run or one imported 2C2P reconciliation file. The closed day is untouched. */
export const settlementBatch = pos.table(
  'settlement_batch',
  {
    id: idPk(),
    operatorId: uuid('operator_id').notNull().references(() => operator.id, { onDelete: 'restrict' }),
    branchId: uuid('branch_id').notNull().references(() => branch.id, { onDelete: 'restrict' }),
    businessDate: date('business_date', { mode: 'string' }).notNull(),
    source: text('source').$type<'terminal' | '2c2p'>().notNull(),
    state: text('state').$type<'pending' | 'matched' | 'attention' | 'failed' | 'unsupported'>().notNull(),
    /** Action id for a terminal; SHA-256 of the uploaded file for 2C2P. */
    sourceKey: text('source_key').notNull(),
    deviceId: uuid('device_id').references(() => device.id, { onDelete: 'restrict' }),
    commandId: uuid('command_id').references(() => boxCommand.id, { onDelete: 'restrict' }),
    tid: text('tid'),
    mid: text('mid'),
    batchRef: text('batch_ref'),
    fileName: text('file_name'),
    /** Hash of the allowlisted box result, for exact retry versus changed-body refusal. */
    resultHash: text('result_hash'),
    matched: integer('matched').notNull().default(0),
    unmatched: integer('unmatched').notNull().default(0),
    mismatched: integer('mismatched').notNull().default(0),
    errorCode: text('error_code'),
    createdByAccountId: uuid('created_by_account_id').references(() => account.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    completedAt: timestamp('completed_at', { withTimezone: true, mode: 'date' }),
  },
  (t) => [
    uniqueIndex('settlement_batch_source_unique').on(t.operatorId, t.branchId, t.source, t.sourceKey),
    uniqueIndex('settlement_batch_command_unique').on(t.commandId).where(sql`command_id is not null`),
    index('settlement_batch_branch_date_idx').on(t.branchId, t.businessDate),
    check('settlement_batch_source_check', sql`${t.source} in ('terminal','2c2p')`),
    check('settlement_batch_state_check', sql`${t.state} in ('pending','matched','attention','failed','unsupported')`),
    check('settlement_batch_counts_check', sql`${t.matched} >= 0 and ${t.unmatched} >= 0 and ${t.mismatched} >= 0`),
  ],
);

/** A parsed, allowlisted transaction line; never a raw provider file or card payload. */
export const settlementLine = pos.table(
  'settlement_line',
  {
    id: idPk(),
    batchId: uuid('batch_id').notNull().references(() => settlementBatch.id, { onDelete: 'restrict' }),
    lineNo: integer('line_no').notNull(),
    attemptId: uuid('attempt_id').references(() => paymentAttempt.id, { onDelete: 'restrict' }),
    method: text('method').$type<'card' | 'qr'>().notNull(),
    amountSatang: bigint('amount_satang', { mode: 'number' }).notNull(),
    tid: text('tid'),
    approvalCode: text('approval_code'),
    terminalRef: text('terminal_ref'),
    invoiceNo: text('invoice_no'),
    tranRef: text('tran_ref'),
    paymentId: text('payment_id'),
    transactionType: text('transaction_type'),
    match: text('match').$type<'matched' | 'unmatched' | 'amount_mismatch' | 'ambiguous' | 'reference_mismatch'>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('settlement_line_batch_no_unique').on(t.batchId, t.lineNo),
    index('settlement_line_attempt_idx').on(t.attemptId),
    check('settlement_line_method_check', sql`${t.method} in ('card','qr')`),
    check('settlement_line_match_check', sql`${t.match} in ('matched','unmatched','amount_mismatch','ambiguous','reference_mismatch')`),
    check('settlement_line_amount_check', sql`${t.amountSatang} > 0`),
  ],
);

/**
 * A MANUAL RESOLUTION OF SOMEBODY STILL COUNTED INSIDE (S2-15a round 2,
 * migration 0058; SCRUM-215's stranded occupancy).
 *
 * At close, an adult band whose last passage today was an entry, or a child
 * checked in and never checked out, is listed. Staff clear each row with a
 * reason; the row here takes it off the live count from `resolved_at` on
 * (`countAt` in `services/occupancy.ts`) and is audited
 * `gate.manual_resolution`. Nothing in the gate's journal or the check-in is
 * changed, so the occupancy history before `resolved_at` stands as it was.
 *
 * Append-only: a trigger refuses UPDATE, and DELETE except under the demo
 * reset's purge flag. `action_id` is one press of Resolve.
 */
export const occupancyResolution = pos.table(
  'occupancy_resolution',
  {
    id: idPk(),
    operatorId: uuid('operator_id')
      .notNull()
      .references(() => operator.id, { onDelete: 'restrict' }),
    branchId: uuid('branch_id')
      .notNull()
      .references(() => branch.id, { onDelete: 'restrict' }),
    /** The business day the row was stranded on. */
    businessDate: date('business_date', { mode: 'string' }).notNull(),
    kind: text('kind').$type<StrandedKind>().notNull(),
    bandId: uuid('band_id').references(() => band.id, { onDelete: 'restrict' }),
    checkinId: uuid('checkin_id').references(() => checkin.id, { onDelete: 'restrict' }),
    reason: text('reason').$type<StrandedResolutionReason>().notNull(),
    note: text('note'),
    resolvedByAccountId: uuid('resolved_by_account_id')
      .notNull()
      .references(() => account.id, { onDelete: 'restrict' }),
    /** From this instant the row is no longer counted inside. */
    resolvedAt: timestamp('resolved_at', { withTimezone: true, mode: 'date' }).notNull(),
    actionId: text('action_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('occupancy_resolution_action_unique').on(t.operatorId, t.actionId),
    index('occupancy_resolution_branch_date_idx').on(t.branchId, t.businessDate),
    index('occupancy_resolution_operator_idx').on(t.operatorId),
    index('occupancy_resolution_band_idx').on(t.bandId, t.resolvedAt),
    index('occupancy_resolution_checkin_idx').on(t.checkinId),
    index('occupancy_resolution_resolved_by_idx').on(t.resolvedByAccountId),
    check('occupancy_resolution_kind_check', sql`${t.kind} in ('band','checkin')`),
    check(
      'occupancy_resolution_subject_check',
      sql`(${t.kind} = 'band' and ${t.bandId} is not null and ${t.checkinId} is null)
          or (${t.kind} = 'checkin' and ${t.checkinId} is not null and ${t.bandId} is null)`,
    ),
    check(
      'occupancy_resolution_reason_check',
      sql`${t.reason} in ('left_without_scanning','band_lost','gate_fault')`,
    ),
    check('occupancy_resolution_action_check', sql`length(${t.actionId}) between 1 and 200`),
  ],
);

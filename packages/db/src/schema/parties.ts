import { sql } from 'drizzle-orm';
import { bigint, check, date, index, integer, jsonb, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { idPk, pos, timestamps } from './helpers';
import { account, branch, operator } from './tenancy';
import { box, station } from './fleet';
import { band, paymentAttempt, sale } from './sales';
import type { RefundAllocationEntry } from '@oto/shared';

// --- The party tab: what the POS keeps of a party (schema `pos`) -------------
//
// S2-20 E4 (SCRUM-217; plan docs/progress/plans/events-kiosk/PLAN.md §8 and the
// E4 row of §9). The OTO App owns the party — its booking, its bill, its
// deposit (conflict C10). What the prototype keeps on the POS side
// (`PartyBooking.partyExtraCharges`, `.partyPayments`, the `updateParty` stamp)
// lives here, keyed by the OTO App's event id with no foreign key into the
// app's tables:
//
//   party_charge   extra tickets or F&B charged to the tab — a ledger entry,
//                  never a sale (Q3): no kitchen ticket, no stock, no bands;
//   party_payment  money taken against the balance. The money itself is a
//                  `pos.payment_attempt` (no sale behind it), so the amount,
//                  the tender, the trading day and when it was paid are the
//                  ledger's and are not copied here; this row says which party
//                  it was for (and, as a record of that moment only, the
//                  party's day then);
//   party_edit     an edit made at a till, and whether the OTO App has taken
//                  it yet (`sync_state`), written back through the app's
//                  directory API under the edit's own id.
//
// No tab row of its own: the bill's base and deposit are the OTO App's (read
// through its views each time, never copied), the row lock a payment's cap
// needs is a transaction lock on the party, and the edit stamp is the newest
// edit.

/** `PartyExtraCharge.kind` — extra play tickets, or F&B. */
export const PARTY_CHARGE_KIND_VALUES = ['ticket', 'fnb'] as const;
export type PartyChargeKindValue = (typeof PARTY_CHARGE_KIND_VALUES)[number];

/**
 * SCRUM-1100 (H1) — what a party payment is: money against the tab's balance
 * (`payment`, `addPartyPayment`), or a DEPOSIT taken at the counter before
 * the party is settled (`deposit`): part of the party's one deposit, written
 * back to the OTO App, never tab money.
 */
export const PARTY_PAYMENT_KIND_VALUES = ['payment', 'deposit'] as const;
export type PartyPaymentKindValue = (typeof PARTY_PAYMENT_KIND_VALUES)[number];

/** Whether the OTO App has taken a till's edit (`event_attendee_link.sync_state`'s words). */
export const PARTY_EDIT_SYNC_STATES = ['synced', 'pending', 'failed'] as const;
export type PartyEditSyncState = (typeof PARTY_EDIT_SYNC_STATES)[number];

/**
 * A CHARGE ON A PARTY'S TAB (`addPartyExtraCharge`, mockApi.ts:3906). `id` is
 * the charge id the till minted, so a retry is the same charge. `items` is the
 * till's descriptive breakdown; `total_satang` is what is owed, after any
 * discount, never negative.
 */
export const partyCharge = pos.table(
  'party_charge',
  {
    id: idPk(),
    operatorId: uuid('operator_id')
      .notNull()
      .references(() => operator.id, { onDelete: 'restrict' }),
    branchId: uuid('branch_id')
      .notNull()
      .references(() => branch.id, { onDelete: 'restrict' }),
    /** The OTO App's party. No foreign key: the app's tables are its own (C10). */
    otoappEventId: uuid('otoapp_event_id').notNull(),
    additionalBillId: uuid('additional_bill_id').references(() => partyAdditionalBill.id, { onDelete: 'restrict' }),
    kind: text('kind').$type<PartyChargeKindValue>().notNull(),
    /** `[{ name, qty, lineTotalSatang }]`, as the till listed them. */
    items: jsonb('items').notNull(),
    totalSatang: bigint('total_satang', { mode: 'number' }).notNull(),
    /** Who charged it. */
    accountId: uuid('account_id').references(() => account.id, { onDelete: 'restrict' }),
    stationId: uuid('station_id').references(() => station.id, { onDelete: 'restrict' }),
    boxId: uuid('box_id').references(() => box.id, { onDelete: 'restrict' }),
    /** `x-oto-action-id` of the press — the audit row's too. */
    actionId: text('action_id'),
    /**
     * SCRUM-1200 — the party wristband a guest's order was taken against at the
     * food counter (a band of one of this party's event check-ins). Null for a
     * charge made from the party page.
     */
    bandId: uuid('band_id').references(() => band.id, { onDelete: 'restrict' }),
    chargedAt: timestamp('charged_at', { withTimezone: true, mode: 'date' }).notNull(),
    ...timestamps,
  },
  (t) => [
    index('party_charge_operator_idx').on(t.operatorId),
    index('party_charge_band_idx').on(t.bandId),
    index('party_charge_branch_idx').on(t.branchId, t.chargedAt),
    /** A party's bill reads its charges. */
    index('party_charge_event_idx').on(t.otoappEventId, t.chargedAt),
    index('party_charge_additional_bill_idx').on(t.additionalBillId),
    index('party_charge_account_idx').on(t.accountId),
    index('party_charge_station_idx').on(t.stationId),
    index('party_charge_box_idx').on(t.boxId),
    check('party_charge_kind_check', sql`${t.kind} in ('ticket','fnb')`),
    check('party_charge_total_check', sql`${t.totalSatang} >= 0`),
    check('party_charge_items_check', sql`jsonb_typeof(${t.items}) = 'array'`),
  ],
);

/**
 * MONEY TAKEN AGAINST A PARTY'S BALANCE (`addPartyPayment`, mockApi.ts:3938).
 * `id` is the payment id the till minted, so a retry is the same payment. The
 * money is the attempt's — one attempt per payment, and an attempt belongs to
 * at most one payment. `party_date` is the party's day as the OTO App held it
 * when the money was taken — a record of that moment, which nothing counts
 * by: End of Day counts a payment on the `party_prepay` line when its trading
 * day is the day the party is held on AS THE DAY IS READ (the prototype's
 * `getPartiesForDate`, Q3's default), so a party moved later takes its money's
 * line with it.
 */
export const partyPayment = pos.table(
  'party_payment',
  {
    id: idPk(),
    operatorId: uuid('operator_id')
      .notNull()
      .references(() => operator.id, { onDelete: 'restrict' }),
    branchId: uuid('branch_id')
      .notNull()
      .references(() => branch.id, { onDelete: 'restrict' }),
    /** The OTO App's party. No foreign key: the app's tables are its own (C10). */
    otoappEventId: uuid('otoapp_event_id').notNull(),
    /** The tender: a real `pos.payment_attempt`, with no sale behind it. */
    additionalBillId: uuid('additional_bill_id').references(() => partyAdditionalBill.id, { onDelete: 'restrict' }),
    paymentAttemptId: uuid('payment_attempt_id')
      .notNull()
      .references(() => paymentAttempt.id, { onDelete: 'restrict' }),
    partyDate: date('party_date', { mode: 'string' }).notNull(),
    /**
     * SCRUM-1100 (H1) — `deposit` for money taken at the counter as the
     * party's deposit: End of Day counts it on `party_prepay` on the day it is
     * taken, the bill and the settlement count it as the deposit (never as tab
     * money), and `write_back_edit_id` carries it to the OTO App's one deposit.
     */
    kind: text('kind').$type<PartyPaymentKindValue>().notNull().default('payment'),
    /** The party edit (a `pos_deposit` fact) that adds a deposit to the OTO App's figure. */
    writeBackEditId: uuid('write_back_edit_id').references(() => partyEdit.id, { onDelete: 'restrict' }),
    /** Who took it. */
    accountId: uuid('account_id').references(() => account.id, { onDelete: 'restrict' }),
    stationId: uuid('station_id').references(() => station.id, { onDelete: 'restrict' }),
    boxId: uuid('box_id').references(() => box.id, { onDelete: 'restrict' }),
    actionId: text('action_id'),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('party_payment_attempt_unique').on(t.paymentAttemptId),
    index('party_payment_write_back_idx').on(t.writeBackEditId),
    check('party_payment_kind_check', sql`${t.kind} in ('payment','deposit')`),
    /** A deposit is the party's own, never an additional bill's, and always written back. */
    check(
      'party_payment_deposit_check',
      sql`${t.kind} <> 'deposit' or (${t.additionalBillId} is null and ${t.writeBackEditId} is not null)`,
    ),
    index('party_payment_operator_idx').on(t.operatorId),
    /** A branch's party payments by the party's day when they were taken (migration 0072). */
    index('party_payment_branch_day_idx').on(t.branchId, t.partyDate),
    /** A party's bill reads its payments. */
    index('party_payment_event_idx').on(t.otoappEventId),
    index('party_payment_additional_bill_idx').on(t.additionalBillId),
    index('party_payment_account_idx').on(t.accountId),
    index('party_payment_station_idx').on(t.stationId),
    index('party_payment_box_idx').on(t.boxId),
  ],
);

/**
 * AN EDIT A TILL MADE TO A PARTY (`updateParty`, mockApi.ts:3874), and its
 * write-back to the OTO App. `fields` holds only what the edit changed, as the
 * platform names it (`PartyEditFields`); the protected fields are never in it.
 * `id` is the edit id the till minted and the id the directory call carries.
 */
export const partyEdit = pos.table(
  'party_edit',
  {
    id: idPk(),
    operatorId: uuid('operator_id')
      .notNull()
      .references(() => operator.id, { onDelete: 'restrict' }),
    branchId: uuid('branch_id')
      .notNull()
      .references(() => branch.id, { onDelete: 'restrict' }),
    /** The OTO App's party. No foreign key: the app's tables are its own (C10). */
    otoappEventId: uuid('otoapp_event_id').notNull(),
    fields: jsonb('fields').notNull(),
    syncState: text('sync_state').$type<PartyEditSyncState>().notNull().default('pending'),
    /** Directory calls that carried this edit, the first included. */
    syncAttempts: integer('sync_attempts').notNull().default(0),
    /** The last refusal or fault, as `CODE: message`, short and scrubbed. Null once synced. */
    syncError: text('sync_error'),
    lastSyncAt: timestamp('last_sync_at', { withTimezone: true, mode: 'date' }),
    syncedAt: timestamp('synced_at', { withTimezone: true, mode: 'date' }),
    /** Who edited. */
    accountId: uuid('account_id').references(() => account.id, { onDelete: 'restrict' }),
    stationId: uuid('station_id').references(() => station.id, { onDelete: 'restrict' }),
    boxId: uuid('box_id').references(() => box.id, { onDelete: 'restrict' }),
    actionId: text('action_id'),
    ...timestamps,
  },
  (t) => [
    index('party_edit_operator_idx').on(t.operatorId),
    index('party_edit_branch_idx').on(t.branchId, t.createdAt),
    /** A party's edits, oldest first: the stamp, and what the till changed that the app has not taken yet. */
    index('party_edit_event_idx').on(t.otoappEventId, t.createdAt),
    index('party_edit_account_idx').on(t.accountId),
    index('party_edit_station_idx').on(t.stationId),
    index('party_edit_box_idx').on(t.boxId),
    /** What still owes the OTO App a write. */
    index('party_edit_unsynced_idx')
      .on(t.syncState, t.createdAt)
      .where(sql`sync_state <> 'synced'`),
    check('party_edit_sync_check', sql`${t.syncState} in ('synced','pending','failed')`),
    check('party_edit_fields_check', sql`jsonb_typeof(${t.fields}) = 'object'`),
    /** Synced means the app answered. */
    check('party_edit_synced_check', sql`${t.syncState} <> 'synced' or ${t.syncedAt} is not null`),
  ],
);

/**
 * SCRUM-1200 — A GUEST'S OWN ORDER DURING A PARTY: a normal food sale the guest
 * paid at the counter, taken against their party wristband. The sale is its
 * own revenue (its receipt, its tenders, End of Day's food line); this row only
 * records it under the party, so the party page lists it apart from the party
 * bill. It is never a charge on the party's tab and never counted in the
 * party's settlement. One party per sale.
 */
export const partyGuestSale = pos.table(
  'party_guest_sale',
  {
    /** The link's id, minted by the till: the same id again is the same link. */
    id: idPk(),
    operatorId: uuid('operator_id')
      .notNull()
      .references(() => operator.id, { onDelete: 'restrict' }),
    branchId: uuid('branch_id')
      .notNull()
      .references(() => branch.id, { onDelete: 'restrict' }),
    /** The OTO App's party. No foreign key: the app's tables are its own (C10). */
    otoappEventId: uuid('otoapp_event_id').notNull(),
    saleId: uuid('sale_id')
      .notNull()
      .references(() => sale.id, { onDelete: 'restrict' }),
    /** The party wristband the order was taken against. */
    bandId: uuid('band_id')
      .notNull()
      .references(() => band.id, { onDelete: 'restrict' }),
    accountId: uuid('account_id').references(() => account.id, { onDelete: 'restrict' }),
    stationId: uuid('station_id').references(() => station.id, { onDelete: 'restrict' }),
    actionId: text('action_id'),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('party_guest_sale_sale_unique').on(t.saleId),
    index('party_guest_sale_operator_idx').on(t.operatorId),
    index('party_guest_sale_branch_idx').on(t.branchId, t.createdAt),
    /** A party's page reads its guests' orders. */
    index('party_guest_sale_event_idx').on(t.otoappEventId, t.createdAt),
    index('party_guest_sale_band_idx').on(t.bandId),
    index('party_guest_sale_account_idx').on(t.accountId),
    index('party_guest_sale_station_idx').on(t.stationId),
  ],
);

/** The rate a settlement was priced at: the party's date, a branch holiday counting as weekend. */
export const PARTY_SETTLEMENT_RATE_MODES = ['weekday', 'weekend'] as const;
export type PartySettlementRateMode = (typeof PARTY_SETTLEMENT_RATE_MODES)[number];

/**
 * SCRUM-804 — A PARTY SETTLED AS ONE REAL SALE (birthday plan §4). The till's
 * "Settle party" rings the party's package up as a sale (`pos.sale`, through
 * the ordinary engine) from the plan the OTO App published for it; this row
 * says which sale settled which party, what was counted (the children, the
 * adults, the socks handed out), the rate the party's date priced it at, and
 * the plan as it was priced (`plan`, a snapshot: the app may change its
 * package tomorrow, the sale does not).
 *
 * One live settlement per party: `released_at` is set when its sale was voided
 * or refunded and the party is settled again, which is the only way a second
 * one is made. `deposit_attempt_id` is the deposit recorded on the sale as paid
 * in advance; `write_back_edit_id` the party edit that tells the OTO App the
 * sale's id once it is paid (`beo_event_billing.pos_order_ref` there), written
 * in the transaction that closes the sale. No foreign key into the app's tables
 * (C10): the party is the app's.
 */
export const partySettlement = pos.table(
  'party_settlement',
  {
    id: idPk(),
    operatorId: uuid('operator_id')
      .notNull()
      .references(() => operator.id, { onDelete: 'restrict' }),
    branchId: uuid('branch_id')
      .notNull()
      .references(() => branch.id, { onDelete: 'restrict' }),
    /** The OTO App's party. No foreign key: the app's tables are its own (C10). */
    otoappEventId: uuid('otoapp_event_id').notNull(),
    saleId: uuid('sale_id')
      .notNull()
      .references(() => sale.id, { onDelete: 'restrict' }),
    /** Everyone who came: the children and the adults, the package's and the extras. */
    kids: integer('kids').notNull(),
    adults: integer('adults').notNull(),
    /** Pairs of socks handed out, free and sold. */
    socksGiven: integer('socks_given').notNull(),
    /** The tier staff named, for the record only: the package's prices are the same at every tier. */
    tier: text('tier'),
    rateMode: text('rate_mode').$type<PartySettlementRateMode>().notNull(),
    /** The party's date the rate was read from. */
    partyDate: date('party_date', { mode: 'string' }).notNull(),
    /** The package and the lines as they were priced: a snapshot, never re-read. */
    plan: jsonb('plan').notNull(),
    depositSatang: bigint('deposit_satang', { mode: 'number' }).notNull().default(0),
    depositAttemptId: uuid('deposit_attempt_id').references(() => paymentAttempt.id, { onDelete: 'restrict' }),
    writeBackEditId: uuid('write_back_edit_id').references(() => partyEdit.id, { onDelete: 'restrict' }),
    /** When the sale was paid and closed. */
    settledAt: timestamp('settled_at', { withTimezone: true, mode: 'date' }),
    /** When a later settlement took its place, its sale having been voided or refunded. */
    releasedAt: timestamp('released_at', { withTimezone: true, mode: 'date' }),
    /** Who settled it, where, and under which press. */
    accountId: uuid('account_id').references(() => account.id, { onDelete: 'restrict' }),
    stationId: uuid('station_id').references(() => station.id, { onDelete: 'restrict' }),
    boxId: uuid('box_id').references(() => box.id, { onDelete: 'restrict' }),
    actionId: text('action_id'),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('party_settlement_sale_unique').on(t.saleId),
    /** One live settlement per party. */
    uniqueIndex('party_settlement_live_unique')
      .on(t.otoappEventId)
      .where(sql`released_at is null`),
    index('party_settlement_operator_idx').on(t.operatorId),
    index('party_settlement_branch_idx').on(t.branchId, t.createdAt),
    /** A party's bill reads its settlements. */
    index('party_settlement_event_idx').on(t.otoappEventId, t.createdAt),
    index('party_settlement_deposit_attempt_idx').on(t.depositAttemptId),
    index('party_settlement_write_back_idx').on(t.writeBackEditId),
    index('party_settlement_account_idx').on(t.accountId),
    index('party_settlement_station_idx').on(t.stationId),
    index('party_settlement_box_idx').on(t.boxId),
    check('party_settlement_counts_check', sql`${t.kids} >= 0 and ${t.adults} >= 0 and ${t.socksGiven} >= 0`),
    check('party_settlement_deposit_check', sql`${t.depositSatang} >= 0`),
    check('party_settlement_rate_mode_check', sql`${t.rateMode} in ('weekday','weekend')`),
    check('party_settlement_plan_check', sql`jsonb_typeof(${t.plan}) = 'object'`),
  ],
);

/** New post-settlement bills use the existing charge/payment ledger; original sales stay immutable. */
export const partyAdditionalBill = pos.table('party_additional_bill', {
  id: idPk(),
  operatorId: uuid('operator_id').notNull().references(() => operator.id, { onDelete: 'restrict' }),
  branchId: uuid('branch_id').notNull().references(() => branch.id, { onDelete: 'restrict' }),
  otoappEventId: uuid('otoapp_event_id').notNull(),
  mainSettlementId: uuid('main_settlement_id').notNull().references(() => partySettlement.id, { onDelete: 'restrict' }),
  ...timestamps,
}, (t) => [index('party_additional_bill_event_idx').on(t.branchId, t.otoappEventId, t.createdAt)]);

/**
 * SCRUM-825 — where a deposit request stands. `requested` while the family can
 * still pay its link; `paid` once the gateway's settlement confirmed the money;
 * `expired` when the link ran out (or the gateway closed it) unpaid; `cancelled`
 * when staff withdrew it, or the gateway refused to open the page at all.
 */
export const PARTY_DEPOSIT_REQUEST_STATES = ['requested', 'paid', 'expired', 'cancelled'] as const;
export type PartyDepositRequestState = (typeof PARTY_DEPOSIT_REQUEST_STATES)[number];

/**
 * SCRUM-825 — A DEPOSIT ASKED OF THE FAMILY FROM THE BEO, paid through the
 * gateway's hosted page and watched by the platform.
 *
 * Staff press "Request deposit" in the BEO's Billing section with an amount;
 * the OTO App's server asks this platform (its provisioning key), which mints
 * a station-less gateway attempt on the `WEB` segment — the same shape the
 * booking site's checkout opens (`booking-checkout.ts`) — asks the gateway
 * for its hosted page, and has the inbox assistant post the link in the
 * family's chat (the conversation Book Date linked to the event,
 * `inbox.conversation.event_order_ref`). The gateway's settlement marks the
 * request paid (`confirmPartyDepositPaid`, inside the same transaction as the
 * money) and writes the party's ONE deposit figure back to the app through
 * the party-edit path (`write_back_edit_id`, SCRUM-804), so the BEO, the
 * Day-of view, the Quote PDF and the till's "Deposit paid in advance" all
 * read it at once.
 *
 * `id` is derived from the operator and the app's Idempotency-Key, so the
 * same press is the same request. One open request per party
 * (`party_deposit_request_open_unique`); a new one is made only once the
 * earlier one is paid, expired or cancelled. The conversation and the event
 * are soft links: the event is the app's (C10), and the inbox's conversation
 * rows are the inbox's own to erase or purge.
 */
export const partyDepositRequest = pos.table(
  'party_deposit_request',
  {
    id: idPk(),
    operatorId: uuid('operator_id')
      .notNull()
      .references(() => operator.id, { onDelete: 'restrict' }),
    branchId: uuid('branch_id')
      .notNull()
      .references(() => branch.id, { onDelete: 'restrict' }),
    /** The OTO App's party. No foreign key: the app's tables are its own (C10). */
    otoappEventId: uuid('otoapp_event_id').notNull(),
    /** The family's inbox thread (`inbox.conversation.id`). Soft: the inbox owns its rows. */
    conversationId: uuid('conversation_id').notNull(),
    amountSatang: bigint('amount_satang', { mode: 'number' }).notNull(),
    currency: text('currency').notNull().default('THB'),
    state: text('state').$type<PartyDepositRequestState>().notNull().default('requested'),
    /** The live gateway attempt: the link's invoice. Replaced when an expired link is re-issued. */
    paymentAttemptId: uuid('payment_attempt_id')
      .notNull()
      .references(() => paymentAttempt.id, { onDelete: 'restrict' }),
    invoiceNo: text('invoice_no').notNull(),
    /** The hosted page the family pays on; null until the gateway opened it. */
    paymentLink: text('payment_link'),
    linkExpiresAt: timestamp('link_expires_at', { withTimezone: true, mode: 'date' }),
    requestedAt: timestamp('requested_at', { withTimezone: true, mode: 'date' }).notNull(),
    /** The ONE reminder the assistant posts after the reminder window. */
    remindedAt: timestamp('reminded_at', { withTimezone: true, mode: 'date' }),
    /** The thread handed to a person after the second window. */
    handedOverAt: timestamp('handed_over_at', { withTimezone: true, mode: 'date' }),
    paidAt: timestamp('paid_at', { withTimezone: true, mode: 'date' }),
    /** When it became expired or cancelled, and the word for why. */
    closedAt: timestamp('closed_at', { withTimezone: true, mode: 'date' }),
    closeReason: text('close_reason'),
    /** The assistant's lines in the chat (`inbox.message.id`, soft): the request, its reminder, the confirmation. */
    requestMessageId: uuid('request_message_id'),
    reminderMessageId: uuid('reminder_message_id'),
    paidMessageId: uuid('paid_message_id'),
    /** The party's deposit as the app held it when the money landed, and what it was set to. */
    depositBeforeSatang: bigint('deposit_before_satang', { mode: 'number' }),
    depositAfterSatang: bigint('deposit_after_satang', { mode: 'number' }),
    /** The party edit that carries the new deposit to the OTO App (SCRUM-804's path). */
    writeBackEditId: uuid('write_back_edit_id').references(() => partyEdit.id, { onDelete: 'restrict' }),
    /** The platform account stamped on the app user who pressed, where this operator has one. */
    accountId: uuid('account_id').references(() => account.id, { onDelete: 'restrict' }),
    actorAppUserId: text('actor_app_user_id'),
    /** The app's Idempotency-Key for the press; the row's id is derived from it. */
    idempotencyKey: text('idempotency_key').notNull(),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('party_deposit_request_attempt_unique').on(t.paymentAttemptId),
    /** One open request per party. */
    uniqueIndex('party_deposit_request_open_unique')
      .on(t.otoappEventId)
      .where(sql`state = 'requested'`),
    index('party_deposit_request_operator_idx').on(t.operatorId),
    index('party_deposit_request_branch_idx').on(t.branchId, t.requestedAt),
    /** A party's requests, newest first. */
    index('party_deposit_request_event_idx').on(t.otoappEventId, t.requestedAt),
    index('party_deposit_request_conversation_idx').on(t.conversationId),
    /** The follow-up job: what is still open, oldest first. */
    index('party_deposit_request_open_idx')
      .on(t.requestedAt)
      .where(sql`state = 'requested'`),
    index('party_deposit_request_write_back_idx').on(t.writeBackEditId),
    index('party_deposit_request_account_idx').on(t.accountId),
    check('party_deposit_request_state_check', sql`${t.state} in ('requested','paid','expired','cancelled')`),
    check('party_deposit_request_amount_check', sql`${t.amountSatang} > 0`),
    check('party_deposit_request_currency_check', sql`${t.currency} ~ '^[A-Z]{3}$'`),
    /** Paid always says when; so does a close. */
    check('party_deposit_request_paid_check', sql`${t.state} <> 'paid' or ${t.paidAt} is not null`),
    check(
      'party_deposit_request_closed_check',
      sql`${t.state} not in ('expired','cancelled') or ${t.closedAt} is not null`,
    ),
  ],
);

/**
 * SCRUM-1207 — A PARTY'S SHORT BOOKING LINK: the code the family's SMS
 * carries, opening a public page about the booking (no sign-in, no further
 * step). One link per party; the code is random from an alphabet without
 * look-alike characters, unique, and stops opening seven days after the
 * party's date (`expires_at`, moved with the party's date each time the link
 * is issued). The page reads the party live through the code; nothing of the
 * family is stored here.
 */
export const partyBookingLink = pos.table(
  'party_booking_link',
  {
    code: text('code').primaryKey(),
    operatorId: uuid('operator_id').notNull().references(() => operator.id, { onDelete: 'restrict' }),
    branchId: uuid('branch_id').notNull().references(() => branch.id, { onDelete: 'restrict' }),
    otoappEventId: uuid('otoapp_event_id').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdByAccountId: uuid('created_by_account_id').references(() => account.id, { onDelete: 'restrict' }),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('party_booking_link_event_key').on(t.operatorId, t.otoappEventId),
    index('party_booking_link_branch_idx').on(t.branchId),
    index('party_booking_link_creator_idx').on(t.createdByAccountId),
    check('party_booking_link_code_check', sql`${t.code} ~ '^[2-9A-HJKMNP-Z]{6,8}$'`),
  ],
);

/**
 * SCRUM-1200 — A PARTY CANCELLED AT THE TILL, with what happened to its
 * deposits. One row per party (a cancellation is final); `id` is the key the
 * till minted, so the same press again is a replay.
 *
 * A party with deposits taken at the POS is cancelled only on a manager's
 * decision (`pos:refund:approve`, the permission a refund takes): an amount
 * handed back, from 0 to the whole of those deposits, and the rest kept by the
 * park. What goes back follows each deposit's own tender, newest first, split
 * by the refund's own rule (`allocateRefund`): cash out of the deciding till's
 * drawer, a gateway QR back through the gateway, a card or another tender
 * recorded for staff to hand back by hand. End of Day takes each slice off its
 * tender's line on `business_date`, the day of the cancellation. Money kept
 * stays the deposit payments it already is; nothing becomes a credit.
 */
export const partyCancellation = pos.table(
  'party_cancellation',
  {
    id: idPk(),
    operatorId: uuid('operator_id').notNull().references(() => operator.id, { onDelete: 'restrict' }),
    branchId: uuid('branch_id').notNull().references(() => branch.id, { onDelete: 'restrict' }),
    /** The OTO App's party. No foreign key: the app's tables are its own (C10). */
    otoappEventId: uuid('otoapp_event_id').notNull(),
    /** The till that cancelled it: cash handed back leaves this drawer. */
    stationId: uuid('station_id').references(() => station.id, { onDelete: 'restrict' }),
    /** The trading day of the cancellation: End of Day counts what went back on it. */
    businessDate: date('business_date', { mode: 'string' }).notNull(),
    reason: text('reason').notNull(),
    /** The deposits taken at the POS when it was cancelled, together. */
    depositSatang: bigint('deposit_satang', { mode: 'number' }).notNull().default(0),
    handedBackSatang: bigint('handed_back_satang', { mode: 'number' }).notNull().default(0),
    keptSatang: bigint('kept_satang', { mode: 'number' }).notNull().default(0),
    /** How the money handed back went, slice by slice, as a refund's `tender_allocation`. */
    tenderAllocation: jsonb('tender_allocation').$type<RefundAllocationEntry[]>().notNull().default([]),
    /** The manager who decided on the deposit at the till; null when there was none or it was decided in the OTO App. */
    decidedByAccountId: uuid('decided_by_account_id').references(() => account.id, { onDelete: 'restrict' }),
    /** A manager's approval asked from the till and approved in the OTO App (the app's request id, no foreign key). */
    approvalRequestId: uuid('approval_request_id'),
    /** The OTO App manager who approved it, as the app names them. */
    decidedByName: text('decided_by_name'),
    createdByAccountId: uuid('created_by_account_id')
      .notNull()
      .references(() => account.id, { onDelete: 'restrict' }),
    /** The till's edit that set the party's status to cancelled in the OTO App. */
    writeBackEditId: uuid('write_back_edit_id').references(() => partyEdit.id, { onDelete: 'restrict' }),
    actionId: text('action_id'),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('party_cancellation_event_key').on(t.operatorId, t.otoappEventId),
    index('party_cancellation_branch_day_idx').on(t.branchId, t.businessDate),
    index('party_cancellation_station_idx').on(t.stationId),
    index('party_cancellation_decided_by_idx').on(t.decidedByAccountId),
    index('party_cancellation_created_by_idx').on(t.createdByAccountId),
    index('party_cancellation_write_back_idx').on(t.writeBackEditId),
    check('party_cancellation_reason_check', sql`length(trim(${t.reason})) > 0`),
    check(
      'party_cancellation_amount_check',
      sql`${t.handedBackSatang} >= 0 and ${t.keptSatang} >= 0 and ${t.handedBackSatang} + ${t.keptSatang} = ${t.depositSatang}`,
    ),
  ],
);

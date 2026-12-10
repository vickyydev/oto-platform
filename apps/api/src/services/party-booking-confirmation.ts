import { createHash } from 'node:crypto';
import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { FastifyBaseLogger } from 'fastify';
import { account, auditLog, branch, channelAccount, contact, conversation, employee, message, type Db } from '@oto/db';
import { insideFreeTextWindow } from '@oto/messaging';
import {
  PARTY_CONFIRMATION_CANNOT_SEND_WORDS,
  handleEndingOf,
  newId,
  normalizePhone,
  otoEventStatusOf,
  partyBookingConfirmationText,
  partySettleFormDefaults,
  partySettlementLive,
  type PartyConfirmationCannotSend,
  type PartyConfirmationPreview,
  type PartyConfirmationRecord,
  type PartyConfirmationSendAnswer,
} from '@oto/shared';
import { AppError, errors } from '../lib/errors';
import { audit } from './audit';
import type { FileStorage } from './files';
import type { InboxChannels } from './inbox/channels';
import { maskPhone } from './inbox/handover-notice';
import { sendAfterCommit } from './inbox/send';
import { getEventPackage } from './otoapp-events';
import { liveBill } from './parties';
import { readPartyPlan } from './party-plan';
import { quotePartySettlement } from './party-settlement';
import { withTx, type Exec, type OpContext } from './tx';

/**
 * SCRUM-1200 — THE BOOKING CONFIRMATION ON WHATSAPP, FROM THE TILL.
 *
 * After a birthday booking is saved, and later from the party page, staff
 * send the family a confirmation: the till prepares the words from the booking
 * (`partyBookingConfirmationText`), a window shows the number and the exact
 * words, and nothing leaves until staff press Send (Copy copies instead).
 *
 * THE SEND PATH IS THE INBOX'S OWN. No provider, sender or setting is added:
 * the line is a staff message in the family's existing WhatsApp thread on one
 * of the park's connected WhatsApp numbers, written `queued` and handed to
 * `sendAfterCommit`, as a staff reply is (`inbox/reply.ts`). So it reaches a
 * number only where the Inbox could answer it: a thread that number opened,
 * still inside WhatsApp's 24-hour window. A booking's number with no thread,
 * or a thread past its window, gets `canSend: false` with the reason in words
 * and the window offers Copy — the honest answer, never a silent queue.
 *
 * THE RECORD ON THE PARTY is the send's audit row (`party.booking_confirmation.send`,
 * entity `party` / the event id): who pressed, when, the number's last four
 * (the full number never reaches a log), the thread and the message; whether
 * the channel took it is that message's own state, read back with it.
 *
 * A send carries the preview's fingerprint (the number, the thread and the
 * words): a booking that changed since the window opened is refused.
 */

export const PARTY_CONFIRMATION_ACTION = 'party.booking_confirmation.send';

export interface PartyConfirmationDeps {
  db: Db;
  channels: InboxChannels;
  storage: FileStorage | null;
  log?: FastifyBaseLogger;
}

export interface PartyConfirmationActor {
  accountId: string;
  operatorId: string;
  requestId?: string;
}

type ThreadRow = typeof conversation.$inferSelect;
type AccountRow = typeof channelAccount.$inferSelect;

interface Prepared {
  eventId: string;
  phone: string | null;
  text: string;
  thread: { conv: ThreadRow; account: AccountRow } | null;
  cannotSend: PartyConfirmationCannotSend | null;
  fingerprint: string;
}

/** The package's name from the plan the OTO App publishes, read tolerantly; null when it has none. */
function packageNameOf(pkg: unknown): string | null {
  if (!pkg || typeof pkg !== 'object' || Array.isArray(pkg)) return null;
  const name = (pkg as Record<string, unknown>).name;
  return typeof name === 'string' && name.trim() ? name.trim() : null;
}

/**
 * The family's thread for this number: an open WhatsApp thread on one of the
 * park's connected, replying WhatsApp numbers, the one linked to this party
 * first, else the one the number last wrote in.
 */
async function threadOf(
  db: Exec,
  channels: InboxChannels,
  q: { operatorId: string; branchId: string; eventId: string; phone: string; now: Date },
): Promise<{ thread: Prepared['thread']; cannotSend: PartyConfirmationCannotSend | null }> {
  const accounts = await db
    .select()
    .from(channelAccount)
    .where(
      and(
        eq(channelAccount.operatorId, q.operatorId),
        eq(channelAccount.branchId, q.branchId),
        eq(channelAccount.channel, 'whatsapp'),
        eq(channelAccount.status, 'active'),
        eq(channelAccount.canReply, true),
        isNull(channelAccount.archivedAt),
      ),
    );
  const lines = accounts.filter((row) => channels.forAccount(row).ok);
  if (lines.length === 0) return { thread: null, cannotSend: 'NO_WHATSAPP_LINE' };
  const rows = await db
    .select({ conv: conversation })
    .from(conversation)
    .innerJoin(contact, and(eq(contact.operatorId, conversation.operatorId), eq(contact.id, conversation.contactId)))
    .where(
      and(
        eq(conversation.operatorId, q.operatorId),
        inArray(
          conversation.channelAccountId,
          lines.map((l) => l.id),
        ),
        isNull(conversation.archivedAt),
        eq(contact.channel, 'whatsapp'),
        eq(contact.externalHandle, q.phone),
        isNull(contact.erasedAt),
      ),
    )
    .orderBy(desc(sql`coalesce(${conversation.lastCustomerMessageAt}, ${conversation.createdAt})`), desc(conversation.id));
  const linked = rows.find((r) => r.conv.eventOrderRef?.toLowerCase() === q.eventId.toLowerCase());
  const chosen = linked ?? rows[0];
  if (!chosen) return { thread: null, cannotSend: 'NO_CONVERSATION' };
  const line = lines.find((l) => l.id === chosen.conv.channelAccountId)!;
  const found = channels.forAccount(line);
  const hours = found.ok ? found.channel.capabilities.freeTextWindowHours : null;
  if (hours !== null && !insideFreeTextWindow(chosen.conv.lastCustomerMessageAt, q.now, hours)) {
    return { thread: { conv: chosen.conv, account: line }, cannotSend: 'OUTSIDE_WINDOW' };
  }
  return { thread: { conv: chosen.conv, account: line }, cannotSend: null };
}

/**
 * The booking's Total, Paid and Balance, the figures the party page shows for
 * it (`partyBillShown` on the POS): before settlement, the package at the
 * party's day price as the Settle form's preview prices it
 * (`quotePartySettlement` on `partySettleFormDefaults`, as the OTO App's
 * billing reads it) plus what is on the party's bill; paid is the deposit and
 * every payment; the balance is what is still to pay. A settlement open or
 * paid holds the party: its sale's figures with the tab's. Where the party has
 * no price yet (no package, or counts the preview refuses) the tab's own
 * figures, as before.
 */
export async function partyConfirmationMoneyOf(
  db: Exec,
  q: { operatorId: string; branchId: string; eventId: string; now: Date },
): Promise<{ party: Awaited<ReturnType<typeof liveBill>>['party']; totalSatang: number; paidSatang: number; balanceSatang: number }> {
  const { party, ledgers, bill } = await liveBill(db, q.branchId, q.eventId);
  const settlement = ledgers.settlement;
  if (settlement && partySettlementLive(settlement)) {
    return {
      party,
      totalSatang: settlement.grossSatang + bill.totalSatang,
      paidSatang: settlement.paidSatang + bill.depositSatang + bill.paidSatang,
      balanceSatang: settlement.outstandingSatang + bill.outstandingSatang,
    };
  }
  const tab = { party, totalSatang: bill.totalSatang, paidSatang: bill.depositSatang + bill.paidSatang, balanceSatang: bill.outstandingSatang };
  const { plan } = await readPartyPlan(db, { branchId: q.branchId, eventId: party.id }).catch(() => ({ plan: null }));
  if (!plan) return tab;
  try {
    const form = partySettleFormDefaults(plan, party);
    const quote = await quotePartySettlement(
      db,
      { accountId: null, operatorId: q.operatorId, branchId: q.branchId },
      { branchId: q.branchId, event: party, plan, body: { branchId: q.branchId, ...form } },
      q.now,
      // SCRUM-1218 — what the party owes, as its page shows it: without the party day's door rule.
      { withoutDoorRule: true },
    );
    const totalSatang = quote.totalSatang + bill.chargesSatang;
    return {
      party,
      totalSatang,
      paidSatang: quote.depositSatang + bill.paidSatang,
      balanceSatang: Math.max(0, totalSatang - quote.depositSatang - bill.paidSatang),
    };
  } catch (err) {
    // The preview's own refusal of these counts: no price yet, so the tab's figures.
    if (err instanceof AppError && err.statusCode === 409) return tab;
    throw err;
  }
}

function fingerprintOf(parts: Record<string, unknown>): string {
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 20);
}

/** The words, the number and the thread, as Send would use them. A read: nothing is written. */
async function prepare(
  db: Exec,
  channels: InboxChannels,
  q: { operatorId: string; branchId: string; eventId: string; now: Date },
): Promise<Prepared> {
  const [park] = await db
    .select({ name: branch.name })
    .from(branch)
    .where(and(eq(branch.id, q.branchId), eq(branch.operatorId, q.operatorId), isNull(branch.archivedAt)))
    .limit(1);
  if (!park) throw errors.notFound('Branch not found');
  const { party, totalSatang, paidSatang, balanceSatang } = await partyConfirmationMoneyOf(db, q);
  if (party.archived) throw errors.notFound('Party not found');
  // SCRUM-1200 — a cancelled party is never told it is confirmed, on WhatsApp as by SMS.
  if (otoEventStatusOf(party.status) === 'cancelled') {
    throw errors.conflict('PARTY_CONFIRMATION_CANCELLED', 'This party is cancelled, so its booking confirmation cannot be sent.');
  }
  const plan = await getEventPackage(db, { branchId: q.branchId, eventId: party.id }).catch(() => null);
  const text = partyBookingConfirmationText({
    parkName: park.name,
    eventDate: party.startDate,
    startTime: party.startTime,
    packageName: packageNameOf(plan?.row?.package),
    bookingNumber: party.bookingNumber ?? null,
    totalSatang,
    paidSatang,
    balanceSatang,
  });
  const phone = normalizePhone(party.parentPhone ?? '');
  const found = phone
    ? await threadOf(db, channels, { ...q, eventId: party.id, phone })
    : { thread: null, cannotSend: 'NO_PHONE' as const };
  const fingerprint = fingerprintOf({
    eventId: party.id,
    phone,
    conversationId: found.thread?.conv.id ?? null,
    channelAccountId: found.thread?.account.id ?? null,
    cannotSend: found.cannotSend,
    text,
  });
  return { eventId: party.id, phone, text, thread: found.thread, cannotSend: found.cannotSend, fingerprint };
}

const ACCEPTED = new Set(['sent', 'delivered', 'read']);

/** The last confirmation sent for this party, with whether the channel took it; null when none was. */
export async function lastConfirmationOf(db: Exec, operatorId: string, eventId: string): Promise<PartyConfirmationRecord | null> {
  const [row] = await db
    .select({ at: auditLog.createdAt, after: auditLog.after, byName: employee.name })
    .from(auditLog)
    .leftJoin(account, eq(account.id, auditLog.actorAccountId))
    .leftJoin(employee, eq(employee.id, account.employeeId))
    .where(
      and(
        eq(auditLog.operatorId, operatorId),
        eq(auditLog.action, PARTY_CONFIRMATION_ACTION),
        eq(auditLog.entityType, 'party'),
        eq(auditLog.entityId, eventId.toLowerCase()),
      ),
    )
    .orderBy(desc(auditLog.createdAt), desc(auditLog.id))
    .limit(1);
  if (!row) return null;
  const after = (row.after ?? {}) as { messageId?: unknown; phoneEnding?: unknown };
  const messageId = typeof after.messageId === 'string' ? after.messageId : null;
  const [sent] = messageId
    ? await db
        .select({ status: message.providerStatus, error: message.error })
        .from(message)
        .where(and(eq(message.operatorId, operatorId), eq(message.id, messageId)))
        .limit(1)
    : [];
  const status = sent?.status ?? null;
  const accepted = status !== null && ACCEPTED.has(status);
  return {
    at: row.at.toISOString(),
    phoneEnding: typeof after.phoneEnding === 'string' ? after.phoneEnding : null,
    byName: row.byName ?? null,
    accepted,
    refusal: accepted ? null : (sent?.error ?? (status === 'queued' ? 'QUEUED' : (status ?? 'NOT_SENT'))),
  };
}

/** `GET /parties/:id/booking-confirmation` — who it goes to and the exact words, before anything is sent. */
export async function previewPartyConfirmation(
  deps: Pick<PartyConfirmationDeps, 'db' | 'channels'>,
  actor: PartyConfirmationActor,
  q: { branchId: string; eventId: string },
  now: Date = new Date(),
): Promise<PartyConfirmationPreview> {
  const p = await prepare(deps.db, deps.channels, { operatorId: actor.operatorId, ...q, now });
  return {
    eventId: p.eventId,
    phone: p.phone,
    text: p.text,
    fingerprint: p.fingerprint,
    canSend: p.cannotSend === null,
    cannotSend: p.cannotSend ? { code: p.cannotSend, message: PARTY_CONFIRMATION_CANNOT_SEND_WORDS[p.cannotSend] } : null,
    lastSent: await lastConfirmationOf(deps.db, actor.operatorId, p.eventId),
  };
}

/**
 * `POST /parties/:id/booking-confirmation` — send the words the window showed.
 * Refused, with nothing written, when the booking has no phone, when the POS
 * cannot reach the number (the window's reason), or when the preview no
 * longer stands (409 PARTY_CONFIRMATION_CHANGED).
 */
export async function sendPartyConfirmation(
  deps: PartyConfirmationDeps,
  ctx: OpContext,
  actor: PartyConfirmationActor,
  q: { branchId: string; eventId: string; fingerprint: string },
  now: Date = new Date(),
): Promise<PartyConfirmationSendAnswer> {
  // The answer is read back after the send, so the route's onSend stores it, never this transaction's value
  // (which names the full number).
  const committed = await withTx(deps.db, { ...ctx, idempotency: undefined, branchId: q.branchId }, PARTY_CONFIRMATION_ACTION, async (tx) => {
    const p = await prepare(tx, deps.channels, { operatorId: actor.operatorId, branchId: q.branchId, eventId: q.eventId, now });
    if (p.cannotSend === 'NO_PHONE' || !p.phone) {
      throw new AppError(422, 'PARTY_CONFIRMATION_NO_PHONE', PARTY_CONFIRMATION_CANNOT_SEND_WORDS.NO_PHONE);
    }
    if (p.fingerprint !== q.fingerprint) {
      throw errors.conflict(
        'PARTY_CONFIRMATION_CHANGED',
        'The booking changed since this message was prepared. Look at the new message and press Send again.',
      );
    }
    if (p.cannotSend || !p.thread) {
      const code = p.cannotSend ?? 'NO_CONVERSATION';
      throw errors.conflict(`PARTY_CONFIRMATION_${code}`, PARTY_CONFIRMATION_CANNOT_SEND_WORDS[code]);
    }
    const { conv, account: line } = p.thread;
    const messageId = newId();
    await tx.insert(message).values({
      id: messageId,
      operatorId: actor.operatorId,
      conversationId: conv.id,
      channelAccountId: line.id,
      direction: 'outbound',
      authorKind: 'staff',
      authorAccountId: actor.accountId,
      body: p.text,
      bodyLanguage: null,
      templateId: null,
      providerStatus: 'queued',
      source: 'channel',
      createdAt: now,
    });
    const preview = p.text.length > 140 ? `${p.text.slice(0, 137)}…` : p.text;
    await tx
      .update(conversation)
      .set({
        lastStaffMessageAt: sql`greatest(${conversation.lastStaffMessageAt}, ${now.toISOString()}::timestamptz)`,
        lastMessageAt: sql`greatest(${conversation.lastMessageAt}, ${now.toISOString()}::timestamptz)`,
        lastMessagePreview: preview,
        updatedAt: now,
      })
      .where(and(eq(conversation.operatorId, actor.operatorId), eq(conversation.id, conv.id)));
    await audit.record(tx, {
      actorAccountId: actor.accountId,
      operatorId: actor.operatorId,
      branchId: q.branchId,
      action: PARTY_CONFIRMATION_ACTION,
      entityType: 'party',
      entityId: p.eventId.toLowerCase(),
      requestId: actor.requestId ?? null,
      after: {
        phoneEnding: handleEndingOf(p.phone),
        conversationId: conv.id,
        channelAccountId: line.id,
        messageId,
        fingerprint: p.fingerprint,
        length: [...p.text].length,
      },
    });
    return { eventId: p.eventId, messageId, phone: p.phone };
  });

  // After the commit, through the Inbox's own send path; never throws for the channel's reasons.
  try {
    await sendAfterCommit(
      deps.db,
      { channels: deps.channels, storage: deps.storage, ...(deps.log ? { log: deps.log } : {}) },
      [committed.messageId],
      { requestId: actor.requestId ?? null, actorAccountId: actor.accountId },
    );
  } catch (err) {
    deps.log?.warn(
      { err, messageId: committed.messageId, to: maskPhone(committed.phone) },
      'a party booking confirmation could not be sent now; the send job retries it',
    );
  }
  const record = await lastConfirmationOf(deps.db, actor.operatorId, committed.eventId);
  return { eventId: committed.eventId, messageId: committed.messageId, record: record! };
}

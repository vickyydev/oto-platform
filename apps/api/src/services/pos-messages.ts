import { and, asc, desc, eq, ilike, inArray, isNull, lt, gt, or, sql, type SQL } from 'drizzle-orm';
import type { Logger } from 'pino';
import { account, auditLog, contact, employee, member, message, station } from '@oto/db';
import { newId, normalizePhone } from '@oto/shared';
import { errors } from '../lib/errors';
import { mirrorNotice } from './inbox/mirror';
import { buildGuestNoticeSender, isGuestSmsSender, type GuestSmsResult, type SmsSender } from './sms';
import type { Exec, Tx } from './tx';

/**
 * SCRUM-733 — THE TILL'S MESSAGES TAB.
 *
 * Every text the till sends a family is already kept in the Unified Inbox's
 * storage: the Drop-Off connection check and the booking confirmation are
 * mirrored into the guardian's thread (`mirrorNotice`, source
 * `checkin.contact` / `booking.confirmation`), each with an
 * `inbox.notice_mirror` audit row naming the branch and the account. A text
 * written on the Messages tab is stored the same way, with its own audit row
 * (`pos.message.send`). This file reads those rows back for one branch and
 * writes the tab's own texts; it never reads an Inbox conversation the till
 * did not write into.
 *
 * The branch is the audit row's, not the thread's: one guardian has one
 * thread, opened at the first branch that wrote to it, while each notice is
 * the branch that sent it.
 */

export const POS_MESSAGE_ACTION = 'pos.message.send';
const NOTICE_MIRROR_ACTION = 'inbox.notice_mirror';
const TILL_ACTIONS = [NOTICE_MIRROR_ACTION, POS_MESSAGE_ACTION];
/** The channels the Inbox lays a notice account for (mirror.ts `NOTICE_CHANNELS`). */
const FILED_CHANNELS: readonly string[] = ['whatsapp', 'line', 'telegram'];

/** A text the tab writes is one SMS-sized message or a few; never an essay. */
export const POS_MESSAGE_MAX = 600;
export const POS_MESSAGES_PAGE_DEFAULT = 50;
export const POS_MESSAGES_PAGE_MAX = 100;

export type PosMessageKind = 'dropoff' | 'booking' | 'till';
export type PosMessageState = 'sent' | 'delivered' | 'not_sent' | 'no_report';

export interface PosMessageRow {
  id: string;
  contactId: string | null;
  memberId: string | null;
  guestName: string | null;
  phone: string | null;
  kind: PosMessageKind;
  body: string | null;
  createdAt: string;
  state: PosMessageState;
  /** Plain words for a message that did not go out; null otherwise. */
  reason: string | null;
  staffName: string | null;
  stationName: string | null;
}

/**
 * The provider's refusal in plain words. Only Twilio's error code is kept (its
 * message text quotes the number). The sender-registration family is what a
 * Thai number answers while the sender name is not registered there.
 */
export function notSentReason(code: string | null | undefined): string {
  switch (code) {
    case null:
    case undefined:
    case '':
    case 'refused':
      return 'The text message provider refused it.';
    case 'not_switched_on':
      return 'Text messages are not switched on for this till yet: nothing left the system.';
    case 'TIMEOUT':
    case 'NO_CONNECTION':
      return 'The text message provider could not be reached. Try again in a moment.';
    case '21212':
    case '21408':
    case '21606':
    case '21612':
    case '21659':
    case '21660':
    case '21661':
      return 'The sender name is not registered for Thailand yet.';
    case '21211':
    case '21614':
      return 'This number cannot receive text messages.';
    case '21610':
      return 'This guest has asked not to receive text messages.';
    default:
      return `The text message provider refused it (code ${code}).`;
  }
}

/** The honest state of one stored message, from its delivery record. */
export function stateOf(row: {
  providerStatus: string | null;
  deliveredAt: Date | null;
  error: string | null;
}): { state: PosMessageState; reason: string | null } {
  if (row.providerStatus === 'failed') return { state: 'not_sent', reason: notSentReason(row.error) };
  if (row.providerStatus === 'delivered' || row.providerStatus === 'read' || row.deliveredAt) {
    return { state: 'delivered', reason: null };
  }
  if (row.providerStatus === 'sent') return { state: 'sent', reason: null };
  // A mirrored notice carries no delivery record of its own: it was written
  // after its send did not fail, which is not the same as "delivered".
  return { state: 'no_report', reason: null };
}

function kindOf(source: string): PosMessageKind {
  if (source === 'checkin.contact') return 'dropoff';
  if (source === 'booking.confirmation') return 'booking';
  // A text from the Messages tab: the only other kind of row the till's audit names.
  return 'till';
}

export interface ListQuery {
  operatorId: string;
  branchId: string;
  q?: string;
  contactId?: string;
  /** ISO time: rows strictly older (newest-first) or newer (a guest's thread). */
  cursor?: string;
  limit: number;
}

/** Escape a search term for ILIKE. */
const likeTerm = (s: string) => `%${s.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

/**
 * The branch's till messages: newest first, or one guest's oldest to newest
 * when `contactId` is given. Search matches the guest's name or number.
 */
export async function listPosMessages(db: Exec, q: ListQuery): Promise<{ messages: PosMessageRow[]; nextCursor: string | null }> {
  const guestThread = Boolean(q.contactId);
  const where: SQL[] = [
    eq(auditLog.operatorId, q.operatorId),
    eq(auditLog.branchId, q.branchId),
    inArray(auditLog.action, TILL_ACTIONS),
    eq(auditLog.entityType, 'inbox_message'),
    eq(message.operatorId, q.operatorId),
  ];
  if (q.contactId) where.push(eq(contact.id, q.contactId));
  if (q.cursor) {
    const at = new Date(q.cursor);
    if (Number.isNaN(at.getTime())) throw errors.badRequest('The page cursor is not a time');
    where.push(guestThread ? gt(message.createdAt, at) : lt(message.createdAt, at));
  }
  const term = q.q?.trim();
  if (term) {
    const phone = normalizePhone(term);
    const digits = term.replace(/\D/g, '');
    const matches: SQL[] = [ilike(contact.displayName, likeTerm(term)), ilike(contact.profileName, likeTerm(term))];
    if (phone) matches.push(eq(contact.phone, phone));
    if (digits.length >= 3) matches.push(ilike(contact.phone, likeTerm(digits.replace(/^0/, ''))));
    where.push(or(...matches)!);
  }
  const rows = await db
    .select({
      id: message.id,
      body: message.body,
      source: message.source,
      providerStatus: message.providerStatus,
      deliveredAt: message.deliveredAt,
      error: message.error,
      createdAt: message.createdAt,
      contactId: contact.id,
      // The member only while they still hold the contact's number: a number
      // that moved to someone else (or was corrected away) leaves the row
      // read-only, so the tab never offers to write to a family it does not show.
      memberId: member.id,
      displayName: contact.displayName,
      profileName: contact.profileName,
      phone: contact.phone,
      erasedAt: contact.erasedAt,
      staffName: employee.name,
      staffNickname: employee.nickname,
      stationName: station.name,
    })
    .from(auditLog)
    .innerJoin(message, sql`${message.id}::text = ${auditLog.entityId}`)
    .leftJoin(sql`inbox.conversation`, sql`inbox.conversation.id = ${message.conversationId} and inbox.conversation.operator_id = ${message.operatorId}`)
    .leftJoin(contact, sql`${contact.id} = inbox.conversation.contact_id`)
    .leftJoin(
      member,
      and(
        eq(member.id, contact.memberId),
        eq(member.operatorId, q.operatorId),
        eq(member.phone, contact.phone),
        isNull(member.archivedAt),
      ),
    )
    .leftJoin(account, eq(account.id, auditLog.actorAccountId))
    .leftJoin(employee, eq(employee.id, account.employeeId))
    .leftJoin(station, sql`${station.id}::text = ${auditLog.after}->>'stationId'`)
    .where(and(...where))
    .orderBy(guestThread ? asc(message.createdAt) : desc(message.createdAt), guestThread ? asc(message.id) : desc(message.id))
    .limit(q.limit + 1);
  const page = rows.slice(0, q.limit);
  const messages = page.map((r): PosMessageRow => {
    const erased = r.erasedAt !== null;
    const { state, reason } = stateOf(r);
    return {
      id: r.id,
      contactId: r.contactId,
      memberId: erased ? null : r.memberId,
      guestName: erased ? null : (r.profileName ?? r.displayName ?? null),
      phone: erased ? null : r.phone,
      kind: kindOf(r.source),
      body: r.body,
      createdAt: r.createdAt.toISOString(),
      state,
      reason,
      staffName: r.staffNickname ?? r.staffName ?? null,
      stationName: r.stationName ?? null,
    };
  });
  const last = page[page.length - 1];
  return { messages, nextCursor: rows.length > q.limit && last ? last.createdAt.toISOString() : null };
}

export interface SendActor {
  accountId: string;
  operatorId: string;
  branchId: string;
  stationId: string | null;
  requestId?: string | null;
}

/**
 * A new text to a registered member, through the till's guest sender. The
 * text is stored in the member's Inbox thread whatever the provider answered,
 * with that answer as its delivery record: a refusal is kept as `failed` with
 * the provider's code, and is never reported as sent.
 */
export async function sendPosMessage(
  tx: Tx,
  actor: SendActor,
  /**
   * `expectedPhone`: the number the check-and-send window showed. The text
   * goes only there: a member whose number is no longer that one is refused
   * before the provider is asked, so staff check the recipient again.
   */
  input: { memberId: string; body: string; expectedPhone?: string | null },
  deps: { log: Logger; sender?: SmsSender },
  now: Date = new Date(),
): Promise<PosMessageRow> {
  const body = input.body.trim();
  if (!body) throw errors.badRequest('Write the message first');
  if (body.length > POS_MESSAGE_MAX) throw errors.badRequest(`A message is at most ${POS_MESSAGE_MAX} characters`);
  const [m] = await tx
    .select({ id: member.id, phone: member.phone, nickname: member.nickname, name: member.name, channel: member.preferredChannel })
    .from(member)
    .where(and(eq(member.id, input.memberId), eq(member.operatorId, actor.operatorId), isNull(member.archivedAt)))
    .limit(1);
  if (!m) throw errors.notFound('Only a registered member can be sent a message from the till');
  const phone = normalizePhone(m.phone);
  if (!phone) throw errors.badRequest('This member has no number a text can go to');
  if (!input.expectedPhone) {
    throw errors.conflict('RECIPIENT_CHANGED', 'Lock this till and unlock it to take its new version, then check who the text goes to and send again.');
  }
  if (normalizePhone(input.expectedPhone) !== phone) {
    throw errors.conflict(
      'RECIPIENT_CHANGED',
      "This member's number has changed since the window opened. Check who the text goes to again before sending.",
    );
  }

  const sender = deps.sender ?? buildGuestNoticeSender(deps.log);
  let result: GuestSmsResult;
  if (isGuestSmsSender(sender)) {
    result = await sender.deliver(phone, body);
  } else {
    try {
      await sender.send(phone, body);
      result = { outcome: 'sent', providerMessageId: null };
    } catch {
      result = { outcome: 'refused', errorCode: null, status: null };
    }
  }
  const providerStatus = result.outcome === 'sent' ? 'sent' : 'failed';
  const error =
    result.outcome === 'refused' ? (result.errorCode ?? 'refused') : result.outcome === 'not_switched_on' ? 'not_switched_on' : null;

  // The member's thread on the till's notice account (the channel the member
  // asked for, else WhatsApp's, as every till notice is filed): the message
  // is written by the mirror, then given the send's answer and its author.
  const sourceId = newId();
  const mirrored = await mirrorNotice(tx, {
    operatorId: actor.operatorId,
    branchId: actor.branchId,
    // A member may prefer a channel with no notice account (Instagram): the
    // text has already gone by SMS, so it is filed on WhatsApp's, never lost.
    channel: m.channel && FILED_CHANNELS.includes(m.channel) ? m.channel : 'whatsapp',
    phone,
    displayName: m.nickname || m.name,
    body,
    source: 'pos.message',
    sourceId,
    sentAt: now,
    sender: { send: async () => undefined },
    actorAccountId: actor.accountId,
    requestId: actor.requestId ?? null,
    delivery: { providerStatus, error, sentAt: providerStatus === 'sent' ? now : null, authorAccountId: actor.accountId },
    auditAction: POS_MESSAGE_ACTION,
    auditExtra: { stationId: actor.stationId, memberId: m.id, delivery: result.outcome, providerErrorCode: error },
  });
  if (!mirrored.mirrored) {
    // Nothing to read back (the notice account is paused or archived, or the
    // write failed): say what became of the text rather than pretend.
    throw errors.conflict(
      'MESSAGE_NOT_FILED',
      result.outcome === 'sent'
        ? 'The text went out, but the Inbox could not file it. Tell a manager.'
        : `Not sent: ${notSentReason(error)}`,
    );
  }
  const { messages } = await listPosMessages(tx, {
    operatorId: actor.operatorId,
    branchId: actor.branchId,
    contactId: mirrored.contactId,
    cursor: new Date(now.getTime() - 1).toISOString(),
    limit: POS_MESSAGES_PAGE_MAX,
  });
  const row = messages.find((r) => r.id === mirrored.messageId);
  if (!row) throw new Error('the till message vanished between its write and its read');
  return row;
}

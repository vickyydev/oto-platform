import { and, asc, desc, eq, gte, ilike, inArray, isNotNull, isNull, lt, gt, ne, or, sql, type SQL } from 'drizzle-orm';
import type { Logger } from 'pino';
import { account, auditLog, branch, checkin, contact, employee, member, message, registration, station, visit, visitChild, type Db } from '@oto/db';
import { branchToday, businessDate, newId, normalizePhone, parseDayStart } from '@oto/shared';
import { errors } from '../lib/errors';
import { mirrorNotice } from './inbox/mirror';
import { listRegister } from './members';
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
/** A pickup notice sent from the Check-in board (pickup-notices.ts): filed as a till text, named by its audit row. */
export const PICKUP_NOTICE_ACTION = 'pos.pickup_notice.send';
const NOTICE_MIRROR_ACTION = 'inbox.notice_mirror';
const TILL_ACTIONS = [NOTICE_MIRROR_ACTION, POS_MESSAGE_ACTION, PICKUP_NOTICE_ACTION];
/** The channels the Inbox lays a notice account for (mirror.ts `NOTICE_CHANNELS`). */
const FILED_CHANNELS: readonly string[] = ['whatsapp', 'line', 'telegram'];

/** A text the tab writes is one SMS-sized message or a few; never an essay. */
export const POS_MESSAGE_MAX = 600;
export const POS_MESSAGES_PAGE_DEFAULT = 50;
export const POS_MESSAGES_PAGE_MAX = 100;

export type PosMessageKind = 'dropoff' | 'booking' | 'till';
export type PosMessageState = 'sent' | 'delivered' | 'not_sent' | 'no_report';
export type PickupNoticeKind = 'please_collect' | 'time_almost_up';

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
  /**
   * A pickup notice from the Check-in board: which of the two texts, and the
   * child's first name (nothing else of the child). Null for every other
   * message. The row's `kind` stays `till`, so a till on an older version
   * still lists it as a till text.
   */
  pickupNotice: { notice: PickupNoticeKind; childName: string | null } | null;
}

/** A child's first name: the only part of the child a pickup notice or its list row carries. */
export function firstName(name: string | null | undefined): string {
  return (name ?? '').trim().split(/\s+/)[0] ?? '';
}

const PICKUP_NOTICES: readonly string[] = ['please_collect', 'time_almost_up'];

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
      action: auditLog.action,
      notice: sql<string | null>`${auditLog.after}->>'notice'`,
      noticeChildName: checkin.childName,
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
    // A pickup notice's stay, for the child's first name (its audit row keeps ids only).
    .leftJoin(
      checkin,
      and(
        eq(auditLog.action, PICKUP_NOTICE_ACTION),
        sql`${checkin.id}::text = ${auditLog.after}->>'checkinId'`,
        eq(checkin.operatorId, q.operatorId),
      ),
    )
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
      pickupNotice:
        r.action === PICKUP_NOTICE_ACTION && r.notice && PICKUP_NOTICES.includes(r.notice)
          ? { notice: r.notice as PickupNoticeKind, childName: erased ? null : firstName(r.noticeChildName) || null }
          : null,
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

  // The member's thread on the till's notice account (the channel the member
  // asked for, else WhatsApp's, as every till notice is filed).
  const sourceId = newId();
  return deliverAndFile(
    tx,
    actor,
    {
      sourceId,
      phone,
      body,
      channel: m.channel,
      displayName: m.nickname || m.name,
      auditAction: POS_MESSAGE_ACTION,
      auditExtra: { memberId: m.id },
    },
    deps,
    now,
  );
}

/**
 * ONE TEXT FROM THE TILL, SENT AND FILED: through the till's guest sender to
 * `phone`, then stored in that number's Inbox thread whatever the provider
 * answered, with that answer as its delivery record (a refusal is `failed`
 * with the provider's code, never "sent"), and read back as the Messages
 * tab's row. The Messages tab's own text and a pickup notice from the
 * Check-in board both go through here; the caller has already checked who
 * it goes to.
 */
export async function deliverAndFile(
  tx: Tx,
  actor: SendActor,
  input: {
    /** A fresh id the caller minted for this text: its filing key. */
    sourceId: string;
    /** E.164. */
    phone: string;
    body: string;
    /** The channel the thread is filed on; one with no notice account is filed on WhatsApp's. */
    channel: string | null;
    displayName: string | null;
    auditAction: string;
    /** Ids only: never the body, never the phone. */
    auditExtra: Record<string, unknown>;
  },
  deps: { log: Logger; sender?: SmsSender },
  now: Date,
): Promise<PosMessageRow> {
  const { phone, body } = input;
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

  // The thread on the till's notice account: the message is written by the
  // mirror, then given the send's answer and its author.
  const { sourceId } = input;
  const mirrored = await mirrorNotice(tx, {
    operatorId: actor.operatorId,
    branchId: actor.branchId,
    // A member may prefer a channel with no notice account (Instagram): the
    // text has already gone by SMS, so it is filed on WhatsApp's, never lost.
    channel: input.channel && FILED_CHANNELS.includes(input.channel) ? input.channel : 'whatsapp',
    phone,
    displayName: input.displayName,
    body,
    source: 'pos.message',
    sourceId,
    sentAt: now,
    sender: { send: async () => undefined },
    actorAccountId: actor.accountId,
    requestId: actor.requestId ?? null,
    delivery: { providerStatus, error, sentAt: providerStatus === 'sent' ? now : null, authorAccountId: actor.accountId },
    auditAction: input.auditAction,
    auditExtra: { stationId: actor.stationId, ...input.auditExtra, delivery: result.outcome, providerErrorCode: error },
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

// --- Who a new text can go to --------------------------------------------------------------

/** At most this many members a name search offers. */
export const POS_RECIPIENTS_MAX = 10;

export interface PosRecipient {
  memberId: string;
  name: string;
  /** The member's own number, E.164: what the check-and-send window shows and the send expects. */
  phone: string;
}

/**
 * A new text by name: the member register's own search (`listRegister`,
 * SCRUM-246) cut to who a text can go to — the member's name and their own
 * number, nothing of their children. The route guards it with the register's
 * permission (`pos:member:list`), so the till never pages through the
 * register on a permission the register does not grant. A number typed in
 * any form also finds its member exactly (the register matches the stored
 * E.164 only by its digits).
 */
export async function searchRecipients(db: Db, input: { operatorId: string; q: string }): Promise<PosRecipient[]> {
  const term = input.q.trim();
  if (!term) return [];
  const out = new Map<string, PosRecipient>();
  const add = (m: { id: string; phone: string | null; nickname: string | null; name: string | null }) => {
    const phone = m.phone ? normalizePhone(m.phone) : null;
    if (!phone || out.has(m.id)) return;
    out.set(m.id, { memberId: m.id, name: m.nickname || m.name || 'Guest', phone });
  };
  const typed = normalizePhone(term);
  if (typed) {
    const [exact] = await db
      .select({ id: member.id, phone: member.phone, nickname: member.nickname, name: member.name })
      .from(member)
      .where(and(eq(member.operatorId, input.operatorId), eq(member.phone, typed), isNull(member.archivedAt)))
      .limit(1);
    if (exact) add(exact);
  }
  const page = await listRegister(db, { operatorId: input.operatorId, q: term, limit: POS_RECIPIENTS_MAX, offset: 0 });
  for (const m of page.members) add(m);
  return [...out.values()].slice(0, POS_RECIPIENTS_MAX);
}

export type InsideKind = 'visit' | 'dropoff' | 'nanny';

export interface InsideFamily {
  /** Stable per family on this answer: the member, or the stay's registration for a guardian who is no member. */
  key: string;
  /** The registered member a text goes to; null for a guardian who is not one. */
  memberId: string | null;
  name: string;
  /** The member's own number; never a non-member guardian's (nothing can be sent there from the till). */
  phone: string | null;
  /** How many children the family has inside: a count only, never their names. */
  children: number;
  kinds: InsideKind[];
  /** When the family's earliest open visit or stay at this branch today began. */
  since: string;
  /** Why the till cannot write to this family; null when it can. */
  reason: string | null;
}

export const NOT_A_MEMBER_REASON = 'Not a registered member: the till can only write to a registered member.';

const KIND_ORDER: readonly InsideKind[] = ['visit', 'dropoff', 'nanny'];

/**
 * The families inside the park now at this branch, to pick a recipient from:
 * every visit opened today at this branch for a registered member and not
 * closed, and every Drop-Off or Nanny stay checked in today and not checked
 * out. One row per member (a family on a visit and a stay is one row, its
 * children counted once); a stay whose guardian is no registered member is
 * its own row with the reason the till cannot write to it, and no number.
 *
 * A stay's member is the registration's own when still live, otherwise the
 * live member who holds the guardian's number. A visit carries no leaving
 * time, so a visit opened today counts until the day ends; `since` lets staff
 * see how long ago it began.
 */
export async function insideNow(
  db: Exec,
  input: { operatorId: string; branchId: string; now?: Date },
): Promise<{ businessDate: string; families: InsideFamily[] }> {
  const now = input.now ?? new Date();
  const [br] = await db
    .select({ timezone: branch.timezone, businessDayStart: branch.businessDayStart })
    .from(branch)
    .where(and(eq(branch.id, input.branchId), eq(branch.operatorId, input.operatorId)))
    .limit(1);
  if (!br) throw errors.notFound('Branch not found');
  const day = businessDate(now, br.timezone, parseDayStart(br.businessDayStart));
  const started = await db.execute(
    sql`select ((${day}::date + ${br.businessDayStart}::time) at time zone ${br.timezone}) as "start"`,
  );
  const startValue = (started as unknown as { rows: Array<{ start: Date | string }> }).rows[0]!.start;
  const dayStart = startValue instanceof Date ? startValue : new Date(startValue);

  const stays = await db
    .select({
      checkinId: checkin.id,
      childId: checkin.childId,
      service: checkin.service,
      checkedInAt: checkin.checkedInAt,
      registrationId: registration.id,
      memberId: registration.memberId,
      guardianName: registration.guardianName,
      guardianPhone: registration.guardianPhone,
    })
    .from(checkin)
    .innerJoin(registration, eq(registration.id, checkin.registrationId))
    .where(
      and(
        eq(checkin.operatorId, input.operatorId),
        eq(checkin.branchId, input.branchId),
        eq(checkin.status, 'in_park'),
        inArray(checkin.service, ['drop_off', 'nanny']),
        isNull(checkin.checkedOutAt),
        gte(checkin.checkedInAt, dayStart),
      ),
    );

  const visits = await db
    .select({ visitId: visit.id, memberId: visit.memberId, createdAt: visit.createdAt, childId: visitChild.childId })
    .from(visit)
    .leftJoin(visitChild, eq(visitChild.visitId, visit.id))
    .where(
      and(
        eq(visit.operatorId, input.operatorId),
        eq(visit.branchId, input.branchId),
        // The date the visit route writes: the branch's calendar day.
        eq(visit.visitDate, branchToday(br.timezone, now)),
        ne(visit.status, 'closed'),
        isNotNull(visit.memberId),
      ),
    );

  // The members these name, live, and the live members holding a stay's number.
  const ids = [...new Set([...stays.map((s) => s.memberId), ...visits.map((v) => v.memberId)].filter((id): id is string => !!id))];
  const phones = [...new Set(stays.map((s) => s.guardianPhone).filter((p): p is string => !!p))];
  const live =
    ids.length || phones.length
      ? await db
          .select({ id: member.id, phone: member.phone, nickname: member.nickname, name: member.name })
          .from(member)
          .where(
            and(
              eq(member.operatorId, input.operatorId),
              isNull(member.archivedAt),
              or(ids.length ? inArray(member.id, ids) : sql`false`, phones.length ? inArray(member.phone, phones) : sql`false`),
            ),
          )
      : [];
  const byId = new Map(live.map((m) => [m.id, m]));
  const byPhone = new Map(live.map((m) => [m.phone, m]));

  interface Draft {
    family: InsideFamily;
    children: Set<string>;
    since: number;
  }
  const drafts = new Map<string, Draft>();
  const take = (key: string, make: () => InsideFamily, kind: InsideKind, childKey: string | null, at: Date | null) => {
    let d = drafts.get(key);
    if (!d) {
      d = { family: make(), children: new Set(), since: Number.POSITIVE_INFINITY };
      drafts.set(key, d);
    }
    if (!d.family.kinds.includes(kind)) d.family.kinds.push(kind);
    if (childKey) d.children.add(childKey);
    if (at) d.since = Math.min(d.since, at.getTime());
  };
  const asMember = (m: { id: string; phone: string; nickname: string | null; name: string | null }) => (): InsideFamily => ({
    key: `member:${m.id}`,
    memberId: m.id,
    name: m.nickname || m.name || 'Guest',
    phone: normalizePhone(m.phone) ?? m.phone,
    children: 0,
    kinds: [],
    since: '',
    reason: null,
  });

  for (const v of visits) {
    const m = v.memberId ? byId.get(v.memberId) : undefined;
    if (!m) continue; // archived since: nobody to write to, and no name to show
    take(`member:${m.id}`, asMember(m), 'visit', v.childId ? `child:${v.childId}` : null, v.createdAt);
  }
  for (const s of stays) {
    const m = (s.memberId ? byId.get(s.memberId) : undefined) ?? (s.guardianPhone ? byPhone.get(s.guardianPhone) : undefined);
    const kind: InsideKind = s.service === 'nanny' ? 'nanny' : 'dropoff';
    const childKey = s.childId ? `child:${s.childId}` : `checkin:${s.checkinId}`;
    if (m) {
      take(`member:${m.id}`, asMember(m), kind, childKey, s.checkedInAt);
    } else {
      take(
        `registration:${s.registrationId}`,
        () => ({
          key: `registration:${s.registrationId}`,
          memberId: null,
          name: s.guardianName,
          phone: null,
          children: 0,
          kinds: [],
          since: '',
          reason: NOT_A_MEMBER_REASON,
        }),
        kind,
        childKey,
        s.checkedInAt,
      );
    }
  }

  const families = [...drafts.values()].map(({ family, children, since }) => ({
    ...family,
    children: children.size,
    kinds: KIND_ORDER.filter((k) => family.kinds.includes(k)),
    since: new Date(Number.isFinite(since) ? since : now.getTime()).toISOString(),
  }));
  // Those the till can write to first, then by name.
  families.sort((a, b) => Number(a.memberId === null) - Number(b.memberId === null) || a.name.localeCompare(b.name));
  return { businessDate: day, families };
}

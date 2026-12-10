import { and, desc, eq, gte, isNull, sql } from 'drizzle-orm';
import type { Logger } from 'pino';
import { auditLog, branch, checkin, member, message, registration } from '@oto/db';
import { newId, normalizePhone } from '@oto/shared';
import { AppError, errors } from '../lib/errors';
import {
  PICKUP_NOTICE_ACTION,
  deliverAndFile,
  firstName,
  stateOf,
  type PickupNoticeKind,
  type PosMessageRow,
  type PosMessageState,
  type SendActor,
} from './pos-messages';
import type { SmsSender } from './sms';
import type { Exec, Tx } from './tx';

/**
 * SCRUM-733 — PICKUP NOTICES FROM THE CHECK-IN BOARD.
 *
 * A child in Drop-Off or Nanny care now can have one of the prototype's two
 * Drop-Off texts sent to the guardian of that stay (mockApi.ts
 * `tpl-please-collect`, `tpl-time-almost-up`, word for word), through the
 * Messages tab's own sender and filing (`deliverAndFile`): by text message,
 * only to the number the check-and-send window showed, stored in the
 * guardian's Inbox thread with the provider's answer, and listed on the
 * Messages tab with its kind named. The words are composed here, never on
 * the till: the till shows them and sends back what it showed, and a send
 * whose words or number no longer match is refused, unsent.
 *
 * Who it goes to: the contact number on the stay's Drop-Off form, the number
 * the connection check uses. Since SCRUM-1018 the form shows that number and
 * only staff change it; no tick is asked, so none is required here. If the
 * form has no number, the number of the registered member the stay belongs
 * to. Nothing else: a stay with neither offers no notice.
 */

export const PICKUP_NOTICE_KINDS = ['please_collect', 'time_almost_up'] as const satisfies readonly PickupNoticeKind[];

export const PICKUP_NOTICE_LABEL: Record<PickupNoticeKind, string> = {
  please_collect: 'Please collect',
  time_almost_up: 'Time almost up',
};

/** The prototype's sample texts, word for word. */
export const PICKUP_NOTICE_TEMPLATE: Record<PickupNoticeKind, string> = {
  please_collect: 'Hi {parentName}, {childName} is ready for pickup at reception.',
  time_almost_up: "Hi {parentName}, {childName}'s session ends at {time}. Please head back to reception.",
};

export type PhoneSource = 'drop_off_form' | 'registered_member';

export const NO_NUMBER_REASON =
  'No number to send to: the Drop-Off form has no contact number and the guardian is not a registered member.';
export const NOT_IN_CARE_REASON = 'This child is no longer in Drop-Off or Nanny care, so there is no pickup notice to send.';

/** "14:05": a time on the branch's own clock. */
export function branchClock(at: Date, timezone: string): string {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(at);
  const read = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${read('hour').padStart(2, '0')}:${read('minute').padStart(2, '0')}`;
}

/** One notice's words: the template with the guardian's name, the child's first name and the end time filled in. */
export function pickupNoticeText(kind: PickupNoticeKind, fill: { parentName: string; childName: string; time?: string | null }): string {
  return PICKUP_NOTICE_TEMPLATE[kind]
    .replace('{parentName}', fill.parentName.trim())
    .replace('{childName}', firstName(fill.childName))
    .replace('{time}', fill.time ?? '');
}

export interface PickupNoticeOption {
  notice: PickupNoticeKind;
  label: string;
  body: string;
}

export interface PickupNoticePreview {
  checkinId: string;
  /** The child's first name: all of the child the notice carries. */
  childName: string;
  guardianName: string;
  /** Who it goes to; null when the stay has no number a notice can go to. */
  recipient: { phone: string; source: PhoneSource } | null;
  /** When the stay's booked time ends; null for a stay with no booked time. */
  endsAt: string | null;
  /** The texts on offer now: none for a child no longer in care or a stay with no number. */
  options: PickupNoticeOption[];
  /** Why no notice can be sent; null when one can. */
  reason: string | null;
}

async function stayOf(db: Exec, actor: { operatorId: string; branchId: string }, checkinId: string) {
  const [row] = await db
    .select({
      id: checkin.id,
      registrationId: checkin.registrationId,
      childName: checkin.childName,
      service: checkin.service,
      status: checkin.status,
      checkedInAt: checkin.checkedInAt,
      checkedOutAt: checkin.checkedOutAt,
      bookedMinutes: checkin.bookedMinutes,
      guardianName: registration.guardianName,
      guardianPhone: registration.guardianPhone,
      contactChannel: registration.contactChannel,
      memberId: registration.memberId,
      timezone: branch.timezone,
    })
    .from(checkin)
    .innerJoin(registration, eq(registration.id, checkin.registrationId))
    .innerJoin(branch, eq(branch.id, checkin.branchId))
    .where(and(eq(checkin.id, checkinId), eq(checkin.operatorId, actor.operatorId), eq(checkin.branchId, actor.branchId)))
    .limit(1);
  return row ?? null;
}

/** What the board's "Send pickup notice" offers for one stay, now. */
export async function pickupNoticeFor(
  db: Exec,
  actor: { operatorId: string; branchId: string },
  checkinId: string,
  now: Date = new Date(),
): Promise<PickupNoticePreview & { contactChannel: string; registrationId: string }> {
  const stay = await stayOf(db, actor, checkinId);
  if (!stay) throw errors.notFound("This child is not on this branch's Check-in board");

  let recipient: PickupNoticePreview['recipient'] = null;
  const onForm = stay.guardianPhone ? normalizePhone(stay.guardianPhone) : null;
  if (onForm) {
    recipient = { phone: onForm, source: 'drop_off_form' };
  } else if (stay.memberId) {
    const [m] = await db
      .select({ phone: member.phone })
      .from(member)
      .where(and(eq(member.id, stay.memberId), eq(member.operatorId, actor.operatorId), isNull(member.archivedAt)))
      .limit(1);
    const phone = m?.phone ? normalizePhone(m.phone) : null;
    if (phone) recipient = { phone, source: 'registered_member' };
  }

  const endsAt =
    stay.checkedInAt && stay.bookedMinutes != null ? new Date(stay.checkedInAt.getTime() + stay.bookedMinutes * 60_000) : null;
  const inCare =
    stay.status === 'in_park' && stay.checkedOutAt === null && (stay.service === 'drop_off' || stay.service === 'nanny');
  const fill = { parentName: stay.guardianName, childName: stay.childName };
  const options: PickupNoticeOption[] = [];
  if (inCare && recipient) {
    options.push({ notice: 'please_collect', label: PICKUP_NOTICE_LABEL.please_collect, body: pickupNoticeText('please_collect', fill) });
    // "Time almost up" names the end time: only for a stay that has one still ahead.
    if (endsAt && endsAt.getTime() > now.getTime()) {
      options.push({
        notice: 'time_almost_up',
        label: PICKUP_NOTICE_LABEL.time_almost_up,
        body: pickupNoticeText('time_almost_up', { ...fill, time: branchClock(endsAt, stay.timezone) }),
      });
    }
  }
  return {
    checkinId: stay.id,
    registrationId: stay.registrationId,
    childName: firstName(stay.childName),
    guardianName: stay.guardianName,
    recipient,
    endsAt: endsAt?.toISOString() ?? null,
    options,
    reason: !inCare ? NOT_IN_CARE_REASON : !recipient ? NO_NUMBER_REASON : null,
    contactChannel: stay.contactChannel,
  };
}

/**
 * Send one pickup notice: only from the check-and-send window's Send, with
 * the number and the words it showed. Refused, unsent, when the child is no
 * longer in care, the number is no longer that one, or the words changed.
 */
export async function sendPickupNotice(
  tx: Tx,
  actor: SendActor,
  input: { checkinId: string; notice: PickupNoticeKind; expectedPhone: string; expectedBody: string },
  deps: { log: Logger; sender?: SmsSender },
  now: Date = new Date(),
): Promise<PosMessageRow> {
  const p = await pickupNoticeFor(tx, actor, input.checkinId, now).catch((failure: unknown) => {
    if (failure instanceof AppError && failure.statusCode === 404) {
      throw errors.conflict('STAY_NOT_HERE', "Not sent: this child is not on this branch's Check-in board.");
    }
    throw failure;
  });
  if (p.reason === NOT_IN_CARE_REASON) throw errors.conflict('STAY_ENDED', `Not sent: ${NOT_IN_CARE_REASON}`);
  if (!p.recipient) throw errors.conflict('NO_NUMBER', `Not sent: ${NO_NUMBER_REASON}`);
  if (normalizePhone(input.expectedPhone) !== p.recipient.phone) {
    throw errors.conflict(
      'RECIPIENT_CHANGED',
      "The guardian's number for this stay has changed since the window opened. Check who the notice goes to again before sending.",
    );
  }
  const option = p.options.find((o) => o.notice === input.notice);
  if (!option) {
    throw errors.conflict('RECIPIENT_CHANGED', "This stay's time is already up, so “Time almost up” is no longer offered. Choose “Please collect”.");
  }
  if (option.body !== input.expectedBody) {
    throw errors.conflict(
      'RECIPIENT_CHANGED',
      'The words of this notice changed since the window opened (the stay was edited). Check them again before sending.',
    );
  }
  const sourceId = newId();
  return deliverAndFile(
    tx,
    actor,
    {
      sourceId,
      phone: p.recipient.phone,
      body: option.body,
      channel: p.contactChannel,
      displayName: p.guardianName,
      auditAction: PICKUP_NOTICE_ACTION,
      auditExtra: { checkinId: p.checkinId, registrationId: p.registrationId, notice: option.notice, phoneSource: p.recipient.source },
    },
    deps,
    now,
  );
}

export interface PickupNoticeStatus {
  checkinId: string;
  notice: PickupNoticeKind;
  createdAt: string;
  state: PosMessageState;
  reason: string | null;
}

/** How far back the board looks for a stay's last notice: a stay in care began today. */
const BOARD_LOOKBACK_MS = 24 * 60 * 60 * 1000;

/**
 * The newest pickup notice of each stay at this branch over the last day, for
 * the board's cards: which text, when, and its honest state. Ids and states
 * only: no name, no number, no words.
 */
export async function pickupNoticesOf(
  db: Exec,
  actor: { operatorId: string; branchId: string },
  now: Date = new Date(),
): Promise<PickupNoticeStatus[]> {
  const rows = await db
    .select({
      checkinId: sql<string | null>`${auditLog.after}->>'checkinId'`,
      notice: sql<string | null>`${auditLog.after}->>'notice'`,
      createdAt: message.createdAt,
      providerStatus: message.providerStatus,
      deliveredAt: message.deliveredAt,
      error: message.error,
    })
    .from(auditLog)
    .innerJoin(message, sql`${message.id}::text = ${auditLog.entityId}`)
    .where(
      and(
        eq(auditLog.operatorId, actor.operatorId),
        eq(auditLog.branchId, actor.branchId),
        eq(auditLog.action, PICKUP_NOTICE_ACTION),
        eq(auditLog.entityType, 'inbox_message'),
        gte(auditLog.createdAt, new Date(now.getTime() - BOARD_LOOKBACK_MS)),
        eq(message.operatorId, actor.operatorId),
      ),
    )
    .orderBy(desc(message.createdAt), desc(message.id));
  const out = new Map<string, PickupNoticeStatus>();
  for (const r of rows) {
    if (!r.checkinId || out.has(r.checkinId)) continue;
    if (r.notice !== 'please_collect' && r.notice !== 'time_almost_up') continue;
    const { state, reason } = stateOf(r);
    out.set(r.checkinId, { checkinId: r.checkinId, notice: r.notice, createdAt: r.createdAt.toISOString(), state, reason });
  }
  return [...out.values()];
}

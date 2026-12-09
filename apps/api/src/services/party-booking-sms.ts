import { createHash, randomInt } from 'node:crypto';
import { and, desc, eq, isNull } from 'drizzle-orm';
import type { Logger } from 'pino';
import { account, auditLog, branch, employee, partyBookingLink, type Db } from '@oto/db';
import {
  PARTY_LINK_ALPHABET,
  PARTY_LINK_CODE_LENGTH,
  PARTY_SMS_CANNOT_SEND_WORDS,
  handleEndingOf,
  isPartyLinkCode,
  normalizePhone,
  otoEventStatusOf,
  partyBookingSmsText,
  type PartyConfirmationRecord,
  type PartySmsCannotSend,
  type PartySmsPreview,
  type PartySmsSendAnswer,
} from '@oto/shared';
import { AppError, errors } from '../lib/errors';
import { audit } from './audit';
import { getEventPackage } from './otoapp-events';
import { partyConfirmationMoneyOf } from './party-booking-confirmation';
import { buildGuestNoticeSender, type GuestSmsSender } from './sms';
import { withTx, type Exec, type OpContext } from './tx';

/**
 * SCRUM-1207 — THE BOOKING CONFIRMATION BY SMS, AND THE BOOKING'S SHORT LINK.
 *
 * The check-and-send window (SCRUM-1200) offers SMS beside WhatsApp. The text
 * is ONE plain SMS (`partyBookingSmsText`): English, GSM characters only, at
 * most 160 characters with the link. The link opens a public page about the
 * booking (`/b/:code`, routes/party-booking-page.ts) with no sign-in.
 *
 *   prepare  — issues the party's link (one per party; its expiry follows the
 *              party's date) and answers who and what, with a fingerprint.
 *   send     — reads the same words again, refuses a changed message, sends
 *              through the guest sender (GUEST_SMS_SENDER) and records the
 *              send on the party: who, when, the number's last four, the
 *              provider's message id and whether the provider took it.
 *
 * The full number never reaches a log or an audit row.
 */

export const PARTY_SMS_ACTION = 'party.booking_confirmation.sms';
export const PARTY_LINK_ACTION = 'party.booking_link.issue';

/** A link stops opening this many days after the party's date. */
export const PARTY_LINK_DAYS_AFTER = 7;

export interface PartySmsActor {
  accountId: string;
  operatorId: string;
  requestId?: string;
}

export interface PartySmsDeps {
  db: Db;
  /** PARTY_LINK_BASE: scheme and host (optionally a path) the link starts with; null = no link. */
  linkBase: string | null;
  log: Logger;
  /** Tests hand in a stub; by default the deployment's guest sender. */
  sender?: GuestSmsSender;
}

/** PARTY_LINK_BASE read tolerantly: an http(s) URL without its trailing slash, or null. */
export function partyLinkBaseOf(raw: string | undefined | null): string | null {
  const value = (raw ?? '').trim().replace(/\/+$/, '');
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    if (url.search || url.hash) return null;
    return value;
  } catch {
    return null;
  }
}

export const partyLinkUrl = (base: string | null, code: string | null): string | null =>
  base && code ? `${base}/${code}` : null;

/** A fresh code: random from the alphabet without look-alikes (crypto-strong). */
export function mintPartyLinkCode(length: number = PARTY_LINK_CODE_LENGTH): string {
  let code = '';
  for (let i = 0; i < length; i++) code += PARTY_LINK_ALPHABET[randomInt(PARTY_LINK_ALPHABET.length)];
  return code;
}

/** The end of the seventh day after the party (UTC midnight starting the eighth). */
export function partyLinkExpiry(eventDate: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(eventDate);
  if (!m) throw errors.badRequest('The party has no date, so its link cannot be issued.');
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + PARTY_LINK_DAYS_AFTER + 1));
}

function packageNameOf(pkg: unknown): string | null {
  if (!pkg || typeof pkg !== 'object' || Array.isArray(pkg)) return null;
  const name = (pkg as Record<string, unknown>).name;
  return typeof name === 'string' && name.trim() ? name.trim() : null;
}

async function linkOf(db: Exec, operatorId: string, eventId: string) {
  const [row] = await db
    .select()
    .from(partyBookingLink)
    .where(and(eq(partyBookingLink.operatorId, operatorId), eq(partyBookingLink.otoappEventId, eventId.toLowerCase())))
    .limit(1);
  return row ?? null;
}

/**
 * The party's link, issued once; a later call moves the expiry with the
 * party's date. A code that collides with another party's is drawn again.
 */
async function ensureLink(
  tx: Exec,
  actor: PartySmsActor,
  q: { branchId: string; eventId: string; eventDate: string },
  now: Date,
): Promise<string> {
  const eventId = q.eventId.toLowerCase();
  const expiresAt = partyLinkExpiry(q.eventDate);
  const existing = await linkOf(tx, actor.operatorId, eventId);
  if (existing) {
    if (existing.expiresAt.getTime() !== expiresAt.getTime()) {
      await tx
        .update(partyBookingLink)
        .set({ expiresAt, updatedAt: now })
        .where(eq(partyBookingLink.code, existing.code));
      await audit.record(tx, {
        actorAccountId: actor.accountId,
        operatorId: actor.operatorId,
        branchId: q.branchId,
        action: PARTY_LINK_ACTION,
        entityType: 'party',
        entityId: eventId,
        requestId: actor.requestId ?? null,
        before: { code: existing.code, expiresAt: existing.expiresAt.toISOString() },
        after: { code: existing.code, expiresAt: expiresAt.toISOString() },
      });
    }
    return existing.code;
  }
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = mintPartyLinkCode();
    const inserted = await tx
      .insert(partyBookingLink)
      .values({
        code,
        operatorId: actor.operatorId,
        branchId: q.branchId,
        otoappEventId: eventId,
        expiresAt,
        createdByAccountId: actor.accountId,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoNothing()
      .returning({ code: partyBookingLink.code });
    if (inserted.length === 0) {
      // Either the code was taken, or another press issued this party's link first.
      const raced = await linkOf(tx, actor.operatorId, eventId);
      if (raced) return raced.code;
      continue;
    }
    await audit.record(tx, {
      actorAccountId: actor.accountId,
      operatorId: actor.operatorId,
      branchId: q.branchId,
      action: PARTY_LINK_ACTION,
      entityType: 'party',
      entityId: eventId,
      requestId: actor.requestId ?? null,
      after: { code, expiresAt: expiresAt.toISOString() },
    });
    return code;
  }
  throw new AppError(503, 'PARTY_LINK_UNAVAILABLE', 'The booking link could not be issued. Try again.');
}

interface Prepared {
  eventId: string;
  eventDate: string;
  phone: string | null;
  text: string;
  link: string | null;
  cannotSend: PartySmsCannotSend | null;
  fingerprint: string;
}

/** The words and the number as Send would use them, with the link the party holds (if any). */
async function prepareText(
  db: Exec,
  q: { operatorId: string; branchId: string; eventId: string; linkBase: string | null; switchedOn: boolean },
): Promise<Prepared> {
  const [park] = await db
    .select({ name: branch.name })
    .from(branch)
    .where(and(eq(branch.id, q.branchId), eq(branch.operatorId, q.operatorId), isNull(branch.archivedAt)))
    .limit(1);
  if (!park) throw errors.notFound('Branch not found');
  // The figures the party page shows: the package's day price and the bill, paid, still to pay.
  const { party, totalSatang, paidSatang, balanceSatang } = await partyConfirmationMoneyOf(db, {
    operatorId: q.operatorId,
    branchId: q.branchId,
    eventId: q.eventId,
    now: new Date(),
  });
  if (party.archived) throw errors.notFound('Party not found');
  // SCRUM-1200 — a cancelled party is never told it is confirmed.
  if (otoEventStatusOf(party.status) === 'cancelled') {
    throw errors.conflict('PARTY_CONFIRMATION_CANCELLED', 'This party is cancelled, so its booking confirmation cannot be sent.');
  }
  const plan = await getEventPackage(db, { branchId: q.branchId, eventId: party.id }).catch(() => null);
  const existing = q.linkBase ? await linkOf(db, q.operatorId, party.id) : null;
  const link = partyLinkUrl(q.linkBase, existing?.code ?? null);
  const text = partyBookingSmsText({
    parkName: park.name,
    eventDate: party.startDate,
    startTime: party.startTime,
    packageName: packageNameOf(plan?.row?.package),
    bookingNumber: party.bookingNumber ?? null,
    totalSatang,
    paidSatang,
    balanceSatang,
    linkUrl: link,
  });
  const phone = normalizePhone(party.parentPhone ?? '');
  const cannotSend: PartySmsCannotSend | null = !phone ? 'NO_PHONE' : !q.switchedOn ? 'SMS_NOT_SWITCHED_ON' : null;
  const fingerprint = createHash('sha256')
    .update(JSON.stringify({ eventId: party.id, phone, cannotSend, text, channel: 'sms' }))
    .digest('hex')
    .slice(0, 20);
  return { eventId: party.id, eventDate: party.startDate, phone, text, link, cannotSend, fingerprint };
}

/** The last SMS confirmation recorded on this party; null when none was sent. */
export async function lastSmsConfirmationOf(db: Exec, operatorId: string, eventId: string): Promise<PartyConfirmationRecord | null> {
  const [row] = await db
    .select({ at: auditLog.createdAt, after: auditLog.after, byName: employee.name })
    .from(auditLog)
    .leftJoin(account, eq(account.id, auditLog.actorAccountId))
    .leftJoin(employee, eq(employee.id, account.employeeId))
    .where(
      and(
        eq(auditLog.operatorId, operatorId),
        eq(auditLog.action, PARTY_SMS_ACTION),
        eq(auditLog.entityType, 'party'),
        eq(auditLog.entityId, eventId.toLowerCase()),
      ),
    )
    .orderBy(desc(auditLog.createdAt), desc(auditLog.id))
    .limit(1);
  if (!row) return null;
  const after = (row.after ?? {}) as { phoneEnding?: unknown; accepted?: unknown; errorCode?: unknown };
  const accepted = after.accepted === true;
  return {
    at: row.at.toISOString(),
    phoneEnding: typeof after.phoneEnding === 'string' ? after.phoneEnding : null,
    byName: row.byName ?? null,
    accepted,
    refusal: accepted ? null : typeof after.errorCode === 'string' ? after.errorCode : 'REFUSED',
  };
}

function senderOf(deps: PartySmsDeps): GuestSmsSender {
  return deps.sender ?? buildGuestNoticeSender(deps.log);
}

/**
 * `POST /parties/:id/booking-confirmation/sms/prepare` — issue the party's
 * link (when a link base is set) and answer who and what. Sends nothing.
 */
export async function preparePartySms(
  deps: PartySmsDeps,
  ctx: OpContext,
  actor: PartySmsActor,
  q: { branchId: string; eventId: string },
  now: Date = new Date(),
): Promise<PartySmsPreview> {
  const switchedOn = senderOf(deps).switchedOn;
  const p = await withTx(deps.db, { ...ctx, branchId: q.branchId }, PARTY_LINK_ACTION, async (tx) => {
    const first = await prepareText(tx, { operatorId: actor.operatorId, ...q, linkBase: deps.linkBase, switchedOn });
    if (!deps.linkBase || first.link) return first;
    await ensureLink(tx, actor, { branchId: q.branchId, eventId: first.eventId, eventDate: first.eventDate }, now);
    return prepareText(tx, { operatorId: actor.operatorId, ...q, linkBase: deps.linkBase, switchedOn });
  });
  return {
    eventId: p.eventId,
    phone: p.phone,
    text: p.text,
    link: p.link,
    fingerprint: p.fingerprint,
    canSend: p.cannotSend === null,
    cannotSend: p.cannotSend ? { code: p.cannotSend, message: PARTY_SMS_CANNOT_SEND_WORDS[p.cannotSend] } : null,
    lastSent: await lastSmsConfirmationOf(deps.db, actor.operatorId, p.eventId),
  };
}

/**
 * `POST /parties/:id/booking-confirmation/sms` — send the words the window
 * showed. Refused with nothing written when the booking has no phone, when
 * texts are not switched on, or when the preview no longer stands. A provider
 * refusal is recorded on the party and answered with `accepted: false`.
 */
export async function sendPartySms(
  deps: PartySmsDeps,
  ctx: OpContext,
  actor: PartySmsActor,
  q: { branchId: string; eventId: string; fingerprint: string },
): Promise<PartySmsSendAnswer> {
  const sender = senderOf(deps);
  const p = await prepareText(deps.db, { operatorId: actor.operatorId, branchId: q.branchId, eventId: q.eventId, linkBase: deps.linkBase, switchedOn: sender.switchedOn });
  if (p.cannotSend === 'NO_PHONE' || !p.phone) {
    throw new AppError(422, 'PARTY_CONFIRMATION_NO_PHONE', PARTY_SMS_CANNOT_SEND_WORDS.NO_PHONE);
  }
  if (p.fingerprint !== q.fingerprint) {
    throw errors.conflict(
      'PARTY_CONFIRMATION_CHANGED',
      'The booking changed since this message was prepared. Look at the new message and press Send again.',
    );
  }
  if (p.cannotSend) {
    throw errors.conflict(`PARTY_CONFIRMATION_${p.cannotSend}`, PARTY_SMS_CANNOT_SEND_WORDS[p.cannotSend]);
  }
  const result = await sender.deliver(p.phone, p.text);
  const accepted = result.outcome === 'sent';
  const phone = p.phone;
  // The answer is read back after the write, so the idempotency store keeps it, never a value naming the number.
  await withTx(deps.db, { ...ctx, idempotency: undefined, branchId: q.branchId }, PARTY_SMS_ACTION, (tx) =>
    audit.record(tx, {
      actorAccountId: actor.accountId,
      operatorId: actor.operatorId,
      branchId: q.branchId,
      action: PARTY_SMS_ACTION,
      entityType: 'party',
      entityId: p.eventId.toLowerCase(),
      requestId: actor.requestId ?? null,
      after: {
        channel: 'sms',
        phoneEnding: handleEndingOf(phone),
        accepted,
        providerMessageId: result.outcome === 'sent' ? result.providerMessageId : null,
        errorCode: result.outcome === 'refused' ? (result.errorCode ?? 'REFUSED') : null,
        fingerprint: p.fingerprint,
        length: p.text.length,
        link: p.link !== null,
      },
    }),
  );
  const record = await lastSmsConfirmationOf(deps.db, actor.operatorId, p.eventId);
  return { eventId: p.eventId, record: record! };
}

// --- The public page ------------------------------------------------------------

export interface PartyBookingPageFacts {
  parkName: string;
  parkAddress: string | null;
  bookingNumber: string | null;
  eventDate: string;
  startTime: string;
  packageName: string | null;
  kids: number | null;
  adults: number | null;
  totalSatang: number;
  paidSatang: number;
  balanceSatang: number;
  confirmed: boolean;
}

/**
 * What the public page shows for a code: the booking and nothing of the
 * family (no phone, no names). Null for a code that is unknown or expired.
 */
export async function partyBookingPageOf(db: Exec, code: string, now: Date = new Date()): Promise<PartyBookingPageFacts | null> {
  if (!isPartyLinkCode(code)) return null;
  const [link] = await db.select().from(partyBookingLink).where(eq(partyBookingLink.code, code)).limit(1);
  if (!link || link.expiresAt.getTime() <= now.getTime()) return null;
  const [park] = await db
    .select({ name: branch.name, address: branch.address })
    .from(branch)
    .where(and(eq(branch.id, link.branchId), isNull(branch.archivedAt)))
    .limit(1);
  if (!park) return null;
  // The same figures as the confirmation's words: the party page's.
  let found: Awaited<ReturnType<typeof partyConfirmationMoneyOf>>;
  try {
    found = await partyConfirmationMoneyOf(db, { operatorId: link.operatorId, branchId: link.branchId, eventId: link.otoappEventId, now });
  } catch {
    return null;
  }
  const { party, totalSatang, paidSatang, balanceSatang } = found;
  // SCRUM-1200 — a cancelled party's link shows the page a link no longer valid shows: never "Confirmed".
  if (party.archived || otoEventStatusOf(party.status) === 'cancelled') return null;
  const plan = await getEventPackage(db, { branchId: link.branchId, eventId: party.id }).catch(() => null);
  return {
    parkName: park.name,
    parkAddress: park.address?.trim() || null,
    bookingNumber: party.bookingNumber ?? null,
    eventDate: party.startDate,
    startTime: party.startTime,
    packageName: packageNameOf(plan?.row?.package),
    kids: party.expectedKids ?? null,
    adults: party.expectedAdults ?? null,
    totalSatang,
    paidSatang,
    balanceSatang,
    confirmed: paidSatang > 0,
  };
}

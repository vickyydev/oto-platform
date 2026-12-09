import { and, count, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditLog, schema as s } from '@oto/db';
import {
  PartyConfirmationPreviewSchema,
  PartyConfirmationSendAnswerSchema,
  newId,
  partyBookingConfirmationText,
  type PartyConfirmationPreview,
} from '@oto/shared';
import { PARTY_CONFIRMATION_ACTION } from '../src/services/party-booking-confirmation';
import {
  CENTRAL_BRANCH_CODE,
  RECEPTION,
  branchIdByCode,
  createTestContext,
  operatorIdByName,
  signInAs,
  teardownAll,
  type TestContext,
} from './helpers';

/**
 * SCRUM-1200 — THE BOOKING CONFIRMATION ON WHATSAPP, FROM THE TILL.
 *
 * Held against a real database with the OTO App's tables and the inbox
 * SIMULATOR standing in for WhatsApp (no real provider is ever called):
 *
 *   - the words from a booking, with and without a deposit;
 *   - the preview shows the number and the exact words; Send sends those
 *     words as a staff line in the family's thread, and the send is recorded
 *     on the party (when, by whom, the number's last four, accepted);
 *   - a changed booking refuses the old preview's Send, with nothing written;
 *   - a party with no phone is refused; a number with no thread cannot be
 *     sent by the POS, and the preview says so (the window offers Copy).
 *
 * Every person and number here is an invented ZZ TEST fixture.
 */

const INBOX_SECRET = 'zz-test-inbox-simulator-secret-1200-0123456789';
const DATE = '2099-07-18';
/** A Wednesday: a package's weekday price. */
const WEEKDAY = '2099-07-15';

let ctx: TestContext;
let operatorId: string;
let central: string;
let reception: string;
let channelAccountId: string;
const appTenant = newId();
const appCentral = newId();
let phoneSeq = 0;
let numberSeq = 1200;

const preview = (eventId: string) =>
  ctx.app.inject({ method: 'GET', url: `/parties/${eventId}/booking-confirmation?branchId=${central}`, headers: { cookie: reception } });
const send = (eventId: string, fingerprint: string, key: string = newId()) =>
  ctx.app.inject({
    method: 'POST',
    url: `/parties/${eventId}/booking-confirmation`,
    headers: { cookie: reception, 'idempotency-key': key },
    payload: { branchId: central, fingerprint },
  });

const okPreview = async (eventId: string): Promise<PartyConfirmationPreview> => {
  const res = await preview(eventId);
  expect(res.statusCode, res.body).toBe(200);
  return PartyConfirmationPreviewSchema.parse(res.json());
};

/** A family's thread on the simulated WhatsApp number, as the webhook makes it. Answers the number, E.164. */
async function familyWrites(): Promise<string> {
  phoneSeq += 1;
  const [row] = await ctx.db.select().from(s.channelAccount).where(eq(s.channelAccount.id, channelAccountId)).limit(1);
  const sim = ctx.app.inboxChannels.simulatorFor({ ...row! });
  if (!sim) throw new Error('inbox simulator off');
  const from = `6681000${String(9300 + phoneSeq)}`;
  const played = sim.inbound({ from, name: `ZZ TEST Family ${phoneSeq}`, text: 'Hi! A birthday party please', hint: { category: 'birthdays', language: 'en' } });
  const res = await ctx.app.inject({
    method: 'POST',
    url: `/webhooks/inbox/${channelAccountId}`,
    headers: played.webhook.headers as Record<string, string>,
    payload: played.webhook.rawBody as string,
  });
  expect(res.json().outcome).toBe('processed');
  return `+${from}`;
}

/** A birthday booked in the OTO App at the linked park; a deposit in THB as the app stores it. */
async function booking(o: { phone: string | null; depositThb?: number; number?: string }) {
  const id = newId();
  await ctx.db.execute(sql`
    insert into otoapp.core_events (
      id, tenant_id, branch_id, event_type, title, event_date, start_time, end_time,
      total_value, prepayment_amount, child_name, parent_name, whatsapp_phone_e164, num_children, num_adults,
      status, booking_number, created_at, updated_at)
    values (
      ${id}, ${appTenant}, ${appCentral}, 'birthday', 'ZZ TEST booked at the till', ${DATE}, '14:00', '16:00',
      16900, ${o.depositThb ?? 0}, 'ZZ TEST Child', 'ZZ TEST Host', ${o.phone}, 10, 4,
      'upcoming', ${o.number ?? `B-${(numberSeq += 1)}`}, (now() at time zone 'UTC'), (now() at time zone 'UTC'))`);
  return id;
}

async function staffLines(phone: string) {
  return ctx.db
    .select({ id: s.message.id, body: s.message.body, status: s.message.providerStatus })
    .from(s.message)
    .innerJoin(s.conversation, eq(s.conversation.id, s.message.conversationId))
    .innerJoin(s.contact, eq(s.contact.id, s.conversation.contactId))
    .where(and(eq(s.contact.externalHandle, phone), eq(s.message.direction, 'outbound'), eq(s.message.authorKind, 'staff')));
}

const sendsRecorded = async (eventId: string) =>
  (
    await ctx.db
      .select({ n: count() })
      .from(auditLog)
      .where(and(eq(auditLog.action, PARTY_CONFIRMATION_ACTION), eq(auditLog.entityId, eventId)))
  )[0]!.n;

beforeAll(async () => {
  ctx = await createTestContext({ otoapp: true, env: { INBOX_SIMULATOR: 'on', INBOX_SIMULATOR_SECRET: INBOX_SECRET } });
  operatorId = await operatorIdByName(ctx.db, 'OTO');
  central = await branchIdByCode(ctx.db, CENTRAL_BRANCH_CODE);
  reception = await signInAs(ctx.app, RECEPTION.phone, RECEPTION.password);
  // The booking number is the OTO App's migration 0074's column, published on `otoapp_v.events`.
  await ctx.db.execute(sql`insert into otoapp.tenants (id, name, slug) values (${appTenant}, 'OTO', 'oto-1200-wa')`);
  await ctx.db.execute(sql`
    insert into otoapp.branches (id, tenant_id, name, address, core_branch_id)
    values (${appCentral}, ${appTenant}, 'ZZ TEST Central', 'Phuket', ${central})`);
  channelAccountId = newId();
  await ctx.db.insert(s.channelAccount).values({
    id: channelAccountId,
    operatorId,
    branchId: central,
    channel: 'whatsapp',
    provider: 'simulator',
    externalId: 'confirmation-wa-central-1200',
    displayName: 'ZZ TEST Confirmation WhatsApp',
    defaultCategory: 'general',
    canReply: true,
    status: 'active',
  });
}, 300_000);

afterAll(async () => {
  await ctx?.close();
  await teardownAll();
});

describe('the words, from the booking', () => {
  const facts = {
    parkName: 'ZZ TEST Park',
    eventDate: '2099-07-18',
    startTime: '14:00',
    packageName: 'Birthday Package',
    bookingNumber: 'B-1001',
    totalSatang: 1_690_000,
  };

  it('with nothing paid: the booking, the money, and that it is not confirmed yet; English then Thai', () => {
    const text = partyBookingConfirmationText({ ...facts, paidSatang: 0, balanceSatang: 1_690_000 });
    expect(text).toContain('Hello from ZZ TEST Park!');
    expect(text).toContain('Booking number: B-1001');
    expect(text).toContain('Date: Saturday 18 July 2099, 14:00');
    expect(text).toContain('Package: Birthday Package');
    expect(text).toContain('Total: ฿16,900');
    expect(text).toContain('Paid: ฿0');
    expect(text).toContain('Balance: ฿16,900');
    expect(text).toContain('this booking is not confirmed');
    expect(text).not.toContain('is confirmed.');
    expect(text.indexOf('Hello from')).toBeLessThan(text.indexOf('สวัสดีค่ะ'));
    expect(text).toContain('หมายเลขการจอง: B-1001');
  });

  it('with a deposit: confirmed, what is paid and the balance', () => {
    const text = partyBookingConfirmationText({ ...facts, paidSatang: 300_000, balanceSatang: 1_390_000 });
    expect(text).toContain('Your birthday party booking is confirmed.');
    expect(text).toContain('Paid: ฿3,000');
    expect(text).toContain('Balance: ฿13,900');
    expect(text).not.toContain('not confirmed');
  });
});

describe('preview, then Send, through the Inbox send path (simulator)', () => {
  it('the preview shows the number and the words; Send sends exactly them and records it on the party', async () => {
    const phone = await familyWrites();
    const eventId = await booking({ phone, number: 'B-1101' });
    const before = await okPreview(eventId);
    expect(before).toMatchObject({ eventId, phone, canSend: true, cannotSend: null, lastSent: null });
    expect(before.text).toContain('Booking number: B-1101');
    expect(before.text).toContain('this booking is not confirmed');
    expect(await staffLines(phone)).toHaveLength(0);
    expect(await sendsRecorded(eventId)).toBe(0);

    const press = newId();
    const res = await send(eventId, before.fingerprint, press);
    expect(res.statusCode, res.body).toBe(200);
    const answer = PartyConfirmationSendAnswerSchema.parse(res.json());
    expect(answer.record).toMatchObject({ phoneEnding: phone.slice(-4), accepted: true, refusal: null });
    expect(res.body).not.toContain(phone);

    // The same press again (a lost answer) is the same answer, and no second line.
    const replay = await send(eventId, before.fingerprint, press);
    expect(replay.statusCode, replay.body).toBe(200);
    expect(replay.json()).toEqual(res.json());

    const lines = await staffLines(phone);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ id: answer.messageId, body: before.text, status: 'sent' });

    // The record: one audit row on the party, the number's last four only.
    const [row] = await ctx.db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.action, PARTY_CONFIRMATION_ACTION), eq(auditLog.entityId, eventId)));
    expect(row).toMatchObject({ entityType: 'party', branchId: central });
    expect(JSON.stringify(row!.after)).not.toContain(phone);
    expect(row!.after).toMatchObject({ phoneEnding: phone.slice(-4), messageId: answer.messageId });

    // The party page reads it back, and the same window can send again.
    const after = await okPreview(eventId);
    expect(after.lastSent).toMatchObject({ phoneEnding: phone.slice(-4), accepted: true });
    expect(after.canSend).toBe(true);
  });

  it('a booking with a deposit reads confirmed', async () => {
    const phone = await familyWrites();
    const eventId = await booking({ phone, depositThb: 3000 });
    const p = await okPreview(eventId);
    expect(p.text).toContain('Your birthday party booking is confirmed.');
    expect(p.text).toContain('Paid: ฿3,000');
  });

  it('a booking priced by its package, with a deposit: Total, Paid and Balance are the party page figures, by WhatsApp and by SMS', async () => {
    // As the till books it: no total on the event, the price in its package
    // (16,900 on a weekday for ten children and four adults), and 100 paid.
    const phone = await familyWrites();
    const eventId = newId();
    await ctx.db.execute(sql`
      insert into otoapp.core_events (
        id, tenant_id, branch_id, event_type, title, event_date, start_time, end_time,
        total_value, prepayment_amount, child_name, parent_name, whatsapp_phone_e164, num_children, num_adults,
        status, booking_number, created_at, updated_at)
      values (
        ${eventId}, ${appTenant}, ${appCentral}, 'birthday', 'ZZ TEST priced by its package', ${WEEKDAY}, '14:00', '16:00',
        0, 100, 'ZZ TEST Child', 'ZZ TEST Host', ${phone}, 10, 4,
        'upcoming', ${`B-${(numberSeq += 1)}`}, (now() at time zone 'UTC'), (now() at time zone 'UTC'))`);
    const snapshot = newId();
    await ctx.db.execute(sql`
      insert into otoapp.beo_package_snapshots (
        id, event_id, package_name, base_price, kids_included, adults_included, socks_included, hours,
        price_weekday, price_weekend, extra_child_weekday, extra_child_weekend, extra_adult_weekday, extra_adult_weekend, slips_time)
      values (
        ${snapshot}, ${eventId}, 'ZZ TEST Floresta Birthday', 1690000, 10, 4, -1, 3,
        1690000, 2090000, 130000, 150000, 35000, 50000, '11:00'::time)`);

    const p = await okPreview(eventId);
    expect(p.text).toContain('Total: ฿16,900');
    expect(p.text).toContain('Paid: ฿100');
    expect(p.text).toContain('Balance: ฿16,800');
    expect(p.text).not.toContain('Total: ฿0');

    const sms = await ctx.app.inject({
      method: 'POST',
      url: `/parties/${eventId}/booking-confirmation/sms/prepare`,
      headers: { cookie: reception, 'idempotency-key': newId() },
      payload: { branchId: central },
    });
    expect(sms.statusCode, sms.body).toBe(200);
    expect((sms.json() as { text: string }).text).toContain('Paid 100 THB, balance 16,800 THB.');
  });

  it('a booking changed since the preview: Send is refused and nothing is written', async () => {
    const phone = await familyWrites();
    const eventId = await booking({ phone });
    const before = await okPreview(eventId);
    await ctx.db.execute(sql`update otoapp.core_events set prepayment_amount = 2000 where id = ${eventId}`);
    const res = await send(eventId, before.fingerprint);
    expect(res.statusCode, res.body).toBe(409);
    expect(res.json().error.code).toBe('PARTY_CONFIRMATION_CHANGED');
    expect(await staffLines(phone)).toHaveLength(0);
    expect(await sendsRecorded(eventId)).toBe(0);
    const fresh = await okPreview(eventId);
    expect(fresh.fingerprint).not.toBe(before.fingerprint);
    expect(fresh.text).toContain('Paid: ฿2,000');
  });

  it('a cancelled party: the preview and Send are both refused, as by SMS, and nothing is sent or written', async () => {
    const phone = await familyWrites();
    const eventId = await booking({ phone });
    const before = await okPreview(eventId);
    await ctx.db.execute(sql`update otoapp.core_events set status = 'cancelled' where id = ${eventId}`);
    const shown = await preview(eventId);
    expect(shown.statusCode, shown.body).toBe(409);
    expect(shown.json().error.code).toBe('PARTY_CONFIRMATION_CANCELLED');
    const res = await send(eventId, before.fingerprint);
    expect(res.statusCode, res.body).toBe(409);
    expect(res.json().error).toMatchObject({
      code: 'PARTY_CONFIRMATION_CANCELLED',
      message: 'This party is cancelled, so its booking confirmation cannot be sent.',
    });
    expect(await staffLines(phone)).toHaveLength(0);
    expect(await sendsRecorded(eventId)).toBe(0);
  });

  it('a party with no phone: the preview says so, and Send is refused', async () => {
    const eventId = await booking({ phone: null });
    const p = await okPreview(eventId);
    expect(p).toMatchObject({ phone: null, canSend: false, cannotSend: { code: 'NO_PHONE' } });
    const res = await send(eventId, p.fingerprint);
    expect(res.statusCode, res.body).toBe(422);
    expect(res.json().error.code).toBe('PARTY_CONFIRMATION_NO_PHONE');
    expect(await sendsRecorded(eventId)).toBe(0);
  });

  it('a number that never wrote to the park: the POS cannot send, says why, and writes nothing', async () => {
    const phone = '+66810009399';
    const eventId = await booking({ phone, number: 'B-1301' });
    const p = await okPreview(eventId);
    expect(p).toMatchObject({ phone, canSend: false, cannotSend: { code: 'NO_CONVERSATION' } });
    expect(p.text).toContain('Booking number: B-1301');
    const res = await send(eventId, p.fingerprint);
    expect(res.statusCode, res.body).toBe(409);
    expect(res.json().error.code).toBe('PARTY_CONFIRMATION_NO_CONVERSATION');
    expect(await staffLines(phone)).toHaveLength(0);
    expect(await sendsRecorded(eventId)).toBe(0);
  });

  it('needs a signed-in till: no cookie is refused', async () => {
    const eventId = await booking({ phone: null });
    const res = await ctx.app.inject({ method: 'GET', url: `/parties/${eventId}/booking-confirmation?branchId=${central}` });
    expect(res.statusCode).toBe(401);
  });
});

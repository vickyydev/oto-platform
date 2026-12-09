import { and, count, eq, sql } from 'drizzle-orm';
import { pino, type Logger } from 'pino';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { auditLog, schema as s } from '@oto/db';
import {
  PARTY_LINK_ALPHABET,
  PartySmsPreviewSchema,
  PartySmsSendAnswerSchema,
  isGsmPlain,
  isPartyLinkCode,
  newId,
  partyBookingSmsText,
  type PartySmsPreview,
} from '@oto/shared';
import { phoneHash } from '../src/lib/scrub';
import { partyBookingPageBody } from '../src/routes/party-booking-page';
import {
  PARTY_SMS_ACTION,
  mintPartyLinkCode,
  partyLinkBaseOf,
  partyLinkExpiry,
} from '../src/services/party-booking-sms';
import {
  buildGuestSmsSender,
  buildNoticeSender,
  configureGuestSms,
  type GuestSmsConfig,
} from '../src/services/sms';
import {
  CENTRAL_BRANCH_CODE,
  RECEPTION,
  branchIdByCode,
  createTestContext,
  signInAs,
  teardownAll,
  type TestContext,
} from './helpers';

/**
 * SCRUM-1207 — GUEST MESSAGES THAT TELL THE TRUTH, AND THE BIRTHDAY
 * CONFIRMATION BY SMS WITH ITS SHORT LINK.
 *
 *   - the guest sender: unset is exactly the console line of before and says
 *     `not_switched_on`; accepted keeps the provider's id; a refusal carries
 *     the provider's error code; the number never reaches the log;
 *   - the SMS text: one plain SMS, at most 160 GSM characters, with and
 *     without the link;
 *   - the link code: the alphabet without look-alikes, unique, the expiry;
 *   - prepare / send against a real database, and the public page: the
 *     booking without the phone or any name, unknown and expired codes.
 *
 * No real provider is ever called: the provider is a stubbed fetch. Every
 * person and number is an invented ZZ TEST fixture.
 */

const PHONE = '+66810009999';
const MESSAGE = 'ZZ TEST notice for a guest';

function captureLog(): { log: Logger; lines: string[] } {
  const lines: string[] = [];
  const log = pino({ level: 'info' }, { write: (line: string) => void lines.push(line) });
  return { log, lines };
}

const twilio: GuestSmsConfig = {
  sender: 'twilio',
  from: 'OTOPARK',
  twilioAccountSid: 'ACzztest',
  twilioApiKeySid: 'SKzztest',
  twilioApiKeySecret: 'zz-test-secret',
};

const accepted = () =>
  vi.fn(async () => new Response(JSON.stringify({ sid: 'SMzztest0001', status: 'queued' }), { status: 201 }));
const refused = () =>
  vi.fn(
    async () =>
      new Response(JSON.stringify({ code: 21211, message: `The 'To' number ${PHONE} is not a valid phone number.` }), {
        status: 400,
      }),
  );

describe('the guest sender (SCRUM-1207)', () => {
  it('unset: exactly the console notice line of before, and it says nothing left the system', async () => {
    const a = captureLog();
    const b = captureLog();
    const result = await buildGuestSmsSender({}, a.log, 'digest').deliver(PHONE, MESSAGE);
    await buildNoticeSender(b.log, 'digest').send(PHONE, MESSAGE);
    expect(result).toEqual({ outcome: 'not_switched_on' });
    expect(a.lines).toHaveLength(1);
    const strip = (line: string) => {
      const { time: _t, pid: _p, hostname: _h, ...rest } = JSON.parse(line) as Record<string, unknown>;
      return rest;
    };
    expect(strip(a.lines[0]!)).toEqual(strip(b.lines[0]!));
    expect(buildGuestSmsSender({ sender: 'console' }, a.log).switchedOn).toBe(false);
  });

  it('accepted: Twilio message create (not Verify), the text as it is, the provider id kept, the number hashed in the log', async () => {
    const { log, lines } = captureLog();
    const fetch = accepted();
    const sender = buildGuestSmsSender({ ...twilio, fetch }, log);
    expect(sender.switchedOn).toBe(true);
    const result = await sender.deliver(PHONE, MESSAGE);
    expect(result).toEqual({ outcome: 'sent', providerMessageId: 'SMzztest0001' });
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.twilio.com/2010-04-01/Accounts/ACzztest/Messages.json');
    const body = new URLSearchParams(init.body as string);
    expect(body.get('Body')).toBe(MESSAGE);
    expect(body.get('From')).toBe('OTOPARK');
    expect(lines.join('\n')).not.toContain(PHONE);
    expect(lines.join('\n')).toContain(phoneHash(PHONE));
  });

  it('refused: the provider error code is logged and answered, never the number, and nothing is retried', async () => {
    const { log, lines } = captureLog();
    const fetch = refused();
    const result = await buildGuestSmsSender({ ...twilio, fetch }, log).deliver(PHONE, MESSAGE);
    expect(result).toEqual({ outcome: 'refused', errorCode: '21211', status: 400 });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(lines.join('\n')).toContain('21211');
    expect(lines.join('\n')).not.toContain('66810009999');
    // `send` keeps the old contract: a refusal throws.
    await expect(buildGuestSmsSender({ ...twilio, fetch: refused() }, log).send(PHONE, MESSAGE)).rejects.toMatchObject({
      code: 'SMS_DELIVERY_FAILED',
    });
  });

  it('a half-configured twilio sender is refused at construction; an unknown one too', () => {
    const { log } = captureLog();
    expect(() => buildGuestSmsSender({ sender: 'twilio', twilioAccountSid: 'ACzztest' }, log)).toThrow(/GUEST_SMS_FROM/);
    expect(() => buildGuestSmsSender({ sender: 'carrier-pigeon' }, log)).toThrow(/Unknown GUEST_SMS_SENDER/);
  });
});

describe('the SMS text (SCRUM-1207)', () => {
  const facts = {
    parkName: 'OTO Play Park',
    eventDate: '2026-12-12',
    startTime: '15:00',
    packageName: 'Birthday Package',
    bookingNumber: 'B-1042',
    totalSatang: 1_690_000,
    paidSatang: 300_000,
    balanceSatang: 1_390_000,
  };

  it('with the link: one plain SMS of at most 160 characters', () => {
    const text = partyBookingSmsText({ ...facts, linkUrl: 'https://party.example.org/K7Q2M9P' });
    expect(text).toBe(
      'OTO Play Park: birthday booking B-1042, Sat 12 Dec 15:00, Birthday Package. Paid 3,000 THB, balance 13,900 THB. Details: https://party.example.org/K7Q2M9P',
    );
    expect(text.length).toBeLessThanOrEqual(160);
    expect(isGsmPlain(text)).toBe(true);
  });

  it('without a link it still reads as a whole message', () => {
    const text = partyBookingSmsText({ ...facts, linkUrl: null });
    expect(text).toBe('OTO Play Park: birthday booking B-1042, Sat 12 Dec 15:00, Birthday Package. Paid 3,000 THB, balance 13,900 THB.');
    expect(isGsmPlain(text)).toBe(true);
  });

  it('nothing paid: the total and that the deposit is pending', () => {
    const text = partyBookingSmsText({ ...facts, paidSatang: 0, balanceSatang: 1_690_000, linkUrl: null });
    expect(text).toContain('Total 16,900 THB, deposit pending.');
  });

  it('long or non-GSM names never push it past one SMS, and the link is never cut', () => {
    const link = 'https://party.example.org/K7Q2M9P';
    const text = partyBookingSmsText({
      ...facts,
      parkName: 'OTO Play Park Phuket Central Festival ฿ 🎉 Extra Long Branch Name For Testing',
      packageName: 'แพ็กเกจ Ultimate Deluxe Birthday Celebration Package With Everything Included',
      linkUrl: link,
    });
    expect(text.length).toBeLessThanOrEqual(160);
    expect(isGsmPlain(text)).toBe(true);
    expect(text.endsWith(link)).toBe(true);
  });
});

describe('the link code (SCRUM-1207)', () => {
  it('draws from the alphabet without look-alikes, and two thousand draws are all different', () => {
    expect(PARTY_LINK_ALPHABET).not.toMatch(/[01OIL]/);
    const codes = new Set<string>();
    for (let i = 0; i < 2000; i++) {
      const code = mintPartyLinkCode();
      expect(code).toHaveLength(7);
      expect(isPartyLinkCode(code)).toBe(true);
      codes.add(code);
    }
    expect(codes.size).toBe(2000);
    expect(isPartyLinkCode('K0Q2M9P')).toBe(false);
    expect(isPartyLinkCode('KIQ2M9P')).toBe(false);
  });

  it('expires at the end of the seventh day after the party', () => {
    expect(partyLinkExpiry('2026-12-13').toISOString()).toBe('2026-12-21T00:00:00.000Z');
    expect(partyLinkExpiry('2026-12-28').toISOString()).toBe('2027-01-05T00:00:00.000Z');
  });

  it('reads the link base tolerantly', () => {
    expect(partyLinkBaseOf('https://party.example.org/')).toBe('https://party.example.org');
    expect(partyLinkBaseOf('')).toBeNull();
    expect(partyLinkBaseOf('party.example.org')).toBeNull();
    expect(partyLinkBaseOf('javascript:alert(1)')).toBeNull();
  });

  it('the page body shows the booking and nothing of the family', () => {
    const html = partyBookingPageBody({
      parkName: 'ZZ TEST Park',
      parkAddress: null,
      bookingNumber: 'B-1042',
      eventDate: '2026-12-13',
      startTime: '15:00',
      packageName: 'Birthday Package',
      kids: 10,
      adults: 4,
      totalSatang: 1_690_000,
      paidSatang: 0,
      balanceSatang: 1_690_000,
      confirmed: false,
    });
    expect(html).toContain('Birthday booking');
    expect(html).toContain('Pending deposit');
    expect(html).not.toContain('<script');
  });
});

// --- Against a real database ------------------------------------------------------

const LINK_BASE = 'https://party.example.test';
const DATE = '2099-07-18';

let ctx: TestContext;
let central: string;
let reception: string;
const appTenant = newId();
const appCentral = newId();
let numberSeq = 4200;

async function booking(o: { phone: string | null; depositThb?: number; date?: string }) {
  const id = newId();
  await ctx.db.execute(sql`
    insert into otoapp.core_events (
      id, tenant_id, branch_id, event_type, title, event_date, start_time, end_time,
      total_value, prepayment_amount, child_name, parent_name, whatsapp_phone_e164, num_children, num_adults,
      status, booking_number, created_at, updated_at)
    values (
      ${id}, ${appTenant}, ${appCentral}, 'birthday', 'ZZ TEST booked at the till', ${o.date ?? DATE}, '14:00', '16:00',
      16900, ${o.depositThb ?? 0}, 'ZZ TEST Child', 'ZZ TEST Host', ${o.phone}, 10, 4,
      'upcoming', ${`B-${(numberSeq += 1)}`}, (now() at time zone 'UTC'), (now() at time zone 'UTC'))`);
  return id;
}

const prepare = (eventId: string) =>
  ctx.app.inject({
    method: 'POST',
    url: `/parties/${eventId}/booking-confirmation/sms/prepare`,
    headers: { cookie: reception, 'idempotency-key': newId() },
    payload: { branchId: central },
  });
const send = (eventId: string, fingerprint: string) =>
  ctx.app.inject({
    method: 'POST',
    url: `/parties/${eventId}/booking-confirmation/sms`,
    headers: { cookie: reception, 'idempotency-key': newId() },
    payload: { branchId: central, fingerprint },
  });
const okPrepare = async (eventId: string): Promise<PartySmsPreview> => {
  const res = await prepare(eventId);
  expect(res.statusCode, res.body).toBe(200);
  return PartySmsPreviewSchema.parse(res.json());
};
const smsRows = async (eventId: string) =>
  ctx.db.select().from(auditLog).where(and(eq(auditLog.action, PARTY_SMS_ACTION), eq(auditLog.entityId, eventId)));

beforeAll(async () => {
  ctx = await createTestContext({ otoapp: true, env: { PARTY_LINK_BASE: LINK_BASE } });
  central = await branchIdByCode(ctx.db, CENTRAL_BRANCH_CODE);
  reception = await signInAs(ctx.app, RECEPTION.phone, RECEPTION.password);
  await ctx.db.execute(sql`insert into otoapp.tenants (id, name, slug) values (${appTenant}, 'OTO', 'oto-1207-sms')`);
  await ctx.db.execute(sql`
    insert into otoapp.branches (id, tenant_id, name, address, core_branch_id)
    values (${appCentral}, ${appTenant}, 'ZZ TEST Central', 'Phuket', ${central})`);
}, 300_000);

afterAll(async () => {
  configureGuestSms({});
  await ctx?.close();
  await teardownAll();
});

describe('the confirmation by SMS from the till (SCRUM-1207)', () => {
  it('texts not switched on: prepare issues the link and shows the words, Send is refused with nothing recorded', async () => {
    configureGuestSms({});
    const eventId = await booking({ phone: '+66810004201', depositThb: 3000 });
    const p = await okPrepare(eventId);
    expect(p.link).toMatch(new RegExp(`^${LINK_BASE}/[2-9A-HJKMNP-Z]{7}$`));
    expect(p.text.endsWith(p.link!)).toBe(true);
    expect(p.text.length).toBeLessThanOrEqual(160);
    expect(isGsmPlain(p.text)).toBe(true);
    expect(p.canSend).toBe(false);
    expect(p.cannotSend?.code).toBe('SMS_NOT_SWITCHED_ON');
    expect(p.cannotSend?.message).toContain('Not sent: text messages are not switched on');
    // The same link on a second prepare.
    expect((await okPrepare(eventId)).link).toBe(p.link);
    const res = await send(eventId, p.fingerprint);
    expect(res.statusCode, res.body).toBe(409);
    expect(res.json().error.code).toBe('PARTY_CONFIRMATION_SMS_NOT_SWITCHED_ON');
    expect(await smsRows(eventId)).toHaveLength(0);
  });

  it('switched on: Send texts the shown words, records who, when, the last four and the provider id, never the number', async () => {
    const fetch = accepted();
    configureGuestSms({ ...twilio, fetch });
    const eventId = await booking({ phone: '+66810004202', depositThb: 3000 });
    const p = await okPrepare(eventId);
    expect(p.canSend).toBe(true);
    const res = await send(eventId, p.fingerprint);
    expect(res.statusCode, res.body).toBe(200);
    const answer = PartySmsSendAnswerSchema.parse(res.json());
    expect(answer.record.accepted).toBe(true);
    expect(answer.record.phoneEnding).toBe('4202');
    expect(fetch).toHaveBeenCalledTimes(1);
    const body = new URLSearchParams((fetch.mock.calls[0] as unknown as [string, RequestInit])[1].body as string);
    expect(body.get('Body')).toBe(p.text);
    const rows = await smsRows(eventId);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.after).toMatchObject({ accepted: true, providerMessageId: 'SMzztest0001', phoneEnding: '4202' });
    expect(JSON.stringify(rows[0]!.after)).not.toContain('66810004202');
    expect(res.body).not.toContain('66810004202');
  });

  it('a provider refusal is recorded on the party and answered as not accepted, with its code', async () => {
    configureGuestSms({ ...twilio, fetch: refused() });
    const eventId = await booking({ phone: '+66810004203' });
    const p = await okPrepare(eventId);
    const res = await send(eventId, p.fingerprint);
    expect(res.statusCode, res.body).toBe(200);
    const answer = PartySmsSendAnswerSchema.parse(res.json());
    expect(answer.record).toMatchObject({ accepted: false, refusal: '21211' });
    expect((await smsRows(eventId))[0]!.after).toMatchObject({ accepted: false, errorCode: '21211' });
  });

  it('a changed text is refused with nothing sent; a booking with no phone cannot be sent', async () => {
    const fetch = accepted();
    configureGuestSms({ ...twilio, fetch });
    const eventId = await booking({ phone: '+66810004204' });
    const res = await send(eventId, 'not-the-fingerprint');
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe('PARTY_CONFIRMATION_CHANGED');
    const none = await okPrepare(await booking({ phone: null }));
    expect(none.cannotSend?.code).toBe('NO_PHONE');
    expect(fetch).not.toHaveBeenCalled();
    configureGuestSms({});
  });
});

describe('the public booking page (SCRUM-1207)', () => {
  it('opens with no sign-in and shows the booking without the phone or any name', async () => {
    configureGuestSms({});
    const eventId = await booking({ phone: '+66810004205', depositThb: 3000 });
    const p = await okPrepare(eventId);
    const code = p.link!.slice(LINK_BASE.length + 1);
    const res = await ctx.app.inject({ method: 'GET', url: `/b/${code}` });
    expect(res.statusCode).toBe(200);
    expect(res.headers['x-robots-tag']).toContain('noindex');
    expect(res.headers['content-type']).toContain('text/html');
    const html = res.body;
    expect(html).toContain('Birthday booking');
    expect(html).toContain(`B-${numberSeq}`);
    expect(html).toContain('Confirmed');
    expect(html).toContain('16,900 THB');
    expect(html).toContain('3,000 THB');
    expect(html).toContain('13,900 THB');
    for (const secret of ['66810004205', '0810004205', 'ZZ TEST Host', 'ZZ TEST Child', '<script']) {
      expect(html, secret).not.toContain(secret);
    }
    // The short form on the link's own host, and only there.
    const short = await ctx.app.inject({ method: 'GET', url: `/${code}`, headers: { host: 'party.example.test' } });
    expect(short.statusCode).toBe(200);
    expect(short.body).toContain('Birthday booking');
    const elsewhere = await ctx.app.inject({ method: 'GET', url: `/${code}` });
    expect(elsewhere.statusCode).toBe(404);
  });

  it('an unknown or expired code answers a plain "no longer valid" page', async () => {
    const unknown = await ctx.app.inject({ method: 'GET', url: '/b/ZZZZZZZ' });
    expect(unknown.statusCode).toBe(404);
    expect(unknown.body).toContain('This link is no longer valid');
    const eventId = await booking({ phone: '+66810004206', date: '2020-01-01' });
    const p = await okPrepare(eventId);
    const code = p.link!.slice(LINK_BASE.length + 1);
    const expired = await ctx.app.inject({ method: 'GET', url: `/b/${code}` });
    expect(expired.statusCode).toBe(404);
    expect(expired.body).toContain('This link is no longer valid');
    const [n] = await ctx.db.select({ n: count() }).from(s.partyBookingLink).where(eq(s.partyBookingLink.code, code));
    expect(n!.n).toBe(1);
  });
});

describe('a cancelled party (SCRUM-1200)', () => {
  it('its link shows the "no longer valid" page, never "Confirmed", and its confirmation cannot be prepared or sent', async () => {
    const fetch = accepted();
    configureGuestSms({ ...twilio, fetch });
    const eventId = await booking({ phone: '+66810004207', depositThb: 2000 });
    const p = await okPrepare(eventId);
    const code = p.link!.slice(LINK_BASE.length + 1);
    await ctx.db.execute(sql`update otoapp.core_events set status = 'cancelled' where id = ${eventId}`);

    const page = await ctx.app.inject({ method: 'GET', url: `/b/${code}` });
    expect(page.statusCode).toBe(404);
    expect(page.body).toContain('This link is no longer valid');
    expect(page.body).not.toContain('Confirmed');

    const again = await prepare(eventId);
    expect(again.statusCode, again.body).toBe(409);
    expect(again.json().error.code).toBe('PARTY_CONFIRMATION_CANCELLED');
    const sent = await send(eventId, p.fingerprint);
    expect(sent.statusCode, sent.body).toBe(409);
    expect(sent.json().error.code).toBe('PARTY_CONFIRMATION_CANCELLED');
    expect(fetch).not.toHaveBeenCalled();
    expect(await smsRows(eventId)).toHaveLength(0);
    configureGuestSms({});
  });
});

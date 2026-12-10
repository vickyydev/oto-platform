import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditLog, branch, checkin, message, registration, station } from '@oto/db';
import { newId } from '@oto/shared';
import { configureGuestSms } from '../src/services/sms';
import { NOT_IN_CARE_REASON, NO_NUMBER_REASON, branchClock, pickupNoticeText } from '../src/services/pickup-notices';
import { firstName } from '../src/services/pos-messages';
import {
  CHALONG_MANAGER,
  RECEPTION,
  createTestContext,
  signInAs,
  takeStation,
  teardownAll,
  type TestContext,
} from './helpers';

/**
 * SCRUM-733 — PICKUP NOTICES FROM THE CHECK-IN BOARD: the prototype's two
 * Drop-Off texts, word for word, to the guardian of a child in Drop-Off or
 * Nanny care now, only through the check-and-send window's Send (the number
 * and the words it showed), filed and listed like the Messages tab's texts
 * with their honest state. The provider is stubbed: no real message.
 */

let ctx: TestContext;
let reception: string;
let chalong: string;
let operatorId: string;
let hktId: string;

const CONFIRMED_PHONE = '+66800000741';
const MEMBER_PHONE = '+66800000742';
const guestTwilio = { sender: 'twilio', from: 'OTOPARK', twilioAccountSid: 'ACzztest', twilioApiKeySid: 'SKzztest', twilioApiKeySecret: 'zz-test' };

const TZ = 'Asia/Bangkok';
const clockOf = (at: Date) => new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(at);

/** A stay at HKT Central, straight into the tables (the board's own flows are tested elsewhere). */
async function stay(over: {
  guardianPhone?: string | null;
  confirmed?: boolean;
  memberId?: string | null;
  childName?: string;
  service?: 'drop_off' | 'nanny';
  status?: 'in_park' | 'out';
  checkedInAt?: Date;
  bookedMinutes?: number | null;
  allergies?: string | null;
}): Promise<{ checkinId: string; registrationId: string; checkedInAt: Date }> {
  const registrationId = newId();
  const checkinId = newId();
  const checkedInAt = over.checkedInAt ?? new Date(Date.now() - 10 * 60_000);
  const phone = over.guardianPhone === undefined ? CONFIRMED_PHONE : over.guardianPhone;
  await ctx.db.insert(registration).values({
    id: registrationId,
    operatorId,
    branchId: hktId,
    memberId: over.memberId ?? null,
    guardianName: 'ZZ TEST Guardian',
    guardianPhone: phone,
    // No tick by default: since SCRUM-1018 the till's forms never record one.
    ...(over.confirmed === true && phone ? { contactConfirmedAt: new Date(), contactConfirmedBy: 'family' as const } : {}),
  });
  const out = over.status === 'out';
  await ctx.db.insert(checkin).values({
    id: checkinId,
    operatorId,
    branchId: hktId,
    registrationId,
    childName: over.childName ?? 'Mia ZZTESTSURNAME',
    childAgeYears: 5,
    allergies: over.allergies ?? 'ZZ TEST peanuts',
    service: over.service ?? 'drop_off',
    status: over.status ?? 'in_park',
    checkedInAt,
    bookedMinutes: over.bookedMinutes === undefined ? 120 : over.bookedMinutes,
    ...(out ? { checkedOutAt: new Date() } : {}),
  });
  return { checkinId, registrationId, checkedInAt };
}

const preview = (checkinId: string, cookie = reception) =>
  ctx.app.inject({ method: 'GET', url: `/pos-messages/pickup-notices/${checkinId}`, headers: { cookie } });
const send = (
  payload: { checkinId: string; notice: string; expectedPhone: string; expectedBody: string },
  cookie = reception,
  key = newId(),
) => ctx.app.inject({ method: 'POST', url: '/pos-messages/pickup-notices', headers: { cookie, 'idempotency-key': key }, payload });

/** The provider, stubbed: every number a text was handed to. */
function stubProvider(answer: () => Response = () => new Response('{"sid":"SMzztest741"}', { status: 201 })): string[] {
  const sentTo: string[] = [];
  configureGuestSms({
    ...guestTwilio,
    fetch: async (_url, init) => {
      sentTo.push(new URLSearchParams(String((init as RequestInit).body)).get('To') ?? '');
      return answer();
    },
  });
  return sentTo;
}

beforeAll(async () => {
  configureGuestSms({});
  ctx = await createTestContext();
  reception = await signInAs(ctx.app, RECEPTION.phone, RECEPTION.password);
  chalong = await signInAs(ctx.app, CHALONG_MANAGER.phone, CHALONG_MANAGER.password);
  const [hkt] = await ctx.db.select().from(branch).where(eq(branch.code, 'hkt-central'));
  hktId = hkt!.id;
  operatorId = hkt!.operatorId;
  const [till] = await ctx.db.select().from(station).where(and(eq(station.branchId, hktId), eq(station.codePrefix, 'T1')));
  await takeStation(ctx.app, reception, till!.id);
});

afterAll(async () => {
  configureGuestSms({});
  await ctx.close();
  await teardownAll();
});

describe('SCRUM-733 — the words', () => {
  it("are the prototype's two texts, the child's first name only, the end time on the branch's clock", () => {
    expect(pickupNoticeText('please_collect', { parentName: 'ZZ TEST Guardian', childName: 'Mia ZZTESTSURNAME' })).toBe(
      'Hi ZZ TEST Guardian, Mia is ready for pickup at reception.',
    );
    expect(pickupNoticeText('time_almost_up', { parentName: 'ZZ TEST Guardian', childName: 'Mia', time: '14:05' })).toBe(
      "Hi ZZ TEST Guardian, Mia's session ends at 14:05. Please head back to reception.",
    );
    expect(branchClock(new Date('2026-12-10T07:05:00.000Z'), TZ)).toBe('14:05');
    expect(branchClock(new Date('2026-12-10T17:00:00.000Z'), TZ)).toBe('00:00');
    expect(firstName('  Mia   Rose ZZ ')).toBe('Mia');
  });
});

describe('SCRUM-733 — what the board offers for a stay', () => {
  it('a child in Drop-Off care with a number on the form, no tick taken: both texts, to that number', async () => {
    const s = await stay({});
    const res = await preview(s.checkinId);
    expect(res.statusCode, res.body).toBe(200);
    const end = new Date(s.checkedInAt.getTime() + 120 * 60_000);
    expect(res.json()).toEqual({
      checkinId: s.checkinId,
      childName: 'Mia',
      guardianName: 'ZZ TEST Guardian',
      recipient: { phone: CONFIRMED_PHONE, source: 'drop_off_form' },
      endsAt: end.toISOString(),
      options: [
        { notice: 'please_collect', label: 'Please collect', body: 'Hi ZZ TEST Guardian, Mia is ready for pickup at reception.' },
        {
          notice: 'time_almost_up',
          label: 'Time almost up',
          body: `Hi ZZ TEST Guardian, Mia's session ends at ${clockOf(end)}. Please head back to reception.`,
        },
      ],
      reason: null,
    });
    // Nothing of the child beyond the first name.
    expect(res.body).not.toContain('ZZTESTSURNAME');
    expect(res.body).not.toContain('peanuts');
  });

  it('a Nanny stay with no booked time: only "Please collect"; a stay whose time is up: only "Please collect"', async () => {
    const open = await stay({ service: 'nanny', bookedMinutes: null });
    expect((await preview(open.checkinId)).json().options.map((o: { notice: string }) => o.notice)).toEqual(['please_collect']);
    const over = await stay({ checkedInAt: new Date(Date.now() - 3 * 3_600_000), bookedMinutes: 60 });
    expect((await preview(over.checkinId)).json().options.map((o: { notice: string }) => o.notice)).toEqual(['please_collect']);
  });

  it("no number on the form: the registered member's own number, and the window is told which; a form number wins over it", async () => {
    const made = await ctx.app.inject({
      method: 'POST',
      url: '/members',
      headers: { cookie: reception, 'idempotency-key': newId() },
      payload: { phone: '0800000742', nickname: 'ZZ TEST Member Guardian' },
    });
    expect(made.statusCode, made.body).toBe(200);
    const s = await stay({ guardianPhone: null, memberId: made.json().member.id });
    expect((await preview(s.checkinId)).json().recipient).toEqual({ phone: MEMBER_PHONE, source: 'registered_member' });
    // The number staff put on this stay's form is the one used, ticked or not, member or not.
    const both = await stay({ guardianPhone: '+66800000743', memberId: made.json().member.id });
    expect((await preview(both.checkinId)).json().recipient).toEqual({ phone: '+66800000743', source: 'drop_off_form' });
    const ticked = await stay({ guardianPhone: '+66800000743', confirmed: true, memberId: made.json().member.id });
    expect((await preview(ticked.checkinId)).json().recipient).toEqual({ phone: '+66800000743', source: 'drop_off_form' });
  });

  it('neither a number on the form nor a member: no notice, with the reason', async () => {
    const s = await stay({ guardianPhone: null });
    expect((await preview(s.checkinId)).json()).toMatchObject({ recipient: null, options: [], reason: NO_NUMBER_REASON });
  });

  it('a child already released offers no notice', async () => {
    const s = await stay({ status: 'out' });
    expect((await preview(s.checkinId)).json()).toMatchObject({ options: [], reason: NOT_IN_CARE_REASON });
  });

  it('is this branch only, and needs a session', async () => {
    const s = await stay({});
    expect([403, 404, 400]).toContain((await preview(s.checkinId, chalong)).statusCode);
    expect((await ctx.app.inject({ method: 'GET', url: `/pos-messages/pickup-notices/${s.checkinId}` })).statusCode).toBe(401);
    expect((await ctx.app.inject({ method: 'GET', url: '/pos-messages/pickup-notices' })).statusCode).toBe(401);
  });
});

describe('SCRUM-733 — sending a pickup notice', () => {
  it('switched off: filed, Not sent with the reason, listed with its kind and the first name, shown on the board', async () => {
    configureGuestSms({});
    const s = await stay({});
    const words = 'Hi ZZ TEST Guardian, Mia is ready for pickup at reception.';
    const res = await send({ checkinId: s.checkinId, notice: 'please_collect', expectedPhone: CONFIRMED_PHONE, expectedBody: words });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().message).toMatchObject({
      state: 'not_sent',
      kind: 'till',
      body: words,
      phone: CONFIRMED_PHONE,
      pickupNotice: { notice: 'please_collect', childName: 'Mia' },
    });
    expect(res.json().message.reason).toMatch(/not switched on/);
    const [trail] = await ctx.db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.action, 'pos.pickup_notice.send'), eq(auditLog.entityId, res.json().message.id)));
    expect(trail).toBeTruthy();
    expect(trail!.after).toMatchObject({ checkinId: s.checkinId, registrationId: s.registrationId, notice: 'please_collect', phoneSource: 'drop_off_form' });
    expect(JSON.stringify(trail!.after)).not.toContain(CONFIRMED_PHONE);
    expect(JSON.stringify(trail!.after)).not.toContain('Mia');

    const list = await ctx.app.inject({ method: 'GET', url: '/pos-messages', headers: { cookie: reception } });
    const row = list.json().messages.find((m: { id: string }) => m.id === res.json().message.id);
    expect(row).toMatchObject({ pickupNotice: { notice: 'please_collect', childName: 'Mia' }, state: 'not_sent' });
    expect(JSON.stringify(row)).not.toContain('ZZTESTSURNAME');

    const board = await ctx.app.inject({ method: 'GET', url: '/pos-messages/pickup-notices', headers: { cookie: reception } });
    expect(board.statusCode, board.body).toBe(200);
    expect(board.json().notices.find((n: { checkinId: string }) => n.checkinId === s.checkinId)).toMatchObject({
      notice: 'please_collect',
      state: 'not_sent',
    });
    expect(board.body).not.toContain(CONFIRMED_PHONE);
  });

  it('goes only to the number the window showed; accepted is Sent, refused is Not sent with the plain reason', async () => {
    const s = await stay({});
    const p = (await preview(s.checkinId)).json();
    const late = p.options.find((o: { notice: string }) => o.notice === 'time_almost_up');
    const sentTo = stubProvider();
    try {
      const ok = await send({ checkinId: s.checkinId, notice: 'time_almost_up', expectedPhone: '080 000 0741', expectedBody: late.body });
      expect(ok.statusCode, ok.body).toBe(200);
      expect(ok.json().message).toMatchObject({ state: 'sent', reason: null, pickupNotice: { notice: 'time_almost_up', childName: 'Mia' } });
      expect(sentTo).toEqual([CONFIRMED_PHONE]);
      const [stored] = await ctx.db.select().from(message).where(eq(message.id, ok.json().message.id));
      expect(stored).toMatchObject({ direction: 'outbound', authorKind: 'staff', providerStatus: 'sent', body: late.body });
    } finally {
      configureGuestSms({});
    }
    stubProvider(() => new Response('{"code":21612}', { status: 400 }));
    try {
      const refused = await send({ checkinId: s.checkinId, notice: 'please_collect', expectedPhone: CONFIRMED_PHONE, expectedBody: p.options[0].body });
      expect(refused.statusCode, refused.body).toBe(200);
      expect(refused.json().message).toMatchObject({ state: 'not_sent', reason: 'The sender name is not registered for Thailand yet.' });
      const board = await ctx.app.inject({ method: 'GET', url: '/pos-messages/pickup-notices', headers: { cookie: reception } });
      expect(board.json().notices.find((n: { checkinId: string }) => n.checkinId === s.checkinId)).toMatchObject({
        notice: 'please_collect',
        state: 'not_sent',
        reason: 'The sender name is not registered for Thailand yet.',
      });
    } finally {
      configureGuestSms({});
    }
  });

  it('a number or words that changed since the window opened: refused before the provider, nothing stored', async () => {
    const s = await stay({});
    const words = 'Hi ZZ TEST Guardian, Mia is ready for pickup at reception.';
    const sentTo = stubProvider();
    try {
      const wrongNumber = await send({ checkinId: s.checkinId, notice: 'please_collect', expectedPhone: '+66800000749', expectedBody: words });
      expect(wrongNumber.statusCode, wrongNumber.body).toBe(409);
      expect(wrongNumber.json().error.code).toBe('RECIPIENT_CHANGED');
      const otherWords = await send({ checkinId: s.checkinId, notice: 'please_collect', expectedPhone: CONFIRMED_PHONE, expectedBody: 'ZZ TEST anything else' });
      expect(otherWords.statusCode, otherWords.body).toBe(409);
      expect(otherWords.json().error.code).toBe('RECIPIENT_CHANGED');
      expect(sentTo).toEqual([]);
      expect(await ctx.db.select().from(message).where(eq(message.body, 'ZZ TEST anything else'))).toHaveLength(0);
    } finally {
      configureGuestSms({});
    }
  });

  it('a released child, a stay with no number and another branch: refused, never sent', async () => {
    const sentTo = stubProvider();
    try {
      const gone = await stay({ status: 'out' });
      const words = 'Hi ZZ TEST Guardian, Mia is ready for pickup at reception.';
      const released = await send({ checkinId: gone.checkinId, notice: 'please_collect', expectedPhone: CONFIRMED_PHONE, expectedBody: words });
      expect(released.statusCode, released.body).toBe(409);
      expect(released.json().error.code).toBe('STAY_ENDED');
      const none = await stay({ guardianPhone: null });
      const noNumber = await send({ checkinId: none.checkinId, notice: 'please_collect', expectedPhone: '+66800000745', expectedBody: words });
      expect(noNumber.statusCode, noNumber.body).toBe(409);
      expect(noNumber.json().error.code).toBe('NO_NUMBER');
      const here = await stay({});
      const elsewhere = await send({ checkinId: here.checkinId, notice: 'please_collect', expectedPhone: CONFIRMED_PHONE, expectedBody: words }, chalong);
      expect([400, 403, 409]).toContain(elsewhere.statusCode);
      expect(sentTo).toEqual([]);
    } finally {
      configureGuestSms({});
    }
  });

  it('one press is one text: the same Idempotency-Key answers the same message and sends once', async () => {
    const s = await stay({ childName: 'Noa ZZTESTONCE' });
    const words = 'Hi ZZ TEST Guardian, Noa is ready for pickup at reception.';
    const sentTo = stubProvider();
    try {
      const key = newId();
      const payload = { checkinId: s.checkinId, notice: 'please_collect', expectedPhone: CONFIRMED_PHONE, expectedBody: words };
      const first = await send(payload, reception, key);
      const second = await send(payload, reception, key);
      expect(first.statusCode, first.body).toBe(200);
      expect(second.statusCode, second.body).toBe(200);
      expect(second.json().message.id).toBe(first.json().message.id);
      expect(sentTo).toHaveLength(1);
      expect(await ctx.db.select().from(message).where(eq(message.body, words))).toHaveLength(1);
    } finally {
      configureGuestSms({});
    }
  });
});

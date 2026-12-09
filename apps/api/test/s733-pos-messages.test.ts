import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditLog, branch, member, message, station } from '@oto/db';
import { newId } from '@oto/shared';
import { configureGuestSms } from '../src/services/sms';
import { notSentReason, stateOf } from '../src/services/pos-messages';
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
 * SCRUM-733 — the till's Messages tab: the branch's till-made messages read
 * back from the Inbox's storage, and a new text to a registered member through
 * the guest sender, its state told honestly.
 */

let ctx: TestContext;
let reception: string;
let chalong: string;
let memberId: string;
const PHONE_LOCAL = '0810733001';
const PHONE = '+66810733001';
const guestTwilio = { sender: 'twilio', from: 'OTOPARK', twilioAccountSid: 'ACzztest', twilioApiKeySid: 'SKzztest', twilioApiKeySecret: 'zz-test' };

beforeAll(async () => {
  ctx = await createTestContext();
  reception = await signInAs(ctx.app, RECEPTION.phone, RECEPTION.password);
  chalong = await signInAs(ctx.app, CHALONG_MANAGER.phone, CHALONG_MANAGER.password);
  const [hkt] = await ctx.db.select().from(branch).where(eq(branch.code, 'hkt-central'));
  const [till] = await ctx.db.select().from(station).where(and(eq(station.branchId, hkt!.id), eq(station.codePrefix, 'T1')));
  await takeStation(ctx.app, reception, till!.id);
  const made = await ctx.app.inject({
    method: 'POST',
    url: '/members',
    headers: { cookie: reception },
    payload: { phone: PHONE_LOCAL, nickname: 'ZZ TEST Mali' },
  });
  expect(made.statusCode, made.body).toBe(200);
  memberId = made.json().member.id;
});

afterAll(async () => {
  configureGuestSms({});
  await ctx.close();
  await teardownAll();
});

const send = (body: string, cookie = reception, id = memberId) =>
  ctx.app.inject({ method: 'POST', url: '/pos-messages', headers: { cookie, 'idempotency-key': newId() }, payload: { memberId: id, body } });
const list = (query = '', cookie = reception) =>
  ctx.app.inject({ method: 'GET', url: `/pos-messages${query}`, headers: { cookie } });

describe('SCRUM-733 — states map honestly from the delivery record', () => {
  it('maps sent, delivered, failed and a mirrored notice with no record', () => {
    expect(stateOf({ providerStatus: 'sent', deliveredAt: null, error: null })).toEqual({ state: 'sent', reason: null });
    expect(stateOf({ providerStatus: 'delivered', deliveredAt: new Date(), error: null }).state).toBe('delivered');
    expect(stateOf({ providerStatus: 'sent', deliveredAt: new Date(), error: null }).state).toBe('delivered');
    expect(stateOf({ providerStatus: 'failed', deliveredAt: null, error: '21612' })).toEqual({
      state: 'not_sent',
      reason: 'The sender name is not registered for Thailand yet.',
    });
    expect(stateOf({ providerStatus: null, deliveredAt: null, error: null })).toEqual({ state: 'no_report', reason: null });
    expect(notSentReason('not_switched_on')).toMatch(/not switched on/);
    expect(notSentReason('99999')).toMatch(/code 99999/);
  });
});

describe('SCRUM-733 — a new text from the till', () => {
  it('is refused without a session, and for a number that is no member', async () => {
    const none = await ctx.app.inject({ method: 'GET', url: '/pos-messages' });
    expect(none.statusCode).toBe(401);
    const stranger = await send('Hello', reception, newId());
    expect(stranger.statusCode).toBe(404);
    expect(stranger.json().error.message).toMatch(/registered member/);
  });

  it('switched off: stored, and Not sent with the reason, never "sent"', async () => {
    configureGuestSms({});
    const res = await send('ZZ TEST one');
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().message).toMatchObject({ state: 'not_sent', kind: 'till', phone: PHONE, guestName: 'ZZ TEST Mali', body: 'ZZ TEST one' });
    expect(res.json().message.reason).toMatch(/not switched on/);
    expect(res.json().message.stationName).toBeTruthy();
    const [row] = await ctx.db.select().from(message).where(eq(message.id, res.json().message.id));
    expect(row).toMatchObject({ direction: 'outbound', authorKind: 'staff', providerStatus: 'failed', error: 'not_switched_on', source: 'channel' });
    const [trail] = await ctx.db.select().from(auditLog).where(and(eq(auditLog.action, 'pos.message.send'), eq(auditLog.entityId, row!.id)));
    expect(trail).toBeTruthy();
    expect(JSON.stringify(trail!.after)).not.toContain(PHONE);
  });

  it('accepted by the provider: Sent; refused: Not sent with the plain reason', async () => {
    configureGuestSms({ ...guestTwilio, fetch: async () => new Response('{"sid":"SMzztest733"}', { status: 201 }) });
    const ok = await send('ZZ TEST two');
    expect(ok.statusCode, ok.body).toBe(200);
    expect(ok.json().message).toMatchObject({ state: 'sent', reason: null });
    configureGuestSms({ ...guestTwilio, fetch: async () => new Response('{"code":21612}', { status: 400 }) });
    const refused = await send('ZZ TEST three');
    expect(refused.statusCode, refused.body).toBe(200);
    expect(refused.json().message).toMatchObject({ state: 'not_sent', reason: 'The sender name is not registered for Thailand yet.' });
    configureGuestSms({});
  });
});

describe('SCRUM-733 — the list', () => {
  it('reads this branch newest first, searches by name or number, and opens one guest oldest first', async () => {
    const all = await list();
    expect(all.statusCode, all.body).toBe(200);
    const bodies = all.json().messages.map((m: { body: string }) => m.body);
    expect(bodies.slice(0, 3)).toEqual(['ZZ TEST three', 'ZZ TEST two', 'ZZ TEST one']);
    for (const q of ['ZZ%20TEST%20Mali', PHONE_LOCAL, '0733001']) {
      const found = await list(`?q=${q}`);
      expect(found.json().messages.length, q).toBeGreaterThanOrEqual(3);
    }
    expect((await list('?q=nobody-zz')).json().messages).toEqual([]);
    const contactId = all.json().messages[0].contactId;
    const thread = await list(`?contactId=${contactId}`);
    expect(thread.json().messages.map((m: { body: string }) => m.body)).toEqual(['ZZ TEST one', 'ZZ TEST two', 'ZZ TEST three']);
    const paged = await list('?limit=1');
    expect(paged.json().messages).toHaveLength(1);
    expect(paged.json().nextCursor).toBeTruthy();
  });

  it('another branch never sees them', async () => {
    const other = await list('', chalong);
    expect([200, 403]).toContain(other.statusCode);
    if (other.statusCode === 200) {
      expect(other.json().messages.map((m: { body: string }) => m.body)).not.toContain('ZZ TEST one');
    }
  });
});

describe('SCRUM-733 — one press is one text', () => {
  it('the same Idempotency-Key answers the same message and sends once', async () => {
    let calls = 0;
    configureGuestSms({
      ...guestTwilio,
      fetch: async () => {
        calls += 1;
        return new Response('{"sid":"SMzztest733b"}', { status: 201 });
      },
    });
    try {
      const key = newId();
      const press = () =>
        ctx.app.inject({ method: 'POST', url: '/pos-messages', headers: { cookie: reception, 'idempotency-key': key }, payload: { memberId, body: 'ZZ TEST once' } });
      const first = await press();
      const second = await press();
      expect(first.statusCode, first.body).toBe(200);
      expect(second.statusCode, second.body).toBe(200);
      expect(second.json().message.id).toBe(first.json().message.id);
      expect(calls).toBe(1);
      const stored = await ctx.db.select().from(message).where(eq(message.body, 'ZZ TEST once'));
      expect(stored).toHaveLength(1);
    } finally {
      configureGuestSms({});
    }
  });
});

describe('SCRUM-733 — a member whose channel has no notice account', () => {
  it('a member who prefers Instagram is still filed (on WhatsApp), never sent and lost', async () => {
    await ctx.db.update(member).set({ preferredChannel: 'instagram' }).where(eq(member.id, memberId));
    try {
      configureGuestSms({});
      const res = await send('ZZ TEST insta');
      expect(res.statusCode, res.body).toBe(200);
      expect(res.json().message).toMatchObject({ state: 'not_sent', body: 'ZZ TEST insta' });
    } finally {
      await ctx.db.update(member).set({ preferredChannel: null }).where(eq(member.id, memberId));
    }
  });
});

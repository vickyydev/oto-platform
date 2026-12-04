import { eq } from 'drizzle-orm';
import { schema as s } from '@oto/db';
import { twilioSignature } from '@oto/messaging';
import { newId } from '@oto/shared';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { ADMIN, CENTRAL_BRANCH_CODE, OTO_OPERATOR_NAME, branchIdByCode, createTestContext,
  operatorIdByName, signInAs, teardownAll, type TestContext } from './helpers';

const ref = 'QA_CARE';
const sender = '+12025550160';
const guest = '+12025550161';
const origin = 'https://park.example';
const accountSid = 'AC' + '1'.repeat(32);
const contentSid = 'HX' + '2'.repeat(32);
const auth = 'local-fixture-only';
const registration = newId();
const templateId = newId();
const forms: URLSearchParams[] = [];
let ctx: TestContext;
let park: string, operatorId: string, cookie: string, channelId: string, thread: string;
const post = (path: string, payload: object) => ctx.app.inject({ method: 'POST', url: '/inbox/' + path,
  headers: { cookie, 'idempotency-key': newId() }, payload });
const reply = (payload: object) => post('conversations/' + thread + '/messages', payload);
const webhook = (path: string, values: Record<string, string>) => {
  const fields = Object.entries({ AccountSid: accountSid, ...values });
  return ctx.app.inject({ method: 'POST', url: path, payload: new URLSearchParams(fields).toString(),
    headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-twilio-signature': twilioSignature(auth, origin + path, fields) } });
};

beforeAll(async () => {
  vi.stubEnv('INBOX_TWILIO_ACCOUNT_SID_' + ref, accountSid);
  vi.stubEnv('INBOX_TWILIO_AUTH_TOKEN_' + ref, auth);
  vi.stubEnv('INBOX_TWILIO_CUSTOMER_SENDER_' + ref, sender);
  vi.stubEnv('INBOX_TWILIO_CHILD_CARE_CONTENT_SIDS_' + ref, contentSid);
  ctx = await createTestContext({ env: { INBOX_TWILIO_CUSTOMER_ENABLED: 'true', INBOX_TWILIO_PUBLIC_URL: origin } });
  cookie = await signInAs(ctx.app, ADMIN.phone, ADMIN.password);
  operatorId = await operatorIdByName(ctx.db, OTO_OPERATOR_NAME);
  park = await branchIdByCode(ctx.db, CENTRAL_BRANCH_CODE);
  const setup = await post('customer-senders', { branchId: park, credentialRef: ref, displayName: 'ZZ TEST Care WhatsApp' });
  expect(setup.statusCode).toBe(200);
  channelId = setup.json().id;
  await ctx.db.insert(s.registration).values({ id: registration, operatorId, branchId: park, guardianName: 'ZZ TEST Guardian',
    guardianPhone: guest, contactChannel: 'whatsapp', contactConfirmedAt: new Date(), contactConfirmedBy: 'family' });
  await ctx.db.insert(s.checkin).values({ id: newId(), operatorId, branchId: park, registrationId: registration,
    childName: 'ZZ TEST Child', childAgeYears: 7, service: 'drop_off' });
  await ctx.db.insert(s.template).values({ id: templateId, operatorId, branchId: park, channel: 'whatsapp',
    key: 'follow_up', language: 'en', body: 'Please return to reception at {{time}}.', approvalStatus: 'approved', providerTemplateName: contentSid });
  const context = await post('pos-context', { kind: 'dropoff', branchId: park, recordId: registration });
  expect(context.statusCode).toBe(200);
  thread = context.json().conversationId;
  vi.stubGlobal('fetch', async (url: string, init: { body: string }) => {
    expect(url).toBe('https://api.twilio.com/2010-04-01/Accounts/' + accountSid + '/Messages.json');
    const form = new URLSearchParams(init.body);
    forms.push(form);
    const sid = 'SM' + String(forms.length).padStart(32, '0');
    const cb = new URL(form.get('StatusCallback')!);
    const status = await webhook(cb.pathname + cb.search, { From: 'whatsapp:' + sender, To: 'whatsapp:' + guest,
      MessageStatus: 'delivered', MessageSid: sid });
    expect(status.statusCode).toBe(200);
    return new Response(JSON.stringify({ sid, status: 'queued' }), { status: 201 });
  });
}, 180_000);

afterAll(async () => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); await ctx?.close(); await teardownAll(); });

it('sends an explicitly permitted care template once and retains a delivery callback that beats the send response', async () => {
  expect((await reply({ text: 'ZZ TEST first contact' })).statusCode).toBe(409);
  expect(forms).toHaveLength(0);
  const id = newId();
  const body = { id, templateId, variables: { time: '12:00' } };
  const result = await reply(body);
  expect(result.statusCode).toBe(200);
  expect(result.json().message.providerStatus).toBe('delivered');
  expect((await reply(body)).statusCode).toBe(200);
  expect(forms).toHaveLength(1);
  expect(forms[0]?.get('ContentSid')).toBe(contentSid);
  expect(forms[0]?.get('ContentVariables')).toBe('{"1":"12:00"}');
  expect(forms[0]?.get('Body')).toBeNull();
  const [row] = await ctx.db.select().from(s.message).where(eq(s.message.id, id));
  expect(row?.externalMessageId).toBe('SM' + '1'.padStart(32, '0'));
});

it('refuses another Content SID, opens ordinary replies on signed inbound and stops them on opt-out', async () => {
  const count = forms.length;
  await ctx.db.update(s.template).set({ providerTemplateName: 'HX' + '3'.repeat(32) }).where(eq(s.template.id, templateId));
  expect((await reply({ templateId, variables: { time: '12:00' } })).statusCode).toBe(409);
  const path = '/webhooks/inbox/twilio/' + channelId;
  const inbound = (digit: string, body: string) => webhook(path, { From: 'whatsapp:' + guest, To: 'whatsapp:' + sender,
    Body: body, MessageSid: 'SM' + digit.repeat(32), NumMedia: '0' });
  expect((await inbound('5', 'What time?')).statusCode).toBe(200);
  expect((await reply({ text: 'ZZ TEST Noon' })).statusCode).toBe(200);
  expect(forms.at(-1)?.get('Body')).toBe('ZZ TEST Noon');
  expect((await inbound('6', 'STOP')).statusCode).toBe(200);
  expect((await reply({ text: 'ZZ TEST Blocked' })).statusCode).toBe(409);
  expect(forms).toHaveLength(count + 1);
});

it('keeps an unanswered send unconfirmed and reconciles a late signed receipt without resending', async () => {
  const path = '/webhooks/inbox/twilio/' + channelId;
  await webhook(path, { From: 'whatsapp:' + guest, To: 'whatsapp:' + sender, Body: 'START', MessageSid: 'SM' + '7'.repeat(32) });
  const lost = vi.fn().mockRejectedValue(new TypeError('Connection lost after request'));
  vi.stubGlobal('fetch', lost);
  const id = newId(), payload = { id, text: 'ZZ TEST collection desk' };
  expect((await reply(payload)).json().message.providerStatus).toBe('unconfirmed');
  expect((await reply(payload)).json().message.providerStatus).toBe('unconfirmed');
  expect(lost).toHaveBeenCalledTimes(1);
  const receipt = await webhook(path + '?message=' + id, { From: 'whatsapp:' + sender, To: 'whatsapp:' + guest,
    MessageStatus: 'read', MessageSid: 'SM' + '8'.repeat(32) });
  expect(receipt.statusCode).toBe(200);
  expect((await reply(payload)).json().message.providerStatus).toBe('read');
  expect(lost).toHaveBeenCalledTimes(1);
});

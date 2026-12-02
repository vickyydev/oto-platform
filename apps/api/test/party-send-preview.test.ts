import { and, asc, count, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditLog, otoappUsers, partyDepositRequest, paymentAttempt, schema as s } from '@oto/db';
import { PartyDepositActionAnswerSchema, PartyMessageAnswerSchema, PartySendPreviewSchema, newId, type PartySendPreview } from '@oto/shared';
import { otoAppProvisionKeyDigest } from '../src/lib/otoapp-provision-keys';
import { PAYMENT_LINK_PLACEHOLDER_WORDS } from '../src/services/party-send-preview';
import {
  CENTRAL_BRANCH_CODE,
  RECEPTION,
  SECOND_OPERATOR_NAME,
  branchIdByCode,
  createTestContext,
  operatorIdByName,
  teardownAll,
  type TestContext,
} from './helpers';

/**
 * SCRUM-1116 — WHAT A SEND TO A FAMILY WILL SAY, AND TO WHOM, BEFORE IT IS SENT.
 *
 * Each of the OTO App's sends from the BEO (the parent's menu link, a deposit
 * asked by payment link, the link sent again, Cancel request) has a preview
 * beside it on the platform, answered by the code that sends. Held here
 * against a real database with the OTO App's tables and the inbox simulator
 * standing in for WhatsApp:
 *
 *   - the previews are the key's, as the sends are: no key 401; another
 *     operator's key does not find the party;
 *   - each preview is what its send then posts: the same thread and contact,
 *     the same words in the same language (a new request's link and its end
 *     marked, since only the send mints them; Resend's words whole);
 *   - a preview writes nothing: no request, no attempt, no line, no pill, no
 *     audit row;
 *   - the send's refusals in the send's words: no linked chat, a request
 *     already open, a request no longer open;
 *   - the fingerprint stands while nothing changed, and moves when the chat,
 *     its language or the amount does.
 *
 * EVERY CREDENTIAL HERE IS MINTED IN THIS PROCESS; every person and party is a
 * ZZ TEST fixture.
 */

const KEY = 'zz-test-private-send-preview-key-1116';
const OTHER_KEY = 'zz-test-other-operator-send-preview-key-1116';
const PARTY_DAY = '2026-11-18';
const THB_3000 = 300_000;
const INBOX_SECRET = 'zz-test-inbox-simulator-secret-1116-0123456789';

let ctx: TestContext;
let operatorId: string;
let otherOperatorId: string;
let central: string;
let appTenant: string;
let appPark: string;
let presser: string;
let channelAccountId: string;
let phoneSeq = 0;

const headersOf = (key: string | null, idem: string | null = null) => ({
  ...(key === null ? {} : { authorization: `Bearer ${key}` }),
  ...(idem === null ? {} : { 'idempotency-key': idem }),
});

const previewMenu = (eventId: string, link: string, key: string | null = KEY) =>
  ctx.app.inject({ method: 'POST', url: `/otoapp/parties/${eventId}/menu-link/preview`, headers: headersOf(key), payload: { link } });
const previewRequest = (eventId: string, body: Record<string, unknown>, key: string | null = KEY) =>
  ctx.app.inject({ method: 'POST', url: `/otoapp/parties/${eventId}/deposit-request/preview`, headers: headersOf(key), payload: body });
const previewAction = (eventId: string, requestId: string, what: 'resend' | 'cancel', key: string | null = KEY) =>
  ctx.app.inject({ method: 'GET', url: `/otoapp/parties/${eventId}/deposit-request/${requestId}/${what}/preview`, headers: headersOf(key) });

const sendMenu = (eventId: string, link: string) =>
  ctx.app.inject({ method: 'POST', url: `/otoapp/parties/${eventId}/menu-link`, headers: headersOf(KEY, newId()), payload: { link, actorAppUserId: presser } });
const sendRequest = (eventId: string, amountSatang = THB_3000) =>
  ctx.app.inject({ method: 'POST', url: `/otoapp/parties/${eventId}/deposit-request`, headers: headersOf(KEY, newId()), payload: { amountSatang, actorAppUserId: presser } });
const sendAction = (eventId: string, requestId: string, what: 'resend' | 'cancel') =>
  ctx.app.inject({
    method: 'POST',
    url: `/otoapp/parties/${eventId}/deposit-request/${requestId}/${what}`,
    headers: headersOf(KEY, newId()),
    payload: { actorAppUserId: presser },
  });

const ok = (res: { statusCode: number; body: string; json: () => unknown }): PartySendPreview => {
  expect(res.statusCode, res.body).toBe(200);
  return PartySendPreviewSchema.parse(res.json());
};

/** A family's thread on the simulated WhatsApp number, in its language, as the webhook makes it. */
async function newThread(language: 'en' | 'th' | 'ru'): Promise<{ conversationId: string; from: string; name: string }> {
  phoneSeq += 1;
  const [row] = await ctx.db.select().from(s.channelAccount).where(eq(s.channelAccount.id, channelAccountId)).limit(1);
  const sim = ctx.app.inboxChannels.simulatorFor({ ...row! });
  if (!sim) throw new Error('inbox simulator off');
  const from = `6681000${String(9100 + phoneSeq)}`;
  const name = `ZZ TEST Preview Family ${phoneSeq}`;
  const played = sim.inbound({
    from,
    name,
    text: language === 'th' ? 'สวัสดีค่ะ อยากจองปาร์ตี้วันเกิดค่ะ' : 'Hi! A birthday party please',
    hint: { category: 'birthdays', language },
  });
  const res = await ctx.app.inject({
    method: 'POST',
    url: `/webhooks/inbox/${channelAccountId}`,
    headers: played.webhook.headers as Record<string, string>,
    payload: played.webhook.rawBody as string,
  });
  expect(res.json().outcome).toBe('processed');
  const [m] = await ctx.db
    .select({ conversationId: s.message.conversationId })
    .from(s.message)
    .where(and(eq(s.message.channelAccountId, channelAccountId), eq(s.message.externalMessageId, played.externalMessageId)))
    .limit(1);
  return { conversationId: m!.conversationId, from, name };
}

/** A birthday in the OTO App at the linked park, linked to a thread both ways (or to none). */
async function party(o: { language?: 'en' | 'th'; link?: boolean } = {}) {
  const eventId = newId();
  const thread = o.link === false ? null : await newThread(o.language ?? 'en');
  await ctx.db.execute(sql`
    insert into otoapp.core_events (
      id, tenant_id, branch_id, event_type, title, event_date, start_time, end_time,
      num_children, num_adults, location_text, status, inbox_conversation_id, created_at, updated_at)
    values (
      ${eventId}, ${appTenant}, ${appPark}, 'birthday', 'ZZ TEST preview party 1116', ${PARTY_DAY}, '13:00', '16:00',
      10, 4, 'Party room 1', 'upcoming', ${thread?.conversationId ?? null}, now() at time zone 'UTC', now() at time zone 'UTC')`);
  if (thread) await ctx.db.update(s.conversation).set({ eventOrderRef: eventId }).where(eq(s.conversation.id, thread.conversationId));
  return { eventId, thread };
}

async function linesOf(conversationId: string) {
  return ctx.db
    .select()
    .from(s.message)
    .where(and(eq(s.message.conversationId, conversationId), eq(s.message.authorKind, 'ai')))
    .orderBy(asc(s.message.createdAt), asc(s.message.id));
}

/**
 * Every row a send would write for the party and its chat, counted: requests,
 * attempts, lines, pills, and the audit rows a party send or a payment writes.
 */
async function written(eventId: string, conversationId: string) {
  const n = async (q: Promise<Array<{ n: number }>>) => (await q)[0]!.n;
  return {
    requests: await n(ctx.db.select({ n: count() }).from(partyDepositRequest).where(eq(partyDepositRequest.otoappEventId, eventId))),
    attempts: await n(ctx.db.select({ n: count() }).from(paymentAttempt)),
    messages: await n(ctx.db.select({ n: count() }).from(s.message).where(eq(s.message.conversationId, conversationId))),
    pills: await n(ctx.db.select({ n: count() }).from(s.inboxEvent).where(eq(s.inboxEvent.conversationId, conversationId))),
    audits: await n(ctx.db.select({ n: count() }).from(auditLog).where(sql`${auditLog.action} like 'party%' or ${auditLog.action} like 'payment%'`)),
  };
}

/** The words with each placeholder as a pattern: what the send filled in its place is captured. */
const patternOf = (text: string) =>
  new RegExp(`^${text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\\\{\\\{(link|validUntil)\\\}\\\}/g, '(.+?)')}$`, 's');

beforeAll(async () => {
  const env: Record<string, string> = {
    PROCESS_ROLES: 'api,jobs',
    PGW_PROVIDER: 'simulator',
    PAYMENTS_SIMULATOR: 'on',
    PGW_MERCHANT_ID: 'OTOTESTMERCHANT',
    PGW_SECRET_KEY: 'zz-test-gateway-secret-1116-0123456789abcdef',
    PGW_WEBHOOK_SECRET: 'a-path-filter-not-a-credential',
    PGW_BACKEND_RETURN_URL: 'https://api.zz-test.example/webhooks/2c2p/payment?t=a-path-filter-not-a-credential',
    INBOX_SIMULATOR: 'on',
    INBOX_SIMULATOR_SECRET: INBOX_SECRET,
  };
  ctx = await createTestContext({ otoapp: true, env });
  operatorId = await operatorIdByName(ctx.db, 'OTO');
  otherOperatorId = await operatorIdByName(ctx.db, SECOND_OPERATOR_NAME);
  central = await branchIdByCode(ctx.db, CENTRAL_BRANCH_CODE);
  env.OTOAPP_PROVISION_KEYS = `${operatorId}:${otoAppProvisionKeyDigest(KEY)},${otherOperatorId}:${otoAppProvisionKeyDigest(OTHER_KEY)}`;
  await ctx.restart();
  const [rec] = await ctx.db.select({ id: s.account.id }).from(s.account).where(eq(s.account.phone, RECEPTION.phone)).limit(1);

  appTenant = newId();
  appPark = newId();
  await ctx.db.execute(sql`insert into otoapp.tenants (id, name, slug) values (${appTenant}, 'ZZ TEST 1116', ${`zz-1116-${appTenant}`})`);
  await ctx.db.execute(sql`
    insert into otoapp.branches (id, tenant_id, name, address, core_branch_id)
    values (${appPark}, ${appTenant}, 'ZZ TEST 1116 park', 'Phuket', ${central})`);
  presser = newId();
  await ctx.db.insert(otoappUsers).values({
    id: presser,
    email: `zz-1116-${presser}@example.test`,
    password: 'not-a-real-hash',
    fullName: 'ZZ TEST 1116 manager',
    role: 'manager',
    isActive: true,
    mustChangePassword: false,
    platformUserId: rec!.id,
  });

  channelAccountId = newId();
  await ctx.db.insert(s.channelAccount).values({
    id: channelAccountId,
    operatorId,
    branchId: central,
    channel: 'whatsapp',
    provider: 'simulator',
    externalId: 'preview-wa-central-1116',
    displayName: 'ZZ TEST Preview WhatsApp',
    defaultCategory: 'general',
    canReply: true,
    status: 'active',
  });
}, 300_000);

afterAll(async () => {
  await ctx?.close();
  await teardownAll();
});

describe('the previews are the OTO App server’s, by its key, as the sends are', () => {
  it('no key: 401 on every preview; another operator’s key does not find the party', async () => {
    const { eventId } = await party();
    expect((await previewMenu(eventId, 'https://app.zz-test.example/menu-select/tok', null)).statusCode).toBe(401);
    expect((await previewRequest(eventId, { amountSatang: THB_3000 }, null)).statusCode).toBe(401);
    expect((await previewAction(eventId, newId(), 'resend', null)).statusCode).toBe(401);
    expect((await previewAction(eventId, newId(), 'cancel', 'zz-not-a-key')).statusCode).toBe(401);
    const theirs = await previewRequest(eventId, { amountSatang: THB_3000 }, OTHER_KEY);
    expect(theirs.statusCode, theirs.body).toBe(404);
    expect(theirs.json().error.message).toBe('Party not found');
    expect((await previewMenu(eventId, 'https://app.zz-test.example/menu-select/tok', OTHER_KEY)).statusCode).toBe(404);
    expect((await previewRequest(eventId, { amountSatang: 0 })).statusCode).toBe(400);
    expect((await previewRequest(eventId, { amountSatang: THB_3000, extra: 1 })).statusCode).toBe(400);
  });
});

describe('each preview is what its send then posts, and writes nothing', () => {
  it('the menu link: the same thread, contact and words; the handle never more than its last four', async () => {
    const { eventId, thread } = await party();
    const link = 'https://app.zz-test.example/menu-select/zz-token-1116';
    const before = await written(eventId, thread!.conversationId);
    const preview = ok(await previewMenu(eventId, link));
    expect(await written(eventId, thread!.conversationId), 'the preview wrote nothing').toEqual(before);
    expect(preview).toMatchObject({ action: 'menu_link', eventId, amountSatang: null, requestId: null });
    expect(preview.recipient).toEqual({
      conversationId: thread!.conversationId,
      name: thread!.name,
      channel: 'whatsapp',
      channelName: 'WhatsApp',
      handleEnding: thread!.from.slice(-4),
    });
    expect(JSON.stringify(preview)).not.toContain(thread!.from.slice(0, -4));
    expect(preview.message).toMatchObject({ language: 'en', templateKey: 'party_menu_link', placeholders: [] });
    expect(preview.message!.text).toContain(link);
    expect(preview.message!.text).toContain('Wednesday 18 November 2026');

    const sent = await sendMenu(eventId, link);
    expect(sent.statusCode, sent.body).toBe(200);
    const answer = PartyMessageAnswerSchema.parse(sent.json());
    expect(answer.conversationId).toBe(preview.recipient.conversationId);
    const lines = await linesOf(thread!.conversationId);
    expect(lines).toHaveLength(1);
    expect(lines[0]!.body).toBe(preview.message!.text);
    expect(lines[0]!.bodyLanguage).toBe(preview.message!.language);
  });

  it('a chat whose shown name is the number itself: the window gets no name and never the number, only its last four', async () => {
    const { eventId, thread } = await party();
    const [row] = await ctx.db.select({ contactId: s.conversation.contactId }).from(s.conversation).where(eq(s.conversation.id, thread!.conversationId)).limit(1);
    const spaced = `+${thread!.from.slice(0, 2)} ${thread!.from.slice(2, 4)} ${thread!.from.slice(4, 7)} ${thread!.from.slice(7)}`;
    await ctx.db.update(s.contact).set({ displayName: spaced }).where(eq(s.contact.id, row!.contactId));
    const asNumber = ok(await previewMenu(eventId, 'https://app.zz-test.example/menu-select/zz-token-1116-n'));
    expect(asNumber.recipient.name).toBeNull();
    expect(asNumber.recipient.handleEnding).toBe(thread!.from.slice(-4));
    expect(JSON.stringify(asNumber)).not.toContain(thread!.from.slice(0, -4));
    expect(JSON.stringify(asNumber)).not.toContain(spaced.slice(0, -4));
    await ctx.db.update(s.contact).set({ displayName: `ZZ TEST Family ${spaced}` }).where(eq(s.contact.id, row!.contactId));
    const withNumber = ok(await previewMenu(eventId, 'https://app.zz-test.example/menu-select/zz-token-1116-n'));
    expect(withNumber.recipient.name).toBe(`ZZ TEST Family …${thread!.from.slice(-4)}`);
    // The recipient's words changed, not who it is: the fingerprint stands.
    expect(withNumber.fingerprint).toBe(asNumber.fingerprint);
  });

  it('a deposit asked: the line the send posts, the link and its end marked; nothing minted by the preview', async () => {
    const { eventId, thread } = await party();
    const before = await written(eventId, thread!.conversationId);
    const preview = ok(await previewRequest(eventId, { amountSatang: THB_3000, conversationId: thread!.conversationId }));
    expect(await written(eventId, thread!.conversationId), 'no request, attempt, line, pill or audit row').toEqual(before);
    expect(preview).toMatchObject({ action: 'deposit_request', eventId, amountSatang: THB_3000, requestId: null });
    expect(preview.recipient.conversationId).toBe(thread!.conversationId);
    expect(preview.message!.text).toContain('{{link}}');
    expect(preview.message!.text).toContain('{{validUntil}}');
    expect(preview.message!.text).toContain('฿3,000');
    expect(preview.message!.placeholders.map((p) => p.name).sort()).toEqual(['link', 'validUntil']);
    expect(preview.message!.placeholders.find((p) => p.name === 'link')!.words).toBe(PAYMENT_LINK_PLACEHOLDER_WORDS);

    const sent = await sendRequest(eventId);
    expect(sent.statusCode, sent.body).toBe(200);
    const made = PartyDepositActionAnswerSchema.parse(sent.json());
    expect(made.request.conversationId).toBe(preview.recipient.conversationId);
    const [line] = await linesOf(thread!.conversationId);
    const filled = patternOf(preview.message!.text).exec(line!.body ?? '');
    expect(filled, `the line is the preview's words with the link and its end filled: ${line!.body}`).not.toBeNull();
    expect(filled![1]).toBe(made.request.paymentLink);
    expect(line!.bodyLanguage).toBe(preview.message!.language);
  });

  it('a Thai family’s deposit: the preview is in Thai, as the line is', async () => {
    const { eventId, thread } = await party({ language: 'th' });
    const preview = ok(await previewRequest(eventId, { amountSatang: THB_3000 }));
    expect(preview.message!.language).toBe('th');
    expect(await sendRequest(eventId)).toMatchObject({ statusCode: 200 });
    const [line] = await linesOf(thread!.conversationId);
    expect(line!.bodyLanguage).toBe('th');
    expect(patternOf(preview.message!.text).test(line!.body ?? '')).toBe(true);
  });

  it('Resend: the request’s own line as it goes again, whole; Cancel: nothing is said to the family', async () => {
    const { eventId, thread } = await party();
    const made = PartyDepositActionAnswerSchema.parse((await sendRequest(eventId)).json());
    const [first] = await linesOf(thread!.conversationId);
    const before = await written(eventId, thread!.conversationId);
    const resend = ok(await previewAction(eventId, made.request.id, 'resend'));
    const cancel = ok(await previewAction(eventId, made.request.id, 'cancel'));
    expect(await written(eventId, thread!.conversationId), 'the previews wrote nothing').toEqual(before);
    expect(resend).toMatchObject({ action: 'deposit_resend', amountSatang: THB_3000, requestId: made.request.id });
    expect(resend.message!.placeholders).toEqual([]);
    expect(resend.message!.text).toBe(first!.body);
    expect(resend.message!.text).toContain(made.request.paymentLink!);

    expect((await sendAction(eventId, made.request.id, 'resend')).statusCode).toBe(200);
    const lines = await linesOf(thread!.conversationId);
    expect(lines).toHaveLength(2);
    expect(lines[1]!.body).toBe(resend.message!.text);

    expect(cancel).toMatchObject({ action: 'deposit_cancel', message: null, amountSatang: THB_3000, requestId: made.request.id });
    expect(cancel.recipient.conversationId).toBe(thread!.conversationId);
    expect((await sendAction(eventId, made.request.id, 'cancel')).statusCode).toBe(200);
    expect(await linesOf(thread!.conversationId), 'the cancel posted nothing, as its preview said').toHaveLength(2);
  });
});

describe('the send’s refusals, in the send’s words', () => {
  it('no linked chat; a request already open; a request no longer open', async () => {
    const alone = await party({ link: false });
    const noChat = await previewRequest(alone.eventId, { amountSatang: THB_3000 });
    expect(noChat.statusCode).toBe(409);
    expect(noChat.json().error.code).toBe('PARTY_NO_CONVERSATION');
    expect((await previewMenu(alone.eventId, 'https://app.zz-test.example/menu-select/tok')).json().error.code).toBe('PARTY_NO_CONVERSATION');

    const { eventId } = await party();
    const made = PartyDepositActionAnswerSchema.parse((await sendRequest(eventId)).json());
    const open = await previewRequest(eventId, { amountSatang: THB_3000 });
    expect(open.statusCode).toBe(409);
    expect(open.json().error.code).toBe('DEPOSIT_REQUEST_OPEN');
    expect((await sendAction(eventId, made.request.id, 'cancel')).statusCode).toBe(200);
    for (const what of ['resend', 'cancel'] as const) {
      const closed = await previewAction(eventId, made.request.id, what);
      expect(closed.statusCode, what).toBe(409);
      expect(closed.json().error.code, what).toBe('DEPOSIT_REQUEST_NOT_OPEN');
    }
    expect((await previewAction(eventId, newId(), 'resend')).statusCode).toBe(404);
  });
});

describe('the fingerprint: steady while nothing changed, moved when the chat, its language or the amount did', () => {
  it('holds and moves', async () => {
    const { eventId, thread } = await party();
    const a = ok(await previewRequest(eventId, { amountSatang: THB_3000 }));
    expect(ok(await previewRequest(eventId, { amountSatang: THB_3000 })).fingerprint).toBe(a.fingerprint);
    expect(ok(await previewRequest(eventId, { amountSatang: 350_000 })).fingerprint).not.toBe(a.fingerprint);

    const link = 'https://app.zz-test.example/menu-select/zz-token-1116-b';
    const m = ok(await previewMenu(eventId, link));
    expect(ok(await previewMenu(eventId, link)).fingerprint).toBe(m.fingerprint);
    // The thread's language changes: the words change, and so does the fingerprint.
    await ctx.db.update(s.conversation).set({ language: 'th' }).where(eq(s.conversation.id, thread!.conversationId));
    const thai = ok(await previewMenu(eventId, link));
    expect(thai.message!.language).toBe('th');
    expect(thai.fingerprint).not.toBe(m.fingerprint);
    // Another family's chat is linked to the party: the recipient changes.
    const other = await newThread('th');
    await ctx.db.update(s.conversation).set({ eventOrderRef: null }).where(eq(s.conversation.id, thread!.conversationId));
    await ctx.db.update(s.conversation).set({ eventOrderRef: eventId }).where(eq(s.conversation.id, other.conversationId));
    const relinked = ok(await previewMenu(eventId, link));
    expect(relinked.recipient.conversationId).toBe(other.conversationId);
    expect(relinked.recipient.name).toBe(other.name);
    expect(relinked.fingerprint).not.toBe(thai.fingerprint);
  });
});

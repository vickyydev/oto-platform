import { and, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { schema as s } from '@oto/db';
import { twilioServiceConsent } from '../src/services/inbox/customer-reply-consent';
import { inboxMe } from '../src/services/inbox/read';
import { viewerScopeOf } from '../src/services/inbox/read-visibility';
import type { EffectivePermission } from '../src/services/permissions';
import { newId } from '@oto/shared';
import { ADMIN, CENTRAL_BRANCH_CODE, CHALONG_BRANCH_CODE, OTO_OPERATOR_NAME, RECEPTION, SECOND_OPERATOR_ADMIN,
  branchIdByCode, createTestContext, operatorIdByName, signInAs, teardownAll, type TestContext } from './helpers';

// Reserved fictional NANP numbers. The test substitutes an in-process simulator for the transport.
const guardian = '+12025550141', sender = '+12025550142';
const ref = 'QA_POS_HANDOFF';
const event = newId(), registrationId = newId();
let ctx: TestContext, operatorId: string, park: string, other: string, channelId: string;
let admin: string, cashier: string, otherAdmin: string;

const post = (path: string, cookie: string, payload: object, key = newId()) =>
  ctx.app.inject({ method: 'POST', url: '/inbox/' + path, headers: { cookie, 'idempotency-key': key }, payload });
const source = (kind: 'dropoff' | 'party') => ({ kind, branchId: park, recordId: kind === 'dropoff' ? registrationId : event });
const setup = (cookie: string, branchId: string, key = newId()) => post('customer-senders', cookie, { branchId, credentialRef: ref, displayName: 'ZZ TEST customer desk' }, key);

beforeAll(async () => {
  vi.stubEnv('INBOX_TWILIO_CUSTOMER_SENDER_' + ref, sender);
  ctx = await createTestContext({ otoapp: true, env: { INBOX_SIMULATOR: 'on', INBOX_SIMULATOR_SECRET: 'local-only-inbox-handoff' } });
  operatorId = await operatorIdByName(ctx.db, OTO_OPERATOR_NAME);
  park = await branchIdByCode(ctx.db, CENTRAL_BRANCH_CODE);
  other = await branchIdByCode(ctx.db, CHALONG_BRANCH_CODE);
  admin = await signInAs(ctx.app, ADMIN.phone, ADMIN.password);
  cashier = await signInAs(ctx.app, RECEPTION.phone, RECEPTION.password);
  otherAdmin = await signInAs(ctx.app, SECOND_OPERATOR_ADMIN.phone, SECOND_OPERATOR_ADMIN.password);
  const transport = ctx.app.inboxChannels.forAccount({ id: newId(), credentialRef: null,
    provider: 'simulator', channel: 'whatsapp', externalId: 'ZZ TEST inbound', displayName: 'ZZ TEST simulator' });
  expect(transport.ok).toBe(true);
  vi.spyOn(ctx.app.inboxChannels, 'forAccount').mockImplementation(row =>
    row.credentialRef === ref && row.externalId === sender ? transport : { ok: false, code: 'CHANNEL_NOT_CONNECTED', reason: 'No QA adapter' });
  const provisioned = await setup(admin, park);
  expect(provisioned.statusCode).toBe(200);
  channelId = provisioned.json().id;
  await ctx.db.insert(s.registration).values({ id: registrationId, operatorId, branchId: park,
    guardianName: 'ZZ TEST Guardian', guardianPhone: guardian, contactChannel: 'whatsapp' });
  await ctx.db.insert(s.checkin).values({ id: newId(), operatorId, branchId: park, registrationId,
    childName: 'ZZ TEST Child', childAgeYears: 7, service: 'drop_off' });
  const tenant = newId(), hrPark = newId();
  await ctx.db.execute(sql`insert into otoapp.tenants (id,name,slug) values (${tenant},'ZZ TEST Handoff',${tenant})`);
  await ctx.db.execute(sql`insert into otoapp.branches (id,tenant_id,name,address,core_branch_id)
    values (${hrPark},${tenant},'ZZ TEST Handoff park','Test',${park})`);
  await ctx.db.execute(sql`insert into otoapp.core_events (id,tenant_id,branch_id,event_type,title,event_date,start_time,end_time,
    num_children,num_adults,parent_name,whatsapp_phone_e164,status,created_at,updated_at)
    values (${event},${tenant},${hrPark},'birthday','ZZ TEST Party','2026-12-04','12:00','14:00',4,2,'ZZ TEST Guardian',
      ${guardian},'upcoming',now(),now())`);
});
afterAll(async () => { vi.restoreAllMocks(); vi.unstubAllEnvs(); await ctx?.close(); await teardownAll(); });

it('provisions a registered sender once at its own park and returns only the public callback path', async () => {
  const me = await ctx.app.inject({ method: 'GET', url: '/inbox/me', headers: { cookie: admin } });
  expect(me.statusCode).toBe(200);
  const { accountId, customerSenderParks } = me.json();
  expect(customerSenderParks.map((b: { id: string }) => b.id)).toEqual(expect.arrayContaining([park, other]));
  const foreign = await ctx.app.inject({ method: 'GET', url: '/inbox/me', headers: { cookie: otherAdmin } });
  expect(foreign.statusCode).toBe(200);
  expect(foreign.json().customerSenderParks.map((b: { id: string }) => b.id)).not.toContain(park);
  const localGrant: EffectivePermission[] = [{ permission: 'inbox:channel:manage', scopeType: 'branch', scopeId: park, roleName: 'ZZ TEST' }];
  const teamView = await inboxMe(ctx.db, { accountId, operatorId, scope: viewerScopeOf(localGrant, accountId, operatorId) }, localGrant);
  expect(teamView.customerSenderParks).toBeNull();
  const retryKey = newId();
  expect((await setup(admin, park, retryKey)).json()).toEqual({ id: channelId, branchId: park, webhookPath: '/webhooks/inbox/twilio/' + channelId });
  // A repeated setup cannot reuse a past success after its credential binding is removed.
  vi.stubEnv('INBOX_TWILIO_CUSTOMER_SENDER_' + ref, '');
  expect((await setup(admin, park, retryKey)).json().error.code).toBe('CUSTOMER_SENDER_UNAVAILABLE');
  vi.stubEnv('INBOX_TWILIO_CUSTOMER_SENDER_' + ref, sender);
  expect((await setup(admin, other)).statusCode).toBe(409);
  expect((await setup(cashier, park)).statusCode).toBe(403);
  expect((await setup(otherAdmin, park)).statusCode).toBe(404);
  expect((await post('customer-senders', admin, { branchId: park, credentialRef: 'MISSING_QA_CONFIG', displayName: 'ZZ TEST missing' })).statusCode).toBe(409);
});

it('links only a current consented supervised stay or the exact incoming park thread and rechecks every retry', async () => {
  const key = newId();
  const open = () => post('pos-context', admin, source('dropoff'), key);
  expect((await open()).json().error.code).toBe('CUSTOMER_MESSAGE_REQUIRED');
  await ctx.db.update(s.registration).set({ contactConfirmedAt: new Date(), contactConfirmedBy: 'family' }).where(eq(s.registration.id, registrationId));
  const first = await open();
  expect(first.statusCode, first.body).toBe(200);
  const thread: string = first.json().conversationId;
  expect((await open()).json()).toEqual({ conversationId: thread });
  const [row] = await ctx.db.select().from(s.conversation).where(eq(s.conversation.id, thread));
  const consent = () => twilioServiceConsent(ctx.db, row!);
  expect(await consent()).toBe(true);
  expect(await twilioServiceConsent(ctx.db, { ...row!, branchId: other })).toBe(false);
  expect(await twilioServiceConsent(ctx.db, { ...row!, channelAccountId: newId() })).toBe(false);
  expect((await post('pos-context', admin, source('party'))).json().error.code).toBe('CUSTOMER_MESSAGE_REQUIRED');
  await ctx.db.update(s.checkin).set({ scheduledFor: new Date('2020-01-01T10:00:00Z') }).where(eq(s.checkin.registrationId, registrationId));
  expect(await consent()).toBe(false);
  await ctx.db.update(s.checkin).set({ scheduledFor: null }).where(eq(s.checkin.registrationId, registrationId));
  await ctx.db.update(s.checkin).set({ status: 'out', checkedInAt: new Date(), checkedOutAt: new Date() }).where(eq(s.checkin.registrationId, registrationId));
  expect(await consent()).toBe(false);
  await ctx.db.update(s.checkin).set({ status: 'registered', checkedInAt: null, checkedOutAt: null }).where(eq(s.checkin.registrationId, registrationId));
  await ctx.db.insert(s.message).values({ id: newId(), operatorId, conversationId: thread, channelAccountId: channelId,
    direction: 'inbound', authorKind: 'customer', externalMessageId: 'QA_' + newId(), body: 'ZZ TEST incoming' });
  expect((await open()).json()).toEqual({ conversationId: thread });
  expect((await post('pos-context', admin, source('party'))).json()).toEqual({ conversationId: thread });
  expect((await post('pos-context', otherAdmin, source('dropoff'))).statusCode).toBeGreaterThanOrEqual(403);
  expect((await post('pos-context', cashier, source('dropoff'))).statusCode).toBe(403);
  expect((await post('pos-context', admin, { ...source('dropoff'), branchId: other })).statusCode).toBe(404);
  expect((await post('pos-context', admin, { ...source('party'), branchId: other })).statusCode).toBe(404);
  await ctx.db.update(s.registration).set({ guardianPhone: '+12025550143', contactConfirmedAt: null, contactConfirmedBy: null }).where(eq(s.registration.id, registrationId));
  expect((await open()).json().error.code).toBe('CUSTOMER_MESSAGE_REQUIRED');
  await ctx.db.update(s.registration).set({ guardianPhone: guardian, contactChannel: 'line' }).where(eq(s.registration.id, registrationId));
  expect((await open()).json().error.code).toBe('CONTACT_USES_ANOTHER_CHANNEL');
  expect(await consent()).toBe(false);
  await ctx.db.update(s.registration).set({ guardianPhone: guardian, contactChannel: 'whatsapp', contactConfirmedAt: new Date(),
    contactConfirmedBy: 'staff' }).where(eq(s.registration.id, registrationId));
  expect(await consent()).toBe(false); // A new affirmative confirmation must be linked to this thread.
  expect((await open()).json()).toEqual({ conversationId: thread });
  expect(await consent()).toBe(true);
  const sent = await ctx.db.select({ id: s.message.id }).from(s.message).where(and(eq(s.message.conversationId, thread), eq(s.message.direction, 'outbound')));
  expect(sent).toHaveLength(0);
});

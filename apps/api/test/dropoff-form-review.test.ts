import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { branch, registration } from '@oto/db';
import { newId, validateDropoffPhone } from '@oto/shared';
import { createTestContext, RECEPTION, signInAs, teardownAll, type TestContext } from './helpers';

describe('Drop-off registration phone and optional LINE ID', () => {
  let ctx: TestContext;
  let cookie: string;
  let branchId: string;
  beforeAll(async () => {
    ctx = await createTestContext();
    cookie = await signInAs(ctx.app, RECEPTION.phone, RECEPTION.password);
    const [park] = await ctx.db.select().from(branch).where(eq(branch.code, 'hkt-central'));
    branchId = park!.id;
  }, 180_000);
  afterAll(async () => { await ctx?.close(); await teardownAll(); });

  it.each([['line', undefined], ['line', ''], ['whatsapp', 'zz-unused']])('saves %s without a LINE ID', async (channel, lineId) => {
    const id = newId();
    const result = await ctx.app.inject({ method: 'POST', url: '/checkin/registrations', headers: { cookie }, payload: {
      id, branchId, guardianName: 'ZZ TEST guardian', guardianPhone: '0800000001', contactChannel: channel, guardianLineId: lineId,
      consentAcknowledged: true, acknowledgedConfirmationIds: ['confirm-15min', 'confirm-no-refund', 'confirm-evac'],
      children: [{ checkinId: newId(), name: 'ZZ TEST child', ageYears: 6, service: 'drop_off' }],
    } });
    expect(result.statusCode, result.body).toBe(200);
    const [saved] = await ctx.db.select().from(registration).where(eq(registration.id, id));
    expect(saved?.guardianLineId).toBeNull();
  });
  it.each([
    ['0800000001', true], ['800000001', true], ['0000000000', true], ['080000001', false], ['08000000001', false],
    ['+66 111111111', true], ['+1 0000000000', true], ['+1 000000000', false],
    ['+65 00000000', true], ['+86 00000000000', true], ['+971 0000000000', false],
  ])('matches the form for %s', async (phone, accepted) => {
    const id = newId();
    const client = validateDropoffPhone(phone);
    expect(client.ok).toBe(accepted);
    const result = await ctx.app.inject({ method: 'POST', url: '/checkin/registrations', headers: { cookie }, payload: {
      id, branchId, guardianName: 'ZZ TEST guardian', guardianPhone: phone, contactChannel: 'line', guardianLineId: 'zz-test-line',
      consentAcknowledged: true, acknowledgedConfirmationIds: ['confirm-15min', 'confirm-no-refund', 'confirm-evac'],
      children: [{ checkinId: newId(), name: 'ZZ TEST child', ageYears: 6, service: 'drop_off' }],
    } });
    expect(result.statusCode, result.body).toBe(accepted ? 200 : 400);
    const [saved] = await ctx.db.select().from(registration).where(eq(registration.id, id));
    if (client.ok) {
      expect(saved).toMatchObject({ guardianPhone: client.e164, guardianLineId: 'zz-test-line' });
      expect(validateDropoffPhone(client.e164)).toEqual(client);
    } else expect(saved).toBeUndefined();
  });
});

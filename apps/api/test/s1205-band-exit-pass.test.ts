import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { account, auditLog, band, bandEvent, sale, station } from '@oto/db';
import { GATE_EXIT_PASS_MINUTES, mintBandCode, newId, ulidFromUuid } from '@oto/shared';
import { withBandGateDetails } from '../src/services/band-gate-details';
import {
  CENTRAL_BRANCH_CODE,
  CHALONG_MANAGER,
  OTO_OPERATOR_NAME,
  RECEPTION,
  branchIdByCode,
  createTestContext,
  operatorIdByName,
  signInAs,
  teardownAll,
  type TestContext,
} from './helpers';

/**
 * SCRUM-1205 — "Allow exit" on a band at the till: the permission, the
 * required reason, the band event and audit row, the one-exit rule on the
 * gate's band row, and a replay that writes nothing twice.
 */

let ctx: TestContext;
let reception: string;
let operatorId: string;
let branchId: string;
const KEY = 'zz-test-exit-pass-band-key-0123456789';
const adult = newId();
const kid = newId();
const adultCode = mintBandCode('T1', ulidFromUuid(adult), KEY);
const kidCode = mintBandCode('T1', ulidFromUuid(kid), KEY);

beforeAll(async () => {
  ctx = await createTestContext();
  reception = await signInAs(ctx.app, RECEPTION.phone, RECEPTION.password);
  operatorId = await operatorIdByName(ctx.db, OTO_OPERATOR_NAME);
  branchId = await branchIdByCode(ctx.db, CENTRAL_BRANCH_CODE);
  const [counter] = await ctx.db.select().from(station).where(eq(station.branchId, branchId)).limit(1);
  const [actor] = await ctx.db.select().from(account).where(eq(account.phone, RECEPTION.phone)).limit(1);
  const saleId = newId();
  await ctx.db.insert(sale).values({
    id: saleId, operatorId, branchId, stationId: counter!.id, createdByAccountId: actor!.id,
    businessDate: '2026-12-09', businessDayStart: '05:00', timezone: 'Asia/Bangkok',
    occurredAt: new Date(), pricingMode: 'weekday', pricingModeReason: 'ZZ TEST exit pass fixture',
    customerTier: 'ZZ TEST', engineVersion: 'ZZ TEST', taxConfig: {}, taxBreakdown: [],
  });
  await ctx.db.insert(band).values([
    { id: adult, operatorId, branchId, saleId, kind: 'adult', gateAccess: true, code: adultCode },
    { id: kid, operatorId, branchId, saleId, kind: 'kid', gateAccess: false, code: kidCode },
  ]);
});

afterAll(async () => {
  await ctx.close();
  await teardownAll();
});

const allow = (cookie: string, payload: Record<string, unknown>, key = newId()) =>
  ctx.app.inject({
    method: 'POST',
    url: '/sales/band-exit-pass',
    headers: { cookie, 'idempotency-key': key },
    payload,
  });

describe('Allow exit (SCRUM-1205)', () => {
  it('needs pos:gate:allow_exit at the band’s branch', async () => {
    const elsewhere = await signInAs(ctx.app, CHALONG_MANAGER.phone, CHALONG_MANAGER.password);
    const res = await allow(elsewhere, { branchId, band: adultCode, reason: 'ZZ TEST guest unwell' });
    expect(res.statusCode).toBe(403);
    const anonymous = await ctx.app.inject({ method: 'POST', url: '/sales/band-exit-pass',
      headers: { 'idempotency-key': newId() }, payload: { branchId, band: adultCode, reason: 'ZZ TEST' } });
    expect(anonymous.statusCode).toBe(401);
  });

  it('the band lookup names no play end for a band without stay hours', async () => {
    const res = await ctx.app.inject({ method: 'GET', url: '/sales/band-holder',
      query: { band: adultCode, branchId }, headers: { cookie: reception } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ found: true, kind: 'adult', timed: false, validUntil: null, exitGraceUntil: null });
  });

  it('requires a reason', async () => {
    expect((await allow(reception, { branchId, band: adultCode, reason: '   ' })).statusCode).toBe(400);
    expect((await allow(reception, { branchId, band: adultCode })).statusCode).toBe(400);
  });

  it('refuses a kid’s band with the reason', async () => {
    const res = await allow(reception, { branchId, band: kidCode, reason: 'ZZ TEST' });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe('EXIT_PASS_ADULT_ONLY');
  });

  it('gives a ten-minute pass, audited, sent on the band’s gate row until an exit follows it', async () => {
    const key = newId();
    const res = await allow(reception, { branchId, band: adultCode, reason: 'ZZ TEST guest unwell' }, key);
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.bandId).toBe(adult);
    expect(Date.parse(body.validUntil) - Date.parse(body.validFrom)).toBe(GATE_EXIT_PASS_MINUTES * 60_000);

    // A replay of the same key returns the same answer and writes nothing twice.
    const again = await allow(reception, { branchId, band: adultCode, reason: 'ZZ TEST guest unwell' }, key);
    expect(again.statusCode).toBe(200);
    expect(again.json()).toEqual(body);
    const passes = await ctx.db.select().from(bandEvent)
      .where(and(eq(bandEvent.bandId, adult), eq(bandEvent.kind, 'exit_pass')));
    expect(passes).toHaveLength(1);
    expect(passes[0]!.detail).toMatchObject({ reason: 'ZZ TEST guest unwell', validUntil: body.validUntil });
    expect(JSON.stringify(passes[0]!.detail)).not.toContain(adultCode);

    const audits = await ctx.db.select().from(auditLog)
      .where(and(eq(auditLog.action, 'band.exit_pass.create'), eq(auditLog.entityId, adult)));
    expect(audits).toHaveLength(1);
    expect(audits[0]!.after).toMatchObject({ reason: 'ZZ TEST guest unwell', validUntil: body.validUntil });

    const [rowBefore] = await ctx.db.select().from(band).where(eq(band.id, adult));
    const [gate] = await withBandGateDetails(ctx.db, [rowBefore!]);
    expect(gate).toMatchObject({ exitPassFrom: body.validFrom, exitPassUntil: body.validUntil });
    // A band with no pass carries no pass fields at all.
    const [kidRow] = await ctx.db.select().from(band).where(eq(band.id, kid));
    const [kidGate] = await withBandGateDetails(ctx.db, [kidRow!]);
    expect(kidGate).not.toHaveProperty('exitPassFrom');

    // The band goes out: the pass is spent and no longer sent.
    await ctx.db.insert(bandEvent).values({ id: newId(), bandId: adult, kind: 'exit',
      detail: { direction: 'exit' }, createdAt: new Date(Date.parse(body.validFrom) + 30_000) });
    const [after] = await withBandGateDetails(ctx.db, [rowBefore!]);
    expect(after).not.toHaveProperty('exitPassFrom');
  });
});

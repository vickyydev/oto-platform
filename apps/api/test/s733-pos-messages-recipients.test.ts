import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { branch, checkin, child, registration, station, visit, visitChild } from '@oto/db';
import { branchToday, newId } from '@oto/shared';
import { configureGuestSms } from '../src/services/sms';
import { NOT_A_MEMBER_REASON } from '../src/services/pos-messages';
import {
  BRANCH_MANAGER,
  CHALONG_MANAGER,
  RECEPTION,
  createTestContext,
  signInAs,
  takeStation,
  teardownAll,
  type TestContext,
} from './helpers';

/**
 * SCRUM-733 — who a new text from the till's Messages tab can go to: a
 * registered member found by name (the register's search and its permission)
 * or picked from the families inside the park now at this branch. Every
 * guardian who is not a registered member is listed greyed with the reason,
 * never with a number, and the send itself is unchanged: only a member, only
 * to the number the window showed.
 */

let ctx: TestContext;
let reception: string;
let manager: string;
let chalong: string;
let hktId: string;
let operatorId: string;
let maliId: string;
let nokId: string;
const MALI_PHONE = '+66800000731';
const NOK_PHONE = '+66800000732';

const make = async (cookie: string, phone: string, nickname: string): Promise<string> => {
  const made = await ctx.app.inject({ method: 'POST', url: '/members', headers: { cookie }, payload: { phone, nickname } });
  expect(made.statusCode, made.body).toBe(200);
  return made.json().member.id as string;
};

beforeAll(async () => {
  configureGuestSms({});
  ctx = await createTestContext();
  reception = await signInAs(ctx.app, RECEPTION.phone, RECEPTION.password);
  manager = await signInAs(ctx.app, BRANCH_MANAGER.phone, BRANCH_MANAGER.password);
  chalong = await signInAs(ctx.app, CHALONG_MANAGER.phone, CHALONG_MANAGER.password);
  const [hkt] = await ctx.db.select().from(branch).where(eq(branch.code, 'hkt-central'));
  hktId = hkt!.id;
  operatorId = hkt!.operatorId;
  const tills = await ctx.db.select().from(station).where(and(eq(station.branchId, hktId), eq(station.kind, 'till')));
  const t1 = tills.find((t) => t.codePrefix === 'T1') ?? tills[0]!;
  const t2 = tills.find((t) => t.id !== t1.id)!;
  await takeStation(ctx.app, reception, t1.id);
  await takeStation(ctx.app, manager, t2.id);
  maliId = await make(reception, '0800000731', 'ZZ TEST Mali');
  nokId = await make(reception, '0800000732', 'ZZ TEST Nok');
});

afterAll(async () => {
  configureGuestSms({});
  await ctx.close();
  await teardownAll();
});

const get = (url: string, cookie: string) => ctx.app.inject({ method: 'GET', url, headers: { cookie } });

describe('SCRUM-733 — a new text by name', () => {
  it('finds registered members by name or by a number in any form, with only a name and their own number', async () => {
    const byName = await get('/pos-messages/members?q=ZZ%20TEST%20Mal', manager);
    expect(byName.statusCode, byName.body).toBe(200);
    expect(byName.json().members).toEqual([{ memberId: maliId, name: 'ZZ TEST Mali', phone: MALI_PHONE }]);
    const byLocal = await get('/pos-messages/members?q=080%20000%200732', manager);
    expect(byLocal.json().members).toEqual([{ memberId: nokId, name: 'ZZ TEST Nok', phone: NOK_PHONE }]);
    const both = await get('/pos-messages/members?q=ZZ%20TEST', manager);
    expect(both.json().members.map((m: { memberId: string }) => m.memberId)).toEqual(expect.arrayContaining([maliId, nokId]));
    expect(JSON.stringify(both.json())).not.toMatch(/children|allerg|medical/i);
    expect((await get('/pos-messages/members?q=nobody-zz', manager)).json().members).toEqual([]);
  });

  it('is the register: refused without its permission, and asks for two characters at least', async () => {
    const counter = await get('/pos-messages/members?q=ZZ%20TEST', reception);
    expect(counter.statusCode).toBe(403);
    expect((await get('/pos-messages/members?q=Z', manager)).statusCode).toBe(400);
    expect((await ctx.app.inject({ method: 'GET', url: '/pos-messages/members?q=ZZ' })).statusCode).toBe(401);
  });
});

describe('SCRUM-733 — the families inside the park now', () => {
  let maliChild: string;
  let strangerReg: string;

  beforeAll(async () => {
    const now = new Date();
    maliChild = newId();
    await ctx.db.insert(child).values({ id: maliChild, memberId: maliId, name: 'ZZ TEST Child A' });
    const v = newId();
    await ctx.db.insert(visit).values({
      id: v,
      operatorId,
      branchId: hktId,
      memberId: maliId,
      visitDate: branchToday('Asia/Bangkok', now),
      status: 'draft',
    });
    await ctx.db.insert(visitChild).values({ visitId: v, childId: maliChild });
    // Mali also left the same child, and a second one, on Drop-Off: one family, two children.
    const reg = newId();
    await ctx.db.insert(registration).values({ id: reg, operatorId, branchId: hktId, memberId: maliId, guardianName: 'ZZ TEST Mali', guardianPhone: MALI_PHONE });
    await ctx.db.insert(checkin).values([
      { id: newId(), operatorId, branchId: hktId, registrationId: reg, childId: maliChild, childName: 'ZZ TEST Child A', childAgeYears: 5, service: 'drop_off', status: 'in_park', checkedInAt: now },
      { id: newId(), operatorId, branchId: hktId, registrationId: reg, childName: 'ZZ TEST Child B', childAgeYears: 4, service: 'drop_off', status: 'in_park', checkedInAt: now },
    ]);
    // Nok's stay names no member, but Nok holds the guardian's number.
    const nokReg = newId();
    await ctx.db.insert(registration).values({ id: nokReg, operatorId, branchId: hktId, guardianName: 'ZZ TEST Nok guardian', guardianPhone: NOK_PHONE });
    await ctx.db.insert(checkin).values({ id: newId(), operatorId, branchId: hktId, registrationId: nokReg, childName: 'ZZ TEST Child C', childAgeYears: 3, service: 'nanny', status: 'in_park', checkedInAt: now });
    // A guardian who is no member.
    strangerReg = newId();
    await ctx.db.insert(registration).values({ id: strangerReg, operatorId, branchId: hktId, guardianName: 'ZZ TEST Walk-in', guardianPhone: '+66800000739' });
    await ctx.db.insert(checkin).values({ id: newId(), operatorId, branchId: hktId, registrationId: strangerReg, childName: 'ZZ TEST Child D', childAgeYears: 6, service: 'drop_off', status: 'in_park', checkedInAt: now });
    // Already gone home, and a stay still waiting: neither is inside.
    const goneReg = newId();
    await ctx.db.insert(registration).values({ id: goneReg, operatorId, branchId: hktId, guardianName: 'ZZ TEST Gone', guardianPhone: '+66800000738' });
    await ctx.db.insert(checkin).values([
      { id: newId(), operatorId, branchId: hktId, registrationId: goneReg, childName: 'ZZ TEST Child E', childAgeYears: 6, service: 'drop_off', status: 'out', checkedInAt: new Date(now.getTime() - 3_600_000), checkedOutAt: now },
      { id: newId(), operatorId, branchId: hktId, registrationId: goneReg, childName: 'ZZ TEST Child F', childAgeYears: 6, service: 'drop_off', status: 'registered' },
    ]);
  });

  it('lists each family once with the guardian, how many children and what they are here for; no child named', async () => {
    const res = await get('/pos-messages/inside', reception);
    expect(res.statusCode, res.body).toBe(200);
    const families = res.json().families as Array<Record<string, unknown>>;
    expect(families).toHaveLength(3);
    expect(families[0]).toMatchObject({ memberId: maliId, name: 'ZZ TEST Mali', phone: MALI_PHONE, children: 2, kinds: ['visit', 'dropoff'], reason: null });
    expect(families[1]).toMatchObject({ memberId: nokId, name: 'ZZ TEST Nok', phone: NOK_PHONE, children: 1, kinds: ['nanny'], reason: null });
    expect(families[2]).toMatchObject({ key: `registration:${strangerReg}`, memberId: null, name: 'ZZ TEST Walk-in', phone: null, children: 1, kinds: ['dropoff'], reason: NOT_A_MEMBER_REASON });
    expect(res.body).not.toContain('Child');
    expect(res.body).not.toContain('+66800000739');
    expect(res.body).not.toContain('ZZ TEST Gone');
  });

  it('is this branch only', async () => {
    const other = await get('/pos-messages/inside', chalong);
    expect([200, 400, 403]).toContain(other.statusCode);
    if (other.statusCode === 200) expect(other.json().families).toEqual([]);
    expect((await ctx.app.inject({ method: 'GET', url: '/pos-messages/inside' })).statusCode).toBe(401);
  });

  it('a family picked from the list is written to only through the send as it is: a member, to the number shown', async () => {
    const send = (memberId: string, expectedPhone: string) =>
      ctx.app.inject({
        method: 'POST',
        url: '/pos-messages',
        headers: { cookie: reception, 'idempotency-key': newId() },
        payload: { memberId, body: 'ZZ TEST picked from inside', expectedPhone },
      });
    const ok = await send(nokId, NOK_PHONE);
    expect(ok.statusCode, ok.body).toBe(200);
    expect(ok.json().message).toMatchObject({ memberId: nokId, phone: NOK_PHONE, state: 'not_sent', kind: 'till' });
    // The walk-in has no member id to send to; any other id is refused as before.
    expect((await send(newId(), '+66800000739')).statusCode).toBe(404);
  });
});

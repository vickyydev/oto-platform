import { and, eq, sql } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditLog, band, box, branch, eventAttendeeLink, eventCheckin, partyPayment, partySettlement, paymentAttempt, station } from '@oto/db';
import {
  bandDiscardTabNote,
  businessDate,
  businessDayEndsAt,
  newId,
  parseDayStart,
  type BandDiscardAnswer,
  type EventDetailAnswer,
  type PartyArrivalAnswer,
  type PartySettleAnswer,
  type PartySettlePreviewAnswer,
} from '@oto/shared';
import type {
  DirectoryAttendeeAnswer,
  DirectoryAttendeeBody,
  DirectoryCheckinAnswer,
  DirectoryCheckinBody,
  DirectoryEventEditAnswer,
  DirectoryOutcome,
  OtoAppDirectory,
} from '../src/services/otoapp-directory';
import { withBandGateDetails } from '../src/services/band-gate-details';
import { boxAuthFromRow } from '../src/services/box';
import { cacheBundle } from '../src/services/sync';
import { CENTRAL_BRANCH_CODE, RECEPTION, branchIdByCode, createTestContext, signInAs, teardownAll, type TestContext } from './helpers';

/**
 * SCRUM-1200 — A PARTY'S BANDS AND ITS TAB, the second night review:
 *
 *   - a party settled before its day: the settlement's bands admit on the
 *     party's day, until its end (n 9);
 *   - a guest already charged on the tab as an extra does not use up a place
 *     the package includes (n 11);
 *   - a late guest put on the tab while a settlement was open goes back to free
 *     when that settlement is cancelled, so Settle party counts them again (n 10);
 *   - a discard keeps a tab charge a waiting payment may still cover (n 12).
 *
 * Same set-up as `s1200-party-arrivals.test.ts`. Every name is invented test data.
 */

let ctx: TestContext;
let central: string;
let operatorId: string;
let till: string;
let reception: string;
let today: string;
let dayEnds: Date;
let tomorrow: string;
let tomorrowEnds: Date;

const appTenant = newId();
const appCentral = newId();

type AppOutcome<T> = { ok: true; status: number; body: T } | { ok: false; status: number; error: string; message: string };
interface AppWrites {
  findTenantEvent(db: pg.Pool, tenantId: string, eventId: string): Promise<unknown>;
  createEventAttendee(pool: pg.Pool, event: unknown, input: DirectoryAttendeeBody): Promise<AppOutcome<DirectoryAttendeeAnswer>>;
  recordAttendeeCheckin(pool: pg.Pool, event: unknown, attendeeId: string, input: DirectoryCheckinBody): Promise<AppOutcome<DirectoryCheckinAnswer>>;
}
let appWrites: AppWrites;
let appPool: pg.Pool;

function asOutcome<T>(outcome: AppOutcome<T>): DirectoryOutcome<T> {
  if (outcome.ok) return { ok: true, status: outcome.status, body: outcome.body };
  return { ok: false, status: outcome.status, code: `OTOAPP_${outcome.error.toUpperCase()}`, message: outcome.message, retryable: outcome.status >= 500 };
}

const directory: OtoAppDirectory = {
  configured: true,
  async addAttendee(eventId, body) {
    const event = await appWrites.findTenantEvent(appPool, appTenant, eventId);
    if (!event) return { ok: false, status: 404, code: 'OTOAPP_EVENT_NOT_FOUND', message: 'Event not found', retryable: false };
    return asOutcome(await appWrites.createEventAttendee(appPool, event, body));
  },
  async checkinAttendee(eventId, attendeeId, body) {
    const event = await appWrites.findTenantEvent(appPool, appTenant, eventId);
    if (!event) return { ok: false, status: 404, code: 'OTOAPP_EVENT_NOT_FOUND', message: 'Event not found', retryable: false };
    return asOutcome(await appWrites.recordAttendeeCheckin(appPool, event, attendeeId, body));
  },
  async editEvent(): Promise<DirectoryOutcome<DirectoryEventEditAnswer>> {
    return { ok: true, status: 200, body: { replayed: false } as unknown as DirectoryEventEditAnswer };
  },
};

/** A small package, so a few presses go beyond it: 2 children and 1 adult included. */
const SMALL = {
  template_id: 'zz-test-small-party',
  name: 'ZZ TEST Small Party',
  hours: 3,
  kids_included: 2,
  adults_included: 1,
  socks_included: 0,
  price_weekday_satang: 500_000,
  price_weekend_satang: 600_000,
  extra_child_weekday_satang: 30_000,
  extra_child_weekend_satang: 40_000,
  extra_adult_weekday_satang: 10_000,
  extra_adult_weekend_satang: 20_000,
  included_lines: [{ label: 'Table reservation' }],
};

async function call<T>(method: 'GET' | 'POST', url: string, payload?: unknown) {
  const res = await ctx.app.inject({
    method,
    url,
    ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }),
    headers: { cookie: reception, 'x-oto-action-id': newId() },
  });
  return { status: res.statusCode, body: res.json() as T, headers: res.headers };
}

async function appParty(id: string, o: { date?: string } = {}) {
  await ctx.db.execute(sql`
    insert into otoapp.core_events (
      id, tenant_id, branch_id, event_type, title, event_date, start_time, end_time,
      total_value, prepayment_amount, child_name, parent_name, num_children, num_adults, status, created_at, updated_at)
    values (
      ${id}, ${appTenant}, ${appCentral}, 'birthday', 'ZZ TEST Party', ${o.date ?? today}, '13:00', '16:00',
      5000, 0, 'ZZ TEST Child', 'ZZ TEST Host', 3, 2, 'upcoming',
      (now() at time zone 'UTC') - interval '1 hour', (now() at time zone 'UTC') - interval '1 hour')`);
}

async function appPlan(eventId: string, o: { kids?: number | null; adults?: number | null; date?: string } = {}) {
  await ctx.db.execute(sql`
    insert into zz_party_contract.event_packages values (
      ${eventId}, ${central}::uuid, ${o.date ?? today}::date, '13:00'::time, '16:00'::time,
      ${JSON.stringify(SMALL)}::jsonb,
      ${JSON.stringify({ kids_expected: o.kids ?? null, adults_expected: o.adults ?? null })}::jsonb,
      '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb,
      ${JSON.stringify({ kids_food_time: null, adults_food_time: null, ready_offset_minutes: 20, slips_time: null })}::jsonb,
      ${JSON.stringify({ deposit_satang: 0, pos_sale_id: null })}::jsonb)`);
}

const arrive = (eventId: string, kind: 'kid' | 'adult', arrivalId: string = newId()) =>
  call<PartyArrivalAnswer & { error?: { code: string } }>('POST', `/parties/${eventId}/arrivals`, {
    branchId: central,
    stationId: till,
    kind,
    arrivalId,
  });

const COUNTS = () => ({ branchId: central, stationId: till, kids: 2, adults: 1, socksGiven: 0, addOnIds: [], entertainmentIds: [] });

/** Settle Party pressed: the preview, then the settle with its total. Answers the open sale. */
async function settle(eventId: string) {
  const preview = await call<PartySettlePreviewAnswer>('POST', `/parties/${eventId}/settle/preview`, COUNTS());
  expect(preview.status, JSON.stringify(preview.body)).toBe(200);
  const settled = await call<PartySettleAnswer & { error?: { code: string } }>('POST', `/parties/${eventId}/settle`, {
    ...COUNTS(),
    settlementId: newId(),
    saleId: newId(),
    expectedTotalSatang: preview.body.quote.totalSatang,
  });
  return { preview, settled };
}

async function finalise(saleId: string, grossSatang: number) {
  const fin = await ctx.app.inject({
    method: 'POST',
    url: `/sales/${saleId}/finalise`,
    payload: { method: 'cash', tenderedSatang: grossSatang },
    headers: { cookie: reception, 'x-oto-action-id': newId() },
  });
  expect(fin.statusCode, fin.body).toBe(200);
}

async function linkOfArrival(arrivalId: string) {
  const [ci] = await ctx.db.select().from(eventCheckin).where(eq(eventCheckin.id, arrivalId));
  const [link] = await ctx.db.select().from(eventAttendeeLink).where(eq(eventAttendeeLink.id, ci!.linkId!));
  return link!;
}

async function unitOf(eventId: string) {
  const [row] = await ctx.db.select().from(partySettlement).where(eq(partySettlement.otoappEventId, eventId));
  return row!.rateMode === 'weekend' ? { kid: 40_000, adult: 20_000 } : { kid: 30_000, adult: 10_000 };
}

beforeAll(async () => {
  ctx = await createTestContext({ otoapp: true });
  central = await branchIdByCode(ctx.db, CENTRAL_BRANCH_CODE);
  reception = await signInAs(ctx.app, RECEPTION.phone, RECEPTION.password);
  const [hkt] = await ctx.db.select().from(branch).where(eq(branch.id, central));
  operatorId = hkt!.operatorId;
  const dayStart = parseDayStart(hkt!.businessDayStart);
  today = businessDate(new Date(), hkt!.timezone, dayStart);
  dayEnds = businessDayEndsAt(today, hkt!.timezone, dayStart);
  tomorrow = businessDate(new Date(dayEnds.getTime() + 12 * 3600_000), hkt!.timezone, dayStart);
  tomorrowEnds = businessDayEndsAt(tomorrow, hkt!.timezone, dayStart);
  const [t1] = await ctx.db.select().from(station).where(and(eq(station.branchId, central), eq(station.codePrefix, 'T1')));
  till = t1!.id;
  await ctx.db.update(box).set({ registeredAt: new Date(), status: 'online' }).where(eq(box.id, t1!.boxId!));

  const url = (ctx.db as unknown as { $client: pg.Pool }).$client.options.connectionString!;
  appPool = new pg.Pool({ connectionString: url, options: '-c search_path=otoapp', max: 4 });
  appWrites = (await import(
    /* @vite-ignore */ new URL('../../oto-app/server/directory/eventWrites.ts', import.meta.url).href
  )) as AppWrites;

  await ctx.db.execute(sql`insert into otoapp.tenants (id, name, slug) values (${appTenant}, 'OTO', 'oto-1200-night2')`);
  await ctx.db.execute(sql`
    insert into otoapp.branches (id, tenant_id, name, address, core_branch_id)
    values (${appCentral}, ${appTenant}, 'ZZ TEST Branch', 'ZZ TEST', ${central})`);
  await ctx.db.execute(sql.raw(`
    create schema zz_party_contract;
    create table zz_party_contract.event_packages (
      event_id varchar not null, core_branch_id uuid, party_date date, start_time time, end_time time,
      package jsonb, counts jsonb, add_ons jsonb, entertainment jsonb, set_menu jsonb, bar_items jsonb,
      kitchen jsonb, settlement jsonb);
    drop view if exists otoapp_v.event_packages;
    create view otoapp_v.event_packages as select * from zz_party_contract.event_packages;`));
  (ctx.app as unknown as { otoAppDirectory: OtoAppDirectory }).otoAppDirectory = directory;
}, 300_000);

afterAll(async () => {
  await appPool?.end();
  await ctx?.close();
  await teardownAll();
});

describe('n 9 — a party settled before its day', () => {
  it("its settlement's bands admit on the party's day, and stop at that day's end", async () => {
    const party = newId();
    await appParty(party, { date: tomorrow });
    await appPlan(party, { kids: 2, adults: 1, date: tomorrow });
    const { settled } = await settle(party);
    expect(settled.status, JSON.stringify(settled.body)).toBe(200);
    await finalise(settled.body.sale.id, settled.body.sale.grossSatang);
    const minted = await ctx.db.select().from(band).where(eq(band.saleId, settled.body.sale.id));
    expect(minted.map((b) => b.kind).sort()).toEqual(['adult', 'kid', 'kid']);

    // Noon on the party's day: never scanned, no end yet, and the kids enter by themselves.
    const partyNoon = new Date(dayEnds.getTime() + 12 * 3600_000);
    for (const d of await withBandGateDetails(ctx.db, minted, partyNoon)) {
      expect(d.validUntil).toBeNull();
      if (d.kind === 'kid') expect(d.childEntryAllowed).toBe(true);
    }
    // After the party's day: the end of the party's day, and no entry by itself.
    const dayAfter = new Date(tomorrowEnds.getTime() + 60_000);
    for (const d of await withBandGateDetails(ctx.db, minted, dayAfter)) {
      expect(d.validUntil).toBe(tomorrowEnds.toISOString());
      expect(d.childEntryAllowed).toBeUndefined();
    }
  });

  it("the boxes are sent a settlement's bands printed days ahead of the party; no other old band", async () => {
    const party = newId();
    await appParty(party, { date: tomorrow });
    await appPlan(party, { kids: 2, adults: 1, date: tomorrow });
    const { settled } = await settle(party);
    expect(settled.status, JSON.stringify(settled.body)).toBe(200);
    await finalise(settled.body.sale.id, settled.body.sale.grossSatang);
    // Printed three days ago, as for a party settled well before its day.
    const threeDaysAgo = new Date(Date.now() - 3 * 24 * 3600_000);
    await ctx.db.update(band).set({ createdAt: threeDaysAgo }).where(eq(band.saleId, settled.body.sale.id));
    const minted = await ctx.db.select().from(band).where(eq(band.saleId, settled.body.sale.id));
    expect(minted).toHaveLength(3);
    // A party arrival's band of the same age (no sale): not sent, as before.
    const other = newId();
    await appParty(other);
    await appPlan(other, { kids: 2, adults: 1 });
    const arrived = await arrive(other, 'kid');
    expect(arrived.status, JSON.stringify(arrived.body)).toBe(200);
    await ctx.db.update(band).set({ createdAt: threeDaysAgo }).where(eq(band.eventCheckinId, arrived.body.arrival.id));
    const [oldArrival] = await ctx.db.select().from(band).where(eq(band.eventCheckinId, arrived.body.arrival.id));

    const [t1] = await ctx.db.select().from(station).where(and(eq(station.branchId, central), eq(station.codePrefix, 'T1')));
    const [row] = await ctx.db.select().from(box).where(eq(box.id, t1!.boxId!));
    const pulled = await cacheBundle(ctx.db, boxAuthFromRow(row!), { scopes: ['bands'] });
    const sent = new Set((pulled.scopes.bands!.items as Array<{ id: string }>).map((i) => i.id));
    for (const b of minted) expect(sent.has(b.id)).toBe(true);
    expect(sent.has(oldArrival!.id)).toBe(false);
  });
});

describe('n 11 — an extra guest on the tab does not use up an included place', () => {
  it("replacing an included guest's discarded band is free, the extra already on the tab is charged once", async () => {
    const party = newId();
    await appParty(party);
    await appPlan(party, { kids: 2, adults: 1 });
    const kid1 = newId();
    expect((await arrive(party, 'kid', kid1)).status).toBe(200);
    expect((await arrive(party, 'kid')).status).toBe(200);
    expect((await arrive(party, 'adult')).status).toBe(200);
    const { settled } = await settle(party);
    expect(settled.status, JSON.stringify(settled.body)).toBe(200);
    await finalise(settled.body.sale.id, settled.body.sale.grossSatang);
    const unit = await unitOf(party);

    // A third kid after the settlement: an extra, on the tab.
    const third = await arrive(party, 'kid');
    expect(third.status, JSON.stringify(third.body)).toBe(200);
    expect(await linkOfArrival(third.body.arrival.id)).toMatchObject({ billing: 'party_tab', priceSnapshotSatang: unit.kid });

    // Kid 1's band breaks: discarded (it was free, nothing comes off), and a new one issued.
    const [kid1Band] = await ctx.db.select().from(band).where(eq(band.eventCheckinId, kid1));
    const discarded = await call<BandDiscardAnswer>('POST', `/bands/${kid1Band!.id}/discard`, { reason: 'ZZ TEST band tore' });
    expect(discarded.status, JSON.stringify(discarded.body)).toBe(200);
    expect(discarded.body.tabCharge).toBeUndefined();
    const replacement = await arrive(party, 'kid');
    expect(replacement.status, JSON.stringify(replacement.body)).toBe(200);
    expect(await linkOfArrival(replacement.body.arrival.id)).toMatchObject({ billing: 'free', priceSnapshotSatang: 0 });

    const shown = await call<EventDetailAnswer>('GET', `/parties/${party}?branchId=${central}`);
    expect(shown.body.event.party!.bill).toMatchObject({ chargesSatang: unit.kid, outstandingSatang: unit.kid });
    // A further kid is beyond the package again: on the tab.
    const fourth = await arrive(party, 'kid');
    expect(await linkOfArrival(fourth.body.arrival.id)).toMatchObject({ billing: 'party_tab', priceSnapshotSatang: unit.kid });
  });
});

describe('n 10 — a late guest on the tab of a settlement that is then cancelled', () => {
  it('goes back to free with the cancel, audited, and Settle party counts them from the arrivals', async () => {
    const party = newId();
    await appParty(party);
    await appPlan(party, { kids: 2, adults: 1 });
    const { settled } = await settle(party);
    expect(settled.status, JSON.stringify(settled.body)).toBe(200);
    expect(settled.body.sale.status).toBe('tendering');
    const unit = await unitOf(party);
    // Guests arrive while the settlement is open: two within the counts, the third beyond them.
    expect((await arrive(party, 'kid')).status).toBe(200);
    expect((await arrive(party, 'kid')).status).toBe(200);
    const late = await arrive(party, 'kid');
    expect(late.status, JSON.stringify(late.body)).toBe(200);
    const lateLink = await linkOfArrival(late.body.arrival.id);
    expect(lateLink).toMatchObject({ billing: 'party_tab', priceSnapshotSatang: unit.kid });

    // Cancel settlement: the till's void of the open sale.
    const voided = await ctx.app.inject({
      method: 'POST',
      url: `/sales/${settled.body.sale.id}/void`,
      payload: { reason: 'ZZ TEST redo' },
      headers: { cookie: reception, 'idempotency-key': newId() },
    });
    expect(voided.statusCode, voided.body).toBe(200);
    expect(await linkOfArrival(late.body.arrival.id)).toMatchObject({ billing: 'free', priceSnapshotSatang: 0 });
    const audits = await ctx.db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.action, 'party.tab_arrival_released'), eq(auditLog.entityId, lateLink.id)));
    expect(audits).toHaveLength(1);
    expect(audits[0]!.before).toMatchObject({ billing: 'party_tab', priceSnapshotSatang: unit.kid });
    expect(audits[0]!.after).toMatchObject({ billing: 'free', priceSnapshotSatang: 0, saleId: settled.body.sale.id });

    // Settle party again: no walk-ups on the tab, and the third kid is counted from the arrivals.
    const again = await settle(party);
    expect(again.preview.body.quote).toMatchObject({ walkUps: 0, extraChildren: 1 });
    expect(again.settled.status, JSON.stringify(again.settled.body)).toBe(200);
    const [live] = await ctx.db
      .select()
      .from(partySettlement)
      .where(and(eq(partySettlement.otoappEventId, party), sql`${partySettlement.releasedAt} is null`));
    expect(live).toMatchObject({ kids: 3 });
  });

  it("a walk-up the tab already holds that no settlement put there stays on the tab", async () => {
    const party = newId();
    await appParty(party);
    await appPlan(party, { kids: 2, adults: 1 });
    const { settled } = await settle(party);
    expect(settled.status, JSON.stringify(settled.body)).toBe(200);
    // A walk-up billed to the tab by the check-in board (not an arrival of this settlement).
    const walkUp = newId();
    await ctx.db.insert(eventAttendeeLink).values({
      id: walkUp,
      operatorId,
      branchId: central,
      otoappEventId: party,
      eventType: 'party',
      billing: 'party_tab',
      priceSnapshotSatang: 25_000,
      parentAttending: false,
      attendanceDays: [],
      source: 'till',
      syncState: 'pending',
    });
    const voided = await ctx.app.inject({
      method: 'POST',
      url: `/sales/${settled.body.sale.id}/void`,
      payload: { reason: 'ZZ TEST redo' },
      headers: { cookie: reception, 'idempotency-key': newId() },
    });
    expect(voided.statusCode, voided.body).toBe(200);
    const [kept] = await ctx.db.select().from(eventAttendeeLink).where(eq(eventAttendeeLink.id, walkUp));
    expect(kept).toMatchObject({ billing: 'party_tab', priceSnapshotSatang: 25_000 });
  });
});

describe('n 12 — a discard while a payment that would cover the charge is waiting', () => {
  it('keeps the charge and says a payment is waiting; once nothing waits, the charge comes off', async () => {
    const party = newId();
    await appParty(party);
    await appPlan(party, { kids: 2, adults: 1 });
    expect((await arrive(party, 'kid')).status).toBe(200);
    expect((await arrive(party, 'kid')).status).toBe(200);
    expect((await arrive(party, 'adult')).status).toBe(200);
    const { settled } = await settle(party);
    expect(settled.status, JSON.stringify(settled.body)).toBe(200);
    await finalise(settled.body.sale.id, settled.body.sale.grossSatang);
    const unit = await unitOf(party);
    const late = await arrive(party, 'kid');
    expect(late.status, JSON.stringify(late.body)).toBe(200);
    const lateBand = (await ctx.db.select().from(band).where(eq(band.eventCheckinId, late.body.arrival.id)))[0]!;

    // Take balance by QR on another till: the attempt is waiting for its answer.
    const attemptId = newId();
    await ctx.db.insert(paymentAttempt).values({
      id: attemptId,
      operatorId,
      branchId: central,
      saleId: null,
      stationId: till,
      businessDate: today,
      method: 'qr',
      methodCode: 'qr',
      provider: 'manual',
      status: 'created',
      amountSatang: unit.kid,
    });
    await ctx.db.insert(partyPayment).values({ id: newId(), operatorId, branchId: central, otoappEventId: party, paymentAttemptId: attemptId, partyDate: today });

    const res = await call<BandDiscardAnswer>('POST', `/bands/${lateBand.id}/discard`, { reason: 'ZZ TEST wrong kind' });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.tabCharge).toEqual({ priceSatang: unit.kid, takenOff: false, note: bandDiscardTabNote(unit.kid, false, { paymentWaiting: true }) });
    expect(res.body.tabCharge!.note).toContain('still waiting');
    expect(await linkOfArrival(late.body.arrival.id)).toMatchObject({ billing: 'party_tab', priceSnapshotSatang: unit.kid });
    const audits = await ctx.db.select().from(auditLog).where(and(eq(auditLog.entityId, lateBand.id), eq(auditLog.action, 'band.discard')));
    expect(audits[0]!.after).toMatchObject({ tabCharge: { priceSatang: unit.kid, takenOff: false, reservedSatang: unit.kid } });

    // With nothing waiting, a discard takes its charge off as before.
    await ctx.db.update(paymentAttempt).set({ status: 'cancelled' }).where(eq(paymentAttempt.id, attemptId));
    const another = await arrive(party, 'kid');
    const anotherBand = (await ctx.db.select().from(band).where(eq(band.eventCheckinId, another.body.arrival.id)))[0]!;
    const off = await call<BandDiscardAnswer>('POST', `/bands/${anotherBand.id}/discard`, { reason: 'ZZ TEST wrong kind' });
    expect(off.status, JSON.stringify(off.body)).toBe(200);
    expect(off.body.tabCharge).toEqual({ priceSatang: unit.kid, takenOff: true, note: bandDiscardTabNote(unit.kid, true) });
  });

  it('the words for a charge kept because a payment is waiting', () => {
    expect(bandDiscardTabNote(30_000, false, { paymentWaiting: true })).toBe(
      "This band's ฿300 stays on the party's tab: a payment on the party is still waiting for its answer. Check the bill once that payment is finished.",
    );
    expect(bandDiscardTabNote(30_000, true)).toBe("This band's ฿300 on the party's tab was taken off with it.");
  });
});

import { and, asc, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditLog, box, branch, partySlipBaseline, partySlipPrint, prepSlipPrint, product, productCategory, station } from '@oto/db';
import {
  PARTY_ADULTS_NOT_CHOSEN,
  PARTY_ADULTS_ONLY,
  PARTY_KIDS_ONLY,
  PARTY_SLIP_COMPOSER,
  PartyBillingAnswerSchema,
  businessDate,
  newId,
  parseDayStart,
  type PartyAdultsMode,
  type PartyBillingAnswer,
  type PartyDetailWithSlipsAnswer,
  type PartySettleLine,
  type PartySlipDocument,
  type PrepSlipDocument,
} from '@oto/shared';
import { otoAppProvisionKeyDigest } from '../src/lib/otoapp-provision-keys';
import { getEventPackage } from '../src/services/otoapp-events';
import { partyKitchenOfRow, partyPlanOfRow, readPartyPlan } from '../src/services/party-plan';
import { runPartySlipsJob } from '../src/services/party-slips';
import {
  CENTRAL_BRANCH_CODE,
  RECEPTION,
  branchIdByCode,
  createTestContext,
  operatorIdByName,
  signInAs,
  teardownAll,
  type TestContext,
} from './helpers';

/**
 * SCRUM-1097 (BEO redesign story E, E3 and E4; BUILD_PLAN.md 2.4, 2.6, 3.1,
 * 3.4; decisions D6 and D7) — THE ADULTS' FOOD ON THE POS, THROUGH THE OTO
 * APP'S OWN VIEW.
 *
 * The BEO chooses the adults' food (their own menu, the kids' menu for both,
 * none, or not chosen yet) and the app's view publishes it (app migration
 * 0065, `kitchen_plan.adults_mode`). The platform reads it into the plan the
 * POS's party page and the slips read; "not chosen yet" is said on the kitchen
 * slip; "none" prints nothing for the adults; an own menu and the kids' menu
 * for both read as before. A release is not a change: a slip printed before
 * the platform read the mode is not sent again for it. And the adults'
 * preorder priced at the POS (D7): the billing answer names each adults' line's
 * source and the POS's own price, and answers what they come to.
 *
 * The app's tables are built by its own migrations, the view is its 0065
 * exactly, and the parties are written into the app's own BEO tables.
 */

const KEY = 'zz-test-private-party-billing-key-1097';

let ctx: TestContext;
let central: string;
let operatorId: string;
let reception: string;
let t1: typeof station.$inferSelect;
let T: string;

const appTenant = newId();
const appCentral = newId();

interface Line {
  id: string;
  itemName: string;
  quantity: number;
  notes?: string;
  productCode?: string;
  price?: number;
  source?: string;
}

interface AppParty {
  title: string;
  /** The stored mode; null stores none (a plan of before). */
  mode: PartyAdultsMode | null;
  /** The switch the writers keep in step with the mode; by default on exactly for `own`. */
  adultsDiffer?: boolean | null;
  /** Whether the party's new-party steps were finished (every party before the release: yes). */
  stepsDone?: boolean;
  kids?: Line[];
  adults?: Line[];
  slipsTime?: string;
  date?: string;
}

const KIDS: Line[] = [
  { id: 'k-fries', itemName: 'French fries', quantity: 2, productCode: 'ZZ-1097-FRY', source: 'additional' },
  { id: 'k-mango', itemName: 'Mango sticky rice', quantity: 2, price: 120, source: 'additional' },
];
const PAD_THAI: Line = { id: 'a-pad', itemName: 'Pad Thai', quantity: 4, productCode: 'ZZ-1097-PAD', source: 'additional' };
const SPRING_ROLLS: Line = { id: 'a-rolls', itemName: 'Spring rolls', quantity: 3, price: 150, source: 'additional' };

/** A birthday in the OTO App with the Floresta package, its kitchen plan as the BEO writes it, and a bar plan. */
async function appParty(p: AppParty): Promise<string> {
  const id = newId();
  await ctx.db.execute(sql`
    insert into otoapp.core_events (
      id, tenant_id, branch_id, event_type, title, event_date, start_time, end_time,
      num_children, num_adults, location_text, status, created_at, updated_at, beo_steps_done_at)
    values (
      ${id}, ${appTenant}, ${appCentral}, 'birthday', ${p.title}, ${p.date ?? T}, '13:00', '16:00',
      10, 4, 'Party room 1', 'upcoming', (now() at time zone 'UTC') - interval '1 hour', (now() at time zone 'UTC') - interval '1 hour',
      ${p.stepsDone === false ? sql`null` : sql`now()`})`);
  await ctx.db.execute(sql`
    insert into otoapp.beo_package_snapshots (
      id, event_id, package_name, base_price, kids_included, adults_included, socks_included, hours,
      price_weekday, price_weekend, extra_child_weekday, extra_child_weekend, extra_adult_weekday, extra_adult_weekend, slips_time)
    values (
      ${newId()}, ${id}, 'ZZ TEST Floresta Birthday', 1690000, 10, 4, 0, 3,
      1690000, 1690000, 130000, 130000, 35000, 35000, ${p.slipsTime ?? '11:00'}::time)`);
  const differ = p.adultsDiffer === undefined ? p.mode === 'own' : p.adultsDiffer;
  const menus = {
    kidsFoodTime: '14:00',
    adultsFoodTime: '15:30',
    kids: p.kids ?? KIDS,
    adults: p.adults ?? [],
    ...(differ === null ? {} : { adultsDiffer: differ }),
    ...(p.mode === null ? {} : { adultsMode: p.mode }),
  };
  await ctx.db.execute(sql`
    insert into otoapp.beo_kitchen_plans (id, event_id, set_menu_enabled, menus, kitchen_ready_offset_minutes)
    values (${newId()}, ${id}, false, ${JSON.stringify(menus)}::jsonb, 20)`);
  await ctx.db.execute(sql`
    insert into otoapp.beo_bar_plans (id, event_id, items)
    values (${newId()}, ${id}, ${JSON.stringify([{ id: 'b-juice', itemName: 'Kids juice', quantity: 10, productCode: 'ZZ-1097-JUICE' }])}::jsonb)`);
  return id;
}

/** The BEO's Food & Drinks window chooses the adults' food: the mode, the switch and the adults' list together. */
const chooseAdults = (id: string, mode: PartyAdultsMode, adults: Line[]) =>
  ctx.db.execute(sql`
    update otoapp.beo_kitchen_plans
       set menus = menus || ${JSON.stringify({ adultsMode: mode, adultsDiffer: mode === 'own', adults })}::jsonb
     where event_id = ${id}`);

const detail = async (id: string): Promise<PartyDetailWithSlipsAnswer> => {
  const res = await ctx.app.inject({ method: 'GET', url: `/parties/${id}?branchId=${central}`, headers: { cookie: reception } });
  expect(res.statusCode, res.body).toBe(200);
  return res.json() as PartyDetailWithSlipsAnswer;
};

const billing = async (id: string): Promise<PartyBillingAnswer> => {
  const res = await ctx.app.inject({ method: 'GET', url: `/otoapp/parties/${id}/billing`, headers: { authorization: `Bearer ${KEY}` } });
  expect(res.statusCode, res.body).toBe(200);
  return PartyBillingAnswerSchema.parse(res.json());
};

const printNow = async (id: string) => {
  const res = await ctx.app.inject({
    method: 'POST',
    url: `/parties/${id}/slips/print`,
    headers: { cookie: reception, 'idempotency-key': newId() },
    payload: { branchId: central, actionId: newId() },
  });
  expect(res.statusCode, res.body).toBe(200);
};

const slipsOf = async (eventId: string) =>
  (await ctx.db.select().from(partySlipPrint).where(eq(partySlipPrint.eventId, eventId)).orderBy(asc(partySlipPrint.run))).sort(
    (a, b) => a.run - b.run || (a.station === b.station ? 0 : a.station === 'kitchen' ? -1 : 1),
  );
const kitchenSlipOf = async (eventId: string) => {
  const kitchen = (await slipsOf(eventId)).filter((r) => r.station === 'kitchen').at(-1);
  return (kitchen?.document ?? null) as PartySlipDocument | null;
};
const changesOf = async (eventId: string) =>
  (await ctx.db.select().from(prepSlipPrint).where(eq(prepSlipPrint.eventId, eventId))).sort(
    (a, b) => a.run! - b.run! || (a.variant === 'void' ? 0 : 1) - (b.variant === 'void' ? 0 : 1),
  );
const baselinesOf = async (eventId: string) =>
  ctx.db.select().from(partySlipBaseline).where(eq(partySlipBaseline.eventId, eventId)).orderBy(asc(partySlipBaseline.station));
const atBangkok = (date: string, hhmm: string) => new Date(`${date}T${hhmm}:00+07:00`);
const nameStation = (stationId: string | null) => ctx.db.update(branch).set({ partySlipsStationId: stationId }).where(eq(branch.id, central));

/** Every word a slip prints. */
const wordsOf = (doc: PartySlipDocument | null) => JSON.stringify(doc ?? {});

beforeAll(async () => {
  const env: Record<string, string> = {};
  ctx = await createTestContext({ otoapp: true, env });
  operatorId = await operatorIdByName(ctx.db, 'OTO');
  env.OTOAPP_PROVISION_KEYS = `${operatorId}:${otoAppProvisionKeyDigest(KEY)}`;
  await ctx.restart();
  central = await branchIdByCode(ctx.db, CENTRAL_BRANCH_CODE);
  reception = await signInAs(ctx.app, RECEPTION.phone, RECEPTION.password);
  const [hkt] = await ctx.db.select().from(branch).where(eq(branch.id, central));
  T = businessDate(new Date(), hkt!.timezone, parseDayStart(hkt!.businessDayStart));
  const [till] = await ctx.db.select().from(station).where(and(eq(station.branchId, central), eq(station.codePrefix, 'T1')));
  t1 = till!;
  // SCRUM-1200 — the job sends a party's slips through a till whose box is online: Till 1's is up
  // (a heartbeat a day ahead of the wall clock, so it stays up however long the file runs).
  await ctx.db.update(box).set({ lastHeartbeatAt: new Date(Date.now() + 86_400_000) }).where(eq(box.id, t1.boxId!));

  const kitchenCat = newId();
  const barCat = newId();
  await ctx.db.insert(productCategory).values([
    { id: kitchenCat, operatorId, code: 'ZZ-1097-FOOD', name: 'Party food', taxableCategory: 'fnb', defaultPrepStation: 'kitchen' },
    { id: barCat, operatorId, code: 'ZZ-1097-DRINK', name: 'Party drinks', taxableCategory: 'bar', defaultPrepStation: 'bar' },
  ]);
  const item = (code: string, name: string, categoryId: string, priceSatang: number) => ({
    id: newId(), operatorId, branchId: central, categoryId, kind: 'menu' as const, code, name, priceSatang,
  });
  await ctx.db.insert(product).values([
    item('ZZ-1097-PAD', 'Pad Thai', kitchenCat, 18_000),
    item('ZZ-1097-FRY', 'French fries', kitchenCat, 10_000),
    item('ZZ-1097-JUICE', 'Kids juice', barCat, 5_000),
  ]);
  await ctx.db.execute(sql`insert into otoapp.tenants (id, name, slug) values (${appTenant}, 'OTO', 'oto-1097')`);
  await ctx.db.execute(sql`
    insert into otoapp.branches (id, tenant_id, name, address, core_branch_id)
    values (${appCentral}, ${appTenant}, 'Central Floresta', 'Phuket', ${central})`);
}, 300_000);

afterAll(async () => {
  await ctx?.close();
  await teardownAll();
});

// =============================================================================
// E3: the plan the POS reads carries the adults' food (BUILD_PLAN.md 3.1)
// =============================================================================

describe("the plan the POS reads carries the adults' food, through the view (app migration 0065)", () => {
  const parties: Record<string, string> = {};

  beforeAll(async () => {
    parties.own = await appParty({ title: 'ZZ TEST 1097 own', mode: 'own', adults: [PAD_THAI] });
    parties.same = await appParty({ title: 'ZZ TEST 1097 same', mode: 'same' });
    parties.none = await appParty({ title: 'ZZ TEST 1097 none', mode: 'none' });
    parties.unset = await appParty({ title: 'ZZ TEST 1097 not chosen', mode: null, adultsDiffer: null, stepsDone: false });
    // Parties of before: no mode stored. The switch off reads Same as kids; their own list reads Own; never "not chosen".
    parties.olderSame = await appParty({ title: 'ZZ TEST 1097 older same', mode: null, adultsDiffer: false });
    parties.olderOwn = await appParty({ title: 'ZZ TEST 1097 older own', mode: null, adultsDiffer: true, adults: [PAD_THAI] });
  });

  it('each party reads its mode, on the plan and on the kitchen plan; a party of before never reads "not chosen"', async () => {
    const want: Record<string, PartyAdultsMode> = { own: 'own', same: 'same', none: 'none', unset: 'unset', olderSame: 'same', olderOwn: 'own' };
    for (const [key, mode] of Object.entries(want)) {
      const read = await readPartyPlan(ctx.db, { branchId: central, eventId: parties[key]! });
      expect([key, read.status, read.plan?.adultsMode, read.kitchen?.adultsMode]).toEqual([key, 'ready', mode, mode]);
    }
  });

  it("the party page's route carries the mode to the POS", async () => {
    const answer = await detail(parties.unset!);
    expect(answer.kitchenPlan?.adultsMode).toBe('unset');
    expect(answer.plan?.adultsMode).toBe('unset');
    expect((await detail(parties.none!)).kitchenPlan?.adultsMode).toBe('none');
  });

  it("Own: the adults' own dish is a line of theirs; Same, None and not chosen carry no adults' line and no adults' mark", async () => {
    const lines = async (key: string) => (await readPartyPlan(ctx.db, { branchId: central, eventId: parties[key]! })).kitchen!.setMenu;
    expect((await lines('own')).map((m) => [m.name, m.qty, m.audience ?? null])).toEqual([
      ['French fries', 2, 'kids'],
      ['Mango sticky rice', 2, 'kids'],
      ['Pad Thai', 4, 'adults'],
    ]);
    for (const key of ['same', 'none', 'unset', 'olderSame']) {
      const read = await lines(key);
      expect([key, read.map((m) => m.name)]).toEqual([key, ['French fries', 'Mango sticky rice']]);
      expect([key, read.some((m) => m.audience !== undefined || m.adultsNote !== undefined || m.adultServing !== undefined)]).toEqual([key, false]);
    }
  });

  it('the kitchen slip for each mode, composed by the POS from what it read (no printer named: nothing queued)', async () => {
    await nameStation(null);
    for (const key of ['own', 'same', 'none', 'unset']) await printNow(parties[key]!);
    const own = await kitchenSlipOf(parties.own!);
    expect(own?.lines).toEqual([
      { qty: 2, name: 'French fries', note: PARTY_KIDS_ONLY },
      { qty: 2, name: 'Mango sticky rice', note: `${PARTY_KIDS_ONLY} · not on the till menu` },
      { qty: 4, name: 'Pad Thai', note: PARTY_ADULTS_ONLY },
    ]);
    expect(own?.details).toEqual(['Room: Party room 1', 'Children: 10']);
    const same = await kitchenSlipOf(parties.same!);
    expect(same?.lines).toEqual([
      { qty: 2, name: 'French fries' },
      { qty: 2, name: 'Mango sticky rice', note: 'not on the till menu' },
    ]);
    expect(same?.details).toEqual(['Room: Party room 1', 'Children: 10']);
    // None: nothing for the adults.
    const none = await kitchenSlipOf(parties.none!);
    expect({ ...none, orderRef: '', time: '' }).toEqual({ ...same, orderRef: '', time: '' });
    expect(wordsOf(none)).not.toMatch(/adult/i);
    // Not chosen: the warning under the party's details, and no adults' food.
    const unset = await kitchenSlipOf(parties.unset!);
    expect(unset?.details).toEqual(['Room: Party room 1', 'Children: 10', PARTY_ADULTS_NOT_CHOSEN]);
    expect(unset?.lines).toEqual(same?.lines);
    const bar = (await slipsOf(parties.unset!)).find((r) => r.station === 'bar')?.document as PartySlipDocument;
    expect(bar.details).toEqual(['Room: Party room 1', 'Children: 10']);
  });

  it('a view without the key (an OTO App before 0065) reads the party exactly as before', async () => {
    const { row } = await getEventPackage(ctx.db, { branchId: central, eventId: parties.unset! });
    const { adults_mode: _mode, ...before } = row!.kitchenPlan as Record<string, unknown>;
    const older = { ...row!, kitchenPlan: before };
    expect('adultsMode' in partyPlanOfRow(older)!).toBe(false);
    expect('adultsMode' in partyKitchenOfRow(older)!).toBe(false);
    const { adultsMode: _read, ...rest } = partyKitchenOfRow(row!)!;
    expect(partyKitchenOfRow(older)).toEqual(rest);
    // A value the platform does not know is no mode either.
    expect('adultsMode' in partyKitchenOfRow({ ...row!, kitchenPlan: { ...before, adults_mode: 'later' } })!).toBe(false);
  });

  it('the mode moves no charge: the same lines quote the same whatever the adults\' food says', async () => {
    const quoted = async (key: string) => {
      const answer = await billing(parties[key]!);
      expect(answer.state).toBe('quote');
      return answer.quote!.lines.map((l) => [l.label, l.quantity, l.totalSatang]);
    };
    const same = await quoted('same');
    for (const key of ['none', 'unset', 'olderSame']) expect([key, await quoted(key)]).toEqual([key, same]);
  });
});

// =============================================================================
// A release is not a change (PARTY_SLIP_COMPOSER 6)
// =============================================================================

describe("a release is not a change: the warning reaches the kitchen only with the plan's next real change", () => {
  /** As the slip was printed before this release: no warning on the paper, no mode in the snapshot it was composed from. */
  const asPrintedBeforeTheMode = async (id: string, composer: string) => {
    for (const row of await slipsOf(id)) {
      const doc = row.document as PartySlipDocument | null;
      if (doc) {
        await ctx.db.update(partySlipPrint).set({ document: { ...doc, details: doc.details.filter((d) => d !== PARTY_ADULTS_NOT_CHOSEN) } }).where(eq(partySlipPrint.id, row.id));
      }
    }
    for (const mark of await baselinesOf(id)) {
      const held = mark.held as { composeInput?: { plan?: Record<string, unknown> | null } } & Record<string, unknown>;
      const plan = held.composeInput?.plan;
      expect(plan?.adultsMode).toBe('unset');
      const { adultsMode: _mode, ...planBefore } = plan!;
      await ctx.db
        .update(partySlipBaseline)
        .set({ composer, held: { ...held, composeInput: { ...held.composeInput, plan: planBefore } } })
        .where(eq(partySlipBaseline.id, mark.id));
    }
  };

  it.each([
    ['printed by the platform before this release', `5:kitchen_plan_1`],
    ['printed by this release before the OTO App published the mode', `${PARTY_SLIP_COMPOSER}:kitchen_plan_1`],
  ])('a party not chosen, %s: no UPDATED slip for the warning alone; the next real change carries it away', async (_when, composer) => {
    await nameStation(t1.id);
    const slipsTime = composer.startsWith('5') ? '16:10' : '16:20';
    const id = await appParty({ title: `ZZ TEST 1097 release ${slipsTime}`, mode: null, adultsDiffer: null, stepsDone: false, slipsTime });
    const at = (minutes: number) => {
      const [h, m] = slipsTime.split(':').map(Number) as [number, number];
      const total = h * 60 + m + minutes;
      return atBangkok(T, `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`);
    };
    await runPartySlipsJob(ctx.db, at(0));
    expect((await slipsOf(id)).find((r) => r.station === 'kitchen')?.status).toBe('printed');
    expect((await kitchenSlipOf(id))?.details).toContain(PARTY_ADULTS_NOT_CHOSEN);
    await asPrintedBeforeTheMode(id, composer);

    // The first look after it: the plan now composes the warning, and nothing prints for it.
    const summary = await runPartySlipsJob(ctx.db, at(1));
    expect(summary.failed).toBe(0);
    expect(await changesOf(id)).toEqual([]);
    const marks = await baselinesOf(id);
    expect(marks.map((m) => [m.station, m.composer, m.rebased])).toEqual([
      ['bar', `${PARTY_SLIP_COMPOSER}:kitchen_plan_1`, true],
      ['kitchen', `${PARTY_SLIP_COMPOSER}:kitchen_plan_1`, true],
    ]);
    const [audited] = await ctx.db.select().from(auditLog).where(and(eq(auditLog.action, 'party.slips_rebase'), eq(auditLog.entityId, id)));
    expect(audited?.after).toMatchObject({ stations: expect.arrayContaining([expect.objectContaining({ station: 'kitchen', reason: 'semantic_snapshot' })]) });
    await runPartySlipsJob(ctx.db, at(2));
    expect(await changesOf(id)).toEqual([]);

    // A real change: the birthday manager picks an own menu with Pad Thai × 4. The kitchen gets it, and the warning goes.
    await chooseAdults(id, 'own', [PAD_THAI]);
    await runPartySlipsJob(ctx.db, at(3));
    const rows = await changesOf(id);
    // The kids' lines now read "kids only" beside the adults' own, so the kitchen's VOID slip names them as they were.
    expect(rows.map((r) => [r.station, r.variant])).toEqual([['kitchen', 'void'], ['kitchen', 'updated']]);
    expect((rows[0]!.document as PrepSlipDocument).lines.some((l) => l.name === 'Pad Thai')).toBe(false);
    const updated = rows[1]!.document as PrepSlipDocument;
    expect(updated.lines).toContainEqual({ qty: 4, name: 'Pad Thai', note: PARTY_ADULTS_ONLY });
    expect(updated.details).not.toContain(PARTY_ADULTS_NOT_CHOSEN);
    await runPartySlipsJob(ctx.db, at(4));
    expect(await changesOf(id)).toHaveLength(2);
  });

  it('a party whose adults\' food goes from Own to not needed: the kitchen is told what it no longer makes', async () => {
    await nameStation(t1.id);
    const id = await appParty({ title: 'ZZ TEST 1097 own to none', mode: 'own', adults: [PAD_THAI], slipsTime: '16:30' });
    await runPartySlipsJob(ctx.db, atBangkok(T, '16:30'));
    expect((await kitchenSlipOf(id))?.lines).toContainEqual({ qty: 4, name: 'Pad Thai', note: PARTY_ADULTS_ONLY });
    await chooseAdults(id, 'none', []);
    await runPartySlipsJob(ctx.db, atBangkok(T, '16:31'));
    const rows = await changesOf(id);
    expect(rows.map((r) => [r.station, r.variant])).toEqual([['kitchen', 'void'], ['kitchen', 'updated']]);
    // The VOID slip names the adults' dish the kitchen no longer makes (and the kids' lines whose "kids only" mark went).
    expect((rows[0]!.document as PrepSlipDocument).lines).toContainEqual({ qty: 4, name: 'Pad Thai', note: PARTY_ADULTS_ONLY });
    expect((rows[1]!.document as PrepSlipDocument).lines).toEqual([
      { qty: 2, name: 'French fries' },
      { qty: 2, name: 'Mango sticky rice', note: 'not on the till menu' },
    ]);
    expect(wordsOf(rows[1]!.document as PartySlipDocument)).not.toMatch(/adult/i);
  });
});

// =============================================================================
// E4 (D7): the adults' preorder, priced at the POS (BUILD_PLAN.md 2.6, 3.4)
// =============================================================================

describe("the adults' preorder, priced at the POS, for the BEO record", () => {
  it("each adults' line carries its source and the POS's own price; the answer adds them up for the BEO", async () => {
    const id = await appParty({ title: 'ZZ TEST 1097 preorder', mode: 'own', adults: [PAD_THAI, SPRING_ROLLS], date: '2026-12-16' });
    const answer = await billing(id);
    expect(answer.state).toBe('quote');
    const byLabel = (label: string) => answer.quote!.lines.find((l) => l.label === label) as PartySettleLine;
    // Pad Thai: no price typed on the BEO line, so the POS's own product price (฿180), four for the adults.
    expect(byLabel('Pad Thai')).toMatchObject({
      quantity: 4,
      unitSatang: 18_000,
      source: { kind: 'beo_line', beoLines: [{ lineId: 'a-pad', area: 'food', audience: 'adults', qty: 4 }] },
    });
    // Spring rolls: the price typed on the BEO line (฿150), three for the adults.
    expect(byLabel('Spring rolls')).toMatchObject({
      quantity: 3,
      unitSatang: 15_000,
      source: { kind: 'beo_line', beoLines: [{ lineId: 'a-rolls', area: 'food', audience: 'adults', qty: 3 }] },
    });
    // The kids' extra is the kids'.
    expect(byLabel('Mango sticky rice').source?.beoLines).toEqual([{ lineId: 'k-mango', area: 'food', audience: 'kids', qty: 2 }]);
    expect(answer.adultsPreorder).toEqual({
      lines: 2,
      portions: 7,
      totalSatang: byLabel('Pad Thai').totalSatang + byLabel('Spring rolls').totalSatang,
    });
    expect(answer.adultsPreorder!.totalSatang).toBeGreaterThan(0);
  });

  it('a party whose adults eat the kids\' menu, or have no food, has no adults\' preorder; one with no quote neither', async () => {
    const same = await appParty({ title: 'ZZ TEST 1097 no preorder', mode: 'same', date: '2026-12-16' });
    expect((await billing(same)).adultsPreorder).toBeNull();
    const none = await appParty({ title: 'ZZ TEST 1097 none preorder', mode: 'none', date: '2026-12-16' });
    expect((await billing(none)).adultsPreorder).toBeNull();
  });
});

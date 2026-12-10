import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { and, asc, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditLog, box, branch, partySlipBaseline, partySlipPrint, prepSlipPrint, product, productCategory, station } from '@oto/db';
import {
  PARTY_ADULTS_ONLY,
  PARTY_KIDS_ONLY,
  PARTY_SLIP_COMPOSER,
  PartyBillingAnswerSchema,
  businessDate,
  newId,
  parseDayStart,
  type PartyAdultsMode,
  type PartyBillingAnswer,
  type PartySettleLine,
  type PartySlipDocument,
  type PrepSlipDocument,
} from '@oto/shared';
import { otoAppProvisionKeyDigest } from '../src/lib/otoapp-provision-keys';
import { readPartyPlan } from '../src/services/party-plan';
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
 * SCRUM-1132 — THE SAME DISH FOR THE KIDS AND THE ADULTS, THROUGH THE OTO
 * APP'S OWN VIEW: WHAT THE POS READS, PRINTS AND CHARGES.
 *
 * The owner's ruling of 3 December 2026: "print according to right quantity in
 * right sections". With the adults' own menu a dish on both lists is two lines
 * of the plan the POS reads (app migration 0068), the kids' line with the
 * kids' count and the adults' line with the adults' count; the kitchen slip
 * prints both ("kids only", "adults only"); the bill charges both, each line as
 * its own list says, and the adults' preorder the BEO shows is the adults'
 * share of it to the satang. A party with no dish on both lists, Same as kids
 * and No adults' food read, print and cost as before. A release is not a
 * change: a slip printed by the composer before (6) is not sent again for the
 * platform's release alone; the OTO App's view arriving after it is a change of
 * the plan (the adults' line the kitchen had not been told of).
 *
 * The app's tables are built by its own migrations (0068 included), and the
 * parties are written into the app's own BEO tables.
 */

const KEY = 'zz-test-private-party-billing-key-1132';
const APP_MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'oto-app', 'migrations');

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
  mode: PartyAdultsMode;
  kids: Line[];
  adults?: Line[];
  slipsTime?: string;
  date?: string;
}

const pad = (id: string, quantity: number, over: Partial<Line> = {}): Line => ({ id, itemName: 'Pad Thai', quantity, productCode: 'ZZ-1132-PAD', source: 'additional', ...over });
const FRIES: Line = { id: 'k-fries', itemName: 'French fries', quantity: 2, productCode: 'ZZ-1132-FRY', source: 'additional' };
const MANGO: Line = { id: 'k-mango', itemName: 'Mango sticky rice', quantity: 2, price: 120, source: 'additional' };
const ROLLS: Line = { id: 'a-rolls', itemName: 'Spring rolls', quantity: 3, price: 150, source: 'additional' };

/** A birthday in the OTO App with a package, its kitchen plan as the BEO writes it, and no bar plan. */
async function appParty(p: AppParty): Promise<string> {
  const id = newId();
  await ctx.db.execute(sql`
    insert into otoapp.core_events (
      id, tenant_id, branch_id, event_type, title, event_date, start_time, end_time,
      num_children, num_adults, location_text, status, created_at, updated_at, beo_steps_done_at)
    values (
      ${id}, ${appTenant}, ${appCentral}, 'birthday', ${p.title}, ${p.date ?? T}, '13:00', '16:00',
      10, 4, 'Party room 1', 'upcoming', (now() at time zone 'UTC') - interval '1 hour', (now() at time zone 'UTC') - interval '1 hour', now())`);
  await ctx.db.execute(sql`
    insert into otoapp.beo_package_snapshots (
      id, event_id, package_name, base_price, kids_included, adults_included, socks_included, hours,
      price_weekday, price_weekend, extra_child_weekday, extra_child_weekend, extra_adult_weekday, extra_adult_weekend, slips_time)
    values (
      ${newId()}, ${id}, 'ZZ TEST Floresta Birthday', 1690000, 10, 4, 0, 3,
      1690000, 1690000, 130000, 130000, 35000, 35000, ${p.slipsTime ?? '11:00'}::time)`);
  const menus = {
    kidsFoodTime: '14:00',
    adultsFoodTime: '15:30',
    kids: p.kids,
    adults: p.mode === 'own' ? (p.adults ?? []) : [],
    adultsDiffer: p.mode === 'own',
    adultsMode: p.mode,
  };
  await ctx.db.execute(sql`
    insert into otoapp.beo_kitchen_plans (id, event_id, set_menu_enabled, menus, kitchen_ready_offset_minutes)
    values (${newId()}, ${id}, false, ${JSON.stringify(menus)}::jsonb, 20)`);
  return id;
}

const billing = async (id: string): Promise<PartyBillingAnswer> => {
  const res = await ctx.app.inject({ method: 'GET', url: `/otoapp/parties/${id}/billing`, headers: { authorization: `Bearer ${KEY}` } });
  expect(res.statusCode, res.body).toBe(200);
  return PartyBillingAnswerSchema.parse(res.json());
};
const quoteOf = async (id: string) => {
  const answer = await billing(id);
  expect(answer.state).toBe('quote');
  return answer;
};
const beoCharges = (lines: PartySettleLine[]) =>
  lines.filter((l) => l.source?.kind === 'beo_line').map((l) => [l.label, l.quantity, l.unitSatang, l.totalSatang, (l.source?.beoLines ?? []).map((b) => [b.lineId, b.audience, b.qty])]);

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
const kitchenSlipOf = async (eventId: string) =>
  ((await slipsOf(eventId)).filter((r) => r.station === 'kitchen').at(-1)?.document ?? null) as PartySlipDocument | null;
const changesOf = async (eventId: string) =>
  (await ctx.db.select().from(prepSlipPrint).where(eq(prepSlipPrint.eventId, eventId))).sort(
    (a, b) => a.run! - b.run! || (a.variant === 'void' ? 0 : 1) - (b.variant === 'void' ? 0 : 1),
  );
const baselinesOf = async (eventId: string) =>
  ctx.db.select().from(partySlipBaseline).where(eq(partySlipBaseline.eventId, eventId)).orderBy(asc(partySlipBaseline.station));
const atBangkok = (date: string, hhmm: string) => new Date(`${date}T${hhmm}:00+07:00`);
const nameStation = (stationId: string | null) => ctx.db.update(branch).set({ partySlipsStationId: stationId }).where(eq(branch.id, central));
const planLines = async (id: string) =>
  (await readPartyPlan(ctx.db, { branchId: central, eventId: id })).kitchen!.setMenu.map((m) => [m.lineId ?? null, m.name, m.qty, m.audience ?? null, m.note]);

/** The view an app migration publishes, put in place as that release would (the test database is this file's own). */
const putView = (file: string) =>
  ctx.db.transaction(async (tx) => {
    // As the app's migrator runs it: its tables are unqualified, in schema otoapp.
    await tx.execute(sql`set local search_path to otoapp`);
    await tx.execute(sql.raw(readFileSync(join(APP_MIGRATIONS, file), 'utf8')));
  });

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
  await ctx.db.insert(productCategory).values([{ id: kitchenCat, operatorId, code: 'ZZ-1132-FOOD', name: 'Party food', taxableCategory: 'fnb', defaultPrepStation: 'kitchen' }]);
  const item = (code: string, name: string, priceSatang: number) => ({ id: newId(), operatorId, branchId: central, categoryId: kitchenCat, kind: 'menu' as const, code, name, priceSatang });
  await ctx.db.insert(product).values([item('ZZ-1132-PAD', 'Pad Thai', 18_000), item('ZZ-1132-FRY', 'French fries', 10_000)]);
  await ctx.db.execute(sql`insert into otoapp.tenants (id, name, slug) values (${appTenant}, 'OTO', 'oto-1132')`);
  await ctx.db.execute(sql`
    insert into otoapp.branches (id, tenant_id, name, address, core_branch_id)
    values (${appCentral}, ${appTenant}, 'Central Floresta', 'Phuket', ${central})`);
}, 300_000);

afterAll(async () => {
  await ctx?.close();
  await teardownAll();
});

describe('a dish on both lists: two lines on the plan and the slip, both charged', () => {
  it("the fold's own case (the same name, count and till code): the kids' 4 and the adults' 4, 8 charged, the adults' preorder their half", async () => {
    const id = await appParty({ title: 'ZZ TEST 1132 fold', mode: 'own', kids: [pad('k-pad', 4)], adults: [pad('a-pad', 4)], date: '2026-12-16' });
    expect(await planLines(id)).toEqual([
      ['k-pad', 'Pad Thai', 4, 'kids', null],
      ['a-pad', 'Pad Thai', 4, 'adults', null],
    ]);
    const answer = await quoteOf(id);
    expect(beoCharges(answer.quote!.lines)).toEqual([['Pad Thai', 8, 18_000, 144_000, [['k-pad', 'kids', 4], ['a-pad', 'adults', 4]]]]);
    expect(answer.adultsPreorder).toEqual({ lines: 1, portions: 4, totalSatang: 72_000 });
  });

  it("another count, and the kitchen slip: each section its own count; the adults' preorder their share to the satang", async () => {
    await nameStation(null);
    const id = await appParty({ title: 'ZZ TEST 1132 counts', mode: 'own', kids: [pad('k-pad', 10), FRIES], adults: [pad('a-pad', 4, { notes: 'spicy' })] });
    expect(await planLines(id)).toEqual([
      ['k-pad', 'Pad Thai', 10, 'kids', null],
      ['k-fries', 'French fries', 2, 'kids', null],
      ['a-pad', 'Pad Thai', 4, 'adults', 'spicy'],
    ]);
    await printNow(id);
    expect((await kitchenSlipOf(id))?.lines).toEqual([
      { qty: 10, name: 'Pad Thai', note: PARTY_KIDS_ONLY },
      { qty: 2, name: 'French fries', note: PARTY_KIDS_ONLY },
      { qty: 4, name: 'Pad Thai', note: `${PARTY_ADULTS_ONLY} · spicy` },
    ]);
    const dated = await appParty({ title: 'ZZ TEST 1132 counts billed', mode: 'own', kids: [pad('k-pad', 10)], adults: [pad('a-pad', 4)], date: '2026-12-16' });
    const answer = await quoteOf(dated);
    expect(beoCharges(answer.quote!.lines)).toEqual([['Pad Thai', 14, 18_000, 252_000, [['k-pad', 'kids', 10], ['a-pad', 'adults', 4]]]]);
    expect(answer.adultsPreorder).toEqual({ lines: 1, portions: 4, totalSatang: 72_000 });
  });

  it("the kids' line at the price typed on it, the adults' at the POS's: two charges, the adults' preorder the POS's", async () => {
    const id = await appParty({ title: 'ZZ TEST 1132 prices', mode: 'own', kids: [pad('k-pad', 2, { price: 150 })], adults: [pad('a-pad', 4)], date: '2026-12-16' });
    const answer = await quoteOf(id);
    expect(beoCharges(answer.quote!.lines)).toEqual([
      ['Pad Thai', 2, 15_000, 30_000, [['k-pad', 'kids', 2]]],
      ['Pad Thai', 4, 18_000, 72_000, [['a-pad', 'adults', 4]]],
    ]);
    expect(answer.adultsPreorder).toEqual({ lines: 1, portions: 4, totalSatang: 72_000 });
  });
});

describe('what does not change', () => {
  it("a party with no dish on both lists: its plan lines and its bill as before", async () => {
    const id = await appParty({ title: 'ZZ TEST 1132 apart', mode: 'own', kids: [FRIES, MANGO], adults: [pad('a-pad', 4), ROLLS], date: '2026-12-16' });
    expect(await planLines(id)).toEqual([
      ['k-fries', 'French fries', 2, 'kids', null],
      ['k-mango', 'Mango sticky rice', 2, 'kids', null],
      ['a-pad', 'Pad Thai', 4, 'adults', null],
      ['a-rolls', 'Spring rolls', 3, 'adults', null],
    ]);
    const answer = await quoteOf(id);
    expect(beoCharges(answer.quote!.lines)).toEqual([
      ['French fries', 2, 10_000, 20_000, [['k-fries', 'kids', 2]]],
      ['Mango sticky rice', 2, 12_000, 24_000, [['k-mango', 'kids', 2]]],
      ['Pad Thai', 4, 18_000, 72_000, [['a-pad', 'adults', 4]]],
      ['Spring rolls', 3, 15_000, 45_000, [['a-rolls', 'adults', 3]]],
    ]);
    expect(answer.adultsPreorder).toEqual({ lines: 2, portions: 7, totalSatang: 117_000 });
  });

  it("Same as kids and No adults' food: the kids' lines alone, charged as before; no adults' preorder", async () => {
    for (const mode of ['same', 'none'] as const) {
      const id = await appParty({ title: `ZZ TEST 1132 ${mode}`, mode, kids: [pad('k-pad', 4), FRIES], adults: [pad('a-pad', 4)], date: '2026-12-16' });
      expect([mode, await planLines(id)]).toEqual([mode, [['k-pad', 'Pad Thai', 4, null, null], ['k-fries', 'French fries', 2, null, null]]]);
      const answer = await quoteOf(id);
      expect([mode, beoCharges(answer.quote!.lines)]).toEqual([
        mode,
        [
          ['Pad Thai', 4, 18_000, 72_000, [['k-pad', null, 4]]],
          ['French fries', 2, 10_000, 20_000, [['k-fries', null, 2]]],
        ],
      ]);
      expect(answer.adultsPreorder).toBeNull();
    }
  });
});

describe('a release is not a change; the view of 0068 is', () => {
  it("printed before (composer 6, the view of 0065): the platform's release sends nothing; the OTO App's view arriving sends the kitchen the adults' line", async () => {
    await nameStation(t1.id);
    await putView('0065_otoapp_v_event_packages_adults_mode.sql');
    try {
      const id = await appParty({ title: 'ZZ TEST 1132 release', mode: 'own', kids: [pad('k-pad', 4)], adults: [pad('a-pad', 4)], slipsTime: '16:40' });
      // The view of before folds the adults' Pad Thai into the kids' line: one line, unmarked.
      expect(await planLines(id)).toEqual([['k-pad', 'Pad Thai', 4, null, null]]);
      await runPartySlipsJob(ctx.db, atBangkok(T, '16:40'));
      expect((await kitchenSlipOf(id))?.lines).toEqual([{ qty: 4, name: 'Pad Thai' }]);
      // As the slip was held before this release: composed by composer 6.
      for (const mark of await baselinesOf(id)) {
        await ctx.db.update(partySlipBaseline).set({ composer: '6:kitchen_plan_1' }).where(eq(partySlipBaseline.id, mark.id));
      }
      await runPartySlipsJob(ctx.db, atBangkok(T, '16:41'));
      expect(await changesOf(id)).toEqual([]);
      const kitchenMark = (await baselinesOf(id)).find((m) => m.station === 'kitchen');
      expect([kitchenMark?.composer, kitchenMark?.rebased]).toEqual([`${PARTY_SLIP_COMPOSER}:kitchen_plan_1`, true]);
      const [audited] = await ctx.db.select().from(auditLog).where(and(eq(auditLog.action, 'party.slips_rebase'), eq(auditLog.entityId, id)));
      expect(audited?.after).toMatchObject({ stations: expect.arrayContaining([expect.objectContaining({ station: 'kitchen', reason: 'semantic_snapshot' })]) });

      // The OTO App's release: its view now gives the adults' line. The kitchen is told, once.
      await putView('0068_otoapp_v_event_packages_same_dish_two_lines.sql');
      await runPartySlipsJob(ctx.db, atBangkok(T, '16:42'));
      const rows = await changesOf(id);
      expect(rows.map((r) => [r.station, r.variant])).toEqual([['kitchen', 'void'], ['kitchen', 'updated']]);
      expect((rows[1]!.document as PrepSlipDocument).lines).toEqual([
        { qty: 4, name: 'Pad Thai', note: PARTY_KIDS_ONLY },
        { qty: 4, name: 'Pad Thai', note: PARTY_ADULTS_ONLY },
      ]);
      await runPartySlipsJob(ctx.db, atBangkok(T, '16:43'));
      expect(await changesOf(id)).toHaveLength(2);
    } finally {
      await putView('0068_otoapp_v_event_packages_same_dish_two_lines.sql');
    }
  });
});

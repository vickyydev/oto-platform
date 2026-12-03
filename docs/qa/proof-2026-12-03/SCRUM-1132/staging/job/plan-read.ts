// SCRUM-1132 proof read, run as a one-off job on the api image (cwd apps/api). READ ONLY: the
// pool's every transaction is read only (checked first; the job stops if it is not).
//
// For every upcoming party at every park (today or later on the park's clock), each as the POS
// reads it:
//   - the plan the POS reads (`readPartyPlan`: the kitchen plan and the plan with its package),
//   - the kitchen and bar slips the platform composes from it (`composePartySlips`, with each till
//     code's station as the slips job resolves it; a fixed party name and time, so only the plan
//     and the composer move the fingerprint),
//   - the bill (`partyBillingForOtoApp`, the record's read: the quote before settlement, the sale
//     after) as its figures and as a hash of the whole answer,
//   - the view's own kitchen_plan column (md5) and whether the party's two lists share a dish name
//     (the adults' own menu saved on), which are the only parties the release may move.
// Printed: one line per party with its id (kept on the proving computer, outside the repository)
// and short hashes only; no name, no phone, no price list.
import { createHash } from 'node:crypto';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { getDb, closeDb, branch, product } from '@oto/db';
import { composePartySlips } from '@oto/shared';
import { readPartyPlan } from './src/services/party-plan';
import { partyBillingForOtoApp, batchItemOf } from './src/services/party-billing';
import { resolveItemPrepStations } from './src/services/menu';

const MODE = process.argv[2] ?? 'before';
const u = new URL(String(process.env.DATABASE_URL));
u.searchParams.set('options', '-c default_transaction_read_only=on');
const db = getDb(u.toString(), { max: 2, statementTimeoutMs: 120000, applicationName: 'scrum-1132-proof-read' });
const out = (tag: string, v: unknown) => console.log(`${tag}|${JSON.stringify(v)}`);
const sha = (v: unknown) => createHash('sha256').update(JSON.stringify(v ?? null)).digest('hex').slice(0, 16);
const errOf = (e: unknown) => {
  const x = e as { code?: string; name?: string; statusCode?: number; message?: string };
  return { error: String(x?.code ?? x?.name ?? 'Error'), status: x?.statusCode ?? null, msg: String(x?.message ?? '').slice(0, 160) };
};

const ro = await db.execute<{ default_transaction_read_only: string }>(sql`show default_transaction_read_only`);
out('RO', ro.rows[0]);
if (ro.rows[0]?.default_transaction_read_only !== 'on') throw new Error('not read only: stopping');
out('MODE', { mode: MODE, at: new Date().toISOString() });

const parks = await db.select({ id: branch.id, operatorId: branch.operatorId, name: branch.name }).from(branch);
const opOf = new Map(parks.map((p) => [p.id.toLowerCase(), p.operatorId]));
const ev = await db.execute<{ id: string; branch_id: string; start_date: string }>(
  sql`select id::text as id, branch_id::text as branch_id, start_date::text as start_date from otoapp_v.events
       where type = 'party' and start_date >= to_char((now() at time zone 'Asia/Bangkok')::date, 'YYYY-MM-DD') order by start_date, id`,
);
const parties = ev.rows.filter((r) => opOf.has(r.branch_id.toLowerCase()));
out('N', {
  parties: parties.length,
  parks: [...new Set(parties.map((p) => p.branch_id))].map((b) => ({ b: b.slice(0, 8), name: parks.find((p) => p.id === b)?.name, n: parties.filter((p) => p.branch_id === b).length })),
});

// The view's kitchen_plan and the two lists' shared dishes, per party (the HR app's own tables).
type Facts = { view: string | null; own: boolean; shared: number; folded: number; zz: boolean; archived: boolean; cancelled: boolean; today: boolean };
const facts = new Map<string, Facts>();
await db.transaction(async (tx) => {
  await tx.execute(sql`set local search_path to otoapp`);
  const rows = await tx.execute<Facts & { event_id: string }>(sql.raw(String.raw`
    with p as (
      select lower(v.event_id) as event_id, md5(coalesce(v.kitchen_plan::text, '')) as view, kp.menus,
        coalesce(e.title like 'ZZ TEST%', false) as zz, coalesce(e.is_archived, false) as archived,
        lower(coalesce(e.status, '')) in ('cancelled', 'canceled') as cancelled,
        v.party_date = (now() at time zone 'Asia/Bangkok')::date as today
      from otoapp_v.event_packages v
      join core_events e on e.id::varchar = v.event_id
      left join beo_kitchen_plans kp on kp.event_id = e.id
      where v.party_date >= (now() at time zone 'Asia/Bangkok')::date
    ), a as (
      select p.event_id, a.item from p
      cross join lateral jsonb_array_elements(case when jsonb_typeof(p.menus -> 'adults') = 'array' then p.menus -> 'adults' else '[]'::jsonb end) a(item)
      where jsonb_typeof(p.menus) = 'object' and p.menus -> 'adultsDiffer' = 'true'::jsonb
        and jsonb_typeof(a.item) = 'object' and btrim(coalesce(a.item ->> 'itemName', '')) <> ''
    ), m as (
      select a.event_id,
        exists (select 1 from p, jsonb_array_elements(case when jsonb_typeof(p.menus -> 'kids') = 'array' then p.menus -> 'kids' else '[]'::jsonb end) k(item)
          where p.event_id = a.event_id and jsonb_typeof(k.item) = 'object'
            and lower(regexp_replace(btrim(coalesce(k.item ->> 'itemName', '')), '\s+', ' ', 'g'))
              = lower(regexp_replace(btrim(coalesce(a.item ->> 'itemName', '')), '\s+', ' ', 'g'))) as same_name,
        exists (select 1 from p, jsonb_array_elements(case when jsonb_typeof(p.menus -> 'kids') = 'array' then p.menus -> 'kids' else '[]'::jsonb end) k(item)
          where p.event_id = a.event_id and jsonb_typeof(k.item) = 'object'
            and lower(regexp_replace(btrim(coalesce(k.item ->> 'itemName', '')), '\s+', ' ', 'g'))
              = lower(regexp_replace(btrim(coalesce(a.item ->> 'itemName', '')), '\s+', ' ', 'g'))
            and (case when k.item ->> 'quantity' ~ '^[1-9][0-9]{0,5}$' then (k.item ->> 'quantity')::integer else 1 end)
              = (case when a.item ->> 'quantity' ~ '^[1-9][0-9]{0,5}$' then (a.item ->> 'quantity')::integer else 1 end)
            and btrim(coalesce(k.item ->> 'productCode', '')) = btrim(coalesce(a.item ->> 'productCode', ''))) as same_dish
      from a
    )
    select p.event_id, p.view, p.zz, p.archived, p.cancelled, p.today,
      (jsonb_typeof(p.menus) = 'object' and p.menus -> 'adultsDiffer' = 'true'::jsonb) as own,
      coalesce((select count(*) from m where m.event_id = p.event_id and m.same_name), 0)::int as shared,
      coalesce((select count(*) from m where m.event_id = p.event_id and m.same_dish), 0)::int as folded
    from p`));
  for (const r of rows.rows) facts.set(r.event_id, { view: r.view, own: r.own === true, shared: Number(r.shared), folded: Number(r.folded), zz: r.zz === true, archived: r.archived === true, cancelled: r.cancelled === true, today: r.today === true });
});

let t0 = Date.now();
for (const p of parties) {
  const id = p.id.toLowerCase();
  const operatorId = opOf.get(p.branch_id.toLowerCase())!;
  const rec: Record<string, unknown> = { id, b: p.branch_id.slice(0, 8), d: p.start_date, ...(facts.get(id) ?? { view: null, own: false, shared: 0, folded: 0, zz: null, archived: null, cancelled: null, today: null }) };
  // Slips recorded for the party's day (any run): the slips job watches such a party for changes.
  rec.slipsOnDay = Number((await db.execute<{ n: number }>(sql`select count(*)::int as n from pos.party_slip_print where event_id::text = ${id} and party_date::text = ${p.start_date}`)).rows[0]?.n ?? 0);
  try {
    const read = await readPartyPlan(db, { branchId: p.branch_id, eventId: p.id });
    const k = read.kitchen;
    rec.planStatus = read.status;
    rec.kitchen = sha(k);
    rec.plan = sha(read.plan);
    rec.kitchenLines = k ? k.setMenu.length : null;
    rec.adultsLines = k ? k.setMenu.filter((l) => l.audience === 'adults').length : null;
    if (k) {
      const codes = [...new Set([...k.setMenu, ...k.barItems].map((m) => m.productCode).filter((c): c is string => !!c))];
      const prep = new Map<string, 'kitchen' | 'bar' | 'none'>();
      if (codes.length) {
        const rows = await db.select().from(product).where(and(eq(product.operatorId, operatorId), inArray(product.code, codes), isNull(product.archivedAt)));
        const resolved = await resolveItemPrepStations(db, rows);
        for (const row of rows) {
          const st = resolved.get(row.id);
          if (row.code && st) prep.set(row.code, st);
        }
      }
      const docs = composePartySlips({ plan: k, partyName: 'party', location: null, prepStationOf: (code) => prep.get(code) ?? null, printedAt: '00:00' });
      rec.kitchenSlip = sha(docs.kitchen?.lines ?? null);
      rec.barSlip = sha(docs.bar?.lines ?? null);
      rec.kitchenSlipLines = docs.kitchen?.lines.length ?? 0;
    }
  } catch (e) {
    rec.planError = errOf(e);
  }
  try {
    const a = await partyBillingForOtoApp(db, { operatorId, eventId: p.id });
    rec.bill = batchItemOf(a);
    rec.billFull = sha(a);
    rec.preorder = a.adultsPreorder?.totalSatang ?? null;
    rec.total = a.quote?.totalSatang ?? a.sale?.grossSatang ?? null;
  } catch (e) {
    rec.billError = errOf(e);
  }
  out('P', rec);
}
out('TOTAL_MS', Date.now() - t0);
await closeDb();
out('DONE', { at: new Date().toISOString() });

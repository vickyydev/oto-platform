// SCRUM-1132: which parties change when the same dish on the kids' and the adults' own list stops
// being folded into one line (app migration 0068), and the two gates the release waits on. READ
// ONLY: one transaction opened READ ONLY and rolled back; counts and short hashes only, no name, no
// id, no phone printed.
//
// On staging: a one-off job on oto-api-staging, on the staging database told by name.
//   node older-parties.mjs staging            the counts (COUNT_SQL)
//   node older-parties.mjs snapshot           each upcoming party's plan fingerprint (SNAPSHOT_SQL)
// On the live system, before a release (not run by this lane): the same SQL in a one-off job on the
// live HR app's own service, after `set search_path to otoapp`, as the live data jobs are run there;
// or print the job's command with
//   node older-parties.mjs print | print-snapshot
// and give it to whoever runs production jobs.
//
// What is counted (COUNT_SQL), of the parties the POS's view publishes, not archived and not
// cancelled; "upcoming" is today or later at the park, "own" is the adults' own menu saved on (the
// only parties that change):
//   upcoming_parties              the upcoming ones;
//   upcoming_own_menu             of them, the own ones;
//   parties_folded                upcoming own parties with an adults' line of the same name, count and
//                                 till code as a kids' line: shown and charged as ONE line under 0065,
//                                 as TWO after 0068;
//   folded_lines                  such adults' lines;
//   folded_charged_lines          of them, the lines the POS charges after 0068: an EXTRA with a till
//                                 code or a price, or any line whose code is one the BEO's New item door
//                                 minted (PARTY-…), a set-menu line's code read from the set menu as
//                                 0068 reads it (any other set-menu line is in the package);
//   parties_shared_name_only      upcoming own parties with a dish name on both lists and no line
//                                 folded: already two lines and two charges; the kitchen slip printed
//                                 "kids N · adults M" on one line and prints two lines after the release;
//   shared_name_only_newly_charged_lines  of their adults' lines, the set-menu ones with no till code of
//                                 their own that 0068 codes from the set menu with a PARTY-… code: not
//                                 charged under 0065 ("not on the till menu"), charged after it;
//   today_parties_shared          GATE 1. Own parties whose day is TODAY with a dish name on both lists
//                                 (folded or not): their kitchen slip changes when 0068 arrives (the
//                                 adults' line of its own, the kids' line marked "kids only"), so once
//                                 their slips have printed the slips job sends that kitchen a real VOID
//                                 and UPDATED slip at any hour of the park day. Deploy the HR app only
//                                 when this is 0, or after the park day has ended (midnight park time);
//   settled_parties_folded_billed GATE 2. Own parties of ANY day already settled at the POS
//                                 (`beo_event_billing.pos_order_ref`) holding a folded adults' line the
//                                 HR app's next BEO Save sends to the party's additional bill
//                                 (`approvedBeoBillingSources`: charge approved, no set-menu line, not
//                                 included, an id). Under 0065 the main sale charged that dish once, with
//                                 the kids' line; after 0068 the next Save of that party, for any reason,
//                                 bills the adults' line on an additional bill (or leaves its billing
//                                 pending when it has no entered price). Must be 0 before the HR app's
//                                 release, or each such party is put to the owner first;
//   settled_folded_billed_lines   such lines;
//   *_zz_test                     of each, the invented ZZ TEST parties.
//
// SNAPSHOT_SQL, to compare every upcoming party before and after a release without changing
// anything: per party, the first 8 characters of md5(event id), md5 of the view's whole
// `kitchen_plan` and its line count, and whether the party is an invented ZZ TEST one. Take it right
// before the HR app's deploy and right after; a party whose fingerprint is the same reads, prints
// and costs exactly as before (the plan the POS reads, prints from and prices is that column; the
// till's products and prices are not part of the release). Every party whose fingerprint changes
// must be one COUNT_SQL counted (parties_folded or parties_shared_name_only, own, upcoming). Keep
// the two outputs in the scratch folder, never in the repo.
import { gzipSync } from 'node:zlib';
import { render } from 'file:///C:/Users/waqar/OneDrive/Desktop/Projects/oto-pos/scripts/agent/render.mjs';

export const COUNT_SQL = String.raw`
with parties as (
  select v.event_id, e.title, kp.menus, kp.set_menu_enabled, kp.set_menu_template_id, e.tenant_id,
    v.party_date >= (now() at time zone 'Asia/Bangkok')::date as upcoming,
    v.party_date = (now() at time zone 'Asia/Bangkok')::date as today,
    exists (
      select 1 from beo_event_billing bl
      where bl.event_id = e.id and nullif(btrim(coalesce(bl.pos_order_ref, '')), '') is not null
    ) as settled
  from otoapp_v.event_packages v
  join core_events e on e.id::varchar = v.event_id
  join beo_kitchen_plans kp on kp.event_id = e.id
  where not coalesce(e.is_archived, false)
    and lower(coalesce(e.status, '')) not in ('cancelled', 'canceled')
), own as (
  select * from parties where jsonb_typeof(menus) = 'object' and menus -> 'adultsDiffer' = 'true'::jsonb
), lines as (
  select own.event_id, own.title, own.upcoming, own.today, own.settled, a.item,
    exists (
      select 1 from jsonb_array_elements(case when jsonb_typeof(own.menus -> 'kids') = 'array' then own.menus -> 'kids' else '[]'::jsonb end) k(item)
      where jsonb_typeof(k.item) = 'object'
        and lower(regexp_replace(btrim(coalesce(k.item ->> 'itemName', '')), '\s+', ' ', 'g'))
          = lower(regexp_replace(btrim(coalesce(a.item ->> 'itemName', '')), '\s+', ' ', 'g'))
    ) as same_name,
    exists (
      select 1 from jsonb_array_elements(case when jsonb_typeof(own.menus -> 'kids') = 'array' then own.menus -> 'kids' else '[]'::jsonb end) k(item)
      where jsonb_typeof(k.item) = 'object'
        and lower(regexp_replace(btrim(coalesce(k.item ->> 'itemName', '')), '\s+', ' ', 'g'))
          = lower(regexp_replace(btrim(coalesce(a.item ->> 'itemName', '')), '\s+', ' ', 'g'))
        and (case when k.item ->> 'quantity' ~ '^[1-9][0-9]{0,5}$' then (k.item ->> 'quantity')::integer else 1 end)
          = (case when a.item ->> 'quantity' ~ '^[1-9][0-9]{0,5}$' then (a.item ->> 'quantity')::integer else 1 end)
        and btrim(coalesce(k.item ->> 'productCode', '')) = btrim(coalesce(a.item ->> 'productCode', ''))
    ) as same_dish,
    coalesce(
      nullif(btrim(coalesce(a.item ->> 'productCode', '')), ''),
      case when a.item ->> 'source' = 'set_menu' then (
        select coalesce(
          case when ti.item ->> 'type' = 'choice_group' and jsonb_typeof(ti.item -> 'optionProductCodes') = 'object'
            then nullif(btrim(ti.item -> 'optionProductCodes' ->> (a.item ->> 'itemName')), '') end,
          nullif(btrim(ti.item ->> 'productCode'), '')
        )
        from beo_set_menu_templates m
        cross join lateral jsonb_array_elements(case when jsonb_typeof(m.items) = 'array' then m.items else '[]'::jsonb end) ti(item)
        where own.set_menu_enabled and m.id = own.set_menu_template_id and m.tenant_id = own.tenant_id
          and ti.item ->> 'type' in ('always_included', 'choice_group')
          and ti.item ->> 'id' = nullif(btrim(coalesce(a.item ->> 'groupId', '')), '')
        limit 1
      ) end,
      ''
    ) as code
  from own
  cross join lateral jsonb_array_elements(case when jsonb_typeof(own.menus -> 'adults') = 'array' then own.menus -> 'adults' else '[]'::jsonb end) a(item)
  where jsonb_typeof(a.item) = 'object' and btrim(coalesce(a.item ->> 'itemName', '')) <> ''
), marked as (
  select *,
    (coalesce(item ->> 'source', '') <> 'set_menu'
      and (code <> '' or (jsonb_typeof(item -> 'price') = 'number' and (item ->> 'price')::numeric > 0)))
      or code ~ '^PARTY-([0-9A-F]{8}|[0-9A-F]{12})$' as charged,
    coalesce(item -> 'chargeApproved' = 'true'::jsonb, false)
      and coalesce(item ->> 'source', '') <> 'set_menu'
      and jsonb_typeof(item -> 'id') = 'string'
      and coalesce(item -> 'included' = 'true'::jsonb, false) = false as billed_at_save
  from lines
), per as (
  select event_id, title, upcoming, today, settled,
    count(*) filter (where same_dish) as folded,
    count(*) filter (where same_dish and charged) as folded_charged,
    count(*) filter (where same_dish and billed_at_save) as folded_billed,
    count(*) filter (where same_name and not same_dish) as shared_name_only,
    count(*) filter (where same_name and not same_dish and charged and coalesce(item ->> 'source', '') = 'set_menu'
      and btrim(coalesce(item ->> 'productCode', '')) = '') as shared_newly_charged,
    count(*) filter (where same_name) as shared
  from marked group by event_id, title, upcoming, today, settled
)
select
  (select count(*) from parties where upcoming)::int as upcoming_parties,
  (select count(*) from own where upcoming)::int as upcoming_own_menu,
  count(*) filter (where upcoming and folded > 0)::int as parties_folded,
  count(*) filter (where upcoming and folded > 0 and title like 'ZZ TEST%')::int as parties_folded_zz_test,
  coalesce(sum(folded) filter (where upcoming), 0)::int as folded_lines,
  coalesce(sum(folded_charged) filter (where upcoming), 0)::int as folded_charged_lines,
  count(*) filter (where upcoming and folded = 0 and shared_name_only > 0)::int as parties_shared_name_only,
  count(*) filter (where upcoming and folded = 0 and shared_name_only > 0 and title like 'ZZ TEST%')::int as parties_shared_name_only_zz_test,
  coalesce(sum(shared_newly_charged) filter (where upcoming), 0)::int as shared_name_only_newly_charged_lines,
  count(*) filter (where today and shared > 0)::int as today_parties_shared,
  count(*) filter (where today and shared > 0 and title like 'ZZ TEST%')::int as today_parties_shared_zz_test,
  count(*) filter (where settled and folded_billed > 0)::int as settled_parties_folded_billed,
  count(*) filter (where settled and folded_billed > 0 and title like 'ZZ TEST%')::int as settled_parties_folded_billed_zz_test,
  coalesce(sum(folded_billed) filter (where settled), 0)::int as settled_folded_billed_lines
from per`;

export const SNAPSHOT_SQL = String.raw`
select left(md5(v.event_id), 8) as party,
  md5(coalesce(v.kitchen_plan::text, '')) as plan,
  coalesce(jsonb_array_length(case when jsonb_typeof(v.kitchen_plan -> 'lines') = 'array' then v.kitchen_plan -> 'lines' end), 0) as lines,
  e.title like 'ZZ TEST%' as zz
from otoapp_v.event_packages v
join core_events e on e.id::varchar = v.event_id
where v.party_date >= (now() at time zone 'Asia/Bangkok')::date
  and not coalesce(e.is_archived, false)
  and lower(coalesce(e.status, '')) not in ('cancelled', 'canceled')
order by 1`;

const job = (databaseName, sqlText, all) => `(async()=>{const pg=require('pg');const c=new pg.Client({connectionString:process.env.DATABASE_URL});await c.connect();
try{
const n=(await c.query('select current_database() as n')).rows[0].n; if(${JSON.stringify(databaseName)}!==null&&n!==${JSON.stringify(databaseName)}) throw new Error('not the database named');
await c.query('begin read only');
await c.query('set local search_path to otoapp');
const rows=(await c.query(${JSON.stringify(sqlText)})).rows;
${all ? "for(const r of rows) console.log('ZZ-1132 party '+JSON.stringify(r));console.log('ZZ-1132 parties '+rows.length);" : "console.log('ZZ-1132 counts '+JSON.stringify(rows[0]));"}
await c.query('rollback');
}finally{await c.end();}})().catch(e=>{console.log('ZZ-1132 error '+JSON.stringify(String(e.message).slice(0,200)));process.exitCode=1;});`;

const commandOf = (databaseName, sqlText, all) =>
  `cd apps/api && node -e "eval(require('zlib').gunzipSync(Buffer.from('${gzipSync(Buffer.from(job(databaseName, sqlText, all), 'utf8')).toString('base64')}','base64')).toString())"`;

async function onStaging(sqlText, all) {
  const dbs = await render('GET', '/postgres?name=oto-db-staging&limit=20');
  const db = (Array.isArray(dbs) ? dbs : []).map((r) => r.postgres ?? r).find((d) => d.name === 'oto-db-staging');
  if (!db?.databaseName) throw new Error('no oto-db-staging');
  const found = await render('GET', '/services?name=oto-api-staging&limit=20');
  const svc = (Array.isArray(found) ? found : []).map((r) => r.service ?? r).find((s) => s.name === 'oto-api-staging');
  if (!svc) throw new Error('no oto-api-staging');
  const j = await render('POST', `/services/${svc.id}/jobs`, { startCommand: commandOf(db.databaseName, sqlText, all) });
  if (!j.id) throw new Error(`job not created: ${JSON.stringify(j).slice(0, 200)}`);
  let cur = j;
  for (let i = 0; i < 120 && !['succeeded', 'failed', 'canceled'].includes(cur.status); i += 1) {
    await new Promise((r) => setTimeout(r, 5000));
    cur = await render('GET', `/services/${svc.id}/jobs/${j.id}`);
  }
  console.log(`job ${j.id} ${cur.status}`);
  const start = new Date(new Date(j.createdAt ?? Date.now()).getTime() - 60_000).toISOString();
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const qs = new URLSearchParams({ ownerId: svc.ownerId, resource: j.id, startTime: start, endTime: new Date(Date.now() + 60_000).toISOString(), limit: '100', direction: 'forward' });
    const logs = await render('GET', `/logs?${qs}`);
    const lines = (logs.logs ?? []).map((l) => l.message).filter((m) => typeof m === 'string' && m.startsWith('ZZ-1132'));
    if (lines.length > 0 && (!all || lines.some((l) => l.startsWith('ZZ-1132 parties') || l.startsWith('ZZ-1132 error')))) {
      for (const l of lines) console.log(l);
      break;
    }
    await new Promise((r) => setTimeout(r, 5000));
  }
}

const mode = process.argv[2];
if (mode === 'print') {
  console.log(commandOf(null, COUNT_SQL, false));
} else if (mode === 'print-snapshot') {
  console.log(commandOf(null, SNAPSHOT_SQL, true));
} else if (mode === 'staging') {
  await onStaging(COUNT_SQL, false);
} else if (mode === 'snapshot') {
  await onStaging(SNAPSHOT_SQL, true);
} else {
  console.log('usage: node older-parties.mjs staging | snapshot | print | print-snapshot');
}

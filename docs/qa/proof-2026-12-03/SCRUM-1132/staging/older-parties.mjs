// SCRUM-1132: how many upcoming parties change when the same dish on the kids' and the adults' own
// list stops being folded into one line (app migration 0067). READ ONLY: one transaction opened
// READ ONLY and rolled back; counts only, no name, no id, no phone printed.
//
// On staging: a one-off job on oto-api-staging, on the staging database told by name.
//   node older-parties.mjs staging
// On the live system, before a release (not run by this lane): the same SQL (`COUNT_SQL` below) in a
// one-off job on the live HR app's own service, after `set search_path to otoapp`, as the live data
// jobs are run there; or print the job's command with
//   node older-parties.mjs print
// and give it to whoever runs production jobs.
//
// What is counted, of the parties the POS's view publishes whose day is today or later (park time),
// not archived and not cancelled:
//   upcoming_parties              all of them;
//   upcoming_own_menu             those whose adults' own menu is saved on (the only ones that change);
//   parties_folded                those with an adults' line of the same name, count and till code as a
//                                 kids' line: shown and charged as ONE line today, as TWO after 0067;
//   folded_lines                  such adults' lines;
//   folded_charged_lines          of them, the lines the POS charges (an EXTRA with a till code or a
//                                 price; a set-menu line is in the package);
//   parties_shared_name_only      those with a dish name on both lists and no line folded: already two
//                                 lines and two charges; the kitchen slip printed "kids N · adults M" on
//                                 one line and prints two lines after the release;
//   *_zz_test                     of each, the invented ZZ TEST parties.
import { gzipSync } from 'node:zlib';
import { render } from 'file:///C:/Users/waqar/OneDrive/Desktop/Projects/oto-pos/scripts/agent/render.mjs';

export const COUNT_SQL = String.raw`
with up as (
  select v.event_id, e.title, kp.menus
  from otoapp_v.event_packages v
  join core_events e on e.id::varchar = v.event_id
  join beo_kitchen_plans kp on kp.event_id = e.id
  where v.party_date >= (now() at time zone 'Asia/Bangkok')::date
    and not coalesce(e.is_archived, false)
    and lower(coalesce(e.status, '')) not in ('cancelled', 'canceled')
), own as (
  select * from up where jsonb_typeof(menus) = 'object' and menus -> 'adultsDiffer' = 'true'::jsonb
), lines as (
  select own.event_id, own.title, a.item,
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
    coalesce(a.item ->> 'source', '') <> 'set_menu'
      and (btrim(coalesce(a.item ->> 'productCode', '')) <> ''
        or (jsonb_typeof(a.item -> 'price') = 'number' and (a.item ->> 'price')::numeric > 0)) as charged
  from own
  cross join lateral jsonb_array_elements(case when jsonb_typeof(own.menus -> 'adults') = 'array' then own.menus -> 'adults' else '[]'::jsonb end) a(item)
  where jsonb_typeof(a.item) = 'object' and btrim(coalesce(a.item ->> 'itemName', '')) <> ''
), per as (
  select event_id, title,
    count(*) filter (where same_dish) as folded,
    count(*) filter (where same_dish and charged) as folded_charged,
    count(*) filter (where same_name and not same_dish) as shared_name_only
  from lines group by event_id, title
)
select
  (select count(*) from up)::int as upcoming_parties,
  (select count(*) from own)::int as upcoming_own_menu,
  count(*) filter (where folded > 0)::int as parties_folded,
  count(*) filter (where folded > 0 and title like 'ZZ TEST%')::int as parties_folded_zz_test,
  coalesce(sum(folded), 0)::int as folded_lines,
  coalesce(sum(folded_charged), 0)::int as folded_charged_lines,
  count(*) filter (where folded = 0 and shared_name_only > 0)::int as parties_shared_name_only,
  count(*) filter (where folded = 0 and shared_name_only > 0 and title like 'ZZ TEST%')::int as parties_shared_name_only_zz_test
from per`;

const job = (databaseName) => `(async()=>{const pg=require('pg');const c=new pg.Client({connectionString:process.env.DATABASE_URL});await c.connect();
try{
const n=(await c.query('select current_database() as n')).rows[0].n; if(${JSON.stringify(databaseName)}!==null&&n!==${JSON.stringify(databaseName)}) throw new Error('not the database named');
await c.query('begin read only');
await c.query('set local search_path to otoapp');
const r=(await c.query(${JSON.stringify(COUNT_SQL)})).rows[0];
console.log('ZZ-1132 counts '+JSON.stringify(r));
await c.query('rollback');
}finally{await c.end();}})().catch(e=>{console.log('ZZ-1132 error '+JSON.stringify(String(e.message).slice(0,200)));process.exitCode=1;});`;

const commandOf = (databaseName) =>
  `cd apps/api && node -e "eval(require('zlib').gunzipSync(Buffer.from('${gzipSync(Buffer.from(job(databaseName), 'utf8')).toString('base64')}','base64')).toString())"`;

const mode = process.argv[2];
if (mode === 'print') {
  console.log(commandOf(null));
} else if (mode === 'staging') {
  const dbs = await render('GET', '/postgres?name=oto-db-staging&limit=20');
  const db = (Array.isArray(dbs) ? dbs : []).map((r) => r.postgres ?? r).find((d) => d.name === 'oto-db-staging');
  if (!db?.databaseName) throw new Error('no oto-db-staging');
  const found = await render('GET', '/services?name=oto-api-staging&limit=20');
  const svc = (Array.isArray(found) ? found : []).map((r) => r.service ?? r).find((s) => s.name === 'oto-api-staging');
  if (!svc) throw new Error('no oto-api-staging');
  const j = await render('POST', `/services/${svc.id}/jobs`, { startCommand: commandOf(db.databaseName) });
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
    if (lines.length > 0) {
      for (const l of lines) console.log(l);
      break;
    }
    await new Promise((r) => setTimeout(r, 5000));
  }
} else {
  console.log('usage: node older-parties.mjs staging | print');
}

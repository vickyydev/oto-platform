// The BEO release's read-only looks on a database (SCRUM-1086, the release sheet in
// PRODUCTION_RELEASE.md). READ ONLY: one transaction opened READ ONLY and rolled back. Prints park
// names, dates, times, states, counts and short hashes only: never a party's title, a person, a
// phone or an id.
//
// From the main checkout's .env (RENDER_API_KEY), any folder:
//   node release-reads.mjs run reads    [--service oto-api-production --production]
//   node release-reads.mjs run gates    [--service oto-api-production --production]
//   node release-reads.mjs run snapshot [--service oto-api-production --production]
// starts a one-off job on that api service (default oto-api-staging; its image has apps/api and pg,
// and its login reads the HR app's otoapp schema), told the Render database of the same
// environment by name (the job stops if its login reaches another), waits, and prints the job's
// lines. `print` / `print-snapshot` print the job's command instead, for a person to run.
//
// What `reads` prints, each line starting with REL:
//   ledgers   the two migration ledgers and whether the release's columns are there
//             (before: app 60, platform 139, false, false; after: app 67, platform 147, true, true)
//   park      each HR app park: linked to a platform park, and whether that park has a tax
//             configuration (without one the platform quotes nothing there: "No quote")
//   party     each party today and tomorrow (park time), not archived: park, day, start, end,
//             kind, state
//   money     per park, the upcoming parties (not archived, not cancelled): with a package (the
//             platform can quote them), with none ("No quote from the POS"), with a typed deposit
//             paid, settled at a POS (0 expected: no till on the live system)
//   workshops workshop bookings, the guests app migration 0067 gives a roster row (before), and
//             the roster rows it wrote (after: the guests counted before)
//   steps     parties with no new-party steps stamp (after the HR app: 0, as 0066 stamps all)
//   switch    for each of the two park switches with a stored row, the parks it is on at; no
//             line for a switch means it is off at every park
// `gates` prints SCRUM-1132's counts (older-parties.mjs COUNT_SQL, ZZ-1132 counts {…}).
// `snapshot` prints each upcoming party's plan fingerprint, 25 to a line (REL snap [[party, plan]…],
// then REL snaps <n>): the first 8 characters of md5(event id) and of md5 of the POS's kitchen plan
// WITHOUT the key `adults_mode`. App migration 0065 adds that key to every party's plan, so
// SCRUM-1132's own snapshot moves for EVERY party on the live database (rehearsed 4 Dec); this one
// moves only where 0068 changes the food: the parties `gates` counts as `parties_folded` or
// `parties_shared_name_only`.
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { render } from 'file:///C:/Users/waqar/OneDrive/Desktop/Projects/oto-pos/scripts/agent/render.mjs';

// SCRUM-1132's COUNT_SQL, read as text: importing older-parties.mjs would run its command line.
const COUNT_SQL = (() => {
  const text = readFileSync(new URL('../../../qa/proof-2026-12-03/SCRUM-1132/staging/older-parties.mjs', import.meta.url), 'utf8');
  const m = /export const COUNT_SQL = String\.raw`([\s\S]*?)`;/.exec(text);
  if (!m || m[1].includes('${')) throw new Error('COUNT_SQL not found as plain text in older-parties.mjs');
  return m[1];
})();

const head = (dbName, name) => String.raw`(async()=>{const pg=require('pg');const c=new pg.Client({connectionString:process.env.DATABASE_URL,application_name:'beo-release-${name}'});await c.connect();
const out=(t,v)=>console.log('REL '+t+' '+JSON.stringify(v));
try{
const n=(await c.query('select current_database() as n')).rows[0].n; if(${JSON.stringify(dbName)}!==null&&n!==${JSON.stringify(dbName)}) throw new Error('not the database named');
await c.query('begin read only');
await c.query('set local search_path to otoapp');
const one=async(q)=>(await c.query(q)).rows;
const has=async(s,t,col)=>(await c.query("select exists(select 1 from information_schema.columns where table_schema=$1 and table_name=$2 and column_name=$3) as x",[s,t,col])).rows[0].x;
`;
const tail = String.raw`
await c.query('rollback');
}finally{await c.end();}})().catch(e=>{console.log('REL error '+JSON.stringify(String(e.message).slice(0,200)));process.exitCode=1;});`;

const READS = String.raw`out('ledgers',{database:(await one('select current_database() as n'))[0].n,
  app:(await one('select count(*)::int as n from otoapp.__drizzle_migrations'))[0].n,
  platform:(await one('select count(*)::int as n from drizzle.__drizzle_migrations'))[0].n,
  view_programme:await has('otoapp_v','event_packages','programme'),
  steps_column:await has('otoapp','core_events','beo_steps_done_at')});
for(const r of await one("select b.name as park, cb.name is not null as linked, exists(select 1 from pos.branch_tax_config t where t.branch_id::text=b.core_branch_id) as tax_config from branches b left join core.branch cb on cb.id::text=b.core_branch_id order by 1")) out('park',r);
const today="(now() at time zone 'Asia/Bangkok')::date";
for(const r of await one("select coalesce(b.name,'(no park)') as park, e.event_date as day, coalesce(e.start_time,'') as starts, coalesce(e.end_time,'') as ends, e.event_type::text as kind, coalesce(e.status,'') as state from core_events e left join branches b on b.id=e.branch_id where e.event_type in ('birthday','private_event','school_group') and not coalesce(e.is_archived,false) and pg_input_is_valid(e.event_date,'date') and e.event_date::date between "+today+" and "+today+"+1 order by 2,1,3")) out('party',r);
for(const r of await one("select coalesce(b.name,'(no park)') as park, count(*)::int as upcoming, count(*) filter (where exists(select 1 from beo_package_snapshots s where s.event_id=e.id))::int as with_package, count(*) filter (where not exists(select 1 from beo_package_snapshots s where s.event_id=e.id))::int as no_package, count(*) filter (where exists(select 1 from beo_event_billing bl where bl.event_id=e.id and coalesce(bl.deposit_paid_amount,0)>0))::int as typed_deposit_paid, count(*) filter (where exists(select 1 from beo_event_billing bl where bl.event_id=e.id and nullif(btrim(coalesce(bl.pos_order_ref,'')),'') is not null))::int as settled_at_pos from core_events e left join branches b on b.id=e.branch_id where e.event_type in ('birthday','private_event') and not coalesce(e.is_archived,false) and lower(coalesce(e.status,'')) not in ('cancelled','canceled') and pg_input_is_valid(e.event_date,'date') and e.event_date::date >= "+today+" group by 1 order by 1")) out('money',r);
out('workshops',(await one("select count(*)::int as bookings, coalesce(sum(greatest(b.kids_count,0)+greatest(b.adults_count,0)),0)::int as guests, count(*) filter (where b.arrived)::int as arrived, (select count(*)::int from event_attendees a where a.created_by='hr-workshop-booking') as roster_rows from studio_event_bookings b join core_events e on e.id=b.event_id where e.event_type='workshop'"))[0]);
if(await has('otoapp','core_events','beo_steps_done_at')) out('steps',(await one("select count(*)::int as not_stamped from core_events where beo_steps_done_at is null"))[0]);
for(const r of await one("select s.key, coalesce(string_agg(b.name, ', ' order by b.name),'') as on_at from settings s left join lateral (select x.id from jsonb_array_elements_text(case when pg_input_is_valid(s.value,'jsonb') and jsonb_typeof(s.value::jsonb->'parks')='array' then s.value::jsonb->'parks' else '[]'::jsonb end) x(id)) p on true left join branches b on b.id=p.id where s.key in ('beo_record_view','beo_pos_deposits') group by s.key order by s.key")) out('switch',r);`;

const SNAPSHOT = String.raw`const rows=await one("select left(md5(v.event_id),8) as party, left(md5(coalesce((case when jsonb_typeof(v.kitchen_plan)='object' then v.kitchen_plan - 'adults_mode' else v.kitchen_plan end)::text,'')),8) as plan from otoapp_v.event_packages v join core_events e on e.id::varchar=v.event_id where v.party_date >= (now() at time zone 'Asia/Bangkok')::date and not coalesce(e.is_archived,false) and lower(coalesce(e.status,'')) not in ('cancelled','canceled') order by 1");
for(let i=0;i<rows.length;i+=25) console.log('REL snap '+JSON.stringify(rows.slice(i,i+25).map(r=>[r.party,r.plan])));
console.log('REL snaps '+rows.length);`;

const GATES = `console.log('ZZ-1132 counts '+JSON.stringify((await one(${JSON.stringify(COUNT_SQL)}))[0]));`;

const BODY = { reads: READS, snapshot: SNAPSHOT, gates: GATES };
export const jobOf = (what, dbName = null) => head(dbName, what) + BODY[what] + tail;
const wrap = (js) =>
  `cd apps/api && node -e "eval(require('zlib').gunzipSync(Buffer.from('${gzipSync(Buffer.from(js, 'utf8')).toString('base64')}','base64')).toString())"`;
export const commandOf = (what, dbName = null) => wrap(jobOf(what, dbName));

async function run(what, args) {
  const flag = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
  const serviceName = flag('--service') ?? 'oto-api-staging';
  if (!/^oto-api-(staging|production)$/.test(serviceName)) throw new Error('the job runs on oto-api-staging or oto-api-production');
  const live = serviceName === 'oto-api-production';
  if (live && !args.includes('--production')) throw new Error('the live service takes --production');
  const dbName = live ? 'oto-db-production' : 'oto-db-staging';
  const dbs = await render('GET', `/postgres?name=${dbName}&limit=20`);
  const db = (Array.isArray(dbs) ? dbs : []).map((r) => r.postgres ?? r).find((d) => d.name === dbName);
  const found = await render('GET', `/services?name=${serviceName}&limit=20`);
  const svc = (Array.isArray(found) ? found : []).map((r) => r.service ?? r).find((s) => s.name === serviceName);
  if (!db?.databaseName || !svc) throw new Error(`no ${dbName} or ${serviceName}`);
  if (db.environmentId !== svc.environmentId) throw new Error('the service and the database are in different environments');
  const job = await render('POST', `/services/${svc.id}/jobs`, { startCommand: commandOf(what, db.databaseName) });
  if (!job.id) throw new Error(`job not created: ${JSON.stringify(job).slice(0, 200)}`);
  let cur = job;
  for (let i = 0; i < 120 && !['succeeded', 'failed', 'canceled'].includes(cur.status); i += 1) {
    await new Promise((r) => setTimeout(r, 5000));
    cur = await render('GET', `/services/${svc.id}/jobs/${job.id}`);
  }
  console.log(`job ${job.id} on ${serviceName}: ${cur.status}`);
  const done = (lines) => lines.some((l) => /^REL (snaps|error)|^ZZ-1132 counts/.test(l)) || (what === 'reads' && lines.some((l) => l.startsWith('REL workshops')));
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const lines = [];
    let start = new Date(new Date(job.createdAt ?? Date.now()).getTime() - 60_000).toISOString();
    const end = new Date(Date.now() + 60_000).toISOString();
    for (let page = 0; page < 50; page += 1) {
      const qs = new URLSearchParams({ ownerId: svc.ownerId, resource: job.id, startTime: start, endTime: end, limit: '100', direction: 'forward' });
      const logs = await render('GET', `/logs?${qs}`);
      for (const l of logs.logs ?? []) if (typeof l.message === 'string' && /^(REL |ZZ-1132 )/.test(l.message)) lines.push(l.message);
      if (!logs.hasMore || !logs.nextStartTime) break;
      start = logs.nextStartTime;
    }
    if (done(lines)) { for (const l of lines) console.log(l); return; }
    await new Promise((r) => setTimeout(r, 5000));
  }
  console.log('no complete answer in the job log: read it on the service page');
}

const [mode, what, ...rest] = process.argv.slice(2);
if (mode === 'print') console.log(commandOf('reads'));
else if (mode === 'print-snapshot') console.log(commandOf('snapshot'));
else if (mode === 'run' && BODY[what]) await run(what, rest);
else if (process.argv[1]?.endsWith('release-reads.mjs')) console.log('usage: node release-reads.mjs run <reads|gates|snapshot> [--service oto-api-production --production] | print | print-snapshot');

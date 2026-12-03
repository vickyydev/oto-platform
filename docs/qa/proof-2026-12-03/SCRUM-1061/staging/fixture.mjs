// SCRUM-1061 staging proof: the invented accounts the browser proof asks for codes for, and their
// removal. A one-off job on oto-api-staging, on the staging database told by name. Every number is
// in the reserved fictional range +1 202 555 0100-0199, so none can reach a person; and every case
// the browser exercises is a refusal, so no code is minted and nothing is sent.
//
//   node fixture.mjs create    two "ZZ TEST SCRUM-1061" operators and four accounts (refuses if any
//                              of the numbers already has an account anywhere)
//   node fixture.mjs cleanup   deletes exactly those rows and the request counters of the five
//                              numbers, after counting their codes and sessions (expected 0)
//   node fixture.mjs check     counts only
//
// The numbers and what each stands for:
//   +12025550170  no account at all
//   +12025550171  active, phone never confirmed, no staff record, no role   (set-up: already set up;
//                                                                            reset: not confirmed)
//   +12025550172  switched off                                              (both: switched off)
//   +12025550173  invited, never set up                                     (reset only: not set up)
//   +12025550174  the sign-in of an account in each of the two operators    (reset only: unavailable)
// Prints counts and fixed labels only.
import { gzipSync } from 'node:zlib';
import { render } from 'file:///C:/Users/waqar/OneDrive/Desktop/Projects/oto-pos/scripts/agent/render.mjs';

const mode = process.argv[2];
if (!['create', 'cleanup', 'check'].includes(mode)) throw new Error('usage: create | cleanup | check');

const dbs = await render('GET', '/postgres?name=oto-db-staging&limit=20');
const db = (Array.isArray(dbs) ? dbs : []).map((r) => r.postgres ?? r).find((d) => d.name === 'oto-db-staging');
if (!db?.databaseName) throw new Error('no oto-db-staging');
const found = await render('GET', '/services?name=oto-api-staging&limit=20');
const svc = (Array.isArray(found) ? found : []).map((r) => r.service ?? r).find((s) => s.name === 'oto-api-staging');
if (!svc) throw new Error('no oto-api-staging');

const job = `(async()=>{const pg=require('pg');const c=new pg.Client({connectionString:process.env.DATABASE_URL});await c.connect();
try{
const say=(w,v)=>console.log('ZZ-1061 '+w+' '+JSON.stringify(v));
const n=(await c.query('select current_database() as n')).rows[0].n; if(n!==${JSON.stringify(db.databaseName)}) throw new Error('not the staging database');
const MODE=${JSON.stringify(mode)};
const OPS=['ZZ TEST SCRUM-1061 refusals A','ZZ TEST SCRUM-1061 refusals B'];
const NUMS=['+12025550170','+12025550171','+12025550172','+12025550173','+12025550174'];
const KEYS=[].concat(NUMS.map(p=>'rl:setup:'+p),NUMS.map(p=>'rl:reset:'+p));
const count=async()=>{
const ops=(await c.query('select id from core.operator where name = any($1)',[OPS])).rows.map(r=>r.id);
const accAll=(await c.query('select id, operator_id from core.account where phone = any($1)',[NUMS])).rows;
const acc=accAll.filter(r=>ops.includes(r.operator_id)).map(r=>r.id);
const codes=acc.length?(await c.query('select count(*)::int as k from core.verification_code where account_id = any($1)',[acc])).rows[0].k:0;
const sessions=acc.length?(await c.query('select count(*)::int as k from core.session where account_id = any($1)',[acc])).rows[0].k:0;
const roles=acc.length?(await c.query('select count(*)::int as k from core.role_assignment where account_id = any($1)',[acc])).rows[0].k:0;
const counters=(await c.query('select count(*)::int as k from core.auth_throttle where key = any($1)',[KEYS])).rows[0].k;
return {ops,acc,outside:accAll.length-acc.length,codes,sessions,roles,counters};};
const b=await count();
say('before',{operators:b.ops.length,accounts:b.acc.length,accountsOutsideFixture:b.outside,codes:b.codes,sessions:b.sessions,roles:b.roles,counters:b.counters});
if(MODE==='create'){
if(b.outside>0) throw new Error('a fixture number already belongs to a real account: stop');
if(b.ops.length||b.acc.length) throw new Error('the fixture is already there');
await c.query('begin');
const A=(await c.query('insert into core.operator (id, name) values (gen_random_uuid(), $1) returning id',[OPS[0]])).rows[0].id;
const B=(await c.query('insert into core.operator (id, name) values (gen_random_uuid(), $1) returning id',[OPS[1]])).rows[0].id;
const ins=(op,phone,status)=>c.query('insert into core.account (id, operator_id, phone, status) values (gen_random_uuid(), $1, $2, $3)',[op,phone,status]);
await ins(A,'+12025550171','active');
await ins(A,'+12025550172','inactive');
await ins(A,'+12025550173','invited');
await ins(A,'+12025550174','active');
await ins(B,'+12025550174','active');
await c.query('commit');
}
if(MODE==='cleanup'){
if(b.outside>0) throw new Error('a fixture number belongs to an account outside the fixture: stop');
await c.query('begin');
const vc=b.acc.length?(await c.query('delete from core.verification_code where account_id = any($1)',[b.acc])).rowCount:0;
const se=b.acc.length?(await c.query('delete from core.session where account_id = any($1)',[b.acc])).rowCount:0;
const ac=b.acc.length?(await c.query('delete from core.account where id = any($1)',[b.acc])).rowCount:0;
const op=b.ops.length?(await c.query('delete from core.operator where id = any($1)',[b.ops])).rowCount:0;
const rl=(await c.query('delete from core.auth_throttle where key = any($1)',[KEYS])).rowCount;
await c.query('commit');
say('deleted',{codes:vc,sessions:se,accounts:ac,operators:op,counters:rl});
}
const a=await count();
say('after',{operators:a.ops.length,accounts:a.acc.length,accountsOutsideFixture:a.outside,codes:a.codes,sessions:a.sessions,roles:a.roles,counters:a.counters});
}catch(e){try{await c.query('rollback');}catch{} throw e;}finally{await c.end();}})().catch(e=>{console.log('ZZ-1061 error '+JSON.stringify(String(e.message).slice(0,200)));process.exitCode=1;});`;
const b64 = gzipSync(Buffer.from(job, 'utf8')).toString('base64');
const command = `cd apps/api && node -e "eval(require('zlib').gunzipSync(Buffer.from('${b64}','base64')).toString())"`;
const j = await render('POST', `/services/${svc.id}/jobs`, { startCommand: command });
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
  const lines = (logs.logs ?? []).map((l) => l.message).filter((m) => typeof m === 'string' && m.startsWith('ZZ-1061'));
  if (lines.some((l) => /^ZZ-1061 (after|error)/.test(l))) { for (const l of lines) console.log(l); break; }
  await new Promise((r) => setTimeout(r, 5000));
}

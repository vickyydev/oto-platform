// SCRUM-1103 staging proof: gives the invented party "ZZ TEST SCRUM-1103 old keys" one stored
// Day-of row in the shape a party stored before story D holds it: the dessert's row under its
// serving time's key ("kids_food::16:30"), ticked. Today's app cannot make this shape (its Day-of
// tick stores a row under the stable key), so it is written by a one-off job on oto-api-staging,
// on the staging database told by name, on that one invented party only (its id AND its title are
// checked). Prints counts only.
//
//   node old-shape.mjs <party id> <stable key> <label> <offset minutes>
import { gzipSync } from 'node:zlib';
import { render } from 'file:///C:/Users/waqar/OneDrive/Desktop/Projects/oto-pos/scripts/agent/render.mjs';

const [party, stableKey, label, offset] = process.argv.slice(2);
if (!/^[0-9a-f-]{36}$/.test(party ?? '') || !/^kids_food::grp:/.test(stableKey ?? '') || !label || !/^\d+$/.test(offset ?? '')) throw new Error('usage: <party id> <stable key> <label> <offset>');
const oldKey = 'kids_food::16:30';

const dbs = await render('GET', '/postgres?name=oto-db-staging&limit=20');
const db = (Array.isArray(dbs) ? dbs : []).map((r) => r.postgres ?? r).find((d) => d.name === 'oto-db-staging');
if (!db?.databaseName) throw new Error('no oto-db-staging');
const found = await render('GET', '/services?name=oto-api-staging&limit=20');
const svc = (Array.isArray(found) ? found : []).map((r) => r.service ?? r).find((s) => s.name === 'oto-api-staging');
if (!svc) throw new Error('no oto-api-staging');

const job = `(async()=>{const pg=require('pg');const c=new pg.Client({connectionString:process.env.DATABASE_URL});await c.connect();
try{
const say=(w,v)=>console.log('ZZ-1103 '+w+' '+JSON.stringify(v));
const n=(await c.query('select current_database() as n')).rows[0].n; if(n!==${JSON.stringify(db.databaseName)}) throw new Error('not the staging database');
await c.query('set search_path to otoapp');
const P=${JSON.stringify(party)};
const ev=(await c.query('select id, title, event_date, is_archived from core_events where id=$1',[P])).rows[0];
if(!ev||ev.title!=='ZZ TEST SCRUM-1103 old keys'||ev.is_archived) throw new Error('not the invented party');
const before=(await c.query('select source_key, is_completed from beo_timeline_items where event_id=$1 and is_system_generated',[P])).rows;
say('before',{systemRows:before.length,stable:before.filter(r=>r.source_key===${JSON.stringify(stableKey)}).length,old:before.filter(r=>r.source_key===${JSON.stringify(oldKey)}).length});
if(before.some(r=>r.source_key===${JSON.stringify(stableKey)})) throw new Error('a row under the stable key is there: not the old shape');
if(!before.some(r=>r.source_key===${JSON.stringify(oldKey)})){
await c.query("insert into beo_timeline_items (event_id, label, offset_from_start_minutes, assigned_to_type, is_system_generated, source_key, is_completed, completed_at, sort_order) values ($1,$2,$3,'KITCHEN_RESPONSIBLE',true,$4,true,now(),0)",[P,${JSON.stringify(label)},${Number(offset)},${JSON.stringify(oldKey)}]);
}
const after=(await c.query('select source_key, is_completed from beo_timeline_items where event_id=$1 and is_system_generated',[P])).rows;
say('after',{systemRows:after.length,oldTicked:after.filter(r=>r.source_key===${JSON.stringify(oldKey)}&&r.is_completed).length,stable:after.filter(r=>r.source_key===${JSON.stringify(stableKey)}).length});
}finally{await c.end();}})().catch(e=>{console.log('ZZ-1103 error '+JSON.stringify(String(e.message).slice(0,200)));process.exitCode=1;});`;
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
  const lines = (logs.logs ?? []).map((l) => l.message).filter((m) => typeof m === 'string' && m.startsWith('ZZ-1103'));
  if (lines.some((l) => /^ZZ-1103 (after|error)/.test(l))) { for (const l of lines) console.log(l); break; }
  await new Promise((r) => setTimeout(r, 5000));
}

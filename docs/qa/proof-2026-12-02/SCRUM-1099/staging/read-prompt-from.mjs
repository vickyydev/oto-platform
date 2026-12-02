// SCRUM-1099 (BEO redesign story G): the read the plan's risk row asks for before the
// release ("a park's saved AI format replaces the built-in one, hiding the new fields":
// read the latest beo_ai_fill row's promptFrom). Read-only: signs in to the HR app on
// staging through the launcher as the staging admin (credentials only through need(),
// never written) and reads GET /api/activity-logs for the beo_ai_fill rows. Prints only
// counts, times and where each prompt part came from: never a summary text, a name or
// a chat's words.
//
//   node read-prompt-from.mjs [days, default 30]
/* global process, fetch, AbortSignal, URL, console -- a Node script, run by hand */
import { randomUUID } from 'node:crypto';
import { need } from 'file:///C:/Users/waqar/OneDrive/Desktop/Projects/oto-pos/scripts/agent/env.mjs';

const DAYS = process.argv[2] ?? '30';
const APP = 'https://oto-app-staging.onrender.com';
const LAUNCHER = 'https://oto-launcher-staging.onrender.com';

const jars = new Map();
const jarOf = (origin) => { if (!jars.has(origin)) jars.set(origin, new Map()); return jars.get(origin); };
async function call(origin, method, route, body) {
  const jar = jarOf(origin);
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (method !== 'GET') headers['Idempotency-Key'] = randomUUID();
  if (jar.size) headers.Cookie = [...jar.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
  const r = await fetch(`${origin}/api${route}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(120000), redirect: 'manual' });
  for (const c of r.headers.getSetCookie?.() ?? []) {
    const [pair] = c.split(';');
    const i = pair.indexOf('=');
    if (i > 0) jar.set(pair.slice(0, i).trim(), pair.slice(i + 1).trim());
  }
  let value = null;
  try { value = await r.json(); } catch { value = null; }
  return { status: r.status, body: value };
}

const signIn = await call(LAUNCHER, 'POST', '/auth/sign-in', { phone: need('STAGING_ADMIN_PHONE'), password: need('STAGING_ADMIN_PASSWORD') });
if (signIn.status !== 200) throw new Error(`launcher sign-in ${signIn.status}`);
const handoff = await call(LAUNCHER, 'POST', '/auth/handoff', { app: 'oto_app' });
if (handoff.status !== 200) throw new Error(`launcher handoff ${handoff.status}`);
const token = new URL(handoff.body.launchUrl).hash.replace(/^#handoff=/, '');
const ex = await call(APP, 'POST', '/auth/handoff', { token });
if (ex.status !== 200) throw new Error(`app handoff ${ex.status}`);
const cfg = await call(APP, 'GET', '/qa-reports/config');
console.log(`runtime ${cfg.body?.version ?? '?'}`);

const r = await call(APP, 'GET', `/activity-logs?types=beo_ai_fill&limit=200&sinceDays=${DAYS}`);
if (r.status !== 200) throw new Error(`activity-logs ${r.status}`);
const rows = r.body.logs ?? [];
console.log(`beo_ai_fill rows in the last ${DAYS} days: ${rows.length} (total ${r.body.totalCount})`);
const tally = new Map();
for (const row of rows) {
  let m = {};
  try { m = JSON.parse(row.metadataJson ?? '{}'); } catch { m = {}; }
  const key = JSON.stringify(m.promptFrom ?? null);
  tally.set(key, (tally.get(key) ?? 0) + 1);
}
for (const [k, n] of tally) console.log(`promptFrom ${k}: ${n} row(s)`);
const latest = rows[0];
if (latest) {
  let m = {};
  try { m = JSON.parse(latest.metadataJson ?? '{}'); } catch { m = {}; }
  console.log(`latest row ${latest.createdAt}: purpose ${m.purpose}, source ${m.source}, outcome ${m.outcome}, promptFrom ${JSON.stringify(m.promptFrom ?? null)}`);
}
await call(APP, 'POST', '/logout').catch(() => null);

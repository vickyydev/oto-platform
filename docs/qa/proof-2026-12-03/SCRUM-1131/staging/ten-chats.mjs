// SCRUM-1131: the ten invented ZZ TEST chats of SCRUM-1099's proof
// (docs/qa/proof-2026-12-02/SCRUM-1099/ten-chats/chats.mjs, unchanged) run again through AI Fill on
// staging, on the proof's own invented party (the pasted path, POST /api/ai/parse-beo), made from
// SCRUM-1099's run-chats.mjs and SCRUM-1127's ten-chats.mjs (unchanged but for the party's title).
// Here it judges the capital first letter (SCRUM-1131): a name AI Fill makes for a show or an
// activity starts with a capital; a line kept as the family typed it is as typed. Nothing is
// approved: a pasted fill writes only its counts-only activity row. Kept beside each value: its note and the "chat says" quote, to judge the three wording
// guards (a show's short name with the rest in its note, no note that repeats its field, each quote
// the line its value came from). Sign-in through the launcher with the staging admin; credentials
// only through need(), never written. The answers go to <out dir>, outside the repository; only the
// summary is committed, after a look. The park's team proposals (real people) and the catalogue are
// never kept.
//
//   node ten-chats.mjs <party id> <out dir> [C01,C02,...]
/* global process, fetch, AbortSignal, URL, console -- a Node script, run by hand */
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { need } from 'file:///C:/Users/waqar/OneDrive/Desktop/Projects/oto-pos/scripts/agent/env.mjs';
import { CHATS } from '../../../proof-2026-12-02/SCRUM-1099/ten-chats/chats.mjs';

const PARTY = process.argv[2];
if (!/^[0-9a-f-]{36}$/.test(PARTY ?? '') || !process.argv[3]) throw new Error('usage: node ten-chats.mjs <party id> <out dir> [C01,C02,...]');
const OUT = pathToFileURL(`${process.argv[3].replace(/[\\/]+$/, '')}/`);
const ONLY = process.argv[4] ? new Set(process.argv[4].split(',')) : null;
fs.mkdirSync(OUT, { recursive: true });
const APP = 'https://oto-app-staging.onrender.com';
const LAUNCHER = 'https://oto-launcher-staging.onrender.com';

const jars = new Map();
const jarOf = (origin) => { if (!jars.has(origin)) jars.set(origin, new Map()); return jars.get(origin); };
async function call(origin, method, route, body, timeoutMs = 240000) {
  const jar = jarOf(origin);
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (method !== 'GET') headers['Idempotency-Key'] = randomUUID();
  if (jar.size) headers.Cookie = [...jar.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
  const r = await fetch(`${origin}/api${route}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs), redirect: 'manual' });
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
const runtime = cfg.body?.version ?? null;
const party = await call(APP, 'GET', `/admin/events/${PARTY}`);
if (party.status !== 200 || !/^ZZ TEST SCRUM-1131/.test(party.body?.title ?? '')) throw new Error(`the proof's own ZZ TEST party ${party.status}`);

const q = (f) => f?.quote ?? null;
const summaryOf = (b) => {
  const p = b?.review?.proposal ?? null;
  const v = (x) => x?.value ?? null;
  return {
    proposal: !!p,
    bar: v(p?.event?.barServiceTime), barQuote: q(p?.event?.barServiceTime?.from),
    kidsFood: v(p?.event?.kidsFoodTime), kidsQuote: q(p?.event?.kidsFoodTime?.from),
    adultsFood: v(p?.event?.adultsFoodTime), adultsQuote: q(p?.event?.adultsFoodTime?.from),
    start: v(p?.event?.startTime), end: v(p?.event?.endTime),
    shows: (p?.entertainment ?? []).map((e) => ({ name: e.name, said: e.said ?? null, time: e.time ?? null, outside: e.notInCatalogue, ...(e.outsideCompany !== undefined ? { outsideCompany: e.outsideCompany } : {}), note: e.note ?? null, quote: q(e.from), timeQuote: q(e.timeFrom) })),
    steps: (p?.details?.timeline ?? []).map((t) => `${t.time} ${t.label}`),
    stepWords: (p?.details?.stepWords ?? []).map((w) => ({ key: w.key, time: w.time, words: w.words, quote: q(w.from) })),
    activities: (p?.details?.activities ?? []).map((a) => ({ name: a.name, time: a.time, note: a.note ?? null, quote: q(a.from) })),
    adultsMode: p?.adultsMode?.value ?? null,
    requests: (p?.details?.requests ?? []).map((r) => `${r.kind}: ${r.text}`),
    allergies: (p?.details?.requests ?? []).filter((r) => r.kind === 'allergy').length,
    cake: p?.cake ? { mode: p.cake.mode, time: p.cake.time, quote: q(p.cake.from), timeQuote: q(p.cake.timeFrom) } : null,
    kids: (p?.menuLines ?? []).filter((l) => l.menu === 'kids').map((l) => `${l.itemName} x${l.quantity}`),
    adults: (p?.menuLines ?? []).filter((l) => l.menu === 'adults').map((l) => `${l.itemName} x${l.quantity}`),
  };
};

const results = [];
for (const chat of CHATS) {
  if (ONLY && !ONLY.has(chat.id)) continue;
  const startedAt = new Date().toISOString();
  let r;
  try { r = await call(APP, 'POST', '/ai/parse-beo', { text: chat.text, eventId: PARTY }); }
  catch (e) { r = { status: 0, body: { error: String(e?.message ?? e) } }; }
  const b = r.body ?? {};
  const kept = { id: chat.id, status: r.status, startedAt, runtime, proposal: b.review?.proposal ?? null, message: b.message ?? null };
  if (kept.proposal?.details?.hosts) kept.proposal.details.hosts = '(kept out)';
  fs.writeFileSync(new URL(`${chat.id}.json`, OUT), JSON.stringify(kept, null, 2) + '\n');
  const s = { id: chat.id, lang: chat.lang, status: r.status, ...(r.status === 200 ? summaryOf(b) : { message: b.message ?? b.error ?? null }) };
  results.push(s);
  console.log(JSON.stringify(s));
}
fs.writeFileSync(new URL('summary.json', OUT), JSON.stringify({ label: 'after-1131', runtime, at: new Date().toISOString(), results }, null, 2) + '\n');
await call(APP, 'POST', '/logout').catch(() => null);
console.log(`runtime ${runtime}`);

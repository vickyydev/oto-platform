// SCRUM-1099 (BEO redesign story G, G5): runs the ten ZZ TEST chats of
// docs/progress/plans/beo-redesign-20261130/AI_FILL_TEN_CHATS.md through AI Fill on
// staging (the pasted path, POST /api/ai/parse-beo, on the ZZ TEST Mila party) and keeps
// what the fill proposes. Sign-in through the launcher with the staging admin;
// credentials only through need(), never written. Nothing is approved: a pasted fill
// writes only its counts-only activity row. The answers go to <out dir>, a folder outside
// the repository (the scratchpad): only the summary is committed, by hand, after a look.
// The park's team proposals (real people) and the catalogue are never kept.
//
//   node run-chats.mjs <label: before|after> <out dir> [C01,C02,...]
/* global process, fetch, AbortSignal, URL, console -- a Node script, run by hand */
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { need } from 'file:///C:/Users/waqar/OneDrive/Desktop/Projects/oto-pos/scripts/agent/env.mjs';
import { CHATS } from './chats.mjs';

const LABEL = process.argv[2] ?? 'before';
if (!process.argv[3]) throw new Error('usage: node run-chats.mjs <label> <out dir> [C01,C02,...]');
const OUT = pathToFileURL(`${process.argv[3].replace(/[\\/]+$/, '')}/${LABEL}/`);
const ONLY = process.argv[4] ? new Set(process.argv[4].split(',')) : null;
fs.mkdirSync(OUT, { recursive: true });
const APP = 'https://oto-app-staging.onrender.com';
const LAUNCHER = 'https://oto-launcher-staging.onrender.com';
const PARTY = '5745ae2d-031a-4465-bfa4-696e271f3ace';

// A cookie jar per origin.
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
if (party.status !== 200 || !/^ZZ TEST Mila/.test(party.body?.title ?? '')) throw new Error(`the ZZ TEST party ${party.status}`);

const summaryOf = (b) => {
  const p = b?.review?.proposal ?? null;
  const v = (x) => x?.value ?? null;
  return {
    proposal: !!p,
    bar: v(p?.event?.barServiceTime), kidsFood: v(p?.event?.kidsFoodTime), adultsFood: v(p?.event?.adultsFoodTime),
    start: v(p?.event?.startTime), end: v(p?.event?.endTime),
    shows: (p?.entertainment ?? []).map((e) => ({ name: e.name, time: e.time ?? null, outside: e.notInCatalogue, ...(e.outsideCompany !== undefined ? { outsideCompany: e.outsideCompany } : {}), ...(e.note ? { note: e.note } : {}) })),
    steps: (p?.details?.timeline ?? []).map((t) => `${t.time} ${t.label}`),
    stepWords: p?.details?.stepWords ?? null,
    activityProposals: p?.details?.activities ?? null,
    adultsMode: p?.adultsMode?.value ?? null,
    requests: (p?.details?.requests ?? []).map((r) => `${r.kind}: ${r.text}`),
    kitchenNotes: v(p?.details?.kitchenNotes),
    cake: p?.cake ? { mode: p.cake.mode, time: p.cake.time } : null,
    kids: (p?.menuLines ?? []).filter((l) => l.menu === 'kids').map((l) => `${l.itemName} x${l.quantity}`),
    adults: (p?.menuLines ?? []).filter((l) => l.menu === 'adults').map((l) => `${l.itemName} x${l.quantity}`),
    barLines: (p?.menuLines ?? []).filter((l) => l.menu === 'bar').map((l) => `${l.itemName} x${l.quantity}`),
    setupReadyBy: v(p?.details?.setup?.readyBy),
    form: {
      timeline: (b?.timeline ?? []).map((t) => `${t.time} ${t.label}`),
      specialRequests: b?.event?.specialRequests ?? null,
      activities: b?.event?.activities ?? null,
      cake: b?.kitchenPlan ? { mode: b.kitchenPlan.cakeMode ?? null, time: b.kitchenPlan.cakeTime ?? null } : null,
      adultsMenu: (b?.kitchenPlan?.adultsMenu ?? []).map((l) => l.itemName),
      times: b?.serviceTimes ?? b?.event?.barServiceTime ?? null,
    },
  };
};

const results = [];
for (const chat of CHATS) {
  if (ONLY && !ONLY.has(chat.id)) continue;
  const startedAt = new Date().toISOString();
  let r;
  try { r = await call(APP, 'POST', '/ai/parse-beo', { text: chat.text, eventId: PARTY }); }
  catch (e) { r = { status: 0, body: { error: String(e?.message ?? e) } }; }
  // Kept: the form read and the proposal; never the team proposals (the park's real people) or the catalogue.
  const b = r.body ?? {};
  const kept = { id: chat.id, status: r.status, startedAt, runtime, form: { event: b.event, setupPlan: b.setupPlan, kitchenPlan: b.kitchenPlan, timeline: b.timeline }, proposal: b.review?.proposal ?? null, message: b.message ?? null };
  if (kept.proposal?.details?.hosts) kept.proposal.details.hosts = '(kept out)';
  fs.writeFileSync(new URL(`${chat.id}.json`, OUT), JSON.stringify(kept, null, 2) + '\n');
  const s = { id: chat.id, lang: chat.lang, status: r.status, ...(r.status === 200 ? summaryOf(b) : { message: b.message ?? b.error ?? null }) };
  results.push(s);
  console.log(JSON.stringify(s));
}
fs.writeFileSync(new URL('summary.json', OUT), JSON.stringify({ label: LABEL, runtime, at: new Date().toISOString(), results }, null, 2) + '\n');
await call(APP, 'POST', '/logout').catch(() => null);
console.log(`runtime ${runtime}`);

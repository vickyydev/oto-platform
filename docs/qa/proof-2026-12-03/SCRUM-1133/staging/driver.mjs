// Staging proof harness for SCRUM-1133 (a manager's Branches page has its kiosk link and check-in
// tools again), made from SCRUM-1131's. One browser (Chrome through Playwright from apps/pos). The
// HR app is entered through the launcher's sign-in and hand-off; credentials only through need(),
// never written. The ZZ TEST manager's temporary and chosen passwords live in memory only.
// Steps are posted to http://127.0.0.1:47133/run one at a time (steps/run.sh), each picture looked
// at before the next.
//
// NOTHING IS SENT. A safety net aborts, before it leaves the browser, any request of a page that is
// not a read (the sign-in hand-off excepted) unless a step has allowed that one path (S.allow); the
// only one this proof allows is the ZZ TEST branch's own kiosk set-up code. The harness's own
// writes go through S.write, which refuses anything that is not a ZZ TEST record this proof made
// (or its creation), the ZZ TEST manager's own password change, or a refusal probe (S.probe:
// writes that must be refused, aimed only at the proof's own records).
//
//   node driver.mjs <attempt-NN> <full sha that must be inside the HR app's runtime>
/* global process, URL, console, setTimeout -- a Node script */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { execFileSync, execSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { need } from 'file:///C:/Users/waqar/OneDrive/Desktop/Projects/oto-pos/scripts/agent/env.mjs';

const ROOT = 'C:/oto-lanes/manager-branches-1133-20261203';
const ATTEMPT = process.argv[2] ?? 'attempt-01';
assert.match(ATTEMPT, /^attempt-\d{2}$/);
const SHA = process.argv[3];
assert.match(SHA ?? '', /^[a-f0-9]{40}$/);
const OUT = `${ROOT}/docs/qa/proof-2026-12-03/SCRUM-1133/staging/${ATTEMPT}`;
fs.mkdirSync(OUT, { recursive: true });
const APP = 'https://oto-app-staging.onrender.com';
const LAUNCHER = 'https://oto-launcher-staging.onrender.com';
const PORT = 47133;
const { chromium } = createRequire(`${ROOT}/apps/pos/package.json`)('@playwright/test');
const st = { unit: 'SCRUM-1133', startedAt: new Date().toISOString(), mustContain: SHA, phase: 'auth', images: [], requests: [], blockedWrites: [], allowedWrites: [], harnessWrites: [], probes: [], failures: [], odd: [] };
const freeGb = () => { try { return Number(execSync('powershell -NoProfile -Command "(Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory/1MB"', { encoding: 'utf8' }).trim()); } catch { return null; } };
const free = freeGb();
assert.ok(free === null || free >= 2, `only ${free} GB free`);
const browser = await chromium.launch({ headless: true, channel: 'chrome' });

// Real names, held in memory only: people's names (word by word) and the park's branch names and
// addresses (whole). Each is masked on the pictures and replaced in what is written; any run of
// seven or more digits and any email address is replaced too.
const names = new Set();
const phrases = new Set();
const KEEP = /^(ZZ|TEST|SCRUM-1133|SCRUM|Manager|Admin|Administrator|Staff|Branch|Branches|OTO|Park|Kiosk|Check-in|Tools|Copy|URL|Copied|Logo|Name|Address|Actions|Created)$/i;
const addName = (v) => {
  if (typeof v !== 'string') return;
  const t = v.trim();
  if (t.length < 3 || /^ZZ TEST/i.test(t) || /@/.test(t) || /^\+?[\d\s()-]+$/.test(t)) return;
  names.add(t);
  for (const w0 of t.split(/\s+/)) {
    const w = w0.replace(/['’]s$/i, '').replace(/[^\p{L}\p{N}-]/gu, '');
    if (w.length >= 3 && !KEEP.test(w) && !/^\d/.test(w) && !/^\p{Ll}/u.test(w)) names.add(w);
  }
};
const addPhrase = (v) => { if (typeof v === 'string' && v.trim().length >= 3 && !/^ZZ TEST/i.test(v.trim())) phrases.add(v.trim()); };
const needles = () => [...names].filter((n) => !KEEP.test(n)).sort((a, b) => b.length - a.length);
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function scrub(text) {
  let t = String(text);
  for (const p of [...phrases].sort((a, b) => b.length - a.length)) t = t.split(p).join('[branch]');
  for (const n of needles()) t = t.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escape(n)}(?![\\p{L}\\p{N}])`, 'giu'), '[name]');
  t = t.replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[email]');
  t = t.replace(/(?<![\w-])\+?\d[\d\s-]{6,}\d(?![\w-])/g, (m) => (/^\d{4}-\d{2}-\d{2}$/.test(m) ? m : '[number]'));
  return t;
}
const save = () => fs.writeFileSync(`${OUT}/receipt.json`, scrub(JSON.stringify(st, null, 2)) + '\n');
const walkNames = (o, d = 0) => {
  if (!o || typeof o !== 'object' || d > 5) return;
  for (const [k, v] of Object.entries(o)) {
    if (typeof v === 'string' && /(^name$|nickname|fullName|displayName|firstName|lastName|preferredName|userName|username|ByName$|employeeName)/i.test(k)) addName(v);
    else if (v && typeof v === 'object' && !/branch|operator|station|role|status/i.test(k)) walkNames(v, d + 1);
  }
};
const idless = (p) => p.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, ':id');
const allow = [];
// What this proof made, by id: only these may be written to.
const mine = { branchId: null, employeeId: null, accountId: null };
const OWN_BRANCH = 'ZZ TEST SCRUM-1133';
const OWN_PERSON = 'ZZ TEST SCRUM-1133 Manager';

const callOn = (ctx) => async (origin, method, route, body) => {
  const r = await ctx.request.fetch(`${origin}/api${route}`, { method, data: body, headers: method === 'GET' ? {} : { 'Idempotency-Key': randomUUID() }, timeout: 240000 });
  let value; try { value = await r.json(); } catch { value = null; }
  return { status: r.status(), body: value };
};
async function newContext(viewport) {
  const ctx = await browser.newContext({ viewport, timezoneId: 'Asia/Bangkok', locale: 'en-GB', deviceScaleFactor: 1 });
  ctx.setDefaultTimeout(30000);
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: APP });
  await ctx.route((url) => url.pathname.startsWith('/api/') && !url.pathname.startsWith('/api/auth/'), async (route) => {
    const req = route.request();
    const raw = new URL(req.url()).pathname;
    const path = idless(raw);
    if (req.method() === 'GET' || req.method() === 'HEAD' || req.method() === 'OPTIONS') return route.continue();
    if (allow.some((a) => a.method === req.method() && a.path === raw)) {
      st.allowedWrites.push({ at: new Date().toISOString(), method: req.method(), path, step: st.phase });
      save();
      return route.continue();
    }
    st.blockedWrites.push({ at: new Date().toISOString(), method: req.method(), path, step: st.phase });
    save();
    return route.abort('blockedbyclient');
  });
  return ctx;
}
function watch(page) {
  page.on('pageerror', (e) => st.odd.push({ kind: 'pageerror', text: scrub(String(e.message).split('\n')[0].slice(0, 240)) }));
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (!u.pathname.startsWith('/api/')) return;
    st.requests.push({ at: new Date().toISOString(), method: r.method(), path: idless(u.pathname), step: st.phase });
  });
  page.on('response', (r) => {
    const u = new URL(r.url());
    if (!u.pathname.startsWith('/api/')) return;
    const last = [...st.requests].reverse().find((q) => q.path === idless(u.pathname) && q.method === r.request().method() && q.status === undefined);
    if (last) last.status = r.status();
  });
}
// Into the HR app through the launcher. `creds` is { phone, password } held in memory.
async function appSession(viewport, creds) {
  const ctx = await newContext(viewport);
  const callOrigin = callOn(ctx);
  const signIn = await callOrigin(LAUNCHER, 'POST', '/auth/sign-in', { phone: creds.phone, password: creds.password });
  if (signIn.status !== 200) { await ctx.close().catch(() => {}); return { refused: true, stage: 'launcher sign-in', status: signIn.status, code: signIn.body?.error?.code ?? null }; }
  const handoff = await callOrigin(LAUNCHER, 'POST', '/auth/handoff', { app: 'oto_app' });
  if (handoff.status !== 200) { await ctx.close().catch(() => {}); return { refused: true, stage: 'launcher hand-off', status: handoff.status, code: handoff.body?.error?.code ?? null }; }
  const page = await ctx.newPage();
  watch(page);
  const exchange = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/auth/handoff' && r.request().method() === 'POST', { timeout: 90000 });
  await page.goto(handoff.body.launchUrl, { waitUntil: 'domcontentloaded', timeout: 120000 });
  const ex = await exchange;
  if (ex.status() !== 200) {
    let message = null; try { message = (await ex.json())?.message ?? null; } catch { message = null; }
    await ctx.close().catch(() => {});
    return { refused: true, stage: 'app hand-off', status: ex.status(), message: message ? scrub(String(message).slice(0, 200)) : null };
  }
  await page.waitForURL((u) => !u.hash.includes('handoff'), { timeout: 60000 });
  const call = (method, route, body) => {
    assert.equal(method, 'GET', 'call reads only; writes go through S.write');
    return callOrigin(APP, method, route, body);
  };
  const user = await call('GET', '/user');
  assert.equal(user.status, 200, 'GET /api/user');
  walkNames(user.body);
  for (const k of ['fullName', 'firstName', 'lastName', 'nickname', 'username', 'name']) addName(user.body?.[k]);
  return { ctx, page, call, callOrigin, role: user.body.role, userId: user.body.id };
}
const A = await appSession({ width: 1440, height: 1000 }, { phone: need('STAGING_ADMIN_PHONE'), password: need('STAGING_ADMIN_PASSWORD') });
assert.ok(!A.refused, `administrator refused: ${JSON.stringify(A)}`);
st.adminRole = A.role;
const runtime = async () => { const r = await A.call('GET', '/qa-reports/config'); assert.equal(r.status, 200); return r.body.version; };
st.runtimeAtAuth = await runtime();
execFileSync('git', ['-C', ROOT, 'merge-base', '--is-ancestor', SHA, st.runtimeAtAuth]);
st.runtimeContainsSha = true; st.phase = 'ready'; st.browser = browser.version(); save();

// The harness's own writes. Creation only under the proof's ZZ TEST names; anything else must name
// a record this proof made (by id), or be the ZZ TEST manager's own password change.
const write = async (sess, origin, method, route, body) => {
  assert.notEqual(method, 'GET');
  const creatingBranch = origin === APP && method === 'POST' && route === '/branches' && body?.name === OWN_BRANCH;
  const creatingPerson = origin === APP && method === 'POST' && route === '/employees' && body?.fullName === OWN_PERSON;
  const ownPassword = origin === LAUNCHER && method === 'POST' && route === '/auth/change-password' && sess === S.M0;
  const ids = Object.values(mine).filter(Boolean);
  const own = ids.some((id) => route.includes(id));
  assert.ok(creatingBranch || creatingPerson || ownPassword || own, `refused: ${method} ${idless(route)} is not the proof's own record`);
  const r = await sess.callOrigin(origin, method, route, body);
  st.harnessWrites.push({ at: new Date().toISOString(), origin: origin === APP ? 'app' : 'launcher', method, path: idless(`/api${route}`), status: r.status, step: st.phase });
  save();
  return r;
};
// A request that must be refused. Writes are aimed only at this proof's own records, so even a
// wrong answer could only touch what the proof made.
const probe = async (sess, label, method, route, body) => {
  if (method !== 'GET' && method !== 'HEAD') {
    const ids = Object.values(mine).filter(Boolean);
    assert.ok(ids.some((id) => route.includes(id)) || /^\/kiosk-devices$/.test(route), `probe refused: ${method} ${idless(route)} is not the proof's own record`);
  }
  const r = await sess.callOrigin(APP, method, route, body);
  const row = { label, method, path: idless(`/api${route}`), status: r.status, message: r.body?.message ? scrub(String(r.body.message).slice(0, 160)) : null, at: new Date().toISOString(), step: st.phase };
  st.probes.push(row);
  save();
  return row;
};

// Pictures: every real name and branch phrase is masked, and whatever a step marks with
// data-proof-mask; the account corner is hidden.
const HIDE = '[data-testid^="button-user-menu"]{visibility:hidden !important}';
const shot = async (page, name, opts = {}) => {
  assert.match(name, /^[a-z0-9-]+\.png$/);
  await page.addStyleTag({ content: HIDE }).catch(() => {});
  const masks = [
    page.locator('[data-proof-mask]'),
    ...[...phrases].map((p) => page.getByText(p, { exact: false }).filter({ visible: true })),
    ...needles().map((n) => page.getByText(n, { exact: false }).filter({ visible: true })),
    ...(opts.masks ?? []),
  ];
  await (opts.locator ?? page).screenshot({ path: `${OUT}/${name}`, fullPage: opts.fullPage ?? false, mask: masks, maskColor: '#111827', animations: 'disabled' });
  st.images.push({ name, at: new Date().toISOString(), what: opts.what ?? null });
  save();
  return `${OUT}/${name}`;
};
const S = { assert, fs, APP, LAUNCHER, SHA, OUT, ROOT, st, save, browser, A, appSession, newContext, watch, callOn, runtime, shot, scrub, addName, addPhrase, walkNames, needles, randomUUID, freeGb, need, idless, allow, mine, write, probe, OWN_BRANCH, OWN_PERSON, sleep: (ms) => new Promise((r) => setTimeout(r, ms)) };
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
let busy = false;
const server = createServer(async (req, res) => {
  res.setHeader('content-type', 'application/json');
  if (req.url === '/state') { res.end(scrub(JSON.stringify({ images: st.images, blockedWrites: st.blockedWrites, allowedWrites: st.allowedWrites, harnessWrites: st.harnessWrites, probes: st.probes, failures: st.failures, odd: st.odd, phase: st.phase, mine: Object.fromEntries(Object.entries(mine).map(([k, v]) => [k, v ? 'set' : null])) }))); return; }
  if (req.url === '/STOP') {
    const out = {};
    for (const [tag, s] of Object.entries(S.sessions ?? { A })) {
      try {
        const a = await s.callOrigin(APP, 'POST', '/logout', {});
        const l = await s.callOrigin(LAUNCHER, 'POST', '/auth/sign-out', {});
        out[tag] = { app: a?.status ?? null, launcher: l?.status ?? null };
      } catch (e) { out[tag] = { error: String(e.message).slice(0, 120) }; }
      await s.ctx.close().catch(() => {});
    }
    st.signout = { ...out, at: new Date().toISOString() };
    await browser.close(); st.browserClosedAt = new Date().toISOString(); save();
    res.end(JSON.stringify(st.signout)); server.close(); return;
  }
  if (req.url !== '/run' || req.method !== 'POST') { res.statusCode = 404; res.end('{}'); return; }
  if (busy) { res.statusCode = 409; res.end('{}'); return; }
  busy = true; let code = ''; for await (const chunk of req) code += chunk;
  try { const result = await new AsyncFunction('S', code)(S); save(); res.end(scrub(JSON.stringify({ ok: true, result }))); }
  catch (e) { const error = { name: e.name, message: scrub(String(e.message).replace(/https?:\/\/\S+/g, '[url withheld]').slice(0, 900)), phase: st.phase, at: new Date().toISOString() }; st.failures.push(error); save(); res.statusCode = 500; res.end(JSON.stringify({ ok: false, error })); }
  finally { busy = false; }
});
S.sessions = { A };
server.listen(PORT, '127.0.0.1', () => console.log(JSON.stringify({ ready: true, port: PORT, role: A.role, runtime: st.runtimeAtAuth })));

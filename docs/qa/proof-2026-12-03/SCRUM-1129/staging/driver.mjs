// Staging proof harness for SCRUM-1129 (the Events page's money read), the SCRUM-1100 part 2
// harness with its paths changed. READ ONLY: nothing is paid, sent, printed or changed. One browser
// (Chrome through Playwright from apps/pos). The HR app is entered through the launcher's sign-in
// and hand-off with the staging admin; the till on its own origin with the staging reception login,
// at the invented till "ZZ TEST SCRUM-718 path". Credentials only through need(), never written.
// Steps are posted to http://127.0.0.1:47911/run one at a time (steps/run.sh), each looked at
// before the next. The park's own figures never reach this folder: a step that reads them writes
// them to the local file named by PROOF_PRIVATE_DIR (outside the repository) and answers counts.
//
//   node driver.mjs <attempt-NN|before> <full sha that must be inside the HR app's runtime | "any">
// "before" reads staging BEFORE the release (any runtime), for the figures to compare after it.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { execFileSync, execSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { need } from 'file:///C:/Users/waqar/OneDrive/Desktop/Projects/oto-pos/scripts/agent/env.mjs';

const ROOT = 'C:/oto-lanes/beo-events-speed-1129-20261203';
const ATTEMPT = process.argv[2] ?? 'attempt-01';
assert.match(ATTEMPT, /^(attempt-\d{2}|before)$/);
const SHA = process.argv[3];
assert.match(SHA ?? '', /^([a-f0-9]{40}|any)$/);
const PRIVATE = process.env.PROOF_PRIVATE_DIR ?? '';
assert.ok(PRIVATE && !PRIVATE.replace(/\\/g, '/').startsWith(ROOT), 'PROOF_PRIVATE_DIR outside the repository');
fs.mkdirSync(PRIVATE, { recursive: true });
const OUT = `${ROOT}/docs/qa/proof-2026-12-03/SCRUM-1129/staging/${ATTEMPT}`;
fs.mkdirSync(OUT, { recursive: true });
const APP = 'https://oto-app-staging.onrender.com';
const LAUNCHER = 'https://oto-launcher-staging.onrender.com';
const POS = 'https://oto-pos-web-staging.onrender.com';
const STATION = 'ZZ TEST SCRUM-718 path';
const { chromium } = createRequire(`${ROOT}/apps/pos/package.json`)('@playwright/test');
const st = { unit: 'SCRUM-1129', startedAt: new Date().toISOString(), mustContain: SHA, phase: 'auth', images: [], writes: [], reads: {}, money: [], failures: [], odd: [] };
const save = () => fs.writeFileSync(`${OUT}/receipt.json`, scrub(JSON.stringify(st, null, 2)) + '\n');
const freeGb = () => { try { return Number(execSync('powershell -NoProfile -Command "(Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory/1MB"', { encoding: 'utf8' }).trim()); } catch { return null; } };
const free = freeGb();
assert.ok(free === null || free >= 2.5, `only ${free} GB free`);
const browser = await chromium.launch({ headless: true, channel: 'chrome' });

// Names held in memory only: every staff or account name met is masked on the pictures and
// replaced in what is written. Park names and "ZZ TEST" names are not personal and stay.
const names = new Set();
const KEEP = /^(ZZ|TEST|OTO|Central|Floresta|Park|Play|Admin|Manager|Staff|Party|Host|Birthday|Kitchen|Bar|Cake|Reception|System|Platform|Deposit|Cash|path|SCRUM-718)$/i;
const addName = (v) => {
  if (typeof v !== 'string') return;
  const t = v.trim();
  if (t.length < 3 || /^ZZ TEST/i.test(t) || /@/.test(t)) return;
  names.add(t);
  for (const w of t.split(/\s+/)) if (w.length >= 3 && !KEEP.test(w)) names.add(w);
};
const needles = () => [...names].filter((n) => !KEEP.test(n)).sort((a, b) => b.length - a.length);
function scrub(text) {
  let t = String(text);
  for (const n of needles()) t = t.replace(new RegExp(`(?<![\\p{L}\\p{N}])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'giu'), '[name]');
  return t.replace(/\+?66\d{8,9}/g, '[phone]');
}
const walkNames = (o, d = 0) => {
  if (!o || typeof o !== 'object' || d > 4) return;
  for (const [k, v] of Object.entries(o)) {
    if (typeof v === 'string' && /^(name|nickname|fullName|displayName|firstName|lastName|preferredName|userName|changedByName|savedByName|createdByName|updatedByName|hostName|responsibleName|takenBy|accountName|operatorName)$/i.test(k)) addName(v);
    else if (v && typeof v === 'object' && !/branch|operator|station|role|package|menu|item|dish|product|category|status/i.test(k)) walkNames(v, d + 1);
  }
};

// The HR app: one signed-in context through the launcher's hand-off.
const callOn = (ctx) => async (origin, method, route, body, headers = {}) => {
  const r = await ctx.request.fetch(`${origin}/api${route}`, { method, data: body, headers: method === 'GET' ? headers : { 'Idempotency-Key': randomUUID(), ...headers }, timeout: 180000 });
  let value; try { value = await r.json(); } catch { value = null; }
  return { status: r.status(), body: value, headers: r.headers() };
};
const trackWrites = (page, on) => page.on('response', (r) => {
  const u = new URL(r.url());
  if (u.pathname.startsWith('/api/') && r.request().method() !== 'GET') st.writes.push({ at: new Date().toISOString(), on, method: r.request().method(), path: u.pathname.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, ':id'), status: r.status(), step: st.phase });
});
async function appSession(viewport) {
  const ctx = await browser.newContext({ viewport, timezoneId: 'Asia/Bangkok', locale: 'en-GB', deviceScaleFactor: 1 });
  ctx.setDefaultTimeout(30000);
  const callOrigin = callOn(ctx);
  const signIn = await callOrigin(LAUNCHER, 'POST', '/auth/sign-in', { phone: need('STAGING_ADMIN_PHONE'), password: need('STAGING_ADMIN_PASSWORD') });
  assert.equal(signIn.status, 200, 'launcher sign-in');
  const handoff = await callOrigin(LAUNCHER, 'POST', '/auth/handoff', { app: 'oto_app' });
  assert.equal(handoff.status, 200, 'launcher hand-off');
  const page = await ctx.newPage();
  page.on('pageerror', (e) => st.odd.push({ kind: 'pageerror', text: scrub(String(e.message).split('\n')[0].slice(0, 240)) }));
  trackWrites(page, 'hr-app');
  const exchange = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/auth/handoff' && r.request().method() === 'POST', { timeout: 90000 });
  await page.goto(handoff.body.launchUrl, { waitUntil: 'domcontentloaded', timeout: 120000 });
  assert.equal((await exchange).status(), 200, 'app hand-off');
  await page.waitForURL((u) => !u.hash.includes('handoff'), { timeout: 60000 });
  const call = (method, route, body) => callOrigin(APP, method, route, body);
  const user = await call('GET', '/user');
  assert.equal(user.status, 200, 'GET /api/user');
  walkNames(user.body);
  for (const k of ['fullName', 'firstName', 'lastName', 'nickname', 'username', 'name']) addName(user.body?.[k]);
  return { ctx, page, call, callOrigin, role: user.body.role, userId: user.body.id };
}

// The till: a login in its own context, on its own origin, at the invented till only.
async function posSession(tag, who) {
  S.pos = S.pos ?? {};
  if (S.pos[tag]) return S.pos[tag];
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, timezoneId: 'Asia/Bangkok', locale: 'en-GB', deviceScaleFactor: 1 });
  ctx.setDefaultTimeout(30000);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => st.odd.push({ kind: 'pageerror', on: tag, text: scrub(String(e.message).split('\n')[0].slice(0, 240)) }));
  trackWrites(p, `till:${tag}`);
  await p.goto(POS, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await p.locator('input[inputmode="tel"],input[type="tel"]').first().fill(need(`STAGING_${who}_PHONE`).replace(/^\+66/, '0'));
  await p.locator('input[type="password"]').first().fill(need(`STAGING_${who}_PASSWORD`));
  await p.getByRole('button', { name: 'Sign in', exact: true }).click();
  const picker = p.getByRole('heading', { name: 'Which station are you on?' });
  const deadline = Date.now() + 90000;
  let picked = false;
  while (Date.now() < deadline) {
    if (await picker.isVisible().catch(() => false)) {
      const b = p.getByRole('button', { name: STATION, exact: false }).first();
      if (await b.isVisible().catch(() => false)) { await b.click(); picked = true; break; }
    } else if (await p.locator('a[href="/parties"]').first().isVisible().catch(() => false)) break;
    await p.waitForTimeout(500);
  }
  await p.locator('a[href="/parties"]').first().waitFor({ timeout: 60000 });
  const api = async (method, route, body, headers = {}) => p.evaluate(async ({ method, route, body, headers }) => {
    const r = await fetch(`/api${route}`, { method, credentials: 'include', headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    let value; try { value = await r.json(); } catch { value = null; }
    return { status: r.status, body: value, replay: r.headers.get('x-oto-replay') };
  }, { method, route, body, headers });
  const me = await api('GET', '/me');
  walkNames(me.body);
  for (const k of ['name', 'nickname', 'displayName']) addName(me.body?.[k] ?? me.body?.account?.[k] ?? me.body?.employee?.[k]);
  const session = { ctx, page: p, picked, api, who };
  S.pos[tag] = session;
  save();
  return session;
}

const A = await appSession({ width: 1440, height: 1000 });
st.role = A.role;
const runtime = async () => { const r = await A.call('GET', '/qa-reports/config'); assert.equal(r.status, 200); return r.body.version; };
st.runtimeAtAuth = await runtime();
if (SHA !== 'any') { execFileSync('git', ['-C', ROOT, 'merge-base', '--is-ancestor', SHA, st.runtimeAtAuth]); st.runtimeContainsSha = true; }
st.phase = 'ready'; st.browser = browser.version(); save();

// Pictures: every name met is masked; the events list behind the record and the account corner
// are hidden by a style (a mask box over the list would cover the record).
const HIDE = '[data-testid^="card-event-"],[data-testid^="button-user-menu"]{visibility:hidden !important}';
const shot = async (page, name, opts = {}) => {
  assert.match(name, /^[a-z0-9-]+\.png$/);
  await page.addStyleTag({ content: HIDE }).catch(() => {});
  const masks = [page.locator('[data-proof-mask]'), ...needles().map((n) => page.getByText(n, { exact: false }).filter({ visible: true })), ...(opts.masks ?? [])];
  await (opts.locator ?? page).screenshot({ path: `${OUT}/${name}`, fullPage: opts.fullPage ?? false, mask: masks, maskColor: '#111827', animations: 'disabled' });
  st.images.push({ name, at: new Date().toISOString(), what: opts.what ?? null }); save();
  return name;
};
const S = { assert, fs, APP, POS, LAUNCHER, STATION, SHA, OUT, PRIVATE, ATTEMPT, st, save, browser, A, appSession, posSession, callOn, runtime, shot, scrub, addName, walkNames, needles, randomUUID, freeGb, need, sleep: (ms) => new Promise((r) => setTimeout(r, ms)) };
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
let busy = false;
const server = createServer(async (req, res) => {
  res.setHeader('content-type', 'application/json');
  if (req.url === '/state') { res.end(scrub(JSON.stringify(st))); return; }
  if (req.url === '/STOP') {
    const out = {};
    try {
      const a = await A.call('POST', '/logout', {});
      const l = await A.callOrigin(LAUNCHER, 'POST', '/auth/sign-out', {});
      out.app = { app: a?.status ?? null, launcher: l?.status ?? null };
    } catch (e) { out.app = { error: String(e.message).slice(0, 120) }; }
    await A.ctx.close().catch(() => {});
    for (const [tag, s] of Object.entries(S.pos ?? {})) {
      const so = await s.page.request.post(`${POS}/api/auth/sign-out`, { headers: { 'idempotency-key': randomUUID() } }).catch(() => null);
      out[`till:${tag}`] = { signOut: so?.status() ?? null };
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
  catch (e) { const error = { name: e.name, message: scrub(String(e.message).replace(/https?:\/\/\S+/g, '[url withheld]').slice(0, 1200)), phase: st.phase, at: new Date().toISOString() }; st.failures.push(error); save(); res.statusCode = 500; res.end(JSON.stringify({ ok: false, error })); }
  finally { busy = false; }
});
server.listen(47911, '127.0.0.1', () => console.log(JSON.stringify({ ready: true, port: 47911, role: A.role, runtime: st.runtimeAtAuth })));

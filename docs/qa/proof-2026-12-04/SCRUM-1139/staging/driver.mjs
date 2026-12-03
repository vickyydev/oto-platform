// SCRUM-1139 staging proof, 4 December 2026: the POS party page's bill for a party with no price
// and for a settled (and a settled-then-refunded) party. Built from the BEO verification's part C
// harness (docs/qa/proof-2026-12-03/BEO-verification/C-retest/driver.mjs): one browser (Chrome
// through Playwright, from this lane's apps/pos), the HR app entered through the launcher's
// sign-in and hand-off with the staging administrator, the till on its own origin with the staging
// reception login in a FRESH context, ALWAYS at the invented till "ZZ TEST SCRUM-718 path" (read
// back by name; a session at any other till stops the harness). Credentials only through need(),
// never written. Steps are posted to http://127.0.0.1:48530/run one at a time (steps/run.sh), each
// looked at before the next.
//
// Safety nets, on EVERY context this harness opens (HR app and till):
//  - a request to any send or print path is aborted before it leaves the browser and logged;
//  - while S.readOnly is true, every request that is not a read is aborted and logged, apart from
//    sign-in/out, the till's heartbeat and the party page's own price read (POST .../settle/preview,
//    which prices and writes nothing).
// No payment of any kind is taken in this proof; Close Day is never pressed.
//
//   PROOF_WORK=<scratch folder outside the repository> node driver.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { need } from 'file:///C:/Users/waqar/OneDrive/Desktop/Projects/oto-pos/scripts/agent/env.mjs';

const ROOT = 'C:/oto-lanes/pos-party-page-1139-20261204';
const OUT = `${ROOT}/docs/qa/proof-2026-12-04/SCRUM-1139/staging`;
fs.mkdirSync(OUT, { recursive: true });
const WORK = process.env.PROOF_WORK;
assert.ok(WORK && fs.existsSync(WORK), 'PROOF_WORK names a scratch folder outside the repository');
const APP = 'https://oto-app-staging.onrender.com';
const LAUNCHER = 'https://oto-launcher-staging.onrender.com';
const POS = 'https://oto-pos-web-staging.onrender.com';
const STATION = 'ZZ TEST SCRUM-718 path';
const PORT = 48530;
const { chromium } = createRequire(`${ROOT}/apps/pos/package.json`)('@playwright/test');
const st = { unit: 'SCRUM-1139', startedAt: new Date().toISOString(), phase: 'auth', images: [], writes: [], blocked: [], money: [], created: [], items: {}, failures: [], odd: [] };
const save = () => fs.writeFileSync(`${OUT}/receipt.json`, scrub(JSON.stringify(st, null, 2)) + '\n');
const freeGb = () => { try { return Number(execSync('powershell -NoProfile -Command "(Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory/1MB"', { encoding: 'utf8' }).trim()); } catch { return null; } };
const free = freeGb();
assert.ok(free === null || free >= 2.5, `only ${free} GB free`);
const browser = await chromium.launch({ headless: true, channel: 'chrome' });

// Names held in memory only: every staff, account or guest name met is masked on the pictures and
// replaced in what is written. Park names, dish names and "ZZ TEST" names are not personal and stay.
const names = new Set();
const KEEP = /^(ZZ|TEST|OTO|Central|Floresta|Park|Play|Admin|Administrator|Manager|Staff|Party|Parties|Host|Birthday|Kitchen|Bar|Cake|Reception|System|Platform|Head|Office|Robinson|Chalong|Room|Turns|Turning|Years|Year|Old|The|And|For|With|Kids|Kid|Kids'|Adults|Adult|Adults'|Food|Menu|Set|Package|Day|Event|Events|Workshop|Camp|Class|Celebration|Private|Booking|Family|Children|Child|Baby|Girl|Boy|Birthdays|Mini|Big|Little|Group|School|Team|Session|Morning|Afternoon|Evening|Special|Holiday|Christmas|New|Show|Magic|Disco|Art|Craft|Cooking|Pizza|Not|Yet|Chosen|Own|Same|None|Plan|Bill|Total|Deposit|Cash|path|SCRUM-718|Verify|VERIFY|Branch|Branches|Kiosk|SCRUM-1100|SCRUM-1139|deposit|refund|price|package|priced)$/i;
// A phone number: "+" and digits, or a Thai local number starting with 0 (never a date).
const PHONE = /\+\d[\d\s-]{7,14}\d|(?<![\d-])0\d{1,2}[\s-]?\d{3}[\s-]?\d{3,4}(?![\d-])/;
const addName = (v) => {
  if (typeof v !== 'string') return;
  const t = v.trim();
  if (t.length < 3 || /^ZZ TEST/i.test(t) || /@/.test(t) || /^\+?[\d\s()-]+$/.test(t)) return;
  names.add(t);
  for (const w of t.split(/[\s,.'’()-]+/)) if (w.length >= 3 && !KEEP.test(w) && !/^\d/.test(w)) names.add(w);
};
const needles = () => [...names].filter((n) => !KEEP.test(n)).sort((a, b) => b.length - a.length);
function scrub(text) {
  let t = String(text);
  for (const n of needles()) t = t.replace(new RegExp(`(?<![\\p{L}\\p{N}])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'giu'), '[name]');
  t = t.replace(new RegExp(PHONE.source, 'g'), '[number]').replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[email]');
  return t;
}
const walkNames = (o, d = 0) => {
  if (!o || typeof o !== 'object' || d > 5) return;
  for (const [k, v] of Object.entries(o)) {
    if (typeof v === 'string' && /^(name|nickname|fullName|displayName|firstName|lastName|preferredName|userName|username|changedByName|savedByName|createdByName|updatedByName|hostName|responsibleName|takenBy|takenByName|accountName|operatorName|childName|bookingName|contactName|guestName|parentName|customerName|memberName|partyName|kidName|organiserName|organizerName|cashierName|staffName|actorName|assignedName|employeeName|refundedByName|settledByName)$/i.test(k)) addName(v);
    else if (v && typeof v === 'object' && !/branch|operator|station|role|package|menu|item|dish|product|category|status|template|option|kitchen|bar|cake|lines|setMenu|programme/i.test(k)) walkNames(v, d + 1);
  }
};
const idless = (p) => p.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, ':id').replace(/[0-9a-f]{48}/g, ':token');

// Every context: send and print paths never leave the browser; S.readOnly stops every write.
const SEND = /(menu-link|deposit-request|\/send\b|\/send-|\/resend|\/messages\b|\/reply|\/rsvp\/.*send|whatsapp|telegram|\/notify|\/sms|\/print-jobs|\/print\b)/i;
const AUTH = /^\/api\/(auth\/|logout$|login$)/;
const PRICE_READ = /^\/api\/parties\/[0-9a-f-]{36}\/settle\/preview$/i;
const S = {};
S.readOnly = false;
async function newContext(viewport, tag, extra = {}) {
  const ctx = await browser.newContext({ viewport, timezoneId: 'Asia/Bangkok', locale: 'en-GB', deviceScaleFactor: 1, ...extra });
  ctx.setDefaultTimeout(30000);
  await ctx.route((url) => url.pathname.startsWith('/api/'), async (route) => {
    const req = route.request();
    const raw = new URL(req.url()).pathname;
    const m = req.method();
    if (m === 'GET' || m === 'HEAD' || m === 'OPTIONS') return route.continue();
    if (AUTH.test(raw) || /heartbeat/.test(raw)) return route.continue();
    if (SEND.test(raw) || (S.readOnly && !PRICE_READ.test(raw))) {
      st.blocked.push({ at: new Date().toISOString(), on: tag, method: m, path: idless(raw), why: SEND.test(raw) ? 'send or print path' : 'read-only step', step: st.phase });
      save();
      return route.abort('blockedbyclient');
    }
    return route.continue();
  });
  ctx.on('response', (r) => {
    const u = new URL(r.url());
    if (u.pathname.startsWith('/api/') && !['GET', 'HEAD', 'OPTIONS'].includes(r.request().method()) && !/heartbeat/.test(u.pathname)) st.writes.push({ at: new Date().toISOString(), on: `${tag} page`, method: r.request().method(), path: idless(u.pathname), status: r.status(), step: st.phase });
  });
  return ctx;
}

// The HR app: one signed-in context through the launcher's hand-off.
const callOn = (ctx) => async (origin, method, route, body, headers = {}) => {
  const r = await ctx.request.fetch(`${origin}/api${route}`, { method, data: body, headers: method === 'GET' ? headers : { 'Idempotency-Key': randomUUID(), ...headers }, timeout: 180000 });
  let value; try { value = await r.json(); } catch { value = null; }
  return { status: r.status(), body: value };
};
async function appSession(viewport, creds, tag = 'hr-app') {
  const ctx = await newContext(viewport, tag);
  const callOrigin = callOn(ctx);
  const signIn = await callOrigin(LAUNCHER, 'POST', '/auth/sign-in', { phone: creds.phone, password: creds.password });
  if (signIn.status !== 200) { await ctx.close().catch(() => {}); return { refused: true, stage: 'launcher sign-in', status: signIn.status, code: signIn.body?.error?.code ?? null }; }
  const handoff = await callOrigin(LAUNCHER, 'POST', '/auth/handoff', { app: 'oto_app' });
  if (handoff.status !== 200) { await ctx.close().catch(() => {}); return { refused: true, stage: 'launcher hand-off', status: handoff.status }; }
  const page = await ctx.newPage();
  page.on('pageerror', (e) => st.odd.push({ kind: 'pageerror', on: tag, text: scrub(String(e.message).split('\n')[0].slice(0, 240)) }));
  const exchange = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/auth/handoff' && r.request().method() === 'POST', { timeout: 90000 });
  await page.goto(handoff.body.launchUrl, { waitUntil: 'domcontentloaded', timeout: 120000 });
  assert.equal((await exchange).status(), 200, 'app hand-off');
  await page.waitForURL((u) => !u.hash.includes('handoff'), { timeout: 60000 });
  const call = async (method, route, body) => {
    if (method !== 'GET' && S.readOnly) throw new Error(`${method} ${route} refused: a read-only step`);
    const r = await callOrigin(APP, method, route, body);
    if (method !== 'GET') st.writes.push({ at: new Date().toISOString(), on: `${tag} route`, method, path: idless(`/api${route}`), status: r.status, step: st.phase });
    return r;
  };
  const user = await call('GET', '/user');
  assert.equal(user.status, 200, 'GET /api/user');
  walkNames(user.body);
  for (const k of ['fullName', 'firstName', 'lastName', 'nickname', 'username', 'name']) addName(user.body?.[k]);
  return { ctx, page, call, callOrigin, role: user.body.role, userId: user.body.id, tag };
}

// The till: a reception login in a FRESH context (the release now live), at the invented till only.
const WHO = { rec: 'RECEPTION', adm: 'ADMIN', phone: 'RECEPTION' };
async function posSession(tag) {
  S.pos = S.pos ?? {};
  if (S.pos[tag]) return S.pos[tag];
  const who = WHO[tag];
  assert.ok(who, `a till login for ${tag}`);
  const phone = tag === 'phone';
  const ctx = await newContext(phone ? { width: 390, height: 844 } : { width: 1440, height: 1000 }, `till:${tag}`, phone ? { isMobile: true, hasTouch: true } : {});
  const p = await ctx.newPage();
  p.on('pageerror', (e) => st.odd.push({ kind: 'pageerror', on: `till:${tag}`, text: scrub(String(e.message).split('\n')[0].slice(0, 240)) }));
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
    return { status: r.status, body: value, version: r.headers.get('x-oto-version') };
  }, { method, route, body, headers });
  const me = await api('GET', '/me');
  walkNames(me.body);
  for (const k of ['name', 'nickname', 'displayName']) addName(me.body?.[k] ?? me.body?.account?.[k] ?? me.body?.employee?.[k]);
  const branchId = me.body?.operatorContext?.branchId ?? null;
  const stationId = me.body?.operatorContext?.stationId ?? null;
  // The session's till, by name: reception may not read a station (403), so its till must be the
  // id an administrator's own read named "ZZ TEST SCRUM-718 path" (S.stationIdChecked, step 01).
  const one = await api('GET', `/stations/${stationId}`);
  let stationName = one.body?.station?.name ?? one.body?.name ?? null;
  if (!stationName && one.status === 403 && S.stationIdChecked && stationId === S.stationIdChecked) stationName = STATION;
  st.tillSessions = { ...(st.tillSessions ?? {}), [tag]: { picked, stationName, at: new Date().toISOString() } };
  if (stationName !== STATION) { await p.request.post(`${POS}/api/auth/sign-out`, { headers: { 'idempotency-key': randomUUID() } }).catch(() => null); await ctx.close(); throw new Error(`the ${tag} till session is at "${stationName}", not the invented till: stopped`); }
  if (tag === 'adm') S.stationIdChecked = stationId;
  const session = { ctx, page: p, picked, api, who, branchId, stationId };
  S.pos[tag] = session;
  save();
  return session;
}

/** The till locks itself when idle: unlock with that login's own password. */
async function unlockIfLocked(tag) {
  const p = S.pos[tag].page;
  for (let i = 0; i < 20; i++) {
    const locked = await p.getByRole('button', { name: 'Unlock' }).isVisible().catch(() => false);
    if (!locked) { if (i > 0) return true; await p.waitForTimeout(500); if (!(await p.getByRole('button', { name: 'Unlock' }).isVisible().catch(() => false))) return false; }
    await p.locator('input[type="password"]').first().fill(need(`STAGING_${WHO[tag]}_PASSWORD`));
    await p.getByRole('button', { name: 'Unlock' }).click();
    await p.waitForTimeout(2000);
  }
  return true;
}

const A = await appSession({ width: 1440, height: 1000 }, { phone: need('STAGING_ADMIN_PHONE'), password: need('STAGING_ADMIN_PASSWORD') });
assert.ok(!A.refused, `administrator: ${JSON.stringify(A)}`);
st.role = A.role;
st.phase = 'ready'; st.browser = browser.version(); save();

// Pictures: every name met is masked, and so is anything shaped like a phone number or an email;
// the events list behind the record and the account corner are hidden by a style.
const HIDE = '[data-testid^="card-event-"],[data-testid^="button-user-menu"]{visibility:hidden !important}';
const masksOf = (page, extra = []) => [
  page.locator('[data-proof-mask]'),
  ...needles().map((n) => page.getByText(new RegExp(`(?<![A-Za-z0-9\\u00C0-\\u024F\\u0400-\\u04FF\\u0E00-\\u0E7F])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z0-9\\u00C0-\\u024F\\u0400-\\u04FF\\u0E00-\\u0E7F])`, 'i')).filter({ visible: true })),
  page.getByText(PHONE).filter({ visible: true }),
  page.getByText(/[\w.+-]+@[\w-]+\.[\w.]+/).filter({ visible: true }),
  ...extra,
];
/** A picture into the scratch folder (raw, looked at before anything is kept). */
const raw = async (page, name, opts = {}) => {
  assert.match(name, /^[a-z0-9-]+\.png$/);
  if (opts.hide !== false) await page.addStyleTag({ content: HIDE }).catch(() => {});
  const path = `${WORK}/${name}`;
  await (opts.locator ?? page).screenshot({ path, fullPage: opts.fullPage ?? false, mask: masksOf(page, opts.masks ?? []), maskColor: '#111827', animations: 'disabled' });
  return path;
};
/** Keep a raw picture (already looked at) in the proof folder. */
const keep = (rawName, keptName, what) => {
  assert.match(keptName, /^[a-z0-9-]+\.png$/);
  fs.copyFileSync(`${WORK}/${rawName}`, `${OUT}/${keptName}`);
  st.images.push({ name: keptName, at: new Date().toISOString(), what, masked: 'every staff, account or guest name met, phone-shaped and email-shaped text, the account corner; the events list behind is hidden' }); save();
  return keptName;
};
/** Several raw pictures side by side, drawn on a local page (no network), into the scratch folder. */
const composite = async (name, title, parts) => {
  assert.match(name, /^[a-z0-9-]+\.png$/);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const cells = parts.map((p) => `<figure><figcaption>${esc(p.caption)}</figcaption><img src="data:image/png;base64,${fs.readFileSync(p.path).toString('base64')}"></figure>`).join('');
  const html = `<!doctype html><meta charset="utf-8"><style>body{margin:0;background:#f3f4f6;font:14px/1.4 system-ui,sans-serif;color:#111827}h1{font-size:16px;margin:12px 16px 0}main{display:flex;gap:16px;align-items:flex-start;padding:12px 16px 16px}figure{margin:0;background:#fff;border:1px solid #d1d5db;border-radius:8px;padding:8px}figcaption{font-weight:600;margin:0 0 6px}img{display:block;max-width:${parts.length > 2 ? 620 : 760}px;height:auto}</style><h1>${esc(title)}</h1><main>${cells}</main>`;
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1, javaScriptEnabled: false });
  const page = await ctx.newPage();
  await page.route('**/*', (r) => (r.request().url().startsWith('data:') ? r.continue() : r.abort()));
  await page.setContent(html, { waitUntil: 'load' });
  await page.locator('body').screenshot({ path: `${WORK}/${name}`, animations: 'disabled' });
  await ctx.close();
  return `${WORK}/${name}`;
};

Object.assign(S, { assert, fs, APP, POS, LAUNCHER, OUT, WORK, STATION, ROOT, st, save, browser, A, newContext, appSession, posSession, unlockIfLocked, callOn, raw, keep, composite, scrub, addName, walkNames, needles, idless, randomUUID, freeGb, need, sleep: (ms) => new Promise((r) => setTimeout(r, ms)) });
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
let busy = false;
const server = createServer(async (req, res) => {
  res.setHeader('content-type', 'application/json');
  if (req.url === '/state') { res.end(scrub(JSON.stringify({ phase: st.phase, blocked: st.blocked, money: st.money, created: st.created, failures: st.failures.slice(-3), odd: st.odd.slice(-5) }))); return; }
  if (req.url === '/STOP') {
    // Harness change after the run: sign-out is not a business write. The run's STOP found
    // S.readOnly still on, so the HR app's logout was refused here and the launcher's never sent.
    S.readOnly = false;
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
  catch (e) { const error = { name: e.name, message: scrub(String(e.message).replace(/https?:\/\/\S+/g, '[url withheld]').slice(0, 1500)), phase: st.phase, at: new Date().toISOString() }; st.failures.push(error); save(); res.statusCode = 500; res.end(JSON.stringify({ ok: false, error })); }
  finally { busy = false; }
});
server.listen(PORT, '127.0.0.1', () => console.log(JSON.stringify({ ready: true, port: PORT, role: A.role })));

// Staging proof harness for SCRUM-1098 (story F of the BEO redesign: the Staff BEO and the
// Kitchen sheet printed from one kitchen builder, and the set menu's kitchen names in Settings).
// One browser (Chrome through Playwright from apps/pos). The HR app is entered through the
// launcher's sign-in and hand-off with the staging admin (credentials only through need(),
// never written; the staging manager login is refused inside the HR app). The till is entered
// on its own origin with the same admin when a step asks for it. Steps are posted to
// http://127.0.0.1:47995/run one at a time (steps/run.sh), each looked at before the next.
// Nothing is sent to a printer: the two papers are the PDFs the app's own buttons open, saved
// and turned into pictures on this laptop.
//
//   node driver.mjs <attempt-NN> <full sha that must be inside the HR app's runtime>
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { execFileSync, execSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { need } from 'file:///C:/Users/waqar/OneDrive/Desktop/Projects/oto-pos/scripts/agent/env.mjs';

const ROOT = 'C:/oto-lanes/beo-f-prints-1098-20261202';
const ATTEMPT = process.argv[2] ?? 'attempt-01';
assert.match(ATTEMPT, /^attempt-\d{2}$/);
const SHA = process.argv[3];
assert.match(SHA ?? '', /^[a-f0-9]{40}$/);
const OUT = `${ROOT}/docs/qa/proof-2026-12-02/SCRUM-1098/staging/${ATTEMPT}`;
fs.mkdirSync(OUT, { recursive: true });
// The PDFs and their page pictures before they are looked at: outside the repository.
const WORK = process.env.PROOF_WORK;
assert.ok(WORK && fs.existsSync(WORK), 'PROOF_WORK names a scratch folder outside the repository');
const APP = 'https://oto-app-staging.onrender.com';
const LAUNCHER = 'https://oto-launcher-staging.onrender.com';
const POS = 'https://oto-pos-web-staging.onrender.com';
const { chromium } = createRequire(`${ROOT}/apps/pos/package.json`)('@playwright/test');
const st = { unit: 'SCRUM-1098', startedAt: new Date().toISOString(), mustContain: SHA, phase: 'auth', images: [], pdfs: [], writes: [], reads: {}, failures: [], odd: [] };
const save = () => fs.writeFileSync(`${OUT}/receipt.json`, scrub(JSON.stringify(st, null, 2)) + '\n');
const freeGb = () => { try { return Number(execSync('powershell -NoProfile -Command "(Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory/1MB"', { encoding: 'utf8' }).trim()); } catch { return null; } };
const free = freeGb();
assert.ok(free === null || free >= 3, `only ${free} GB free`);
const browser = await chromium.launch({ headless: true, channel: 'chrome' });

// Names held in memory only: every staff or account name met is masked on the pictures and
// replaced in what is written. Park names and "ZZ TEST" names are not personal and stay.
const names = new Set();
const KEEP = /^(ZZ|TEST|OTO|Central|Floresta|Park|Play|Admin|Manager|Staff|Party|Host|Birthday|Kitchen|Bar|Cake|Reception|System|Platform|Head|Office|Robinson|Chalong)$/i;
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
  return t;
}
const walkNames = (o, d = 0) => {
  if (!o || typeof o !== 'object' || d > 4) return;
  for (const [k, v] of Object.entries(o)) {
    if (typeof v === 'string' && /^(name|nickname|fullName|displayName|firstName|lastName|preferredName|userName|changedByName|savedByName|createdByName|updatedByName|hostName|responsibleName)$/i.test(k)) addName(v);
    else if (v && typeof v === 'object' && !/branch|operator|station|role|package|menu|item|dish|product|category|status|template|option|kitchen|bar|cake|lines|setMenu/i.test(k)) walkNames(v, d + 1);
  }
};

// The HR app: one signed-in context, through the launcher's hand-off.
const callOn = (ctx) => async (origin, method, route, body) => {
  const r = await ctx.request.fetch(`${origin}/api${route}`, { method, data: body, headers: method === 'GET' ? {} : { 'Idempotency-Key': randomUUID() }, timeout: 180000 });
  let value; try { value = await r.json(); } catch { value = null; }
  return { status: r.status(), body: value };
};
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
  ctx.on('response', (r) => {
    const u = new URL(r.url());
    if (u.origin === APP && u.pathname.startsWith('/api/') && r.request().method() !== 'GET') st.writes.push({ at: new Date().toISOString(), method: r.request().method(), path: u.pathname.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, ':id').replace(/[0-9a-f]{48}/g, ':token'), status: r.status(), step: st.phase });
  });
  const exchange = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/auth/handoff' && r.request().method() === 'POST', { timeout: 90000 });
  await page.goto(handoff.body.launchUrl, { waitUntil: 'domcontentloaded', timeout: 120000 });
  assert.equal((await exchange).status(), 200, 'app hand-off');
  await page.waitForURL((u) => !u.hash.includes('handoff'), { timeout: 60000 });
  const call = async (method, route, body) => {
    const r = await callOrigin(APP, method, route, body);
    if (method !== 'GET') st.writes.push({ at: new Date().toISOString(), by: 'route', method, path: `/api${route}`.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, ':id').replace(/[0-9a-f]{48}/g, ':token'), status: r.status, step: st.phase });
    return r;
  };
  const user = await call('GET', '/user');
  assert.equal(user.status, 200, 'GET /api/user');
  walkNames(user.body);
  for (const k of ['fullName', 'firstName', 'lastName', 'nickname', 'username', 'name']) addName(user.body?.[k]);
  return { ctx, page, call, callOrigin, role: user.body.role, userId: user.body.id };
}
const A = await appSession({ width: 1440, height: 1000 });
st.role = A.role;
const runtime = async () => { const r = await A.call('GET', '/qa-reports/config'); assert.equal(r.status, 200); return r.body.version; };
st.runtimeAtAuth = await runtime();
execFileSync('git', ['-C', ROOT, 'merge-base', '--is-ancestor', SHA, st.runtimeAtAuth]);
st.runtimeContainsSha = true; st.phase = 'ready'; st.browser = browser.version(); save();

// Pictures: every name met is masked; the events list behind the record is hidden by a style
// (a mask box over it would cover the record), and so is the account corner.
const HIDE = '[data-testid^="card-event-"],[data-testid^="button-user-menu"]{visibility:hidden !important}';
const shot = async (page, name, opts = {}) => {
  assert.match(name, /^[a-z0-9-]+\.png$/);
  await page.addStyleTag({ content: HIDE }).catch(() => {});
  const masks = [page.locator('[data-proof-mask]'), ...needles().map((n) => page.getByText(n, { exact: false }).filter({ visible: true })), ...(opts.masks ?? [])];
  await (opts.locator ?? page).screenshot({ path: `${OUT}/${name}`, fullPage: opts.fullPage ?? false, mask: masks, maskColor: '#111827', animations: 'disabled' });
  st.images.push({ name, at: new Date().toISOString(), what: opts.what ?? null, masked: 'every staff or account name met, the account corner; the events list behind is hidden' }); save();
  return name;
};

// A paper, as the app's own button opens it: the button's new tab names the route; the PDF is
// read from that route with this session's cookies (the route answers a five-minute signed link)
// and saved in the scratch folder, with its text, before anything is looked at.
const PY = 'C:/Python313/python.exe';
const RASTER = process.env.PROOF_RASTER; // a Python file outside the repository: pages → PNG
const paper = async (tag, open) => {
  assert.match(tag, /^[a-z0-9-]+$/);
  // The route the new tab asked for (the tab itself goes on to the signed link it answers).
  const asked = A.page.context().waitForEvent('request', { predicate: (q) => /\/api\/events\/[0-9a-f-]{36}\/beo\/(pdf|kitchen-pdf)$/.test(new URL(q.url()).pathname) && q.isNavigationRequest(), timeout: 60000 });
  const popup = A.page.context().waitForEvent('page', { timeout: 60000 });
  await open();
  const route = new URL((await asked).url()).pathname;
  const tab = await popup;
  await tab.close().catch(() => {});
  assert.match(route, /^\/api\/events\/[0-9a-f-]{36}\/beo\/(pdf|kitchen-pdf)$/, `the button opened ${route}`);
  const r = await A.ctx.request.fetch(`${APP}${route}`, { method: 'GET', timeout: 180000 });
  assert.equal(r.status(), 200, `${route} answered ${r.status()}`);
  const body = await r.body();
  assert.equal(body.subarray(0, 5).toString(), '%PDF-', 'a PDF came back');
  const file = `${WORK}/${tag}.pdf`;
  fs.writeFileSync(file, body);
  const info = JSON.parse(execFileSync(PY, ['-I', RASTER, file, `${WORK}/${tag}`], { encoding: 'utf8' }));
  const leaked = needles().filter((n) => info.pages.some((p) => p.text.toLowerCase().includes(n.toLowerCase())));
  const rec = { tag, route: route.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, ':id'), bytes: body.length, pages: info.pages.length, at: new Date().toISOString(), namesFound: leaked.length };
  st.pdfs.push(rec); save();
  return { ...rec, file, texts: info.pages.map((p) => p.text), pngs: info.pages.map((p) => ({ colour: p.colour, grey: p.grey })) };
};
const S = { assert, fs, APP, POS, LAUNCHER, SHA, OUT, WORK, st, save, browser, A, appSession, callOn, runtime, shot, paper, scrub, addName, walkNames, needles, randomUUID, freeGb, need, sleep: (ms) => new Promise((r) => setTimeout(r, ms)) };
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
      out.app = { app: a.status, launcher: l.status };
    } catch (e) { out.app = { error: String(e.message).slice(0, 120) }; }
    await A.ctx.close().catch(() => {});
    if (S.pos) {
      const so = await S.pos.page.request.post(`${POS}/api/auth/sign-out`, { headers: { 'idempotency-key': randomUUID() } }).catch(() => null);
      out.pos = { signOut: so?.status() ?? null };
      await S.pos.ctx.close().catch(() => {});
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
server.listen(47995, '127.0.0.1', () => console.log(JSON.stringify({ ready: true, port: 47995, role: A.role, runtime: st.runtimeAtAuth })));

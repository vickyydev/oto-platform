// Staging proof harness for SCRUM-1096's screens (story D of the BEO redesign, D4 and D5: the
// Programme part and its window on the record, and the Day-of view, the print and the calendar
// preview reading the one list). One browser (Chrome through Playwright from apps/pos). The HR app
// is entered through the launcher's sign-in and hand-off with the staging admin (credentials only
// through need(), never written; the staging manager login is refused inside the HR app). Steps
// are posted to http://127.0.0.1:47997/run one at a time (steps/run.sh), each looked at before the
// next. Nothing is sent to a printer: the Staff BEO is the PDF the app's own button opens, saved
// and turned into pictures on this laptop (outside the repository) before anything is kept.
//
//   node driver.mjs <attempt-NN> <full sha the HR app's runtime must contain once deployed>
//
// The harness starts before the deploy: step 01 sets up an older party under the release staging
// ran before this one. `S.mustRun()` is the first line of every step after the deploy.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { execFileSync, execSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { need } from 'file:///C:/Users/waqar/OneDrive/Desktop/Projects/oto-pos/scripts/agent/env.mjs';

const ROOT = 'C:/oto-lanes/beo-d-screens-1096-20261202';
const ATTEMPT = process.argv[2] ?? 'attempt-01';
assert.match(ATTEMPT, /^attempt-\d{2}$/);
const SHA = process.argv[3];
assert.match(SHA ?? '', /^[a-f0-9]{40}$/);
const OUT = `${ROOT}/docs/qa/proof-2026-12-02/SCRUM-1096/staging-d4-d5/${ATTEMPT}`;
fs.mkdirSync(OUT, { recursive: true });
// The PDFs and their page pictures before they are looked at: outside the repository.
const WORK = process.env.PROOF_WORK;
assert.ok(WORK && fs.existsSync(WORK), 'PROOF_WORK names a scratch folder outside the repository');
const RASTER = process.env.PROOF_RASTER; // a Python file outside the repository: pages to PNG
assert.ok(RASTER && fs.existsSync(RASTER), 'PROOF_RASTER names the page-picture tool');
const PY = 'C:/Python313/python.exe';
const APP = 'https://oto-app-staging.onrender.com';
const LAUNCHER = 'https://oto-launcher-staging.onrender.com';
const PORT = 47997;
const { chromium } = createRequire(`${ROOT}/apps/pos/package.json`)('@playwright/test');
const st = { unit: 'SCRUM-1096 (D4, D5)', startedAt: new Date().toISOString(), mustContain: SHA, phase: 'auth', images: [], pdfs: [], writes: [], reads: {}, failures: [], odd: [] };
const freeGb = () => { try { return Number(execSync('powershell -NoProfile -Command "(Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory/1MB"', { encoding: 'utf8' }).trim()); } catch { return null; } };
const free = freeGb();
assert.ok(free === null || free >= 3, `only ${free} GB free`);

// Names held in memory only: every staff or account name met is masked on the pictures and
// replaced in what is written. Park names, role names and "ZZ TEST" names are not personal.
const names = new Set();
const KEEP = /^(ZZ|TEST|OTO|Central|Floresta|Park|Play|Admin|Manager|Staff|Party|Host|Birthday|Kitchen|Bar|Cake|Reception|System|Platform|Head|Office|Robinson|Chalong|Animator|Nanny|Team|Leader|Supervisor)$/i;
const addName = (v) => {
  if (typeof v !== 'string') return;
  const t = v.trim();
  if (t.length < 3 || /^ZZ TEST/i.test(t) || /@/.test(t) || /^\d/.test(t)) return;
  names.add(t);
  for (const w of t.split(/\s+/)) if (w.length >= 3 && !KEEP.test(w)) names.add(w);
};
const needles = () => [...names].filter((n) => !KEEP.test(n)).sort((a, b) => b.length - a.length);
function scrub(text) {
  let t = String(text);
  for (const n of needles()) t = t.replace(new RegExp(`(?<![\\p{L}\\p{N}])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'giu'), '[name]');
  return t;
}
const save = () => fs.writeFileSync(`${OUT}/receipt.json`, scrub(JSON.stringify(st, null, 2)) + '\n');
save();
const walkNames = (o, d = 0) => {
  if (!o || typeof o !== 'object' || d > 5) return;
  for (const [k, v] of Object.entries(o)) {
    if (typeof v === 'string' && /^(name|nickname|fullName|displayName|firstName|lastName|preferredName|userName|username|changedByName|savedByName|createdByName|updatedByName|hostName|responsibleName|assignedEmployeeName|resolvedUserName|person)$/i.test(k)) addName(v);
    else if (k === 'people' && Array.isArray(v)) for (const p of v) { if (typeof p === 'string' && !/^\d+\s*×/.test(p)) addName(p); else walkNames(p, d + 1); }
    else if (v && typeof v === 'object' && !/branch|operator|station|role|package|menu|item|dish|product|category|status|template|option|kitchen|bar|cake|lines|setMenu|programme|rows|members|ticks|label/i.test(k)) walkNames(v, d + 1);
  }
};

const browser = await chromium.launch({ headless: true, channel: 'chrome' });
const callOn = (ctx) => async (origin, method, route, body) => {
  const r = await ctx.request.fetch(`${origin}/api${route}`, { method, data: body, headers: method === 'GET' ? {} : { 'Idempotency-Key': randomUUID() }, timeout: 180000 });
  let value; try { value = await r.json(); } catch { value = null; }
  return { status: r.status(), body: value };
};
const idPath = (p) => p.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, ':id').replace(/[0-9a-f]{48}/g, ':token');
async function appSession(viewport) {
  const ctx = await browser.newContext({ viewport, timezoneId: 'Asia/Bangkok', locale: 'en-GB', deviceScaleFactor: 1 });
  ctx.setDefaultTimeout(30000);
  const callOrigin = callOn(ctx);
  const signIn = await callOrigin(LAUNCHER, 'POST', '/auth/sign-in', { phone: need('STAGING_ADMIN_PHONE'), password: need('STAGING_ADMIN_PASSWORD') });
  assert.equal(signIn.status, 200, 'launcher sign-in');
  const handoff = await callOrigin(LAUNCHER, 'POST', '/auth/handoff', { app: 'oto_app' });
  assert.equal(handoff.status, 200, 'launcher hand-off');
  const page = await ctx.newPage();
  page.on('pageerror', (e) => st.odd.push({ kind: 'pageerror', at: new Date().toISOString(), text: scrub(String(e.message).split('\n')[0].slice(0, 240)) }));
  // Every write the page itself makes to the HR app (method, path with ids replaced, status).
  ctx.on('response', (r) => {
    let u; try { u = new URL(r.url()); } catch { return; }
    if (u.origin === APP && u.pathname.startsWith('/api/') && r.request().method() !== 'GET') st.writes.push({ at: new Date().toISOString(), by: 'page', method: r.request().method(), path: idPath(u.pathname), status: r.status(), step: st.phase });
  });
  const exchange = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/auth/handoff' && r.request().method() === 'POST', { timeout: 90000 });
  await page.goto(handoff.body.launchUrl, { waitUntil: 'domcontentloaded', timeout: 120000 });
  assert.equal((await exchange).status(), 200, 'app hand-off');
  await page.waitForURL((u) => !u.hash.includes('handoff'), { timeout: 60000 });
  const call = async (method, route, body) => {
    const r = await callOrigin(APP, method, route, body);
    if (method !== 'GET') st.writes.push({ at: new Date().toISOString(), by: 'harness', method, path: idPath(`/api${route}`), status: r.status, step: st.phase });
    return r;
  };
  const user = await call('GET', '/user');
  assert.equal(user.status, 200, 'GET /api/user');
  walkNames(user.body);
  for (const k of ['fullName', 'firstName', 'lastName', 'nickname', 'username', 'name']) addName(user.body?.[k]);
  addName([user.body?.firstName, user.body?.lastName].filter(Boolean).join(' '));
  return { ctx, page, call, callOrigin, role: user.body.role, userId: user.body.id };
}
const A = await appSession({ width: 1440, height: 1000 });
st.role = A.role;
const runtime = async () => { const r = await A.call('GET', '/qa-reports/config'); assert.equal(r.status, 200); return r.body.version; };
st.runtimeAtAuth = await runtime();
st.phase = 'ready'; st.browser = browser.version(); save();
// After the deploy: the HR app must run a commit that holds the story's last commit.
// (`st.mustContain` is the landed head; a step may set it when main moved before the push.)
const mustRun = async () => {
  const v = await runtime();
  assert.match(st.mustContain, /^[a-f0-9]{40}$/);
  execFileSync('git', ['-C', ROOT, 'fetch', '--quiet', 'origin']);
  execFileSync('git', ['-C', ROOT, 'merge-base', '--is-ancestor', st.mustContain, v]);
  st.runtimeChecked = { at: new Date().toISOString(), runtime: v, contains: st.mustContain }; save();
  return v;
};

// Pictures: every name met is masked; the events list behind the record is hidden by a style
// (a mask box over it would cover the record), and so is the account corner.
const HIDE = '[data-testid^="card-event-"],[data-testid^="button-user-menu"],[data-testid^="calendar-event-"]{visibility:hidden !important}';
const shot = async (page, name, opts = {}) => {
  assert.match(name, /^[a-z0-9-]+\.png$/);
  if (!opts.keepCards) await page.addStyleTag({ content: HIDE }).catch(() => {});
  const masks = [page.locator('[data-proof-mask]'), ...needles().map((n) => page.getByText(n, { exact: false }).filter({ visible: true })), ...(opts.masks ?? [])];
  await (opts.locator ?? page).screenshot({ path: `${OUT}/${name}`, fullPage: opts.fullPage ?? false, mask: masks, maskColor: '#111827', animations: 'disabled' });
  st.images.push({ name, at: new Date().toISOString(), what: opts.what ?? null, masked: 'every staff or account name met, the account corner; other parties hidden' }); save();
  return name;
};

// A paper: the PDF from the route the app's own button opens (or the route itself), saved in the
// scratch folder with its text; every page turned into a picture there, to be looked at.
const paper = async (tag, open, route) => {
  assert.match(tag, /^[a-z0-9-]+$/);
  if (open) {
    const asked = A.page.context().waitForEvent('request', { predicate: (q) => { try { return /\/api\/events\/[0-9a-f-]{36}\/beo\/(pdf|kitchen-pdf)$/.test(new URL(q.url()).pathname) && q.isNavigationRequest(); } catch { return false; } }, timeout: 60000 });
    const popup = A.page.context().waitForEvent('page', { timeout: 60000 });
    await open();
    route = new URL((await asked).url()).pathname;
    const tab = await popup;
    await tab.close().catch(() => {});
  }
  assert.match(route, /^\/api\/events\/[0-9a-f-]{36}\/beo\/(pdf|kitchen-pdf)$/, `the paper's route ${route}`);
  const r = await A.ctx.request.fetch(`${APP}${route}`, { method: 'GET', timeout: 180000 });
  assert.equal(r.status(), 200, `${route} answered ${r.status()}`);
  const body = await r.body();
  assert.equal(body.subarray(0, 5).toString(), '%PDF-', 'a PDF came back');
  const file = `${WORK}/${tag}.pdf`;
  fs.writeFileSync(file, body);
  const info = JSON.parse(execFileSync(PY, ['-I', RASTER, file, `${WORK}/${tag}`], { encoding: 'utf8' }));
  const leaked = needles().filter((n) => info.pages.some((p) => p.text.toLowerCase().includes(n.toLowerCase())));
  const rec = { tag, route: idPath(route), byButton: !!open, bytes: body.length, pages: info.pages.length, at: new Date().toISOString(), namesFound: leaked.length };
  st.pdfs.push(rec); save();
  return { ...rec, file, texts: info.pages.map((p) => p.text), pngs: info.pages.map((p) => ({ colour: p.colour, grey: p.grey })) };
};
// A request from the signed-in page itself (the browser's fetch, the app's own cookies).
const inPage = async (method, route, body) => {
  const out = await A.page.evaluate(async ({ method, route, body }) => {
    const r = await fetch(`/api${route}`, { method, credentials: 'include', headers: body === undefined ? {} : { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    let value = null; try { value = await r.json(); } catch { value = null; }
    return { status: r.status, body: value };
  }, { method, route, body });
  if (method !== 'GET') st.writes.push({ at: new Date().toISOString(), by: 'harness (in page)', method, path: idPath(`/api${route}`), status: out.status, step: st.phase });
  return out;
};
// One programme row in a line, as a person reads it, and its keys and ticks.
const rowLine = (r) => [r.time ?? '–', [r.label, r.detail, r.words, r.outsideCompany ? 'Outside company' : null, r.person].filter(Boolean).join(' · ')].join(' ');
const rowSummary = (r) => ({ time: r.time, label: r.label, detail: r.detail ?? null, words: r.words ?? null, origin: r.origin, kind: r.kind, key: r.key, keys: r.keys, outsideCompany: r.outsideCompany ?? null, person: r.person ?? null, repeatOf: r.repeatOf ?? null, ticks: (r.ticks ?? []).map((t) => ({ key: t.key, stored: !!t.rowId, done: !!t.isCompleted })) });
const S = { assert, fs, APP, LAUNCHER, SHA, OUT, WORK, st, save, browser, A, appSession, callOn, runtime, mustRun, shot, paper, inPage, rowLine, rowSummary, scrub, addName, walkNames, needles, randomUUID, freeGb, need, sleep: (ms) => new Promise((r) => setTimeout(r, ms)) };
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
server.listen(PORT, '127.0.0.1', () => console.log(JSON.stringify({ ready: true, port: PORT, role: A.role, runtime: st.runtimeAtAuth })));

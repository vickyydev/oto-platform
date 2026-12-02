// Staging proof harness for SCRUM-1099 (story G of the BEO redesign: AI Fill puts times and
// outside shows in their place), made from SCRUM-1095's, itself made
// from SCRUM-1094's. One browser (Chrome through Playwright from apps/pos). The HR app is
// entered through the launcher's sign-in and hand-off with the staging admin (credentials only
// through need(), never written); a second signed-in session of the same login is made when a
// step asks for one (S.appSession). The till is entered on its own origin with the same admin at
// the invented till "ZZ TEST SCRUM-718 path" when a step asks for it. Steps are posted to
// http://127.0.0.1:47996/run one at a time (steps/run.sh), each looked at before the next.
//
//   node driver.mjs <attempt-NN> <full sha that must be inside the HR app's runtime>
/* global process, URL, console, setTimeout, document, NodeFilter -- a Node script; the last two run in the page */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { execFileSync, execSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { need } from 'file:///C:/Users/waqar/OneDrive/Desktop/Projects/oto-pos/scripts/agent/env.mjs';

const ROOT = 'C:/oto-lanes/beo-g-aifill-1099-20261202';
const ATTEMPT = process.argv[2] ?? 'attempt-01';
assert.match(ATTEMPT, /^attempt-\d{2}$/);
const SHA = process.argv[3];
assert.match(SHA ?? '', /^[a-f0-9]{40}$/);
const OUT = `${ROOT}/docs/qa/proof-2026-12-02/SCRUM-1099/staging/${ATTEMPT}`;
// Outside the repository: reads that hold more than a picture shows (the POS's party read for the slip preview).
const WORK = 'C:/Users/waqar/AppData/Local/Temp/claude/9d4c56906b777e8e/317fcfce-2754-44c9-bec5-9a762ab18d03/scratchpad/land1099/work';
fs.mkdirSync(WORK, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });
const APP = 'https://oto-app-staging.onrender.com';
const LAUNCHER = 'https://oto-launcher-staging.onrender.com';
const POS = 'https://oto-pos-web-staging.onrender.com';
const { chromium } = createRequire(`${ROOT}/apps/pos/package.json`)('@playwright/test');
const st = { unit: 'SCRUM-1099', startedAt: new Date().toISOString(), mustContain: SHA, phase: 'auth', images: [], writes: [], reads: {}, failures: [], odd: [] };
const save = () => fs.writeFileSync(`${OUT}/receipt.json`, scrub(JSON.stringify(st, null, 2)) + '\n');
const freeGb = () => { try { return Number(execSync('powershell -NoProfile -Command "(Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory/1MB"', { encoding: 'utf8' }).trim()); } catch { return null; } };
const free = freeGb();
assert.ok(free === null || free >= 3, `only ${free} GB free`);
const browser = await chromium.launch({ headless: true, channel: 'chrome' });

// Names held in memory only: every staff or account name met is masked on the pictures and
// replaced in what is written. Park names and "ZZ TEST" names are not personal and stay.
const names = new Set();
const KEEP = /^(ZZ|TEST|OTO|Central|Floresta|Park|Play|Admin|Manager|Staff|Party|Host|Birthday|Kitchen|Bar|Cake|Reception|System|Platform)$/i;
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
    else if (v && typeof v === 'object' && !/branch|operator|station|role|package|menu|item|dish|product|category|status/i.test(k)) walkNames(v, d + 1);
  }
};

// The HR app: one signed-in context per viewport, through the launcher's hand-off.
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
  page.on('response', (r) => {
    const u = new URL(r.url());
    if (u.pathname.startsWith('/api/') && r.request().method() !== 'GET') st.writes.push({ at: new Date().toISOString(), method: r.request().method(), path: u.pathname.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, ':id'), status: r.status(), step: st.phase });
  });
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
const A = await appSession({ width: 1440, height: 1000 });
st.role = A.role;
const runtime = async () => { const r = await A.call('GET', '/qa-reports/config'); assert.equal(r.status, 200); return r.body.version; };
st.runtimeAtAuth = await runtime();
execFileSync('git', ['-C', ROOT, 'merge-base', '--is-ancestor', SHA, st.runtimeAtAuth]);
st.runtimeContainsSha = true; st.phase = 'ready'; st.browser = browser.version(); save();

// Pictures: every name met is blacked out where it is written (a run of "█" in place of the
// name, so a sentence such as "Changed by ████ at 18:40" stays readable), and a box or a field
// still holding one is masked whole; the events list behind the record is hidden by a style (a
// mask box over it would cover the record), and so is the account corner.
const HIDE = '[data-testid^="card-event-"],[data-testid^="button-user-menu"]{visibility:hidden !important}';
const blockNames = async (page) => {
  const list = needles();
  if (list.length === 0) return;
  await page.evaluate((words) => {
    const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?<![\\p{L}\\p{N}])(${words.map(esc).join('|')})(?![\\p{L}\\p{N}])`, 'giu');
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    for (const n of nodes) {
      re.lastIndex = 0;
      if (re.test(n.nodeValue ?? '')) { re.lastIndex = 0; n.nodeValue = n.nodeValue.replace(re, '████'); }
    }
    for (const el of document.querySelectorAll('input,textarea,select')) {
      re.lastIndex = 0;
      if (re.test(el.value ?? '')) el.setAttribute('data-proof-mask', '1');
    }
  }, list).catch(() => {});
};
const shot = async (page, name, opts = {}) => {
  assert.match(name, /^[a-z0-9-]+\.png$/);
  await page.addStyleTag({ content: HIDE }).catch(() => {});
  await blockNames(page);
  const masks = [page.locator('[data-proof-mask]'), ...needles().map((n) => page.getByText(n, { exact: false }).filter({ visible: true })), ...(opts.masks ?? [])];
  await (opts.locator ?? page).screenshot({ path: `${OUT}/${name}`, fullPage: opts.fullPage ?? false, mask: masks, maskColor: '#111827', animations: 'disabled' });
  st.images.push({ name, at: new Date().toISOString(), what: opts.what ?? null, masked: 'every staff or account name met (blacked out in place, or the field masked), the account corner; the events list behind is hidden' }); save();
  return name;
};
const S = { assert, fs, APP, POS, LAUNCHER, SHA, OUT, WORK, ROOT, st, save, browser, A, appSession, callOn, runtime, shot, scrub, addName, walkNames, needles, randomUUID, freeGb, need, sleep: (ms) => new Promise((r) => setTimeout(r, ms)) };
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
let busy = false;
const server = createServer(async (req, res) => {
  res.setHeader('content-type', 'application/json');
  if (req.url === '/state') { res.end(scrub(JSON.stringify(st))); return; }
  if (req.url === '/STOP') {
    const out = {};
    for (const [tag, s] of Object.entries(S.sessions ?? { A })) {
      try {
        const a = s.call ? await s.call('POST', '/logout', {}) : null;
        const l = s.callOrigin ? await s.callOrigin(LAUNCHER, 'POST', '/auth/sign-out', {}) : null;
        out[tag] = { app: a?.status ?? null, launcher: l?.status ?? null };
      } catch (e) { out[tag] = { error: String(e.message).slice(0, 120) }; }
      await s.ctx.close().catch(() => {});
    }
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
server.listen(47996, '127.0.0.1', () => console.log(JSON.stringify({ ready: true, port: 47996, role: A.role, runtime: st.runtimeAtAuth })));

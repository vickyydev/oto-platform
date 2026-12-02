// Staging proof harness for SCRUM-1127 (the BEO record's finishing pass: the record's colours in the
// programme screens, three small fixes, AI Fill's wording), made from SCRUM-1116's and SCRUM-1099's.
// One browser (Chrome through Playwright from apps/pos). The HR app is entered through the launcher's
// sign-in and hand-off with the staging admin (credentials only through need(), never written).
// Steps are posted to http://127.0.0.1:47127/run one at a time (steps/run.sh), each looked at before
// the next.
//
// NOTHING IS SENT. Every request the pages make is logged (method, path with ids hidden, step); a
// safety net aborts, before it leaves the browser, any request of a page that is not a read (the
// sign-in hand-off excepted) unless the step has allowed that one path on the proof's OWN invented
// party (S.allow), and logs it; a POST to a send path (the menu link, a deposit request, its resend
// or cancel) is never allowed and is logged as an attempted send. The harness's own writes go through
// S.write, which refuses any path that is not the proof's own party (or its creation).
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

const ROOT = 'C:/oto-lanes/beo-finishing-1127-20261202';
const ATTEMPT = process.argv[2] ?? 'attempt-01';
assert.match(ATTEMPT, /^attempt-\d{2}$/);
const SHA = process.argv[3];
assert.match(SHA ?? '', /^[a-f0-9]{40}$/);
const OUT = `${ROOT}/docs/qa/proof-2026-12-03/SCRUM-1127/staging/${ATTEMPT}`;
fs.mkdirSync(OUT, { recursive: true });
const APP = 'https://oto-app-staging.onrender.com';
const LAUNCHER = 'https://oto-launcher-staging.onrender.com';
const PORT = 47127;
const { chromium } = createRequire(`${ROOT}/apps/pos/package.json`)('@playwright/test');
const st = { unit: 'SCRUM-1127', startedAt: new Date().toISOString(), mustContain: SHA, phase: 'auth', images: [], requests: [], sendAttempts: [], blockedWrites: [], allowedWrites: [], harnessWrites: [], reads: {}, failures: [], odd: [] };
const freeGb = () => { try { return Number(execSync('powershell -NoProfile -Command "(Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory/1MB"', { encoding: 'utf8' }).trim()); } catch { return null; } };
const free = freeGb();
assert.ok(free === null || free >= 2, `only ${free} GB free`);
const browser = await chromium.launch({ headless: true, channel: 'chrome' });

// Names held in memory only: every staff, account or family name met is masked on the pictures
// and replaced in what is written; any run of seven or more digits and any email address is
// replaced too. Park names and "ZZ TEST" names are not personal and stay.
const names = new Set();
const KEEP = /^(ZZ|TEST|OTO|Central|Floresta|Park|Play|Admin|Manager|Staff|Party|Parties|Host|Birthday|Kitchen|Bar|Cake|Reception|System|Platform|Family|Families|WhatsApp|Telegram|LINE|Robinson|Chalong|Head|Office|Mila|turns|Kids|Kid|Baby|Shower|Camp|Event|Events|Package|Deposit|Money|Notes|Programme|Food|Drinks|Guests|Allergy|When|Still|Send|Copy|Cancel|Menu|Link|Links|Confirmed|Tentative|Upcoming|Booking|Booked|Inbox|Test|Day|Celebration|Happy|Welcome|Private|Group|School|Holiday|Christmas|New|Year|Dec|Nov|December|November|Sat|Sun|Mon|Tue|Wed|Thu|Fri|Magician|Outside|Company|Finishing|Child|Children)$/i;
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
const needles = () => [...names].filter((n) => !KEEP.test(n)).sort((a, b) => b.length - a.length);
function scrub(text) {
  let t = String(text);
  for (const n of needles()) t = t.replace(new RegExp(`(?<![\\p{L}\\p{N}])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'giu'), '[name]');
  t = t.replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[email]');
  t = t.replace(/(?<![\w-])\+?\d[\d\s-]{6,}\d(?![\w-])/g, (m) => (/^\d{4}-\d{2}-\d{2}$/.test(m) ? m : '[number]'));
  t = t.replace(/\/menu-select\/[^\s"')]+/g, '/menu-select/[token]');
  return t;
}
const save = () => fs.writeFileSync(`${OUT}/receipt.json`, scrub(JSON.stringify(st, null, 2)) + '\n');
const walkNames = (o, d = 0) => {
  if (!o || typeof o !== 'object' || d > 5) return;
  for (const [k, v] of Object.entries(o)) {
    if (typeof v === 'string' && /(^name$|nickname|fullName|displayName|firstName|lastName|preferredName|userName|ByName$|hostName|responsibleName|childName|parentName|contactName|guardianName|customerName|clientName|kidName|birthdayName|bookingName|guestName|assignedEmployeeName|displayName)/i.test(k)) addName(v);
    else if (v && typeof v === 'object' && !/branch|operator|station|role|package|menu|item|dish|product|category|status|template/i.test(k)) walkNames(v, d + 1);
  }
};

// The send paths of the BEO: any POST to one is aborted here and logged as an attempted send.
const SEND = /\/api\/events\/[^/]+\/beo\/(menu-link|deposit-request(\/[^/]+\/(resend|cancel))?)$/;
const idless = (p) => p.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, ':id');
// The page writes a step allows: [{ method, path }] (exact path, the proof's own party only).
const allow = [];

const callOn = (ctx) => async (origin, method, route, body) => {
  const r = await ctx.request.fetch(`${origin}/api${route}`, { method, data: body, headers: method === 'GET' ? {} : { 'Idempotency-Key': randomUUID() }, timeout: 240000 });
  let value; try { value = await r.json(); } catch { value = null; }
  return { status: r.status(), body: value };
};
async function appSession(viewport) {
  const ctx = await browser.newContext({ viewport, timezoneId: 'Asia/Bangkok', locale: 'en-GB', deviceScaleFactor: 1 });
  ctx.setDefaultTimeout(30000);
  await ctx.route((url) => url.pathname.startsWith('/api/') && !url.pathname.startsWith('/api/auth/'), async (route) => {
    const req = route.request();
    if (req.method() === 'GET' || req.method() === 'HEAD' || req.method() === 'OPTIONS') return route.continue();
    const raw = new URL(req.url()).pathname;
    const path = idless(raw);
    if (req.method() === 'POST' && SEND.test(raw)) {
      st.sendAttempts.push({ at: new Date().toISOString(), method: 'POST', path, step: st.phase, aborted: true });
      st.blockedWrites.push({ at: new Date().toISOString(), method: req.method(), path, step: st.phase });
      save();
      return route.abort('blockedbyclient');
    }
    if (allow.some((a) => a.method === req.method() && a.path === raw)) {
      st.allowedWrites.push({ at: new Date().toISOString(), method: req.method(), path, step: st.phase });
      save();
      return route.continue();
    }
    st.blockedWrites.push({ at: new Date().toISOString(), method: req.method(), path, step: st.phase });
    save();
    return route.abort('blockedbyclient');
  });
  const callOrigin = callOn(ctx);
  const signIn = await callOrigin(LAUNCHER, 'POST', '/auth/sign-in', { phone: need('STAGING_ADMIN_PHONE'), password: need('STAGING_ADMIN_PASSWORD') });
  assert.equal(signIn.status, 200, 'launcher sign-in');
  const handoff = await callOrigin(LAUNCHER, 'POST', '/auth/handoff', { app: 'oto_app' });
  assert.equal(handoff.status, 200, 'launcher hand-off');
  const page = await ctx.newPage();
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
  const exchange = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/auth/handoff' && r.request().method() === 'POST', { timeout: 90000 });
  await page.goto(handoff.body.launchUrl, { waitUntil: 'domcontentloaded', timeout: 120000 });
  assert.equal((await exchange).status(), 200, 'app hand-off');
  await page.waitForURL((u) => !u.hash.includes('handoff'), { timeout: 60000 });
  const call = (method, route, body) => {
    assert.equal(method, 'GET', 'S.call reads only; writes go through S.write');
    return callOrigin(APP, method, route, body);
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

// The harness's own writes: only the creation of the proof's party (a ZZ TEST title) and paths of
// that party once it exists. Anything else is refused before it is sent.
const OWN_TITLE = 'ZZ TEST SCRUM-1127 finishing';
const write = async (method, route, body) => {
  assert.notEqual(method, 'GET');
  const creating = method === 'POST' && route === '/admin/events' && body?.title === OWN_TITLE;
  const own = st.mine?.id && route.includes(st.mine.id);
  assert.ok(creating || own, `refused: ${method} ${idless(route)} is not the proof's own party`);
  assert.ok(!SEND.test(`/api${route}`), 'never a send path');
  const r = await A.callOrigin(APP, method, route, body);
  st.harnessWrites.push({ at: new Date().toISOString(), method, path: idless(`/api${route}`), status: r.status, step: st.phase });
  save();
  return r;
};

// Pictures: every name met is masked, the send window's To line is masked whole, any link in a
// message is masked; the events list behind the record and the account corner are hidden.
const HIDE = '[data-testid^="card-event-"],[data-testid^="button-user-menu"]{visibility:hidden !important}';
const shot = async (page, name, opts = {}) => {
  assert.match(name, /^[a-z0-9-]+\.png$/);
  await page.addStyleTag({ content: HIDE }).catch(() => {});
  const masks = [
    page.locator('[data-proof-mask]'),
    page.locator('[data-testid="beo-send-window-to"]'),
    ...needles().map((n) => page.getByText(n, { exact: false }).filter({ visible: true })),
    ...(opts.masks ?? []),
  ];
  await (opts.locator ?? page).screenshot({ path: `${OUT}/${name}`, fullPage: opts.fullPage ?? false, mask: masks, maskColor: '#111827', animations: 'disabled' });
  st.images.push({ name, at: new Date().toISOString(), what: opts.what ?? null, masked: 'every staff, account or family name met, the To line whole, the account corner; the events list behind is hidden' }); save();
  return name;
};
const S = { assert, fs, APP, LAUNCHER, SHA, OUT, ROOT, st, save, browser, A, appSession, runtime, shot, scrub, addName, walkNames, needles, randomUUID, freeGb, need, SEND, idless, allow, write, OWN_TITLE, sleep: (ms) => new Promise((r) => setTimeout(r, ms)) };
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
let busy = false;
const server = createServer(async (req, res) => {
  res.setHeader('content-type', 'application/json');
  if (req.url === '/state') { res.end(scrub(JSON.stringify({ images: st.images, sendAttempts: st.sendAttempts, blockedWrites: st.blockedWrites, allowedWrites: st.allowedWrites, harnessWrites: st.harnessWrites, failures: st.failures, odd: st.odd, phase: st.phase }))); return; }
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
server.listen(PORT, '127.0.0.1', () => console.log(JSON.stringify({ ready: true, port: PORT, role: A.role, runtime: st.runtimeAtAuth })));

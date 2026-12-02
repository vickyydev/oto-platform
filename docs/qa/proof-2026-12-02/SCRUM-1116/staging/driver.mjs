// Staging proof harness for SCRUM-1116 (the BEO record: ask before anything is sent to a family,
// and light colour on the important details). One browser (Chrome through Playwright from
// apps/pos). The HR app is entered through the launcher's sign-in and hand-off with the staging
// admin (credentials only through need(), never written). Steps are posted to
// http://127.0.0.1:47996/run one at a time (steps/run.sh), each looked at before the next.
//
// NOTHING IS SENT AND NOTHING IS WRITTEN. Every request the page makes is logged (method, path with
// ids hidden, step); on top of that a safety net aborts, before it leaves the browser, any request
// of the page that is not a read (the sign-in hand-off excepted), logs it, and logs a POST to a send
// path (the menu link, a deposit request, its resend or cancel) as an attempted send. A proof passes
// only with those lists empty. Every window is opened, pictured and cancelled.
//
//   node driver.mjs <attempt-NN> <full sha that must be inside the HR app's runtime>
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { execFileSync, execSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { need } from 'file:///C:/Users/waqar/OneDrive/Desktop/Projects/oto-pos/scripts/agent/env.mjs';

const ROOT = 'C:/oto-lanes/beo-record-confirm-colour-1116-20261202';
const ATTEMPT = process.argv[2] ?? 'attempt-01';
assert.match(ATTEMPT, /^attempt-\d{2}$/);
const SHA = process.argv[3];
assert.match(SHA ?? '', /^[a-f0-9]{40}$/);
const OUT = `${ROOT}/docs/qa/proof-2026-12-02/SCRUM-1116/staging/${ATTEMPT}`;
fs.mkdirSync(OUT, { recursive: true });
const APP = 'https://oto-app-staging.onrender.com';
const LAUNCHER = 'https://oto-launcher-staging.onrender.com';
const { chromium } = createRequire(`${ROOT}/apps/pos/package.json`)('@playwright/test');
const st = { unit: 'SCRUM-1116', startedAt: new Date().toISOString(), mustContain: SHA, phase: 'auth', images: [], requests: [], sendAttempts: [], blockedWrites: [], reads: {}, failures: [], odd: [] };
const freeGb = () => { try { return Number(execSync('powershell -NoProfile -Command "(Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory/1MB"', { encoding: 'utf8' }).trim()); } catch { return null; } };
const free = freeGb();
assert.ok(free === null || free >= 2, `only ${free} GB free`);
const browser = await chromium.launch({ headless: true, channel: 'chrome' });

// Names held in memory only: every staff, account or family name met is masked on the pictures
// and replaced in what is written; any run of seven or more digits and any email address is
// replaced too. Park names and "ZZ TEST" names are not personal and stay.
const names = new Set();
const KEEP = /^(ZZ|TEST|OTO|Central|Floresta|Park|Play|Admin|Manager|Staff|Party|Parties|Host|Birthday|Kitchen|Bar|Cake|Reception|System|Platform|Family|Families|WhatsApp|Telegram|LINE|Robinson|Chalong|Head|Office|Mila|turns|Kids|Kid|Baby|Shower|Camp|Event|Events|Package|Deposit|Money|Notes|Programme|Food|Drinks|Guests|Allergy|When|Still|Send|Copy|Cancel|Menu|Link|Links|Confirmed|Tentative|Upcoming|Booking|Booked|Inbox|Test|Day|Celebration|Happy|Welcome|Private|Group|School|Holiday|Christmas|New|Year|Dec|Nov|December|November|Sat|Sun|Mon|Tue|Wed|Thu|Fri)$/i;
const addName = (v) => {
  if (typeof v !== 'string') return;
  const t = v.trim();
  if (t.length < 3 || /^ZZ TEST/i.test(t) || /@/.test(t) || /^\+?[\d\s()-]+$/.test(t)) return;
  names.add(t);
  // Each word of a name, but never a lower-case word ("turns", "the"): the pictures would be
  // masked all over for nothing. A word of a script without case (Thai) is kept as a name.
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
  // A phone-like run of digits (not a date, not a piece of an id).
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

const callOn = (ctx) => async (origin, method, route, body) => {
  const r = await ctx.request.fetch(`${origin}/api${route}`, { method, data: body, headers: method === 'GET' ? {} : { 'Idempotency-Key': randomUUID() }, timeout: 180000 });
  let value; try { value = await r.json(); } catch { value = null; }
  return { status: r.status(), body: value };
};
async function appSession(viewport) {
  const ctx = await browser.newContext({ viewport, timezoneId: 'Asia/Bangkok', locale: 'en-GB', deviceScaleFactor: 1 });
  ctx.setDefaultTimeout(30000);
  // The safety net, before any page exists: this proof writes nothing. Any request of the page that
  // is not a read (but the sign-in hand-off) is aborted before it leaves the browser and logged; a
  // POST to a send path is logged as an attempted send as well.
  await ctx.route((url) => url.pathname.startsWith('/api/') && !url.pathname.startsWith('/api/auth/'), async (route) => {
    const req = route.request();
    if (req.method() === 'GET' || req.method() === 'HEAD' || req.method() === 'OPTIONS') return route.continue();
    const path = idless(new URL(req.url()).pathname);
    st.blockedWrites.push({ at: new Date().toISOString(), method: req.method(), path, step: st.phase });
    if (req.method() === 'POST' && SEND.test(new URL(req.url()).pathname)) st.sendAttempts.push({ at: new Date().toISOString(), method: 'POST', path, step: st.phase, aborted: true });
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
    st.requests.push({ at: new Date().toISOString(), method: r.method(), path: idless(u.pathname), query: u.search ? scrub(u.search).slice(0, 80) : '', step: st.phase });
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
    assert.equal(method, 'GET', 'this proof reads only');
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

// Pictures: every name met is masked, the send window's To line is masked whole, any link in a
// message is masked; the events list behind the record and the account corner are hidden.
const HIDE = '[data-testid^="card-event-"],[data-testid^="button-user-menu"]{visibility:hidden !important}';
const markLinks = (page) => page.evaluate(() => {
  for (const q of document.querySelectorAll('[data-testid="beo-send-window-message"],[data-testid="beo-copy-window-message"],[role="dialog"] blockquote')) {
    const walker = document.createTreeWalker(q, NodeFilter.SHOW_TEXT);
    const hits = [];
    for (let n = walker.nextNode(); n; n = walker.nextNode()) if (/https?:\/\/\S+/.test(n.nodeValue ?? '')) hits.push(n);
    for (const n of hits) {
      const span = document.createElement('span');
      span.innerHTML = (n.nodeValue ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c])).replace(/https?:\/\/\S+/g, (m) => `<span data-proof-mask="link">${m}</span>`);
      n.replaceWith(span);
    }
  }
}).catch(() => {});
const shot = async (page, name, opts = {}) => {
  assert.match(name, /^[a-z0-9-]+\.png$/);
  await page.addStyleTag({ content: HIDE }).catch(() => {});
  await markLinks(page);
  const masks = [
    page.locator('[data-proof-mask]'),
    page.locator('[data-testid="beo-send-window-to"]'),
    ...needles().map((n) => page.getByText(n, { exact: false }).filter({ visible: true })),
    ...(opts.masks ?? []),
  ];
  await (opts.locator ?? page).screenshot({ path: `${OUT}/${name}`, fullPage: opts.fullPage ?? false, mask: masks, maskColor: '#111827', animations: 'disabled' });
  st.images.push({ name, at: new Date().toISOString(), what: opts.what ?? null, masked: 'every staff, account or family name met, the To line whole, every link in a message, the account corner; the events list behind is hidden' }); save();
  return name;
};
const S = { assert, fs, APP, LAUNCHER, SHA, OUT, st, save, browser, A, appSession, runtime, shot, scrub, addName, walkNames, needles, randomUUID, freeGb, need, SEND, idless, sleep: (ms) => new Promise((r) => setTimeout(r, ms)) };
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
let busy = false;
const server = createServer(async (req, res) => {
  res.setHeader('content-type', 'application/json');
  if (req.url === '/state') { res.end(scrub(JSON.stringify({ images: st.images, sendAttempts: st.sendAttempts, blockedWrites: st.blockedWrites, failures: st.failures, odd: st.odd, phase: st.phase }))); return; }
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
server.listen(47996, '127.0.0.1', () => console.log(JSON.stringify({ ready: true, port: 47996, role: A.role, runtime: st.runtimeAtAuth })));

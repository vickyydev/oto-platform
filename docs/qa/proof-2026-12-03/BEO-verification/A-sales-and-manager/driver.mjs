// Verifier A, 3 December 2026: the HR app's BEO as the sales team and a manager use it, driven on
// staging in one continuous story. One Chrome (Playwright from a worktree that has it installed).
// Steps are posted to http://127.0.0.1:47961/run one at a time (steps/run.sh) and each answer is
// looked at before the next. Credentials only through need(), never written.
//
// Safety nets, on every context this harness opens:
//  - a request to any send path (menu link, deposit request and resend, inbox sends, messages,
//    RSVP sends) is aborted before it leaves the browser and logged;
//  - while S.readOnly is true, every request that is not a read (sign-in and sign-out apart) is
//    aborted and logged;
//  - the POS is never opened by this harness.
//
//   node driver.mjs <attempt-NN>
/* global process, URL, console, setTimeout -- a Node script */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { need } from 'file:///C:/Users/waqar/OneDrive/Desktop/Projects/oto-pos/scripts/agent/env.mjs';

const PW_ROOT = 'C:/oto-lanes/same-dish-1132-20261203';
const ATTEMPT = process.argv[2] ?? 'attempt-01';
assert.match(ATTEMPT, /^attempt-\d{2}$/);
const WORK = `C:/Users/waqar/AppData/Local/Temp/claude/9d4c56906b777e8e/317fcfce-2754-44c9-bec5-9a762ab18d03/scratchpad/verify-a/${ATTEMPT}`;
fs.mkdirSync(WORK, { recursive: true });
const APP = 'https://oto-app-staging.onrender.com';
const LAUNCHER = 'https://oto-launcher-staging.onrender.com';
const PORT = 47961;
const { chromium } = createRequire(`${PW_ROOT}/apps/pos/package.json`)('@playwright/test');
const st = { unit: 'BEO verification A', startedAt: new Date().toISOString(), phase: 'start', images: [], writes: [], blocked: [], failures: [], odd: [], created: [], baht: [], notes: [] };
const freeGb = () => { try { return Number(execSync('powershell -NoProfile -Command "(Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory/1MB"', { encoding: 'utf8' }).trim()); } catch { return null; } };
const free = freeGb();
assert.ok(free === null || free >= 2, `only ${free} GB free`);
const browser = await chromium.launch({ headless: true, channel: 'chrome' });

// Real names, held in memory only: masked on pictures, replaced in what is written. Park names and
// ZZ TEST names are not personal and stay. Runs of seven or more digits and emails are replaced.
const names = new Set();
const KEEP = /^(ZZ|TEST|VERIFY|OTO|Central|Floresta|Robinson|Chalong|Head|Office|Park|Play|Admin|Administrator|Manager|Staff|Party|Host|Birthday|Kitchen|Bar|Cake|Reception|System|Platform|Branch|Branches|Kiosk|Events|Event)$/i;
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
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function scrub(text) {
  let t = String(text);
  for (const n of needles()) t = t.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escape(n)}(?![\\p{L}\\p{N}])`, 'giu'), '[name]');
  t = t.replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[email]');
  t = t.replace(/(?<![\w-])\+?\d[\d\s-]{6,}\d(?![\w-])/g, (m) => (/^\d{4}-\d{2}-\d{2}$/.test(m) ? m : '[number]'));
  return t;
}
const save = () => fs.writeFileSync(`${WORK}/receipt.json`, scrub(JSON.stringify(st, null, 2)) + '\n');
const walkNames = (o, d = 0) => {
  if (!o || typeof o !== 'object' || d > 5) return;
  for (const [k, v] of Object.entries(o)) {
    if (typeof v === 'string' && /(^name$|nickname|fullName|displayName|firstName|lastName|preferredName|userName|username|ByName$|employeeName|hostName|responsibleName|childName|bookingName|contactName)/i.test(k)) addName(v);
    else if (v && typeof v === 'object' && !/branch|operator|station|role|status|package|menu|item|dish|product|category/i.test(k)) walkNames(v, d + 1);
  }
};
const idless = (p) => p.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, ':id');

const SEND = /(menu-link|deposit-request|\/send\b|\/send-|\/resend|\/messages\b|\/reply|\/rsvp\/.*send|whatsapp|telegram|\/notify|\/sms|\/print-jobs|\/print\b)/i;
const AUTH = /^\/api\/(auth\/|logout$|login$)/;
const S = {};
S.readOnly = false;
async function newContext(viewport, tag) {
  const ctx = await browser.newContext({ viewport, timezoneId: 'Asia/Bangkok', locale: 'en-GB', deviceScaleFactor: 1 });
  ctx.setDefaultTimeout(30000);
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: APP });
  await ctx.route((url) => url.pathname.startsWith('/api/'), async (route) => {
    const req = route.request();
    const raw = new URL(req.url()).pathname;
    const m = req.method();
    if (m === 'GET' || m === 'HEAD' || m === 'OPTIONS') return route.continue();
    if (AUTH.test(raw)) return route.continue();
    if (SEND.test(raw) || S.readOnly) {
      st.blocked.push({ at: new Date().toISOString(), on: tag, method: m, path: idless(raw), why: SEND.test(raw) ? 'send path' : 'read-only step', step: st.phase });
      save();
      return route.abort('blockedbyclient');
    }
    return route.continue();
  });
  return ctx;
}
function watch(page, tag) {
  page.on('pageerror', (e) => st.odd.push({ kind: 'pageerror', on: tag, step: st.phase, text: scrub(String(e.message).split('\n')[0].slice(0, 240)) }));
  page.on('response', (r) => {
    const u = new URL(r.url());
    if (u.pathname.startsWith('/api/') && !['GET', 'HEAD', 'OPTIONS'].includes(r.request().method())) st.writes.push({ at: new Date().toISOString(), on: tag, method: r.request().method(), path: idless(u.pathname), status: r.status(), step: st.phase });
  });
}
const callOn = (ctx) => async (origin, method, route, body) => {
  const r = await ctx.request.fetch(`${origin}/api${route}`, { method, data: body, headers: method === 'GET' ? {} : { 'Idempotency-Key': randomUUID() }, timeout: 240000 });
  let value; try { value = await r.json(); } catch { value = null; }
  return { status: r.status(), body: value };
};
// Into the HR app through the launcher's API hand-off (for the second session and the manager).
async function appSession(viewport, creds, tag) {
  const ctx = await newContext(viewport, tag);
  const callOrigin = callOn(ctx);
  const signIn = await callOrigin(LAUNCHER, 'POST', '/auth/sign-in', { phone: creds.phone, password: creds.password });
  if (signIn.status !== 200) { await ctx.close().catch(() => {}); return { refused: true, stage: 'launcher sign-in', status: signIn.status, code: signIn.body?.error?.code ?? null }; }
  const handoff = await callOrigin(LAUNCHER, 'POST', '/auth/handoff', { app: 'oto_app' });
  if (handoff.status !== 200) { await ctx.close().catch(() => {}); return { refused: true, stage: 'launcher hand-off', status: handoff.status, code: handoff.body?.error?.code ?? null }; }
  const page = await ctx.newPage();
  watch(page, tag);
  const exchange = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/auth/handoff' && r.request().method() === 'POST', { timeout: 90000 });
  await page.goto(handoff.body.launchUrl, { waitUntil: 'domcontentloaded', timeout: 120000 });
  const ex = await exchange;
  if (ex.status() !== 200) { await ctx.close().catch(() => {}); return { refused: true, stage: 'app hand-off', status: ex.status() }; }
  await page.waitForURL((u) => !u.hash.includes('handoff'), { timeout: 60000 });
  const call = (method, route, body) => callOrigin(APP, method, route, body);
  const user = await call('GET', '/user');
  walkNames(user.body);
  for (const k of ['fullName', 'firstName', 'lastName', 'nickname', 'username', 'name']) addName(user.body?.[k]);
  return { ctx, page, call, callOrigin, role: user.body?.role, userId: user.body?.id, tag };
}

// Pictures: every real name met is masked, and whatever a step marks with data-proof-mask; the
// account corner is hidden; opts.hideList hides the events list cards behind a record.
const HIDE = '[data-testid^="button-user-menu"]{visibility:hidden !important}';
const HIDE_LIST = '[data-testid^="card-event-"]{visibility:hidden !important}';
const shot = async (page, name, opts = {}) => {
  assert.match(name, /^[a-z0-9-]+\.png$/);
  await page.addStyleTag({ content: HIDE + (opts.hideList ? HIDE_LIST : '') }).catch(() => {});
  const masks = [page.locator('[data-proof-mask]'), ...needles().map((n) => page.getByText(n, { exact: false }).filter({ visible: true })), ...(opts.masks ?? [])];
  await (opts.locator ?? page).screenshot({ path: `${WORK}/${name}`, fullPage: opts.fullPage ?? false, mask: masks, maskColor: '#111827', animations: 'disabled' });
  st.images.push({ name, at: new Date().toISOString(), what: opts.what ?? null, step: st.phase });
  save();
  return `${WORK}/${name}`;
};
Object.assign(S, { assert, fs, APP, LAUNCHER, WORK, st, save, browser, newContext, watch, callOn, appSession, shot, scrub, addName, walkNames, needles, idless, randomUUID, freeGb, need, sessions: {}, sleep: (ms) => new Promise((r) => setTimeout(r, ms)) });
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
let busy = false;
const server = createServer(async (req, res) => {
  res.setHeader('content-type', 'application/json');
  if (req.url === '/state') { res.end(scrub(JSON.stringify({ phase: st.phase, images: st.images.length, blocked: st.blocked, failures: st.failures.slice(-3), odd: st.odd.slice(-5), created: st.created }))); return; }
  if (req.url === '/STOP') {
    const out = {};
    for (const [tag, s] of Object.entries(S.sessions)) {
      if (!s) continue;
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
  catch (e) { const error = { name: e.name, message: scrub(String(e.message).replace(/https?:\/\/\S+/g, '[url withheld]').slice(0, 1200)), phase: st.phase, at: new Date().toISOString() }; st.failures.push(error); save(); res.statusCode = 500; res.end(JSON.stringify({ ok: false, error })); }
  finally { busy = false; }
});
server.listen(PORT, '127.0.0.1', () => console.log(JSON.stringify({ ready: true, port: PORT, work: WORK })));

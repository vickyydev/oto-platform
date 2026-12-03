// SCRUM-1167 staging proof (4 December 2026): the record shows a deposit the party holds when the
// platform gives no quote; the Events month totals say why they have no figure; the Money part's
// words and the Staff BEO's extras line where the park types its deposits. Built from the BEO
// pre-release check's harness: one browser (Playwright's own headless Chromium, loaded from this
// lane's node_modules), the HR app entered through the launcher's sign-in and hand-off with the
// staging administrator. Credentials only through need(), never written. Steps are posted to
// http://127.0.0.1:48211/run one at a time (steps/run.sh), each looked at before the next.
//
// Safety nets, on EVERY context this harness opens:
//  - a request to any send or print path (menu link, deposit request and resend, inbox sends,
//    messages, RSVP sends, print jobs) is aborted before it leaves the browser and logged;
//  - while S.readOnly is true, every request that is not a read (sign-in and sign-out apart) is
//    aborted and logged;
//  - the till is never opened: there is no till step in this check at all.
// The papers are read as PDF files on this laptop (GET only) and turned into pictures here.
//
//   PROOF_WORK=<scratch folder outside the repository> PROOF_KEPT=<scratch folder> node driver.mjs
/* global process, URL, console, setTimeout */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { execFileSync, execSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { need } from 'file:///C:/Users/waqar/OneDrive/Desktop/Projects/oto-pos/scripts/agent/env.mjs';

const TOOLS = 'C:/oto-lanes/beo-typed-deposit-1167-20261204'; // Playwright's node_modules
const WORK = process.env.PROOF_WORK;
assert.ok(WORK && fs.existsSync(WORK), 'PROOF_WORK names a scratch folder outside the repository');
const KEPT = process.env.PROOF_KEPT;
assert.ok(KEPT, 'PROOF_KEPT names the folder kept pictures go to before they are copied');
fs.mkdirSync(KEPT, { recursive: true });
const APP = 'https://oto-app-staging.onrender.com';
const LAUNCHER = 'https://oto-launcher-staging.onrender.com';
const PORT = 48211;
const { chromium } = createRequire(`${TOOLS}/apps/pos/package.json`)('@playwright/test');
const st = { unit: 'SCRUM-1167 staging proof',startedAt: new Date().toISOString(), phase: 'auth', images: [], writes: [], blocked: [], created: [], items: {}, words: [], failures: [], odd: [] };
const freeGb = () => { try { return Number(execSync('powershell -NoProfile -Command "(Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory/1MB"', { encoding: 'utf8' }).trim()); } catch { return null; } };
const free = freeGb();
assert.ok(free === null || free >= 2.5, `only ${free} GB free`);
st.freeGbAtStart = free;
const browser = await chromium.launch({ headless: true });

// Names held in memory only: every staff, account or guest name met is masked on the pictures and
// replaced in what is written. Park names, dish names and "ZZ TEST" names are not personal and stay.
const names = new Set();
const KEEP = /^(ZZ|TEST|PRERELEASE|SCRUM|SCRUM-1167|quote|OTO|Central|Floresta|Park|Play|Admin|Administrator|Manager|Staff|Party|Parties|Host|Birthday|Kitchen|Bar|Cake|Reception|System|Platform|Head|Office|Robinson|Chalong|Room|Turns|Turning|Years|Year|Old|The|And|For|With|Kids|Kid|Kids'|Adults|Adult|Adults'|Food|Menu|Set|Package|Day|Event|Events|Workshop|Camp|Class|Celebration|Private|Booking|Family|Children|Child|Baby|Girl|Boy|Birthdays|Mini|Big|Little|Group|School|Team|Session|Morning|Afternoon|Evening|Special|Holiday|Christmas|New|Show|Magic|Disco|Art|Craft|Cooking|Pizza|Not|Yet|Chosen|Own|Same|None|Plan|Bill|Total|Deposit|Cash|Branch|Branches|Kiosk|Floor|Sales|Operations|Marketing|Finance)$/i;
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
const save = () => fs.writeFileSync(`${WORK}/receipt.json`, scrub(JSON.stringify(st, null, 2)) + '\n');
const walkNames = (o, d = 0) => {
  if (!o || typeof o !== 'object' || d > 6) return;
  for (const [k, v] of Object.entries(o)) {
    if (typeof v === 'string' && /^(name|nickname|fullName|displayName|firstName|lastName|preferredName|userName|username|changedByName|savedByName|createdByName|updatedByName|hostName|responsibleName|takenBy|takenByName|accountName|operatorName|childName|bookingName|contactName|guestName|parentName|customerName|memberName|partyName|kidName|organiserName|organizerName|cashierName|staffName|actorName|assignedName|employeeName|userFullName|by|byName)$/i.test(k)) addName(v);
    else if (v && typeof v === 'object' && !/branch|operator|station|role|package|menu|item|dish|product|category|status|template|option|kitchen|bar|cake|lines|setMenu|programme/i.test(k)) walkNames(v, d + 1);
  }
};
const idless = (p) => p.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, ':id').replace(/[0-9a-f]{48}/g, ':token');

// Every context: send and print paths never leave the browser; S.readOnly stops every write.
const SEND = /(menu-link|deposit-request|\/send\b|\/send-|\/resend|\/messages\b|\/reply|\/rsvp\/.*send|whatsapp|telegram|\/notify|\/sms|\/print-jobs|\/print\b)/i;
const AUTH = /^\/api\/(auth\/|logout$|login$)/;
const S = {};
S.readOnly = false;
async function newContext(viewport, tag, extra = {}) {
  const ctx = await browser.newContext({ viewport, timezoneId: 'Asia/Bangkok', locale: 'en-GB', deviceScaleFactor: 1, ...extra });
  ctx.setDefaultTimeout(30000);
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: APP }).catch(() => {});
  await ctx.route((url) => url.pathname.startsWith('/api/'), async (route) => {
    const req = route.request();
    const raw = new URL(req.url()).pathname;
    const m = req.method();
    if (m === 'GET' || m === 'HEAD' || m === 'OPTIONS') return route.continue();
    if (AUTH.test(raw) || /heartbeat/.test(raw)) return route.continue();
    if (SEND.test(raw) || S.readOnly) {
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

const callOn = (ctx) => async (origin, method, route, body, headers = {}) => {
  const r = await ctx.request.fetch(`${origin}/api${route}`, { method, data: body, headers: method === 'GET' ? headers : { 'Idempotency-Key': randomUUID(), ...headers }, timeout: 180000 });
  let value; try { value = await r.json(); } catch { value = null; }
  return { status: r.status(), body: value };
};
async function appSession(viewport, tag = 'hr-app', extra = {}) {
  const ctx = await newContext(viewport, tag, extra);
  const callOrigin = callOn(ctx);
  const signIn = await callOrigin(LAUNCHER, 'POST', '/auth/sign-in', { phone: need('STAGING_ADMIN_PHONE'), password: need('STAGING_ADMIN_PASSWORD') });
  assert.equal(signIn.status, 200, 'launcher sign-in');
  const handoff = await callOrigin(LAUNCHER, 'POST', '/auth/handoff', { app: 'oto_app' });
  assert.equal(handoff.status, 200, 'launcher hand-off');
  const page = await ctx.newPage();
  page.on('pageerror', (e) => st.odd.push({ kind: 'pageerror', on: tag, step: st.phase, text: scrub(String(e.message).split('\n')[0].slice(0, 240)) }));
  const exchange = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/auth/handoff' && r.request().method() === 'POST', { timeout: 90000 });
  await page.goto(handoff.body.launchUrl, { waitUntil: 'domcontentloaded', timeout: 120000 });
  assert.equal((await exchange).status(), 200, 'app hand-off');
  await page.waitForURL((u) => !u.hash.includes('handoff'), { timeout: 60000 });
  const call = async (method, route, body) => {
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

const A = await appSession({ width: 1440, height: 1000 });
st.role = A.role;
const runtime = async () => { const r = await A.call('GET', '/qa-reports/config'); return r.status === 200 ? r.body.version : `status ${r.status}`; };
st.runtimeAtAuth = await runtime();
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
/** Keep a raw picture (already looked at). */
const keep = (rawPath, keptName, what) => {
  assert.match(keptName, /^[a-z0-9-]+\.png$/);
  fs.copyFileSync(rawPath, `${KEPT}/${keptName}`);
  st.images.push({ name: keptName, at: new Date().toISOString(), what, masked: 'every staff, account or guest name met, phone-shaped and email-shaped text, the account corner; the events list behind is hidden' }); save();
  return keptName;
};
/** Several raw pictures side by side, drawn on a local page (no network), into the scratch folder. */
const composite = async (name, title, parts, maxw) => {
  assert.match(name, /^[a-z0-9-]+\.png$/);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const cells = parts.map((p) => `<figure><figcaption>${esc(p.caption)}</figcaption><img src="data:image/png;base64,${fs.readFileSync(p.path).toString('base64')}"></figure>`).join('');
  const html = `<!doctype html><meta charset="utf-8"><style>body{margin:0;background:#f3f4f6;font:14px/1.4 system-ui,sans-serif;color:#111827}h1{font-size:16px;margin:12px 16px 0}main{display:flex;gap:16px;align-items:flex-start;padding:12px 16px 16px;flex-wrap:wrap}figure{margin:0;background:#fff;border:1px solid #d1d5db;border-radius:8px;padding:8px}figcaption{font-weight:600;margin:0 0 6px;max-width:${maxw ?? (parts.length > 2 ? 620 : 760)}px}img{display:block;max-width:${maxw ?? (parts.length > 2 ? 620 : 760)}px;height:auto}</style><h1>${esc(title)}</h1><main>${cells}</main>`;
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1, javaScriptEnabled: false });
  const page = await ctx.newPage();
  await page.route('**/*', (r) => (r.request().url().startsWith('data:') ? r.continue() : r.abort()));
  await page.setContent(html, { waitUntil: 'load' });
  await page.locator('body').screenshot({ path: `${WORK}/${name}`, animations: 'disabled' });
  await ctx.close();
  return `${WORK}/${name}`;
};
/** A paper (the Staff BEO or the Kitchen sheet) read with the administrator's session (GET only), saved as a PDF on this laptop, its text read with pdftotext. */
const paper = async (partyId, kind, tag) => {
  const route = kind === 'kitchen' ? `/api/events/${partyId}/beo/kitchen-pdf` : `/api/events/${partyId}/beo/pdf`;
  const res = await A.ctx.request.fetch(`${APP}${route}`, { method: 'GET', timeout: 180000 });
  const body = await res.body();
  const file = `${WORK}/${tag}.pdf`;
  fs.writeFileSync(file, body);
  let text = '';
  try { text = execFileSync('pdftotext', ['-layout', file, '-'], { encoding: 'utf8' }); } catch (e) { text = `pdftotext failed: ${String(e.message).slice(0, 120)}`; }
  return { status: res.status(), bytes: body.length, pdf: body.subarray(0, 5).toString() === '%PDF-', file, text };
};
/** A PDF's pages as pictures (PyMuPDF), every name met blacked out first; the names go through stdin only. */
const pdfPictures = (file, prefix, dpi = 110) => {
  const script = `${process.env.PROOF_TOOLS}/pdf-pictures.py`;
  const out = execFileSync('python', ['-E', '-P', script, file, prefix, String(dpi)], { input: JSON.stringify(needles()), encoding: 'utf8' });
  return JSON.parse(out);
};
/** Every visible sentence of an element that mentions the POS or a till, with where it was met. */
const posWords = async (page, where, root) => {
  const loc = root ?? page.locator('body');
  const text = await loc.innerText().catch(() => '');
  const found = [];
  for (const line of text.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean)) {
    if (/\bPOS\b|\btill\b|Take a deposit|Take balance/i.test(line)) found.push(line);
  }
  const uniq = [...new Set(found)];
  for (const w of uniq) st.words.push({ where, words: scrub(w), step: st.phase });
  save();
  return uniq.map(scrub);
};

Object.assign(S, { assert, fs, APP, LAUNCHER, WORK, KEPT, st, save, browser, A, newContext, appSession, callOn, runtime, raw, keep, composite, paper, pdfPictures, posWords, scrub, addName, walkNames, needles, idless, randomUUID, freeGb, need, sleep: (ms) => new Promise((r) => setTimeout(r, ms)) });
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
let busy = false;
const server = createServer(async (req, res) => {
  res.setHeader('content-type', 'application/json');
  if (req.url === '/state') { res.end(scrub(JSON.stringify({ phase: st.phase, images: st.images.length, blocked: st.blocked, failures: st.failures.slice(-3), odd: st.odd.slice(-5), created: st.created }))); return; }
  if (req.url === '/STOP') {
    const out = {};
    for (const s of [A, ...(S.extra ?? [])]) {
      try {
        const a = await s.callOrigin(APP, 'POST', '/logout', {});
        const l = await s.callOrigin(LAUNCHER, 'POST', '/auth/sign-out', {});
        out[s.tag] = { app: a.status, launcher: l.status };
      } catch (e) { out[s.tag] = { error: String(e.message).slice(0, 120) }; }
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
server.listen(PORT, '127.0.0.1', () => console.log(JSON.stringify({ ready: true, port: PORT, role: A.role, runtime: st.runtimeAtAuth })));

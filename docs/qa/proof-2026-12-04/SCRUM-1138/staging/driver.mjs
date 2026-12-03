// Staging proof harness for SCRUM-1138 (the BEO's papers: a set menu's always-included dishes, a
// changed set menu's old choices, reminders under their own label). The SCRUM-1132 harness with its
// paths changed (PROOF_DATE names the proof's folder): the SCRUM-1097 harness, its till reader
// waiting for the plan on the card (SCRUM-1097's step 00e), and the SCRUM-1098 paper reader (the
// Staff BEO and the Kitchen sheet as the record's own buttons open them, each page turned into a
// picture on this laptop with the HR app's own pdf.js; nothing sent to a printer). One browser
// (Chrome through Playwright from apps/pos). The HR app is
// entered through the launcher's sign-in and hand-off with the staging admin (credentials only
// through need(), never written). The till is entered on its own origin with the same admin at the
// existing invented till "ZZ TEST SCRUM-718 path" (never a till that prints in the park's kitchen
// or bar). Steps are posted to http://127.0.0.1:48138/run one at a time (steps/run.sh), each looked
// at before the next. Nothing is sent to a printer: a slip is drawn on this laptop by the
// platform's own composer and the printers' own renderer from the plan the POS read
// (slip-preview.mts). No payment of any kind is taken.
//
//   PROOF_DATE=2026-12-04 PROOF_WORK=<scratch folder outside the repository> node driver.mjs <attempt-NN> <full sha that must be inside the HR app's runtime>
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { execFileSync, execSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { need } from 'file:///C:/Users/waqar/OneDrive/Desktop/Projects/oto-pos/scripts/agent/env.mjs';

const ROOT = 'C:/oto-lanes/beo-papers-fixes-1138-20261203';
const ATTEMPT = process.argv[2] ?? 'attempt-01';
assert.match(ATTEMPT, /^attempt-\d{2}$/);
const SHA = process.argv[3];
assert.match(SHA ?? '', /^[a-f0-9]{40}$/);
const DATE = process.env.PROOF_DATE;
assert.match(DATE ?? '', /^2026-12-0[34]$/);
const OUT = `${ROOT}/docs/qa/proof-${DATE}/SCRUM-1138/staging/${ATTEMPT}`;
fs.mkdirSync(OUT, { recursive: true });
// Reads and raw pictures before they are looked at: outside the repository.
const WORK = process.env.PROOF_WORK;
assert.ok(WORK && fs.existsSync(WORK), 'PROOF_WORK names a scratch folder outside the repository');
const APP = 'https://oto-app-staging.onrender.com';
const LAUNCHER = 'https://oto-launcher-staging.onrender.com';
const POS = 'https://oto-pos-web-staging.onrender.com';
const STATION = 'ZZ TEST SCRUM-718 path';
const { chromium } = createRequire(`${ROOT}/apps/pos/package.json`)('@playwright/test');
const st = { unit: 'SCRUM-1138', startedAt: new Date().toISOString(), mustContain: SHA, phase: 'auth', images: [], writes: [], reads: {}, failures: [], odd: [] };
const save = () => fs.writeFileSync(`${OUT}/receipt.json`, scrub(JSON.stringify(st, null, 2)) + '\n');
const freeGb = () => { try { return Number(execSync('powershell -NoProfile -Command "(Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory/1MB"', { encoding: 'utf8' }).trim()); } catch { return null; } };
const free = freeGb();
assert.ok(free === null || free >= 3, `only ${free} GB free`);
const browser = await chromium.launch({ headless: true, channel: 'chrome' });

// Names held in memory only: every staff, account or guest name met is masked on the pictures and
// replaced in what is written. Park names, dish names and "ZZ TEST" names are not personal and stay.
const names = new Set();
const KEEP = /^(ZZ|TEST|OTO|Central|Floresta|Park|Play|Admin|Manager|Staff|Party|Parties|Host|Birthday|Kitchen|Bar|Cake|Reception|System|Platform|Head|Office|Robinson|Chalong|Room|Turns|Turning|Years|Year|Old|The|And|For|With|Kids|Kid|Kids'|Adults|Adult|Adults'|Food|Menu|Set|Package|Day|Event|Events|Workshop|Camp|Class|Celebration|Private|Booking|Family|Children|Child|Baby|Girl|Boy|Birthdays|Mini|Big|Little|Group|School|Team|Session|Morning|Afternoon|Evening|Special|Holiday|Christmas|New|Show|Magic|Disco|Art|Craft|Cooking|Pizza|Not|Yet|Chosen|Own|Same|None|Plan|Bill|Total)$/i;
// A phone number: "+" and digits, or a Thai local number starting with 0 (never a date).
const PHONE = /\+\d[\d\s-]{7,14}\d|(?<![\d-])0\d{1,2}[\s-]?\d{3}[\s-]?\d{3,4}(?![\d-])/;
const addName = (v) => {
  if (typeof v !== 'string') return;
  const t = v.trim();
  if (t.length < 3 || /^ZZ TEST/i.test(t) || /@/.test(t)) return;
  names.add(t);
  for (const w of t.split(/[\s,.'’()-]+/)) if (w.length >= 3 && !KEEP.test(w) && !/^\d/.test(w)) names.add(w);
};
const needles = () => [...names].filter((n) => !KEEP.test(n)).sort((a, b) => b.length - a.length);
function scrub(text) {
  let t = String(text);
  for (const n of needles()) t = t.replace(new RegExp(`(?<![\\p{L}\\p{N}])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'giu'), '[name]');
  // A phone number or an email never leaves this laptop.
  t = t.replace(new RegExp(PHONE.source, 'g'), '[number]').replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[email]');
  return t;
}
const walkNames = (o, d = 0) => {
  if (!o || typeof o !== 'object' || d > 5) return;
  for (const [k, v] of Object.entries(o)) {
    if (typeof v === 'string' && /^(name|nickname|fullName|displayName|firstName|lastName|preferredName|userName|changedByName|savedByName|createdByName|updatedByName|hostName|responsibleName|title|childName|bookingName|contactName|guestName|parentName|customerName|memberName|partyName|kidName|organiserName|organizerName)$/i.test(k)) addName(v);
    else if (v && typeof v === 'object' && !/branch|operator|station|role|package|menu|item|dish|product|category|status|template|option|kitchen|bar|cake|lines|setMenu|programme/i.test(k)) walkNames(v, d + 1);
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

// Pictures: every name met is masked, and so is anything shaped like a phone number or an email;
// the events list behind the record and the account corner are hidden by a style.
const HIDE = '[data-testid^="card-event-"],[data-testid^="button-user-menu"]{visibility:hidden !important}';
const masksOf = (page, extra = []) => [
  page.locator('[data-proof-mask]'),
  // A name as a whole word anywhere in an element's text (never a part of another word).
  // (Playwright passes a text regex without the u flag: letters are spelled out.)
  ...needles().map((n) => page.getByText(new RegExp(`(?<![A-Za-z0-9\\u00C0-\\u024F\\u0400-\\u04FF\\u0E00-\\u0E7F])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z0-9\\u00C0-\\u024F\\u0400-\\u04FF\\u0E00-\\u0E7F])`, 'i')).filter({ visible: true })),
  page.getByText(PHONE).filter({ visible: true }),
  page.getByText(/[\w.+-]+@[\w-]+\.[\w.]+/).filter({ visible: true }),
  ...extra,
];
/** A picture into the scratch folder (raw, looked at before anything is kept). */
const raw = async (page, name, opts = {}) => {
  assert.match(name, /^[a-z0-9-]+\.png$/);
  await page.addStyleTag({ content: HIDE }).catch(() => {});
  const path = `${WORK}/${name}`;
  await (opts.locator ?? page).screenshot({ path, fullPage: opts.fullPage ?? false, mask: masksOf(page, opts.masks ?? []), maskColor: '#111827', animations: 'disabled' });
  return path;
};
/** A picture kept in the repository. */
const shot = async (page, name, opts = {}) => {
  assert.match(name, /^[a-z0-9-]+\.png$/);
  await page.addStyleTag({ content: HIDE }).catch(() => {});
  await (opts.locator ?? page).screenshot({ path: `${OUT}/${name}`, fullPage: opts.fullPage ?? false, mask: masksOf(page, opts.masks ?? []), maskColor: '#111827', animations: 'disabled' });
  st.images.push({ name, at: new Date().toISOString(), what: opts.what ?? null, masked: 'every staff, account or guest name met, phone-shaped and email-shaped text, the account corner; the events list behind is hidden' }); save();
  return name;
};
/**
 * One kept picture made of several raw ones side by side, each with its caption, drawn on a local
 * page (no network) and saved into the attempt folder.
 */
const composite = async (name, title, parts, what) => {
  assert.match(name, /^[a-z0-9-]+\.png$/);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const cells = parts.map((p) => `<figure><figcaption>${esc(p.caption)}</figcaption><img src="data:image/png;base64,${fs.readFileSync(p.path).toString('base64')}"></figure>`).join('');
  const html = `<!doctype html><meta charset="utf-8"><style>body{margin:0;background:#f3f4f6;font:14px/1.4 system-ui,sans-serif;color:#111827}h1{font-size:16px;margin:12px 16px 0}main{display:flex;gap:16px;align-items:flex-start;padding:12px 16px 16px}figure{margin:0;background:#fff;border:1px solid #d1d5db;border-radius:8px;padding:8px}figcaption{font-weight:600;margin:0 0 6px}img{display:block;max-width:${parts.length > 2 ? 620 : 760}px;height:auto}</style><h1>${esc(title)}</h1><main>${cells}</main>`;
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1, javaScriptEnabled: false });
  const page = await ctx.newPage();
  await page.route('**/*', (r) => (r.request().url().startsWith('data:') ? r.continue() : r.abort()));
  await page.setContent(html, { waitUntil: 'load' });
  await page.locator('body').screenshot({ path: `${OUT}/${name}`, animations: 'disabled' });
  await ctx.close();
  st.images.push({ name, at: new Date().toISOString(), what, parts: parts.map((p) => p.caption) }); save();
  return name;
};

// The till: signed in with the same admin at the invented till, on its own origin.
async function tillSession() {
  if (S.pos) return S.pos;
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1100 }, timezoneId: 'Asia/Bangkok', locale: 'en-GB', deviceScaleFactor: 1 });
  ctx.setDefaultTimeout(30000);
  const p = await ctx.newPage();
  p.on('response', (r) => { const u = new URL(r.url()); if (u.pathname.startsWith('/api/') && r.request().method() !== 'GET') st.writes.push({ at: new Date().toISOString(), on: 'till', method: r.request().method(), path: u.pathname.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, ':id'), status: r.status(), step: st.phase }); });
  await p.goto(POS, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await p.locator('input[inputmode="tel"],input[type="tel"]').first().fill(need('STAGING_ADMIN_PHONE').replace(/^\+66/, '0'));
  await p.locator('input[type="password"]').first().fill(need('STAGING_ADMIN_PASSWORD'));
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
  const me = await p.evaluate(async () => (await (await fetch('/api/me', { credentials: 'include' })).json()));
  walkNames(me);
  const stations = await p.evaluate(async (b) => (await (await fetch(`/api/branches/${b}/stations`, { credentials: 'include' })).json()), me?.operatorContext?.branchId ?? me?.session?.branchId ?? '').catch(() => null);
  const stationId = me?.operatorContext?.stationId ?? me?.session?.stationId ?? null;
  const stationName = (stations?.stations ?? []).find((s) => s.id === stationId)?.name ?? null;
  st.tillStation = { picked, stationId, stationName, branchId: me?.operatorContext?.branchId ?? null };
  assert.equal(stationName, STATION, `the till session is at ${stationName}, not the invented till`);
  S.pos = { ctx, page: p, picked, me };
  return S.pos;
}

/**
 * The POS party page of one party on its day: the read it takes (`GET /api/parties/:id`, the read
 * the slip job takes too) saved in the scratch folder, the Kitchen plan card's text, and the card.
 */
async function tillParty(id, eventDate, tag) {
  const { page: till } = await tillSession();
  const partyRead = till.waitForResponse((r) => new URL(r.url()).pathname === `/api/parties/${id}` && r.request().method() === 'GET', { timeout: 180000 }).catch(() => null);
  await till.goto(`${POS}/parties?party=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await till.getByRole('button', { name: 'Unlock' }).or(till.getByRole('button', { name: 'Next day' })).first().waitFor({ timeout: 60000 });
  if (await till.getByRole('button', { name: 'Unlock' }).isVisible()) {
    await till.locator('input[type="password"]').first().fill(need('STAGING_ADMIN_PASSWORD'));
    await till.getByRole('button', { name: 'Unlock' }).click();
    await till.waitForTimeout(2000);
    st.tillUnlocked = (st.tillUnlocked ?? 0) + 1;
  }
  await till.getByRole('button', { name: 'Next day' }).waitFor({ timeout: 60000 });
  const todayBkk = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Bangkok' }).format(new Date());
  const days = Math.round((Date.parse(`${eventDate}T00:00:00Z`) - Date.parse(`${todayBkk}T00:00:00Z`)) / 86400000);
  assert.ok(days >= 0 && days < 60, `days ahead ${days}`);
  for (let i = 0; i < days; i++) { await till.getByRole('button', { name: 'Next day' }).click(); await till.waitForTimeout(250); }
  const read = await partyRead;
  let body = null;
  if (read) { try { body = await read.json(); } catch { body = null; } }
  walkNames(body);
  if (body) fs.writeFileSync(`${WORK}/pos-party-read-${tag}.json`, JSON.stringify({ kitchenPlan: body.kitchenPlan ?? null, plan: body.plan ?? null, location: body.location ?? body.party?.location ?? null }, null, 2));
  const card = till.getByText('Kitchen plan', { exact: true }).first();
  await card.waitFor({ timeout: 90000 });
  const cardBox = card.locator('xpath=ancestor::div[contains(@class,"rounded")][1]');
  // SCRUM-1097's step 00e: wait until the card shows the plan the read brought, not its title alone.
  const kp = body?.kitchenPlan ?? null;
  const first = kp?.setMenu?.[0]?.name ?? (kp?.cake ? 'Cake' : null) ?? 'Slips print';
  const deadline = Date.now() + 120000;
  let cardText = '';
  while (Date.now() < deadline) {
    cardText = (await cardBox.innerText().catch(() => '')).replace(/\s+\n/g, '\n').trim();
    if (cardText.split('\n').length > 2 && cardText.toLowerCase().includes(String(first).toLowerCase().slice(0, 12))) break;
    await till.waitForTimeout(1000);
  }
  await till.waitForTimeout(1500);
  cardText = (await cardBox.innerText().catch(() => '')).replace(/\s+\n/g, '\n').trim();
  await card.scrollIntoViewIfNeeded();
  return { till, body, card, cardBox, cardText, days };
}

// A paper, as the record's own button opens it (SCRUM-1098's reader): the button's new tab names
// the route; the PDF is read from that route with this session's cookies, saved in the scratch
// folder, its text read and each page turned into a picture with the HR app's own pdf.js
// (pdf-parse), on this laptop. Nothing goes to a printer.
const { PDFParse } = createRequire(`${ROOT}/apps/oto-app/package.json`)('pdf-parse');
async function paper(tag, open) {
  assert.match(tag, /^[a-z0-9-]+$/);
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
  const parser = new PDFParse({ data: body });
  let text;
  const pngs = [];
  try {
    text = await parser.getText();
    const shotOf = await parser.getScreenshot({ scale: 1.5, imageBuffer: true, imageDataUrl: false });
    for (const p of shotOf.pages) {
      const path = `${WORK}/${tag}-p${p.pageNumber}.png`;
      fs.writeFileSync(path, Buffer.from(p.data));
      pngs.push(path);
    }
  } finally {
    await parser.destroy();
  }
  const pages = (text.pages ?? []).map((p) => p.text ?? '');
  const leaked = needles().filter((n) => String(text.text ?? '').toLowerCase().includes(n.toLowerCase()));
  const rec = { tag, route: route.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, ':id'), bytes: body.length, pages: pngs.length, at: new Date().toISOString(), namesFound: leaked.length };
  st.pdfs = [...(st.pdfs ?? []), rec]; save();
  return { ...rec, file, text: String(text.text ?? ''), texts: pages, pngs };
}

/**
 * The party's kitchen and bar slips drawn on this laptop from the plan the POS read, as the
 * platform composes them (slip-preview.mts). Each till code's station comes from the park's till
 * menu as the HR app reads it from the platform (the effective prep station, the slips' own rule);
 * a code it does not list prints in the kitchen by name, as on the platform.
 */
async function slipPreview(tag, partyName, location) {
  const readFile = `${WORK}/pos-party-read-${tag}.json`;
  const plan = JSON.parse(fs.readFileSync(readFile, 'utf8')).kitchenPlan;
  const codes = [...new Set([...(plan?.setMenu ?? []), ...(plan?.barItems ?? [])].map((l) => l.productCode).filter(Boolean))];
  const stations = Object.fromEntries(codes.map((c) => [c, S.tillMenuStations?.[c] ?? null]));
  const stFile = `${WORK}/prep-${tag}.json`;
  fs.writeFileSync(stFile, JSON.stringify(stations));
  const prefix = `${WORK}/slip-${tag}`;
  const tsx = `${ROOT}/apps/oto-app/node_modules/tsx/dist/cli.mjs`;
  const out = execFileSync(process.execPath, [tsx, `${ROOT}/docs/qa/proof-${DATE}/SCRUM-1138/staging/slip-preview.mts`, readFile, prefix, stFile, partyName, location ?? ''], { encoding: 'utf8', cwd: ROOT, maxBuffer: 16 * 1024 * 1024 });
  const result = JSON.parse(out);
  return { ...result, kitchenPng: result.kitchen ? `${prefix}-kitchen.png` : null, barPng: result.bar ? `${prefix}-bar.png` : null, stations };
}

const S = { assert, fs, APP, POS, LAUNCHER, SHA, OUT, WORK, STATION, st, save, browser, A, appSession, callOn, runtime, raw, shot, composite, tillSession, tillParty, slipPreview, paper, scrub, addName, walkNames, needles, randomUUID, freeGb, need, sleep: (ms) => new Promise((r) => setTimeout(r, ms)) };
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
server.listen(48138, '127.0.0.1', () => console.log(JSON.stringify({ ready: true, port: 48138, role: A.role, runtime: st.runtimeAtAuth })));

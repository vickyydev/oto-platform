// Staging proof harness for SCRUM-1096 (story D of the BEO redesign, its server part: the
// programme as one list and its one Save). One browser session signs in through the launcher
// as the staging admin (credentials only through need(), never written) and opens the HR app.
// The Programme part has no screen yet (D4 and D5 draw it, in the client lane), so the session
// calls the new routes with fetch from its own signed-in page, with the cookies the app itself
// uses, and the harness draws the request and the answer in a panel over that page (on an
// opaque backdrop) before the picture is taken. Steps are posted to
// http://127.0.0.1:47996/run one at a time, each looked at before the next.
//
//   node driver.mjs <attempt-NN> <full sha that must be inside the runtime>
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { need } from 'file:///C:/Users/waqar/OneDrive/Desktop/Projects/oto-pos/scripts/agent/env.mjs';

const ROOT = 'C:/oto-lanes/beo-d-programme-1096-20261202';
const ATTEMPT = process.argv[2] ?? 'attempt-01';
assert.match(ATTEMPT, /^attempt-\d{2}$/);
const SHA = process.argv[3];
assert.match(SHA ?? '', /^[a-f0-9]{40}$/);
const OUT = `${ROOT}/docs/qa/proof-2026-12-02/SCRUM-1096/staging/${ATTEMPT}`;
fs.mkdirSync(OUT, { recursive: true });
const APP = 'https://oto-app-staging.onrender.com';
const LAUNCHER = 'https://oto-launcher-staging.onrender.com';
const PORT = 47996;
const { chromium } = createRequire(`${ROOT}/apps/pos/package.json`)('@playwright/test');
const st = { unit: 'SCRUM-1096', startedAt: new Date().toISOString(), mustContain: SHA, phase: 'auth', sessions: {}, results: [], images: [], writes: [], failures: [] };
const save = () => fs.writeFileSync(`${OUT}/receipt.json`, JSON.stringify(st, null, 2) + '\n');
save();
const browser = await chromium.launch({ headless: true, channel: 'chrome' });

// Every write request the page makes to the party's BEO (method, path with ids replaced, status).
const BEO = /\/api\/events\/[0-9a-f-]{36}\/beo(\/.*)?$/;
async function session(tag, phoneKey, passwordKey) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1100 } });
  ctx.setDefaultTimeout(30000);
  const callOrigin = async (origin, method, route, body) => {
    const r = await ctx.request.fetch(`${origin}/api${route}`, { method, data: body, headers: method === 'GET' ? {} : { 'Idempotency-Key': randomUUID() }, timeout: 180000 });
    let value; try { value = await r.json(); } catch { value = null; }
    return { status: r.status(), body: value };
  };
  const signIn = await callOrigin(LAUNCHER, 'POST', '/auth/sign-in', { phone: need(phoneKey), password: need(passwordKey) });
  if (signIn.status !== 200) { await ctx.close(); return { tag, ok: false, step: 'launcher sign-in', status: signIn.status }; }
  const handoff = await callOrigin(LAUNCHER, 'POST', '/auth/handoff', { app: 'oto_app' });
  if (handoff.status !== 200) { await ctx.close(); return { tag, ok: false, step: 'launcher handoff', status: handoff.status }; }
  const page = await ctx.newPage();
  page.on('response', (r) => {
    const u = new URL(r.url());
    if (BEO.test(u.pathname) && r.request().method() !== 'GET') st.writes.push({ at: new Date().toISOString(), method: r.request().method(), path: u.pathname.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, ':id'), status: r.status(), mark: st.mark ?? null });
  });
  const exchange = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/auth/handoff' && r.request().method() === 'POST', { timeout: 90000 });
  await page.goto(handoff.body.launchUrl, { waitUntil: 'domcontentloaded', timeout: 120000 });
  const ex = await exchange;
  if (ex.status() !== 200) { await ctx.close(); return { tag, ok: false, step: 'app handoff', status: ex.status() }; }
  await page.waitForURL((u) => !u.hash.includes('handoff'), { timeout: 60000 });
  const call = (method, route, body) => callOrigin(APP, method, route, body);
  // A request sent from the signed-in page itself: the browser's fetch, the app's own cookies.
  const inPage = (method, route, body) => page.evaluate(async ({ method, route, body }) => {
    const r = await fetch(`/api${route}`, { method, credentials: 'include', headers: body === undefined ? {} : { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    let value = null; try { value = await r.json(); } catch { value = null; }
    return { status: r.status, body: value };
  }, { method, route, body });
  const user = await call('GET', '/user');
  if (user.status !== 200) { await ctx.close(); return { tag, ok: false, step: 'GET /api/user', status: user.status }; }
  const names = [user.body.fullName, user.body.firstName, user.body.lastName, user.body.nickname, user.body.username, user.body.name, [user.body.firstName, user.body.lastName].filter(Boolean).join(' ')]
    .filter((x) => typeof x === 'string' && x.trim().length >= 3);
  st.sessions[tag] = { ok: true, role: user.body.role, credential: phoneKey.replace(/_PHONE$/, ''), signedInAt: new Date().toISOString() };
  return { tag, ok: true, ctx, page, call, callOrigin, inPage, names: [...new Set(names)], userId: user.body.id, role: user.body.role };
}

// The staging manager login is refused inside the HR app (403, SCRUM-1093's proof): the admin.
const A = await session('A', 'STAGING_ADMIN_PHONE', 'STAGING_ADMIN_PASSWORD');
assert.ok(A.ok, `session A: ${JSON.stringify(A)}`);
const runtime = async () => { const r = await A.call('GET', '/qa-reports/config'); assert.equal(r.status, 200); return r.body.version; };
st.runtimeAtAuth = await runtime();
execFileSync('git', ['-C', ROOT, 'merge-base', '--is-ancestor', SHA, st.runtimeAtAuth]);
st.runtimeContainsSha = true; st.phase = 'ready'; st.browser = browser.version(); save();

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// Every account name in a panel goes in its own masked span.
const withMasks = (text) => {
  let html = esc(text);
  for (const n of [...A.names].sort((a, b) => b.length - a.length)) html = html.split(esc(n)).join(`<span data-proof-mask>${esc(n)}</span>`);
  return html;
};
// The proof panel: what the session sent and what the app answered, drawn over the page.
// An entry may carry `list`: the programme's rows drawn one per line.
const panel = async (sess, title, entries, note) => {
  const html = `<div style="font:600 18px Inter,system-ui,sans-serif;margin-bottom:6px">${esc(title)}</div>`
    + `<div style="font:13px Inter,system-ui,sans-serif;color:#475569;margin-bottom:10px">Sent with fetch from this signed-in HR app page (the app's own cookies). Panel drawn by the staging proof harness, not part of the app.${note ? ' ' + esc(note) : ''}</div>`
    + entries.map((e) => `<div style="border:1px solid #cbd5e1;border-radius:8px;padding:10px 12px;margin:8px 0;background:#fff">`
      + `<div style="font:600 14px ui-monospace,Consolas,monospace">${esc(e.method)} ${esc(e.path)} <span style="padding:1px 8px;border-radius:10px;color:#fff;background:${e.status < 300 ? '#15803d' : '#b91c1c'}">${esc(e.status)}</span></div>`
      + (e.sent ? `<div style="font:12px ui-monospace,Consolas,monospace;color:#334155;margin-top:6px;white-space:pre-wrap">sent: ${withMasks(e.sent)}</div>` : '')
      + (e.answer ? `<div style="font:12px ui-monospace,Consolas,monospace;color:#0f172a;margin-top:6px;white-space:pre-wrap">answer: ${withMasks(e.answer)}</div>` : '')
      + (e.list ? `<table style="margin-top:8px;border-collapse:collapse;font:13px Inter,system-ui,sans-serif;width:100%">${e.list.map((row) => `<tr style="border-top:1px solid #e2e8f0;${row.mark ? 'background:#fef9c3' : ''}">${row.cells.map((c, i) => `<td style="padding:3px 8px;${i === 0 ? 'font-weight:600;width:64px' : ''}${i === row.cells.length - 1 ? 'font:12px ui-monospace,Consolas,monospace;color:#475569' : ''}">${withMasks(c ?? '')}</td>`).join('')}</tr>`).join('')}</table>` : '')
      + `</div>`).join('');
  await sess.page.evaluate((inner) => {
    document.getElementById('proof-1096')?.remove();
    document.getElementById('proof-1096-backdrop')?.remove();
    // An opaque backdrop under the panel: the page behind may list other (real) parties.
    const b = document.createElement('div');
    b.id = 'proof-1096-backdrop';
    b.setAttribute('style', 'position:fixed;inset:0;z-index:2147483646;background:#e2e8f0');
    document.body.appendChild(b);
    const d = document.createElement('div');
    d.id = 'proof-1096';
    d.setAttribute('style', 'position:fixed;left:24px;right:24px;top:24px;z-index:2147483647;background:#f8fafc;border:3px solid #0f766e;border-radius:12px;padding:16px 18px;box-shadow:0 10px 30px rgba(0,0,0,.25);max-height:calc(100vh - 48px);overflow:auto');
    d.innerHTML = inner;
    document.body.appendChild(d);
  }, html);
};
const clearPanel = (sess) => sess.page.evaluate(() => { document.getElementById('proof-1096')?.remove(); document.getElementById('proof-1096-backdrop')?.remove(); });
// Pictures: every account name on the page and in the panel is masked, and so are the account
// menu and every other party's card in an events list behind a sheet.
const shot = async (sess, name, opts = {}) => {
  assert.match(name, /^[a-z0-9-]+\.png$/);
  const underPanel = await sess.page.locator('#proof-1096').count() > 0;
  const masks = underPanel ? [sess.page.locator('[data-proof-mask]')] : [
    sess.page.locator('[data-proof-mask]'),
    sess.page.locator('[data-testid^="button-user-menu"]'),
    sess.page.locator('[data-testid^="card-event-"]').filter({ visible: true }),
    ...(opts.extraMasks ?? []),
    ...A.names.map((x) => sess.page.getByText(x, { exact: false }).filter({ visible: true })),
  ];
  await (opts.locator ?? sess.page).screenshot({ path: `${OUT}/${name}`, mask: masks, maskColor: '#111827', fullPage: !!opts.fullPage });
  st.images.push({ name, at: new Date().toISOString(), masked: underPanel ? 'the signed-in account name wherever it is in the panel' : 'the signed-in account name, the account menu, every party card in a list behind' }); save();
  return name;
};
// What goes into the receipt (committed to a public repository): the account's names replaced.
const redact = (value) => {
  let text = JSON.stringify(value);
  if (text === undefined) return undefined;
  for (const n of [...A.names].sort((a, b) => b.length - a.length)) text = text.split(JSON.stringify(n).slice(1, -1)).join('[signed-in account name]');
  return JSON.parse(text);
};
// One programme row as a line of the panel: time, what it says, keys and ticks.
const rowCells = (r) => [
  r.time ?? '—',
  [r.label, r.detail, r.outsideCompany ? 'Outside company' : null, r.person, r.words].filter(Boolean).join(' · '),
  `${r.origin}/${r.kind}${r.repeatOf ? ` repeatOf ${r.repeatOf.key}` : ''}`,
  `keys ${JSON.stringify(r.keys)} · ticks ${(r.ticks ?? []).length}`,
];
const rowSummary = (r) => ({ time: r.time, label: r.label, detail: r.detail ?? null, words: r.words ?? null, origin: r.origin, kind: r.kind, key: r.key, keys: r.keys, members: (r.members ?? []).map((m) => ({ key: m.key, label: m.label, words: m.words ?? null })), outsideCompany: r.outsideCompany ?? null, repeatOf: r.repeatOf ?? null, ticks: (r.ticks ?? []).length, activityId: r.activity?.id ?? null });
const S = { assert, fs, APP, SHA, OUT, st, save, browser, A, runtime, panel, clearPanel, shot, redact, rowCells, rowSummary, randomUUID, sleep: (ms) => new Promise((r) => setTimeout(r, ms)) };
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
let busy = false;
const server = createServer(async (req, res) => {
  res.setHeader('content-type', 'application/json');
  if (req.url === '/state') { res.end(JSON.stringify(st)); return; }
  if (req.url === '/STOP') {
    const a = await A.call('POST', '/logout', {}); const l = await A.callOrigin(LAUNCHER, 'POST', '/auth/sign-out', {});
    const ar = await A.call('GET', '/user');
    st.signout = { app: a.status, launcher: l.status, appReadback: ar.status, at: new Date().toISOString() };
    await A.ctx.close();
    await browser.close(); st.browserClosedAt = new Date().toISOString(); save();
    res.end(JSON.stringify(st.signout)); server.close(); return;
  }
  if (req.url !== '/run' || req.method !== 'POST') { res.statusCode = 404; res.end('{}'); return; }
  if (busy) { res.statusCode = 409; res.end('{}'); return; }
  busy = true; let code = ''; for await (const chunk of req) code += chunk;
  try { const result = await new AsyncFunction('S', code)(S); save(); res.end(JSON.stringify({ ok: true, result })); }
  catch (e) { const error = { name: e.name, message: String(e.message).replace(/https?:\/\/\S+/g, '[url withheld]').slice(0, 900), phase: st.phase, at: new Date().toISOString() }; st.failures.push(error); save(); res.statusCode = 500; res.end(JSON.stringify({ ok: false, error })); }
  finally { busy = false; }
});
server.listen(PORT, '127.0.0.1', () => console.log(JSON.stringify({ ready: true, port: PORT, role: A.role, runtime: st.runtimeAtAuth })));

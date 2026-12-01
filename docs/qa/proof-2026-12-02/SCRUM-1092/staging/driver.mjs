// Staging proof harness for SCRUM-1092 (today's BEO editor makes no duplicate
// timeline rows). Signs in through the launcher with the staging admin
// (credentials only through need(), never written), opens the HR app in a real
// browser and then takes small steps posted to http://127.0.0.1:47992/run, so
// every step is looked at before the next. Every request to the party's
// timeline route is logged (method, status, no bodies) to count the POSTs.
//
//   node driver.mjs <attempt-NN> <full sha that must be inside the runtime>
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { need } from 'file:///C:/Users/waqar/OneDrive/Desktop/Projects/oto-pos/scripts/agent/env.mjs';

const ROOT = 'C:/oto-lanes/beo-stopgap-1092-20261202';
const ATTEMPT = process.argv[2] ?? 'attempt-01';
assert.match(ATTEMPT, /^attempt-\d{2}$/);
const SHA = process.argv[3];
assert.match(SHA ?? '', /^[a-f0-9]{40}$/);
const OUT = `${ROOT}/docs/qa/proof-2026-12-02/SCRUM-1092/staging/${ATTEMPT}`;
fs.mkdirSync(OUT, { recursive: true });
const APP = 'https://oto-app-staging.onrender.com';
const LAUNCHER = 'https://oto-launcher-staging.onrender.com';
const { chromium } = createRequire(`${ROOT}/apps/pos/package.json`)('@playwright/test');
const st = { unit: 'SCRUM-1092', startedAt: new Date().toISOString(), mustContain: SHA, phase: 'auth', results: [], images: [], timelineRequests: [], failures: [] };
const save = () => fs.writeFileSync(`${OUT}/receipt.json`, JSON.stringify(st, null, 2) + '\n');
save();
const browser = await chromium.launch({ headless: true, channel: 'chrome' });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1200 } });
ctx.setDefaultTimeout(30000);
const callOrigin = async (origin, method, route, body) => {
  const r = await ctx.request.fetch(`${origin}/api${route}`, { method, data: body, headers: method === 'GET' ? {} : { 'Idempotency-Key': randomUUID() }, timeout: 180000 });
  let value; try { value = await r.json(); } catch { value = null; }
  return { status: r.status(), body: value };
};
const call = (method, route, body) => callOrigin(APP, method, route, body);
assert.equal((await callOrigin(LAUNCHER, 'POST', '/auth/sign-in', { phone: need('STAGING_ADMIN_PHONE'), password: need('STAGING_ADMIN_PASSWORD') })).status, 200, 'launcher sign-in');
const handoff = await callOrigin(LAUNCHER, 'POST', '/auth/handoff', { app: 'oto_app' });
assert.equal(handoff.status, 200, 'launcher handoff');
const page = await ctx.newPage();
const TIMELINE = /\/api\/events\/[0-9a-f-]{36}\/beo\/timeline(\/[0-9a-f-]{36})?$/;
page.on('response', (r) => {
  const u = new URL(r.url());
  if (TIMELINE.test(u.pathname)) st.timelineRequests.push({ at: new Date().toISOString(), method: r.request().method(), path: u.pathname.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, ':id'), status: r.status(), mark: st.mark ?? null });
});
const exchange = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/auth/handoff' && r.request().method() === 'POST', { timeout: 90000 });
await page.goto(handoff.body.launchUrl, { waitUntil: 'domcontentloaded', timeout: 120000 });
assert.equal((await exchange).status(), 200, 'app handoff exchange');
await page.waitForURL((u) => !u.hash.includes('handoff'), { timeout: 60000 });
const user = await call('GET', '/user'); assert.equal(user.status, 200);
const names = [user.body.fullName, user.body.firstName, user.body.lastName, user.body.nickname, user.body.username, user.body.name].filter((x) => typeof x === 'string' && x.trim().length >= 3);
st.role = user.body.role;
const runtime = async () => { const r = await call('GET', '/qa-reports/config'); assert.equal(r.status, 200); return r.body.version; };
st.runtimeAtAuth = await runtime();
execFileSync('git', ['-C', ROOT, 'merge-base', '--is-ancestor', SHA, st.runtimeAtAuth]);
st.runtimeContainsSha = true; st.phase = 'ready'; st.browser = browser.version(); save();
// Pictures: the signed-in account's names and every person a timeline row names are masked.
const shot = async (name, locator) => {
  assert.match(name, /^[a-z0-9-]+\.png$/);
  const masks = [...names.map((x) => page.getByText(x, { exact: false }).filter({ visible: true })), page.locator('[data-testid$="-step"] span.text-muted-foreground').filter({ visible: true })];
  await (locator ?? page).screenshot({ path: `${OUT}/${name}`, mask: masks, maskColor: '#111827' });
  st.images.push({ name, at: new Date().toISOString(), masked: 'the signed-in account\'s names and the person named on each timeline row' }); save();
  return name;
};
const S = { assert, fs, APP, SHA, OUT, st, save, browser, ctx, page, call, runtime, shot, randomUUID, sleep: (ms) => new Promise((r) => setTimeout(r, ms)) };
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
let busy = false;
const server = createServer(async (req, res) => {
  res.setHeader('content-type', 'application/json');
  if (req.url === '/state') { res.end(JSON.stringify(st)); return; }
  if (req.url === '/STOP') {
    const a = await call('POST', '/logout', {}); const l = await callOrigin(LAUNCHER, 'POST', '/auth/sign-out', {});
    const ar = await call('GET', '/user'); const lr = await callOrigin(LAUNCHER, 'GET', '/me');
    st.signout = { app: a.status, launcher: l.status, appReadback: ar.status, launcherReadback: lr.status, at: new Date().toISOString() }; save();
    await ctx.close(); await browser.close(); st.browserClosedAt = new Date().toISOString(); save();
    res.end(JSON.stringify(st.signout)); server.close(); return;
  }
  if (req.url !== '/run' || req.method !== 'POST') { res.statusCode = 404; res.end('{}'); return; }
  if (busy) { res.statusCode = 409; res.end('{}'); return; }
  busy = true; let code = ''; for await (const chunk of req) code += chunk;
  try { const result = await new AsyncFunction('S', code)(S); save(); res.end(JSON.stringify({ ok: true, result })); }
  catch (e) { const error = { name: e.name, message: String(e.message).replace(/https?:\/\/\S+/g, '[url withheld]').slice(0, 900), phase: st.phase, at: new Date().toISOString() }; st.failures.push(error); save(); res.statusCode = 500; res.end(JSON.stringify({ ok: false, error })); }
  finally { busy = false; }
});
server.listen(47992, '127.0.0.1', () => console.log(JSON.stringify({ ready: true, port: 47992, role: st.role, runtime: st.runtimeAtAuth })));

// SCRUM-1088 — the till's button takes the guest photo with the customer
// display's camera. Staging proof on an own ZZ TEST till and an own ZZ TEST
// display only (never the park's Till 1, Till 2, counter Pi or booth). Both
// pages run in Chromium with its fake camera and fake permission prompt, so
// the only picture anywhere is Chromium's synthetic test pattern. No payment,
// no registration, no Close Day, nothing from the Inbox.
//
//   node proof.mjs <pushed sha>
//
// No credentials, pairing code, phone number or raw response body enters the
// receipt.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(import.meta.dirname, '../../../../..');
const helper = 'C:/Users/waqar/OneDrive/Desktop/Projects/oto-pos';
const { need } = await import(pathToFileURL(resolve(helper, 'scripts/agent/env.mjs')));
const { service, render } = await import(pathToFileURL(resolve(helper, 'scripts/agent/render.mjs')));
const { chromium, request, expect } = createRequire(resolve(root, 'apps/pos/package.json'))('@playwright/test');
const sha = process.argv[2];
assert.match(sha ?? '', /^[a-f0-9]{40}$/);
const git = (args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 10_000_000 });

const out = import.meta.dirname;
const pos = 'https://oto-pos-web-staging.onrender.com';
const receipt = { ticket: 'SCRUM-1088', sha, startedAt: new Date().toISOString(), phase: 'preflight', requests: [], created: [], checks: {}, cleanup: [] };
mkdirSync(out, { recursive: true });
const save = () => writeFileSync(resolve(out, 'receipt.json'), JSON.stringify(receipt, null, 2) + '\n');
const phase = (value) => { receipt.phase = value; save(); };

async function deployments() {
  const result = {};
  for (const name of ['oto-pos-staging', 'oto-pos-web-staging', 'oto-api-staging']) {
    const svc = await service(name);
    const d = (await render('GET', `/services/${svc.id}/deploys?limit=1`))[0]?.deploy;
    assert.equal(d?.status, 'live', `${name} is live`);
    assert.equal(git(['diff', '--name-only', sha, d.commit.id, '--', 'apps/pos/src', 'apps/pos/server', 'apps/api/src', 'packages']).trim(), '',
      `${name} runs the proved source`);
    result[name] = { id: d.id, status: d.status, sha: d.commit.id };
  }
  return result;
}
receipt.deployments = await deployments(); save();

const admin = await request.newContext({ baseURL: pos });
const call = async (method, path, data) => {
  const response = await admin.fetch(`/api${path}`, { method, ...(data === undefined ? {} : { data }),
    headers: method === 'GET' ? {} : { 'idempotency-key': randomUUID() } });
  receipt.requests.push({ method, path: path.split('?')[0], status: response.status() }); save();
  return { status: response.status(), body: await response.json().catch(() => null) };
};

const suffix = String(Date.now()).slice(-6);
const fixtureName = `ZZ TEST SCRUM-1088 till ${suffix}`;
const displayName = `ZZ TEST SCRUM-1088 display ${suffix}`;
const familyName = `ZZ TEST SCRUM-1088 family ${suffix}`;
const childName = `ZZ TEST SCRUM-1088 child ${suffix}`;
// ZZ TEST numbers only; the first one nobody has is used.
const candidates = Array.from({ length: 20 }, (_, i) => `08910880${String(i + 10).padStart(2, '0')}`);
let browser, tillContext, displayContext, till, display, station, displayId, branchId, memberId, testNumber;
let failed = false;

const shot = async (page, name) => {
  await page.screenshot({ path: resolve(out, name), animations: 'disabled',
    mask: [page.locator('input[type="password"]'), page.getByTestId('display-pairing-code')] });
  receipt.shots = [...(receipt.shots ?? []), name]; save();
};
const keypad = async (page, digits) => { for (const digit of digits) await page.getByRole('button', { name: digit, exact: true }).last().click(); };
const quantity = async (label, target) => {
  const add = till.getByRole('button', { name: `Add one ${label}`, exact: true }).first();
  const remove = till.getByRole('button', { name: `Remove one ${label}`, exact: true }).first();
  const value = add.locator('xpath=preceding-sibling::span[1]');
  for (let count = 0; count < 8; count++) {
    const current = Number(await value.textContent());
    if (current === target) return;
    await (current < target ? add : remove).click();
  }
  assert.equal(Number(await value.textContent()), target);
};

try {
  phase('sign in and create own till');
  assert.equal((await admin.post('/api/auth/sign-in', { data: { phone: need('STAGING_ADMIN_PHONE'), password: need('STAGING_ADMIN_PASSWORD') } })).status(), 200);
  const branches = (await call('GET', '/branches')).body;
  const branch = (branches.branches ?? branches).find((b) => /Central Floresta/.test(b.name));
  assert.ok(branch, 'the staging park'); branchId = branch.id;
  const boxes = (await call('GET', `/branches/${branchId}/boxes`)).body.boxes;
  const box = boxes.find((b) => b.role === 'virtual' && b.slot === 'virtual-1' && b.status === 'online' && !b.archived);
  assert.ok(box, 'the platform\'s simulated box is online');
  const stations = (await call('GET', `/branches/${branchId}/stations?includeArchived=true`)).body.stations;
  // One to six capital letters or digits; archived tills keep theirs.
  const prefix = Array.from({ length: 26 }, (_, i) => `Z1088${String.fromCharCode(65 + i)}`).find((p) => !stations.some((s) => s.codePrefix === p));
  assert.ok(prefix);
  for (const phone of candidates) {
    if ((await call('GET', `/members/lookup?phone=${encodeURIComponent(phone)}`)).body.member === null) { testNumber = phone; break; }
  }
  assert.ok(testNumber, 'an unused ZZ TEST number');
  const made = await call('POST', `/branches/${branchId}/stations`, { name: fixtureName, kind: 'till', boxId: box.id, codePrefix: prefix,
    accessScope: 'all_staff', paymentRouting: { card: 'manual', qr: 'none' }, capabilities: [], devices: [] });
  assert.equal(made.status, 200, `station create ${made.status} ${made.body?.error?.code ?? ''} ${String(made.body?.error?.message ?? '').slice(0, 200)}`);
  station = made.body.station;
  assert.equal(station.name, fixtureName);
  receipt.created.push({ kind: 'station', id: station.id, name: fixtureName }); save();

  phase('till and display browsers (fake camera)');
  browser = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
  tillContext = await browser.newContext({ baseURL: pos, viewport: { width: 1440, height: 1500 }, timezoneId: 'Asia/Bangkok', locale: 'en-GB' });
  displayContext = await browser.newContext({ baseURL: pos, viewport: { width: 1024, height: 900 }, timezoneId: 'Asia/Bangkok', locale: 'en-GB', permissions: ['camera'] });
  tillContext.setDefaultTimeout(30000); displayContext.setDefaultTimeout(30000);
  till = await tillContext.newPage(); display = await displayContext.newPage();
  await till.goto(pos);
  await till.locator('input[inputmode="tel"],input[type="tel"]').first().fill(need('STAGING_RECEPTION_PHONE').replace(/^\+66/, '0'));
  await till.locator('input[type="password"]').first().fill(need('STAGING_RECEPTION_PASSWORD'));
  await till.getByRole('button', { name: 'Sign in', exact: true }).click();
  await till.getByRole('button', { name: fixtureName, exact: false }).first().click();
  await expect(till.getByText('Membership Check', { exact: true })).toBeVisible();

  phase('pair own customer display');
  await display.goto(`${pos}/display`);
  await display.getByTestId('display-pairing-code').waitFor();
  const pairingCode = (await display.getByTestId('display-pairing-code').textContent()).trim();
  assert.match(pairingCode, /^\d{6}$/);
  const paired = await call('POST', `/stations/${station.id}/displays/claim`, { pairingCode, name: displayName });
  assert.equal(paired.status, 200); displayId = paired.body.device.id;
  receipt.created.push({ kind: 'display', id: displayId, name: displayName }); save();
  await expect(display.getByTestId('display-station')).toContainText(fixtureName);

  phase('family identifies on the display');
  const choice = display.getByTestId('language-choice').last();
  await choice.waitFor();
  await choice.getByTestId('language-choice-en').click();
  await display.getByTestId('identify-safety').waitFor();
  await display.getByPlaceholder('e.g. Mama, John').fill(familyName);
  const hide = display.getByRole('button', { name: 'Hide', exact: true });
  if (await hide.isVisible()) await hide.click();
  await keypad(display, testNumber);
  const created = till.waitForResponse((r) => new URL(r.url()).pathname === '/api/members' && r.request().method() === 'POST');
  await display.getByRole('button', { name: 'Continue', exact: true }).click();
  const createdResponse = await created;
  assert.ok(createdResponse.ok(), 'the till made the ZZ TEST member');
  memberId = (await createdResponse.json()).member.id;
  receipt.created.push({ kind: 'member', id: memberId, name: familyName }); save();

  phase('drop-off line to the form');
  await till.getByRole('heading', { name: 'Tourist', exact: true }).click();
  await till.getByRole('heading', { name: '1 Hour Play', exact: true }).click();
  await quantity('Kids', 1); await quantity('Adults', 0);
  await till.getByRole('button', { name: 'Continue', exact: true }).click();
  const consent = display.getByTestId('display-consent');
  await consent.waitFor();
  await consent.getByTestId('consent-child-name').fill(childName);
  const done = display.getByRole('button', { name: 'Done', exact: true });
  if (await done.isVisible()) await done.click();
  await consent.getByRole('button', { name: /Tap to set age/ }).click();
  const age = display.getByRole('dialog');
  await age.getByRole('button', { name: '6', exact: true }).click();
  await age.getByRole('button', { name: 'Jan', exact: true }).click();
  await age.getByRole('button', { name: '15', exact: true }).click();
  await age.getByRole('button', { name: /Confirm/ }).click();
  await expect(age).toHaveCount(0);

  phase('the choice on the till');
  await till.getByRole('button', { name: 'Private child details', exact: true }).click();
  const privateForm = till.getByRole('dialog', { name: 'Private child details', exact: true });
  const askButton = privateForm.getByRole('button', { name: 'Take it on the customer display', exact: true });
  await expect(askButton).toBeVisible();
  await expect(privateForm.getByRole('button', { name: "Use this tablet's camera", exact: true })).toBeVisible();
  await askButton.scrollIntoViewIfNeeded();
  await shot(till, 's1088-1-till-choice.png');
  receipt.checks.choice = { display: true, tablet: true }; save();

  phase('taken on the display');
  const photoRequestedAt = Date.now();
  await askButton.click();
  const screen = display.getByTestId('display-photo-request');
  await expect(screen).toBeVisible();
  await expect(screen.getByRole('heading', { name: 'Photo of child with parent / guardian', exact: true })).toBeVisible();
  await expect(screen.getByText(/^Photo in [1-3]…$/)).toBeVisible();
  await shot(display, 's1088-2-display-countdown.png');
  await expect(privateForm.getByText('Taken on the customer display. Keep it, or take it again.', { exact: true })).toBeVisible({ timeout: 60000 });
  const captured = privateForm.getByAltText('Captured', { exact: true });
  await expect(captured).toHaveAttribute('src', /^data:image\/jpeg;base64,/);
  receipt.checks.taken = { seconds: Math.round((Date.now() - photoRequestedAt) / 1000), jpeg: true }; save();
  await privateForm.getByText('Taken on the customer display. Keep it, or take it again.', { exact: true }).scrollIntoViewIfNeeded();
  await shot(till, 's1088-3-till-taken.png');
  await expect(screen).toBeHidden();
  await expect(consent).toBeVisible();
  await expect(consent.getByTestId('consent-child-name')).toHaveValue(childName);
  receipt.checks.displayBackToForm = { childNameKept: true }; save();
  await shot(display, 's1088-4-display-back-to-form.png');

  phase('kept on the till');
  await till.keyboard.press('Escape');
  await expect(privateForm).toHaveCount(0);
  await till.getByRole('button', { name: 'Private child details', exact: true }).click();
  await expect(privateForm.getByAltText('Captured', { exact: true })).toHaveAttribute('src', /^data:image\/jpeg;base64,/);
  // Reopened, the frame offers the display again beside the tablet's own Retake.
  const askAgain = privateForm.getByRole('button', { name: /^Take it (again )?on the customer display$/ });
  await expect(askAgain).toBeVisible();
  await askAgain.scrollIntoViewIfNeeded();
  await shot(till, 's1088-5-till-kept.png');
  receipt.checks.kept = { reopened: true, photoStillThere: true, displayOfferedAgain: (await askAgain.textContent())?.trim() }; save();

  phase('fallback: the display has no camera');
  await display.evaluate(() => {
    Object.defineProperty(navigator.mediaDevices, 'enumerateDevices', { configurable: true, value: async () => [] });
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', { configurable: true,
      value: async () => { throw new DOMException('Requested device not found', 'NotFoundError'); } });
  });
  await askAgain.click();
  await expect(privateForm.getByText("The customer display has no camera. Use this tablet's camera.", { exact: true })).toBeVisible({ timeout: 30000 });
  await expect(privateForm.getByRole('button', { name: "Use this tablet's camera", exact: true })).toBeVisible();
  await expect(privateForm.getByRole('button', { name: /on the customer display$/ })).toHaveCount(0);
  await privateForm.getByText("The customer display has no camera. Use this tablet's camera.", { exact: true }).scrollIntoViewIfNeeded();
  await shot(till, 's1088-6-till-no-camera.png');
  await expect(consent).toBeVisible();
  await expect(consent.getByTestId('consent-child-name')).toHaveValue(childName);
  receipt.checks.noCamera = { line: true, tabletOffered: true, displayButtonHidden: true, familyFormKept: true }; save();

  phase('clear the sale');
  await till.keyboard.press('Escape');
  await expect(privateForm).toHaveCount(0);
  await till.getByRole('button', { name: 'Back', exact: true }).first().click();
  await till.getByRole('button', { name: 'Cancel', exact: true }).click();
  receipt.deploymentsAfter = await deployments();
  receipt.passed = true;
} catch (error) {
  failed = true; receipt.passed = false;
  receipt.failure = { phase: receipt.phase, kind: error.name,
    message: String(error.message ?? '').split('\n')[0].replace(/\d{9,}/g, '<digits>').slice(0, 300),
    frames: (error.stack ?? '').split('\n').filter((l) => l.includes('proof.mjs:')).map((l) => l.match(/proof.mjs:\d+:\d+/)?.[0]) };
  if (till) await shot(till, 'failed-till.png').catch(() => {});
  if (display) await shot(display, 'failed-display.png').catch(() => {});
} finally {
  const clean = async (step, action) => {
    try { await action(); } catch (error) {
      failed = true; receipt.passed = false;
      (receipt.cleanupFailures ??= []).push({ step, kind: error.name, message: String(error.message ?? '').split('\n')[0].slice(0, 200) });
    }
    save();
  };
  await clean('close customer display', async () => { if (displayContext) { await displayContext.close(); displayContext = null; } });
  if (station) {
    let ownsStation = false;
    await clean('verify own till', async () => {
      const own = (await call('GET', `/stations/${station.id}`)).body.station;
      assert.equal(own.name, fixtureName); ownsStation = true;
    });
    if (ownsStation) {
      let sales = [];
      await clean('read own sales', async () => {
        sales = (await call('GET', `/sales?branchId=${branchId}&stationId=${station.id}&limit=50`)).body.sales;
        assert.ok(Array.isArray(sales));
        for (const sale of sales) assert.equal(sale.stationId, station.id);
        receipt.cleanup.push({ kind: 'sales-on-own-till', count: sales.length, statuses: sales.map((s) => s.status) });
      });
      for (const sale of sales.filter((s) => s.status === 'tendering' || s.status === 'open')) {
        await clean(`void ${sale.id}`, async () => {
          assert.equal((await call('POST', `/sales/${sale.id}/void`, { reason: 'ZZ TEST SCRUM-1088 proof cleanup' })).status, 200);
          assert.equal((await call('GET', `/sales/${sale.id}`)).body.sale.status, 'voided');
          receipt.cleanup.push({ kind: 'sale', id: sale.id, status: 'voided' });
        });
      }
      if (displayId) await clean('revoke own display', async () => {
        assert.equal((await call('POST', `/credentials/${displayId}/revoke`, { reason: 'ZZ TEST SCRUM-1088 proof complete' })).status, 200);
        assert.ok(!(await call('GET', `/stations/${station.id}/displays`)).body.displays.some((d) => d.id === displayId));
        receipt.cleanup.push({ kind: 'display', id: displayId, revoked: true });
      });
    }
  }
  if (till) await clean('sign out till', async () => {
    const signedOut = await till.request.post('/api/auth/sign-out', { headers: { 'idempotency-key': randomUUID() } });
    assert.equal(signedOut.status(), 200);
    assert.equal((await till.request.get('/api/me')).status(), 401);
    receipt.cleanup.push({ kind: 'till-session', signedOut: true, me: 401 });
  });
  if (station) await clean('retire own till', async () => {
    const own = (await call('GET', `/stations/${station.id}`)).body.station;
    assert.equal(own.name, fixtureName);
    assert.equal((await call('DELETE', `/stations/${station.id}`)).status, 200);
    const retired = (await call('GET', `/branches/${branchId}/stations?includeArchived=true`)).body.stations.find((s) => s.id === station.id);
    assert.ok(retired.archived); assert.equal(retired.devices.length, 0);
    receipt.cleanup.push({ kind: 'station', id: station.id, archived: true, devices: 0 });
  });
  if (memberId) await clean('archive own member', async () => {
    // Only the member this run's till created (its id from the till's own create answer).
    const own = (await call('GET', `/members/lookup?phone=${encodeURIComponent(testNumber)}`)).body?.member;
    assert.equal(own?.id, memberId, 'only the own ZZ TEST member');
    receipt.cleanup.push({ kind: 'member-name', zzTest: [own.nickname, own.name].some((n) => typeof n === 'string' && n.startsWith('ZZ TEST SCRUM-1088')) });
    assert.equal((await call('DELETE', `/members/${memberId}`)).status, 200);
    assert.equal((await call('GET', `/members/lookup?phone=${encodeURIComponent(testNumber)}`)).body.member, null);
    receipt.cleanup.push({ kind: 'member', id: memberId, archived: true, lookupAfter: null });
  });
  await clean('sign out admin', async () => {
    const signedOut = await admin.post('/api/auth/sign-out', { headers: { 'idempotency-key': randomUUID() } });
    assert.equal(signedOut.status(), 200); assert.equal((await admin.get('/api/me')).status(), 401);
    receipt.cleanup.push({ kind: 'admin-session', signedOut: true, me: 401 });
  });
  await browser?.close().catch(() => {}); await admin.dispose();
  receipt.finishedAt = new Date().toISOString(); save();
}
console.log(JSON.stringify({ passed: receipt.passed, phase: receipt.phase, failure: receipt.failure ?? null, cleanupFailed: receipt.cleanupFailures ?? null }));
if (failed) process.exitCode = 1;

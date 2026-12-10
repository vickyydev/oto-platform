import { expect, request, test, type APIRequestContext } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

/** The new branch has no matching prototype data in the browser. */
test('a new park enforces its own care rules on both screens before taking payment', async ({ page, browser, baseURL }) => {
  test.setTimeout(150_000);
  test.skip(!process.env.POS_E2E_DATABASE_URL || !baseURL || !['localhost', '127.0.0.1'].includes(new URL(baseURL).hostname),
    'The branch, virtual station and staff grant belong to one disposable local database');
  const admin = await request.newContext({ baseURL });
  const family = await browser.newContext({ baseURL, viewport: { width: 1024, height: 768 } });
  const guest = await family.newPage();
  const marker = crypto.randomUUID().slice(0, 8);
  const park = 'ZZ TEST care ' + marker;
  const stationName = park + ' cashier';
  const agreement = 'Confirm the pickup plan ' + marker;
  const consentProof = process.env.POS_FORMS_PROOF;
  if (consentProof) await mkdir(consentProof, { recursive: true });
  async function post(ctx: APIRequestContext, url: string, data: object) {
    const response = await ctx.post('/api' + url, { data, headers: { 'Idempotency-Key': crypto.randomUUID() } });
    expect(response.status(), url).toBe(200);
    return response.json();
  }
  try {
    await post(admin, '/auth/sign-in', { phone: process.env.POS_E2E_ADMIN_PHONE, password: process.env.POS_E2E_ADMIN_PASSWORD });
    await post(page.request, '/auth/sign-in', { phone: '+66' + process.env.POS_E2E_PHONE, password: process.env.POS_E2E_PASSWORD });
    const me = await (await page.request.get('/api/me')).json();
    const branch = await post(admin, '/branches', { name: park, code: 'zz-care-' + marker, timezone: 'Asia/Bangkok', country: 'TH' });
    await post(admin, '/branches/' + branch.id + '/clone', { sourceBranchId: me.branch.id });
    const confirm = await admin.put('/api/checkin/config/confirmations?branchId=' + branch.id, { data: {
      items: [{ id: 'zz-pickup', text: agreement, required: true, order: 0 }],
    } });
    expect(confirm.status()).toBe(200);
    await post(admin, '/accounts/' + me.account.id + '/role-assignments', { roleName: 'reception', scopeType: 'branch', scopeId: branch.id });
    const box = await post(admin, '/branches/' + branch.id + '/boxes', { name: park + ' virtual box', slot: 'qa-' + marker, role: 'virtual' });
    await post(admin, '/box/v1/register', { claimCode: box.claimCode, agentVersion: 'local-qa', hostname: 'zz-test-1168' });
    const configured = await post(admin, '/branches/' + branch.id + '/stations', {
      name: stationName, kind: 'till', boxId: box.box.id, capabilities: ['tickets'], codePrefix: 'Z' + marker.slice(0, 5).toUpperCase(),
      accessScope: 'all_staff', paymentRouting: { card: 'manual', qr: 'none' },
    });
    expect((await page.request.put('/api/me/session/branch', { data: { branchId: branch.id } })).status()).toBe(200);
    await page.goto('/');
    await page.getByRole('button', { name: new RegExp(stationName) }).click();
    await page.evaluate(() => {
      Object.defineProperty(navigator.mediaDevices, 'enumerateDevices', { value: async () => [
        { kind: 'videoinput', deviceId: 'zz-test-camera', groupId: 'zz-test', label: '' },
      ] });
      Object.defineProperty(navigator.mediaDevices, 'getUserMedia', { value: async () => {
        const canvas = document.createElement('canvas');
        canvas.width = 640;
        canvas.height = 480;
        const context = canvas.getContext('2d')!;
        context.fillStyle = '#325875';
        context.fillRect(0, 0, canvas.width, canvas.height);
        const stream = canvas.captureStream(10);
        const frame = setInterval(() => context.fillRect(0, 0, canvas.width, canvas.height), 100);
        stream.getTracks()[0].addEventListener('ended', () => clearInterval(frame));
        return stream;
      } });
    });
    await guest.addInitScript(() => {
      Object.defineProperty(navigator.mediaDevices, 'enumerateDevices', { configurable: true, value: async () => [] });
    });
    await guest.goto('/display');
    const pairingCode = await guest.getByTestId('display-pairing-code').innerText();
    await post(admin, '/stations/' + configured.station.id + '/displays/claim', { pairingCode, name: park + ' guest' });
    await guest.getByRole('button', { name: /Continue in English/i }).click();
    const digits = '9' + String(Math.floor(10_000_000 + Math.random() * 89_999_999));
    for (const digit of digits) await guest.getByRole('button', { name: digit, exact: true }).click();
    await guest.getByRole('button', { name: 'Continue', exact: true }).click();
    await page.getByRole('heading', { name: 'Tourist', exact: true }).click();
    await page.getByRole('heading', { name: '1 Hour Play', exact: true }).first().click();
    await page.getByRole('button', { name: 'Remove one Adults', exact: true }).first().click();
    await page.getByRole('button', { name: 'Continue', exact: true }).first().click();
    const consent = guest.getByTestId('display-consent');
    await consent.getByTestId('consent-child-name').fill('ZZ TEST child Seven');
    await consent.getByRole('button', { name: /Tap to set age/i }).click();
    const dob = guest.getByRole('dialog');
    for (const name of ['7', 'Jan', '15', 'Confirm']) await dob.getByRole('button', { name, exact: true }).click();
    await consent.getByRole('button', { name: 'Continue', exact: true }).click();
    await consent.getByRole('button', { name: 'Continue', exact: true }).click();
    const check = consent.getByText(agreement, { exact: true });
    await expect(check).toBeVisible();
    await consent.locator('#public-consent-guardian').fill('ZZ TEST Care guardian');
    const done = consent.getByRole('button', { name: 'Done', exact: true });
    // SCRUM-1220 — Done is never greyed: pressed now, it would say at each field what is missing.
    await expect(done).toBeEnabled();
    if (consentProof) await check.screenshot({ path: join(consentProof, 'guest-required-agreement.png') });
    for (const box of await consent.getByRole('checkbox').all()) if (!await box.isChecked()) await box.check();
    await page.getByRole('button', { name: 'Edit details', exact: true }).click();
    const privateForm = page.getByRole('dialog', { name: 'Edit details', exact: true });
    await privateForm.getByRole('button', { name: "Use this tablet's camera", exact: true }).click();
    await privateForm.getByRole('button', { name: 'Take photo', exact: true }).click();
    await expect(privateForm.getByAltText('Captured', { exact: true })).toBeVisible();
    await privateForm.getByRole('button', { name: 'Close', exact: true }).click();
    await expect.poll(async () => ({
      permitted: await done.isEnabled(),
      remaining: await consent.getByText(/still needed before done/i).allTextContents(),
    }), { timeout: 10_000 }).toEqual({ permitted: true, remaining: [] });
    await page.getByRole('button', { name: 'Staff checks', exact: true }).click();
    const required = page.getByText('Drop-off required', { exact: true }).first();
    await expect(required).toBeVisible();
    if (consentProof) await required.screenshot({ path: join(consentProof, 'cashier-required-drop-off.png') });
    const registered = page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/checkin/registrations');
    await done.click();
    const result = await registered;
    expect(result.status()).toBe(200);
    const submitted = result.request().postDataJSON();
    expect(submitted.children.map((c: { service: string }) => c.service)).toEqual(['drop_off']);
    expect(submitted.acknowledgedConfirmationIds).toHaveLength(1);
    await expect(page.getByTestId('payment-step')).toBeVisible();
    const fee = guest.locator('div.flex.items-center.justify-between').filter({ hasText: /^Drop-off service\s*1.*225.*225$/ }).last();
    await expect(fee).toBeVisible();
    if (consentProof) await fee.screenshot({ path: join(consentProof, 'guest-original-fee.png') });
    await page.getByRole('heading', { name: 'Cash', exact: true }).first().click();
    const paidRead = page.waitForResponse(async response => {
      if (response.request().method() !== 'GET' || !/\/api\/sales\/[\da-f-]{36}$/i.test(new URL(response.url()).pathname) || !response.ok()) return false;
      const detail = await response.json();
      return detail.sale?.status === 'finalised' && detail.lines.some((line: { childName?: string }) => line.childName === 'ZZ TEST child Seven');
    });
    await page.getByRole('button', { name: 'Confirm Payment Received' }).click();
    const paid = await (await paidRead).json();
    const kid = paid.lines.find((line: { childName?: string }) => line.childName === 'ZZ TEST child Seven');
    expect(paid.sale.totals.grossSatang).toBe(91_500);
    expect(kid.pickupStay.status).toBe('registered');
    expect(paid.bands.filter((band: { saleLineId: string }) => band.saleLineId === kid.id)).toHaveLength(1);
    await expect(page.getByRole('dialog').filter({ hasText: 'Leave as booked' })).toBeHidden();
    if (consentProof) await page.screenshot({ path: join(consentProof, 'paid-waiting-for-entrance.png') });
  } finally {
    await family.close();
    await admin.dispose();
  }
});

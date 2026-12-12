import { expect, request, test, type Page } from '@playwright/test';

// Real disposable API, two seeded accounts, real session revocation and gateway
// simulator. No route interception, credentials in artifacts, or staging target.
test.use({ trace: 'off', video: 'off', screenshot: 'off' });
test.setTimeout(180_000);
const phone = process.env.POS_E2E_PHONE ?? '';
const password = process.env.POS_E2E_PASSWORD ?? '';
const adminPhone = process.env.POS_E2E_ADMIN_PHONE ?? '';
const adminPassword = process.env.POS_E2E_ADMIN_PASSWORD ?? '';
async function signIn(page: Page, second = false) {
  await page.locator('input[inputmode="tel"],input[type="tel"]').first().fill(second ? adminPhone.replace(/^\+66/, '') : phone)
    .catch(() => { throw new Error('Sign-in phone field unavailable'); });
  await page.locator('input[type="password"]').first().fill(second ? adminPassword : password)
    .catch(() => { throw new Error('Sign-in password field unavailable'); });
  const response = page.waitForResponse(r => r.url().endsWith('/api/auth/sign-in') && r.request().method() === 'POST');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  expect((await response).status()).toBe(200);
}

for (const ending of ['paid', 'cancelled-then-cash'] as const) {
  test(`SCRUM-982 F&B: another account continues waiting QR, ${ending}, one sale`, async ({ page, baseURL }) => {
    if (!process.env.POS_E2E_DATABASE_URL || process.env.PAYMENTS_SIMULATOR !== 'on' || !baseURL
      || !['localhost', '127.0.0.1'].includes(new URL(baseURL).hostname)) throw new Error('Requires disposable local simulator harness');
    const admin = await request.newContext({ baseURL });
    expect((await admin.post('/api/auth/sign-in', { data: { phone: adminPhone, password: adminPassword } })).status()).toBe(200);
    const sales: string[] = [];
    page.on('response', async r => {
      if (new URL(r.url()).pathname === '/api/sales' && r.request().method() === 'POST' && r.ok()) {
        const body = await r.json(); if (body.sale?.id) sales.push(body.sale.id);
      }
    });
    try {
      await page.goto('/'); await signIn(page);
      await page.getByRole('button', { name: /Reception Till 1/ }).click();
      await expect(page.getByText('Membership Check', { exact: true })).toBeVisible();
      const me = await (await page.request.get('/api/me')).json();
      const link = await (await page.request.get('/api/me/station/link')).json();
      expect((await admin.patch(`/api/stations/${link.stationId}`, { data: { paymentRouting: { card: 'manual', qr: 'gateway' } },
        headers: { 'Idempotency-Key': crypto.randomUUID() } })).status()).toBe(200);
      // Refresh before the order so the station's route is read from the API.
      await page.reload();
      await page.getByRole('button', { name: 'F&B', exact: true }).click();
      await page.getByRole('button', { name: /No wristband.*continue as guest/ }).click();
      await page.getByPlaceholder('Search dish\u2026').fill('French Fries');
      await page.getByRole('button', { name: /French Fries/ }).click();
      await page.getByRole('dialog').getByRole('button', { name: /^Add to order/ }).click();
      await page.getByRole('button', { name: /^Charge / }).click();
      const pickup = page.getByRole('dialog', { name: 'Pick-up code', exact: true });
      // Both orders stay at the kitchen after payment. Each handover needs its own waiting number.
      const pickupNumber = ending === 'paid' ? '1' : '2';
      await pickup.getByRole('button', { name: pickupNumber, exact: true }).click();
      await pickup.getByRole('button', { name: /^Continue to payment/ }).click();
      await expect(pickup).toBeHidden();
      await page.getByRole('button', { name: /^(PromptPay|QR)/ }).click();
      const started = page.waitForResponse(r => r.url().endsWith('/api/payments/attempts') && r.request().method() === 'POST');
      await page.getByRole('button', { name: 'Show payment QR', exact: true }).click();
      const response = await started; expect(response.status()).toBe(200);
      const { attempt } = await response.json();
      expect((await admin.post(`/api/accounts/${me.account.id}/sessions/revoke`, { headers: { 'Idempotency-Key': crypto.randomUUID() } })).status()).toBe(200);
      await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible({ timeout: 30_000 });
      await signIn(page, true);
      await page.getByRole('button', { name: 'Continue this sale', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Cancel payment QR', exact: true })).toBeVisible();
      if (ending === 'paid') {
        expect((await admin.post('/api/webhooks/2c2p/simulator', { data: { attemptId: attempt.id, event: 'paid' },
          headers: { 'Idempotency-Key': crypto.randomUUID() } })).status()).toBe(200);
      } else {
        await page.getByRole('button', { name: 'Cancel payment QR', exact: true }).click();
        await page.getByRole('button', { name: /^Cash / }).click();
        await page.getByRole('button', { name: 'Record cash', exact: true }).click();
      }
      await expect(page.getByRole('heading', { name: 'Order Confirmed', exact: true })).toBeVisible({ timeout: 30_000 });
      const detail = await (await admin.get(`/api/sales/${attempt.saleId}`)).json();
      expect(detail.sale.status).toBe('finalised');
      expect([...new Set(sales)]).toEqual([attempt.saleId]);
      const paid = detail.attempts.filter((a: { status: string }) => a.status === 'approved');
      expect(paid).toHaveLength(1);
      expect(paid[0].method).toBe(ending === 'paid' ? 'qr' : 'cash');
      const history = await (await admin.get(`/api/sales?stationId=${link.stationId}&limit=100`)).json();
      expect(history.sales.find((sale: { id: string }) => sale.id === attempt.saleId)?.soldBy?.accountId).toBe(me.account.id);
      await expect(page.getByText(ending === 'paid' ? 'Thai QR / PromptPay' : 'Cash', { exact: true }).first()).toBeVisible();
    } finally {
      await page.request.post('/api/auth/sign-out');
      await admin.post('/api/auth/sign-out');
      await admin.dispose();
    }
  });
}

for (const ending of ['paid', 'cancelled', 'terminal timeout'] as const) {
  test(`SCRUM-1123 shop reload returns to the original QR, ${ending}, one receipt`, async ({ page, baseURL }, testInfo) => {
    if (!process.env.POS_E2E_DATABASE_URL || process.env.PAYMENTS_SIMULATOR !== 'on' || !baseURL
      || !['127.0.0.1', 'localhost'].includes(new URL(baseURL).hostname)) throw new Error('Requires the local simulator');
    const admin = await request.newContext({ baseURL });
    const committed = new Set<string>();
    page.on('response', async response => {
      if (new URL(response.url()).pathname === '/api/sales' && response.request().method() === 'POST' && response.ok()) {
        committed.add((await response.json()).sale.id);
      }
    });
    try {
      expect((await admin.post('/api/auth/sign-in', { data: { phone: adminPhone, password: adminPassword } })).status()).toBe(200);
      await page.goto('/'); await signIn(page);
      await page.getByRole('button', { name: /Reception Till 1/ }).click();
      await expect(page.getByText('Membership Check', { exact: true })).toBeVisible();
      const link = await (await page.request.get('/api/me/station/link')).json();
      const terminalTimeout = ending === 'terminal timeout';
      if (terminalTimeout) {
        test.setTimeout(150_000);
        const { devices } = await (await admin.get('/api/boxes/' + link.boxId + '/devices')).json();
        const terminal = devices.find((device: { label: string }) => device.label === 'EDC 3');
        expect(terminal).toBeTruthy();
        const outcome = await admin.post('/api/payments/terminal-simulator', { data: {
          action: 'terminal.outcome', deviceId: terminal.id, outcome: 'timeout',
        }, headers: { 'Idempotency-Key': crypto.randomUUID() } });
        expect(outcome.status(), await outcome.text()).toBe(200);
      }
      const qr = terminalTimeout ? 'qr_terminal' : 'gateway';
      expect((await admin.patch('/api/stations/' + link.stationId, { data: { paymentRouting: { card: 'manual', qr } },
        headers: { 'Idempotency-Key': crypto.randomUUID() } })).status()).toBe(200);
      await page.goto('/merch-station');
      await page.getByRole('button', { name: /No wristband.*continue as guest/ }).click();
      await page.getByRole('button', { name: /Grip Socks/ }).click();
      await page.getByRole('dialog', { name: /Choose size.*Grip Socks/ }).getByRole('button').filter({ has: page.getByText('M', { exact: true }) }).click();
      await page.getByRole('button', { name: /^Charge / }).click();
      await page.getByRole('button', { name: /^(PromptPay|QR)/ }).click();
      const showQr = page.getByRole('button', { name: 'Show payment QR', exact: true });
      await expect(showQr).toBeEnabled();
      const [response] = await Promise.all([
        page.waitForResponse(r => r.url().endsWith('/api/payments/attempts') && r.request().method() === 'POST'),
        showQr.click(),
      ]);
      expect(response.status()).toBe(200);
      const { attempt } = await response.json();
      await page.reload();
      if (terminalTimeout) {
        await expect(page.getByTestId('payment-stage')).toBeVisible();
        await expect.poll(async () => {
          const detail = await (await page.request.get('/api/sales/' + attempt.saleId)).json();
          return detail.attempts.find((item: { id: string }) => item.id === attempt.id)?.status;
        }, { timeout: 90_000 }).toBe('not_found');
        await expect(page.getByRole('button', { name: /^Cash / })).toBeEnabled({ timeout: 15_000 });
        const terminalAnswer = testInfo.outputPath('local-shop-terminal-answer.png');
        await page.getByTestId('payment-stage').screenshot({ path: terminalAnswer });
        await testInfo.attach('terminal answer on the recovered sale', { path: terminalAnswer, contentType: 'image/png' });
      } else {
        await expect(page.getByRole('button', { name: 'Cancel payment QR', exact: true })).toBeVisible({ timeout: 20_000 });
      }
      if (ending === 'paid') {
        expect((await admin.post('/api/webhooks/2c2p/simulator', { data: { attemptId: attempt.id, event: 'paid' },
          headers: { 'Idempotency-Key': crypto.randomUUID() } })).status()).toBe(200);
      } else {
        if (ending === 'cancelled') await page.getByRole('button', { name: 'Cancel payment QR', exact: true }).click();
        await page.getByRole('button', { name: /^Cash / }).click();
        await page.getByRole('button', { name: 'Record cash', exact: true }).click();
      }
      const confirmed = page.getByRole('status').filter({ has: page.getByRole('heading', { name: 'Shop payment confirmed' }) });
      await expect(confirmed).toBeVisible({ timeout: 30_000 });
      const proof = testInfo.outputPath('local-shop-' + ending.replace(' ', '-') + '-receipt.png');
      await confirmed.screenshot({ path: proof });
      await testInfo.attach('shop receipt', { path: proof, contentType: 'image/png' });
      expect([...committed]).toEqual([attempt.saleId]);
      const detail = await (await page.request.get('/api/sales/' + attempt.saleId)).json();
      expect(detail.sale.status).toBe('finalised');
      expect(detail.sale.receiptNumber).toBeTruthy();
      expect(detail.attempts.filter((a: { method: string }) => a.method === 'qr')).toHaveLength(1);
    } finally {
      await page.request.post('/api/auth/sign-out');
      await admin.dispose();
    }
  });
}

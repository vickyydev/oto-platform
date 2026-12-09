import { expect, test, type Page } from '@playwright/test';

async function signIn(page: Page) {
  const response = await page.request.post('/api/auth/sign-in', {
    data: { phone: process.env.POS_E2E_ADMIN_PHONE, password: process.env.POS_E2E_ADMIN_PASSWORD },
  });
  expect(response.status()).toBe(200);
  await page.goto('/');
  const picker = page.getByRole('heading', { name: 'Which station are you on?' });
  // SCRUM-1203 — the customer half starts hidden: the till's own Show button marks it landed too.
  const counter = page.getByTestId('language-choice').or(page.getByRole('button', { name: 'Show customer display', exact: true }));
  await expect.poll(async () => await picker.isVisible() || await counter.first().isVisible(), { timeout: 30_000 }).toBe(true);
  if (await picker.isVisible()) await page.getByRole('button', { name: /Reception Till 1/i }).first().click();
  await expect(counter.first()).toBeVisible({ timeout: 30_000 });
}

test.beforeEach(async ({ page, baseURL }) => {
  test.skip(!process.env.POS_E2E_DATABASE_URL || !baseURL || new URL(baseURL).hostname !== '127.0.0.1',
    'Uses an isolated suite signer and local reception station');
  await signIn(page);
});

for (const width of [1440, 390]) {
  // SCRUM-733 — the Messages tab is the till's own page now; the Inbox is one press away on it.
  test(`a ${width}px Messages tab shows the till's messages and opens a real Inbox handoff from its Inbox button`, async ({ page, baseURL }) => {
    await page.setViewportSize({ width, height: 900 });
    const origin = 'http://localhost:' + new URL(baseURL!).port;
    // Only the other web app's HTML is stood in here. Both token issuance and exchange use the local API.
    await page.context().route(origin + '/', route => route.fulfill({ contentType: 'text/html', body: '<title>Inbox destination</title>' }));
    await page.goto('/messages');
    await expect(page.getByRole('heading', { name: 'Messages', exact: true })).toBeVisible();
    await expect(page.getByPlaceholder('Search by name or phone')).toBeVisible();
    const minted = page.waitForResponse(r => new URL(r.url()).pathname === '/api/auth/handoff');
    const opened = page.waitForEvent('popup');
    await page.getByRole('button', { name: 'Open Inbox', exact: true }).click();
    expect((await minted).status()).toBe(200);
    const inbox = await opened;
    await inbox.waitForURL(u => u.origin === origin, { timeout: 15_000 });
    const fragment = new URLSearchParams(new URL(inbox.url()).hash.slice(1));
    const exchanged = await page.request.post(baseURL + '/api/auth/handoff/exchange', {
      headers: { origin }, data: { token: fragment.get('handoff') },
    });
    expect(exchanged.status()).toBe(200);
    expect(await inbox.getByRole('textbox').count()).toBe(0);
    expect(new URL(page.url()).pathname).toBe('/messages');
  });
}

test('Drop-off refuses a missing conversation, then opens only the resolved parent in Inbox', async ({ page, baseURL }) => {
  const me = await (await page.request.get('/api/me')).json();
  const catalog = await (await page.request.get('/api/public/branches/' + me.branch.code + '/catalog')).json();
  const registered = crypto.randomUUID();
  const result = await page.request.post('/api/checkin/registrations', { data: {
    id: registered, branchId: me.branch.id, stationId: me.operatorContext.stationId,
    guardianName: 'ZZ TEST Inbox guardian', guardianPhone: '09900' + String(Math.floor(10000 + Math.random() * 80000)),
    contactChannel: 'whatsapp', consentAcknowledged: true,
    acknowledgedConfirmationIds: catalog.supervision.policy.confirmations.filter((c: { required: boolean }) => c.required).map((c: { id: string }) => c.id),
    children: [{ checkinId: crypto.randomUUID(), name: 'ZZ TEST Inbox child', ageYears: 7, service: 'drop_off',
      allergies: null, foodRestrictions: null, foodProvision: { mode: 'none', paidSatang: 0 } }],
  }, headers: { 'Idempotency-Key': crypto.randomUUID() } });
  expect(result.status()).toBe(200);
  const id = crypto.randomUUID();
  let requests = 0;
  await page.route('**/api/inbox/pos-context', route => {
    expect(route.request().postDataJSON()).toEqual({ kind: 'dropoff', branchId: me.branch.id, recordId: registered });
    requests++;
    return route.fulfill(requests === 1
      ? { status: 409, json: { error: { code: 'NO_CONVERSATION', message: 'Ask the guardian to message the park first.' } } }
      : { json: { conversationId: id } });
  });
  await page.goto('/drop-off');
  const row = page.getByText('ZZ TEST Inbox child', { exact: true });
  await expect(row.first()).toBeVisible();
  await page.getByRole('button', { name: 'Message', exact: true }).click();
  const panel = page.getByRole('dialog', { name: 'Message parent', exact: true });
  await expect(panel.getByRole('alert')).toContainText('Ask the guardian to message the park first.');
  await expect(panel.getByRole('button', { name: 'Open conversation in Inbox' })).toHaveCount(0);
  await panel.getByRole('button', { name: 'Try again', exact: true }).click();
  const target = 'http://localhost:' + new URL(baseURL!).port;
  await page.context().route(target + '/', route => route.fulfill({ contentType: 'text/html', body: '<title>Inbox destination</title>' }));
  const opened = page.waitForEvent('popup');
  await panel.getByRole('button', { name: 'Open conversation in Inbox', exact: true }).click();
  const inbox = await opened;
  await inbox.waitForURL(u => u.origin === target);
  const targetPath = new URLSearchParams(new URL(inbox.url()).hash.slice(1)).get('to');
  expect(targetPath).toBe('/?c=' + id);
  expect(new URL(page.url()).pathname).toBe('/drop-off');
  await inbox.close();

  // Only received, stored image IDs can be chosen. Opening or cancelling the picker must never authorize anyone.
  const imageId = crypto.randomUUID();
  let guardianWrites = 0;
  page.on('request', r => {
    if (r.method() === 'POST' && /\/guardians$/.test(new URL(r.url()).pathname)) guardianWrites++;
  });
  await page.route('**/api/inbox/conversations/' + id + '/messages', route => route.fulfill({ json: {
    messages: [
      { id: crypto.randomUUID(), direction: 'outbound', authorKind: 'staff', mediaFileIds: [crypto.randomUUID()], redacted: false },
      { id: crypto.randomUUID(), direction: 'inbound', authorKind: 'customer', mediaFileIds: [imageId], redacted: false },
    ], olderCursor: null,
  } }));
  await page.route('**/api/files/' + imageId + '/url', route => route.fulfill({ json: {
    url: baseURL + '/local-received-pickup-photo', contentType: 'image/png',
  } }));
  await page.route('**/local-received-pickup-photo', route => route.fulfill({ contentType: 'image/png',
    body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64'),
  }));
  await panel.getByRole('button', { name: 'Add authorized pickup from an Inbox photo' }).click();
  const photos = page.getByRole('dialog', { name: 'Add pickup from an Inbox photo' });
  const buttons = photos.getByRole('button', { name: /Select received photo/ });
  await expect(buttons).toHaveCount(1);
  await buttons.click();
  await expect(photos.getByRole('button', { name: 'Save as authorized pickup' })).toBeDisabled();
  await photos.getByLabel("Pickup person's name").fill('ZZ TEST authorized adult');
  await expect(photos.getByRole('button', { name: 'Save as authorized pickup' })).toBeEnabled();
  await page.keyboard.press('Escape');
  await expect(photos).toBeHidden();
  expect(guardianWrites).toBe(0);
});

import { expect, test } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';

const allowedHosts = ['127.0.0.1', 'localhost', 'oto-pos-staging.onrender.com', 'oto-pos-web-staging.onrender.com'];
function requireBookingTestPark(baseURL?: string) {
  if (!baseURL || !allowedHosts.includes(new URL(baseURL).hostname)) throw new Error('Use the disposable local park or staging.');
}

test('a family books prepaid food for a supervised child and reviews the payment amount', async ({ page, baseURL }) => {
  test.setTimeout(150_000);
  requireBookingTestPark(baseURL);
  const proof = process.env.POS_FORMS_PROOF;
  const staging = new URL(baseURL!).hostname.endsWith('.onrender.com');
  const marker = staging ? ' ' + Date.now().toString(36) : '';
  let checkoutsStopped = 0;
  if (staging) {
    // The server creates a pending booking separately from gateway checkout.
    // Stop that second request in the browser, before any provider attempt.
    await page.route('**/api/public/bookings/*/checkout', async route => {
      checkoutsStopped++;
      await route.abort('blockedbyclient');
    });
  }
  if (proof) await mkdir(proof, { recursive: true });
  await page.goto('/book?park=hkt-central');
  await page.getByRole('button', { name: /select country code/i }).click();
  await page.getByPlaceholder(/search country/i).fill('United States');
  await page.getByRole('button', { name: /United States/ }).first().click();
  // NANP's reserved fictional block. The booking stops before any payment or notification.
  const localPart = '202' + '555' + '01' + String(Math.floor(Math.random() * 100)).padStart(2, '0');
  await page.locator('input[type=tel]').fill(localPart);
  await page.getByPlaceholder('e.g. Mali').fill('ZZ TEST Forms Guardian' + marker);
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByRole('heading', { name: '1 Hour Play' }).click();
  await page.getByRole('button', { name: 'Remove one Adults' }).click();
  await page.getByRole('button', { name: /Add to booking/i }).click();
  await page.getByPlaceholder("Child's name").fill('ZZ TEST Forms Child' + marker);
  await page.getByRole('button', { name: 'Tap to set age' }).click();
  const dialog = page.getByRole('dialog');
  for (const name of ['7', /Jan/i, '12', 'Confirm']) {
    await dialog.getByRole('button', { name, exact: typeof name === 'string' }).click();
  }
  await page.getByRole('button', { name: /accept drop-off/i }).click();
  await page.getByRole('button', { name: /continue to child details/i }).click();
  await page.getByRole('button', { name: 'Choose items' }).click();
  await expect(page.getByText(/Chang Beer|House Wine|Mojito|Gin & Tonic/i)).toHaveCount(0);
  const water = page.getByText(/^(Bottled Water|Drinking Water|Mineral Water|Water)$/i).first();
  await expect(water).toBeVisible();
  const row = water.locator('../..');
  await row.getByRole('button').last().click();
  if (proof) await row.screenshot({ path: join(proof, 'child-menu-water.png') });
  await page.getByPlaceholder('Your full name').fill('ZZ TEST Forms Guardian' + marker);
  for (const agreement of await page.getByRole('checkbox').all()) {
    if (!await agreement.isChecked() && await agreement.isEnabled()) await agreement.check();
  }
  const next = page.getByRole('button', { name: /continue to payment/i });
  const back = page.getByRole('button', { name: 'Back', exact: true }).last();
  // The first staging release contains the food fixes. The phone layout has
  // its own subsequent release and runs with the default four-size matrix.
  const widths = staging && process.env.POS_FORMS_CRITICAL_ONLY === '1' ? [] : [320, 360, 390, 414];
  for (const width of widths) {
    await page.setViewportSize({ width, height: 800 });
    await next.scrollIntoViewIfNeeded();
    for (const button of [back, next]) {
      const box = await button.boundingBox();
      expect(box).toBeTruthy();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(width);
      expect(box!.height).toBeGreaterThanOrEqual(44);
      expect(await button.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    }
    if (proof) await next.locator('..').screenshot({ path: join(proof, 'care-footer-' + width + '.png') });
  }
  await page.getByRole('button', { name: /continue to payment/i }).click();
  await page.getByRole('button', { name: /credit.+debit card/i }).click();
  const amountDue = page.getByText('Amount due', { exact: true }).locator('..');
  const visibleDueSatang = Math.round(Number((await amountDue.innerText()).replace(/[^0-9.]/g, '')) * 100);
  const amountShown = await page.getByRole('button', { name: /^Pay /i }).innerText();
  expect(visibleDueSatang).toBe(Math.round(Number(amountShown.replace(/[^0-9.]/g, '')) * 100));
  if (proof) await amountDue.screenshot({ path: join(proof, 'child-booking-amount-due.png') });
  if (proof) await page.getByRole('button', { name: /^Pay /i }).screenshot({ path: join(proof, 'child-menu-payment-total.png') });
  const created = page.waitForResponse(res => res.request().method() === 'POST' && new URL(res.url()).pathname === '/api/public/bookings');
  await page.getByRole('button', { name: /^Pay /i }).click();
  const result = await created;
  expect(result.status()).toBe(200);
  const cart = result.request().postDataJSON();
  expect(cart.lines).toHaveLength(1);
  expect(cart.lines[0].kids).toBe(1);
  expect(cart.lines[0].adults).toBe(0);
  expect(cart.displayedTotalSatang).toBe(visibleDueSatang);
  const selectedItem = cart.lines[0].supervision.foodProvision.items[0];
  expect(selectedItem.menuItemName).toMatch(/^(Bottled Water|Drinking Water|Mineral Water|Water)$/i);
  expect(selectedItem.qty).toBe(1);
  const record = await result.json();
  const food = record.lines[0].supervision.foodProvision;
  expect(food.mode).toBe('prepaid_items');
  expect(food.items).toHaveLength(1);
  expect(food.items[0].menuItemId).toMatch(/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i);
  expect(food.items[0].menuItemId).toBe(selectedItem.menuItemId);
  expect(food.items[0].unitSatang).toBe(selectedItem.unitSatang);
  expect(food.items[0].unitSatang).toBe(food.paidSatang);
  expect(record.status).toBe('pending');
  expect(record.totalSatang).toBe(visibleDueSatang);
  if (staging) {
    await expect.poll(() => checkoutsStopped).toBe(1);
    expect(new URL(page.url()).hostname).toBe(new URL(baseURL!).hostname);
    if (proof) await writeFile(join(proof, 'public-pending-booking.json'), JSON.stringify({
      park: 'hkt-central', marker: marker.trim(), status: record.status, bookingHttp: result.status(),
      bookingFingerprint: createHash('sha256').update(record.id).digest('hex').slice(0, 16),
      kids: cart.lines[0].kids, adults: cart.lines[0].adults, selectedFood: selectedItem.menuItemName,
      visibleDueSatang, totalSatang: record.totalSatang, selectedFoodQty: selectedItem.qty, foodSatang: food.paidSatang,
      checkoutRequestsStoppedBeforeNetwork: checkoutsStopped,
    }, null, 2));
  } else {
    await expect(page).toHaveURL(/hosted/);
  }
});

test('refresh restores only ticket choices in the same booking tab', async ({ page, context, baseURL }) => {
  requireBookingTestPark(baseURL);
  // A guest can start at once on a cold device while the branch prices load.
  let releaseCatalogue!: () => void;
  const catalogueGate = new Promise<void>(resolve => { releaseCatalogue = resolve; });
  await page.route('**/api/public/branches/*/catalog', async route => { await catalogueGate; await route.continue(); });
  await page.goto('/book?park=hkt-central');
  await page.getByRole('button', { name: 'Continue as guest' }).click();
  await expect(page.getByText(/Loading this park/i)).toBeVisible();
  await expect(page.getByRole('heading', { name: '1 Hour Play' })).toHaveCount(0);
  releaseCatalogue();
  await page.getByRole('heading', { name: '1 Hour Play' }).click();
  await page.getByRole('button', { name: 'Remove one Adults' }).click();
  await page.getByRole('button', { name: /add to booking/i }).click();
  await page.getByPlaceholder("Child's name").fill('ZZ TEST Private Draft');
  await expect(page.getByText(/refreshing clears them/i)).toBeVisible();
  const dialog = page.waitForEvent('dialog');
  const reload = page.reload({ waitUntil: 'domcontentloaded' });
  expect((await dialog).type()).toBe('beforeunload');
  await (await dialog).accept();
  await reload;
  await expect(page.getByText(/ticket choices from this tab/i)).toBeVisible();
  const proof = process.env.POS_FORMS_PROOF;
  if (proof) {
    await mkdir(proof, { recursive: true });
    await expect(page.getByRole('button', { name: 'Restore ticket choices' })).toBeEnabled();
    await page.getByRole('button', { name: 'Restore ticket choices' }).locator('xpath=../..').screenshot({ path: join(proof, 'public-restore-choices.png') });
  }
  const fresh = await context.newPage();
  await fresh.goto('/book?park=hkt-central');
  await expect(fresh.getByRole('button', { name: 'Continue as guest' })).toBeVisible();
  await expect(fresh.getByRole('button', { name: 'Restore ticket choices' })).toHaveCount(0);
  await fresh.close();
  await page.getByRole('button', { name: 'Restore ticket choices' }).click();
  await page.getByRole('button', { name: 'Continue as guest' }).click();
  await expect(page.getByPlaceholder("Child's name")).toHaveValue('');
  if (proof) await page.getByPlaceholder("Child's name").screenshot({ path: join(proof, 'public-restore-private-blank.png') });
  await expect(page.getByText('1 Hour Play', { exact: true })).toBeVisible();
});

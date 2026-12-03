import { expect, test } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

test('a family chooses a nonalcoholic prepaid item for a supervised child and reaches hosted payment', async ({ page, baseURL }) => {
  test.setTimeout(150_000);
  if (!baseURL || !['127.0.0.1', 'localhost', 'oto-pos-staging.onrender.com', 'oto-pos-web-staging.onrender.com'].includes(new URL(baseURL).hostname)) {
    throw new Error('This booking may run only against the disposable local park or staging.');
  }
  const proof = process.env.POS_FORMS_PROOF;
  if (proof) await mkdir(proof, { recursive: true });
  await page.goto('/book?park=hkt-central');
  await page.getByRole('button', { name: /select country code/i }).click();
  await page.getByPlaceholder(/search country/i).fill('United States');
  await page.getByRole('button', { name: /United States/ }).first().click();
  // NANP's reserved fictional block. The booking stops before any payment or notification.
  const localPart = '202' + '555' + '01' + String(Math.floor(Math.random() * 100)).padStart(2, '0');
  await page.locator('input[type=tel]').fill(localPart);
  await page.getByPlaceholder('e.g. Mali').fill('ZZ TEST Forms Guardian');
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByRole('heading', { name: '1 Hour Play' }).click();
  await page.getByRole('button', { name: 'Remove one Adults' }).click();
  await page.getByRole('button', { name: /Add to booking/i }).click();
  await page.getByPlaceholder("Child's name").fill('ZZ TEST Forms Child');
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
  await page.getByPlaceholder('Your full name').fill('ZZ TEST Forms Guardian');
  for (const agreement of await page.getByRole('checkbox').all()) {
    if (!await agreement.isChecked() && await agreement.isEnabled()) await agreement.check();
  }
  const next = page.getByRole('button', { name: /continue to payment/i });
  const back = page.getByRole('button', { name: 'Back', exact: true }).last();
  for (const width of [320, 360, 390, 414]) {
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
  if (proof) await page.getByRole('button', { name: /^Pay /i }).screenshot({ path: join(proof, 'child-menu-payment-total.png') });
  const created = page.waitForResponse(res => res.request().method() === 'POST' && new URL(res.url()).pathname === '/api/public/bookings');
  await page.getByRole('button', { name: /^Pay /i }).click();
  const result = await created;
  expect(result.status()).toBe(200);
  const record = await result.json();
  const food = record.lines[0].supervision.foodProvision;
  expect(food.mode).toBe('prepaid_items');
  expect(food.items).toHaveLength(1);
  expect(food.items[0].menuItemId).toMatch(/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i);
  expect(food.items[0].unitSatang).toBe(food.paidSatang);
  await expect(page).toHaveURL(/hosted|2c2p\.com/i);
});

test('refresh restores only ticket choices in the same booking tab', async ({ page, context, baseURL }) => {
  if (!baseURL || !['127.0.0.1', 'localhost'].includes(new URL(baseURL).hostname)) {
    throw new Error('Run this refresh check with a disposable local browser.');
  }
  await page.goto('/book?park=hkt-central');
  await page.getByRole('button', { name: 'Continue as guest' }).click();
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
  const fresh = await context.newPage();
  await fresh.goto('/book?park=hkt-central');
  await expect(fresh.getByRole('button', { name: 'Continue as guest' })).toBeVisible();
  await expect(fresh.getByRole('button', { name: 'Restore ticket choices' })).toHaveCount(0);
  await fresh.close();
  await page.getByRole('button', { name: 'Restore ticket choices' }).click();
  await page.getByRole('button', { name: 'Continue as guest' }).click();
  await expect(page.getByPlaceholder("Child's name")).toHaveValue('');
  await expect(page.getByText('1 Hour Play', { exact: true })).toBeVisible();
});

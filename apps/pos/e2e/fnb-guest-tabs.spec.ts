import { expect, test, type Page } from '@playwright/test';

test.use({ viewport: { width: 1440, height: 900 }, trace: 'off', video: 'off', screenshot: 'off' });
test.setTimeout(180_000);

async function ringUp(page: Page, pickup: string) {
  await page.getByRole('button', { name: /No wristband.*continue as guest/ }).click();
  await page.getByPlaceholder('Search dish…').fill('French Fries');
  await page.getByRole('button', { name: /French Fries/ }).first().click();
  await page.getByRole('dialog').getByRole('button', { name: /^Add to order/ }).click();
  await page.getByRole('button', { name: /^Charge ฿/ }).click();
  for (const digit of pickup) await page.getByRole('button', { name: digit, exact: true }).click();
  await page.getByRole('button', { name: /^Continue to payment/i }).click();
  await page.getByRole('button', { name: 'Pay later', exact: true }).click();
}

test('a walk-in orders twice and pays once from the till', async ({ page, baseURL }) => {
  // The normal e2e harness supplies throwaway accounts and its own local database.
  if (!baseURL || !['localhost', '127.0.0.1'].includes(new URL(baseURL).hostname) || !process.env.POS_E2E_DATABASE_URL) {
    throw new Error('Run this checkout using the isolated POS e2e harness.');
  }
  await page.goto('/');
  await page.locator('input[inputmode="tel"],input[type="tel"]').first().fill(process.env.POS_E2E_ADMIN_PHONE!.replace(/^\+66/, ''));
  await page.locator('input[type="password"]').fill(process.env.POS_E2E_ADMIN_PASSWORD!);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  const station = page.getByRole('heading', { name: 'Which station are you on?' });
  const membership = page.getByText('Membership Check', { exact: true });
  await expect.poll(async () => await station.isVisible() || await membership.isVisible()).toBe(true);
  if (await station.isVisible()) await page.getByRole('button', { name: /Reception Till 1/ }).first().click();
  await expect(membership).toBeVisible({ timeout: 30_000 });
  const config = page.waitForResponse(r => /\/branches\/[^/]+\/fnb-tabs(?:\?|$)/.test(r.url()) && r.request().method() === 'GET');
  await page.goto('/order-station');
  const url = new URL((await config).url());
  const base = url.pathname;
  const enabled = await page.request.put(base + '/settings', {
    headers: { origin: baseURL, 'idempotency-key': crypto.randomUUID() }, data: { enabled: true },
  });
  expect(enabled.status(), await enabled.text()).toBe(200);
  await page.reload();
  const panel = page.getByTestId('fnb-guest-tabs');
  const send = panel.getByRole('button', { name: 'Add to tab & send order' });
  await ringUp(page, '71');
  await panel.getByRole('button', { name: 'New tab' }).click();
  const created = page.waitForResponse(r => r.url().endsWith(base + '/orders') && r.request().method() === 'POST');
  await send.click();
  const first = await created;
  expect(first.status(), await first.text()).toBe(200);
  const { tab } = await first.json();
  const reference = 'FB-' + tab.reference;
  expect(tab.balanceSatang).toBe(9000);
  await ringUp(page, '72');
  await panel.getByRole('textbox', { name: 'Find F&B tab' }).fill(reference);
  await panel.getByRole('button', { name: new RegExp(reference) }).click();
  await expect(panel).toContainText('New balance ฿180');
  await send.click();
  await expect(panel).toHaveCount(0);
  await page.reload();
  await page.getByRole('button', { name: 'F&B tabs', exact: true }).click();
  await panel.getByRole('button', { name: new RegExp(reference) }).click();
  await expect(panel.getByText('Order 2', { exact: true })).toBeVisible();
  await panel.getByRole('button', { name: 'Settle tab' }).click();
  await panel.getByRole('button', { name: /^Cash\s*Collect/ }).click();
  const cash = panel.getByLabel('Cash received', { exact: true });
  if (await cash.count()) await cash.fill('180.00');
  const closed = page.waitForResponse(r => /\/sales\/[^/]+\/finalise$/.test(r.url()) && r.request().method() === 'POST');
  await panel.getByRole('button', { name: 'Record cash', exact: true }).click();
  const paid = await closed;
  expect(paid.status(), await paid.text()).toBe(200);
  await expect(panel.getByText(/Paid receipt/)).toBeVisible();
  await expect(panel.getByText('Balance due')).toContainText('฿0');
});

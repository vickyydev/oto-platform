import { expect, test } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

test('a switched park keeps its drawer after reload and cancelling Close Day leaves it open', async ({ page, baseURL }) => {
  test.setTimeout(120_000);
  if (!baseURL || !['localhost', '127.0.0.1'].includes(new URL(baseURL).hostname) || !process.env.POS_E2E_DATABASE_URL) {
    throw new Error('Run this test with the disposable till harness.');
  }
  let stopRequests = 0;
  page.on('request', request => {
    if (request.method() === 'POST' && request.url().endsWith('/end-of-day/close')) stopRequests++;
  });
  await page.goto('/');
  await page.locator('input[inputmode="tel"], input[type="tel"]').first().fill(process.env.POS_E2E_ADMIN_PHONE!.replace(/^\+66/, ''));
  await page.locator('input[autocomplete="current-password"]').fill(process.env.POS_E2E_ADMIN_PASSWORD!);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  const reception = page.getByRole('button', { name: /Reception Till 1/ }).first();
  await reception.click();
  const parks = await page.request.get('/api/branches');
  expect(parks.ok()).toBe(true);
  const park = (await parks.json()).branches.find((row: { name: string }) => row.name.includes('Robinson Chalong'));
  const boxes = await page.request.get(`/api/branches/${park.id}/boxes`);
  const virtual = (await boxes.json()).boxes.find((row: { role: string }) => row.role === 'virtual');
  expect(virtual).toBeTruthy();
  const stationName = 'ZZ TEST drawer replay';
  const fixture = await page.request.post(`/api/branches/${park.id}/stations`, {
    headers: { 'Idempotency-Key': crypto.randomUUID() },
    data: { name: stationName, kind: 'till', boxId: virtual.id, capabilities: ['tickets'], accessScope: 'all_staff', codePrefix: 'ZZDR', paymentRouting: { card: 'manual', qr: 'none' } },
  });
  expect(fixture.ok()).toBe(true);
  // SCRUM-1213 — the park is chosen and read in Settings → This till; picking
  // another park leaves the till for that park's station question.
  const settings = page.getByTestId('settings-window');
  const switcher = settings.getByTitle('Switch branch');
  const openThisTill = async () => {
    await page.getByRole('button', { name: /^Settings(, \d+ needs? attention)?$/ }).click();
    await settings.getByRole('tab', { name: 'This till', exact: true }).click();
  };
  const closeSettings = async () => {
    await page.keyboard.press('Escape');
    await expect(settings).toHaveCount(0);
  };
  await openThisTill();
  await switcher.click();
  await settings.getByRole('button', { name: /Robinson Chalong/ }).last().click();
  await page.getByRole('button', { name: new RegExp(stationName) }).click();
  await page.goto('/end-of-day');
  await openThisTill();
  await expect(switcher).toContainText('Robinson Chalong');
  await closeSettings();
  const count = page.getByLabel('Counted cash', { exact: true });
  const notes = page.getByPlaceholder(/Explain any discrepancy/);
  await count.fill('6000');
  await notes.fill('ZZ TEST second drawer');
  await notes.blur();
  await page.reload();
  await openThisTill();
  await expect(switcher).toContainText('Robinson Chalong');
  await closeSettings();
  await expect(count).toHaveValue('6000');
  await expect(notes).toHaveValue('ZZ TEST second drawer');
  await page.getByRole('button', { name: 'Close Day', exact: true }).click();
  const confirm = page.getByRole('alertdialog');
  await expect(confirm).toContainText('Robinson Chalong');
  await expect(confirm).toContainText('Every counter at this park');
  await expect(confirm.getByRole('button', { name: 'Confirm and stop sales' })).toBeEnabled();
  if (process.env.PARK_DAY_LOCAL_PROOF_DIR) {
    await mkdir(process.env.PARK_DAY_LOCAL_PROOF_DIR, { recursive: true });
    await confirm.screenshot({ path: join(process.env.PARK_DAY_LOCAL_PROOF_DIR, 'confirm-close.png') });
  }
  expect(stopRequests).toBe(0);
  await confirm.getByRole('button', { name: 'Cancel' }).click();
  await expect(confirm).toBeHidden();
  expect(stopRequests).toBe(0);
  await expect(count).toHaveValue('6000');
});

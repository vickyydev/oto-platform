import { afterAll, expect, it } from 'vitest';
import { startFamilyFormHarness } from './support/family-form-harness/server';

const { harness } = await startFamilyFormHarness();
afterAll(async () => harness?.close());

it('continues after the final saved child is confirmed', async () => {
  if (!harness) throw new Error('A browser is required for the child review check');
  const page = await harness.open('screen=review', { width: 768, height: 1024 });
  await page.getByRole('button', { name: 'Confirm', exact: true }).click();
  await page.getByText('Review complete').waitFor({ timeout: 1000 });
  expect(await page.getByRole('button', { name: 'Continue' }).count()).toBe(0);
  await page.close();
}, 90000);

it('accepts native keyboard input and keeps the discount window within the visible viewport', async () => {
  if (!harness) throw new Error('A browser is required for the discount window check');
  const page = await harness.open('screen=discount', { width: 768, height: 1024 });
  const input = page.getByRole('textbox', { name: 'Percent off' });
  await input.tap();
  await input.fill('15');
  expect(await input.inputValue()).toBe('15');
  await page.evaluate(() => {
    const viewport = window.visualViewport!;
    Object.defineProperty(viewport, 'height', { configurable: true, value: 480 });
    viewport.dispatchEvent(new Event('resize'));
  });
  await expect.poll(async () => {
    const rect = await page.getByRole('dialog').boundingBox();
    return !!rect && rect.y >= 0 && rect.y + rect.height <= 480;
  }).toBe(true);
  await page.close();
}, 90000);

import { afterAll, expect, it } from 'vitest';
import { startFamilyFormHarness } from './support/family-form-harness/server';

const { harness } = await startFamilyFormHarness();
afterAll(async () => harness?.close());

it.each([['Same photo', 'matches'], ['Take a new photo', 'new']])('shows the saved photo and sends %s from the returning guest form', async (label, choice) => {
  if (!harness) throw new Error('The guest photo check requires a browser');
  const page = await harness.open('screen=display&short=1&guestPhoto=1', { width: 768, height: 1024 });
  const generation = crypto.randomUUID();
  const received: string[] = [];
  await page.route('**/api/display/guest-photo**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/choice')) {
      received.push(route.request().postDataJSON().choice);
      await route.fulfill({ json: { ok: true } });
    } else if (path.endsWith('/preview')) {
      await route.fulfill({ json: { url: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aV1sAAAAASUVORK5CYII=' } });
    } else await route.fulfill({ json: { offer: { generation, choice: null } } });
  });
  await page.reload();
  const photo = page.getByTestId('guest-saved-photo');
  await photo.waitFor();
  expect(await photo.locator('img').evaluate(img => (img as HTMLImageElement).naturalWidth)).toBe(1);
  await photo.getByRole('button', { name: label, exact: true }).click();
  await expect.poll(() => received).toEqual([choice]);
  const guardianRow = page.locator('.df-review-row').filter({ has: page.getByText('Your name', { exact: true }) });
  await guardianRow.getByRole('button', { name: 'Change' }).click();
  const guardian = page.getByTestId('consent-guardian');
  await guardian.fill('ZZ TEST Updated');
  await page.getByRole('button', { name: 'Save change' }).click();
  await guardianRow.getByText('ZZ TEST Updated', { exact: true }).waitFor();
  await expect.poll(async () => JSON.parse(await page.locator('#till').innerText()).prompt.guardianName).toBe('ZZ TEST Updated');
  await page.close();
}, 60_000);

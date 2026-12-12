import { afterAll, describe, expect, it } from 'vitest';
import { startFamilyFormHarness } from './support/family-form-harness/server';

const { harness, why } = await startFamilyFormHarness();
if (!harness) console.warn('Drop-off browser check skipped:', why);
afterAll(async () => { await harness?.close(); });

describe.skipIf(!harness)('First visit on the redesigned guest form', () => {
  it.each([
    { width: 800, height: 1280 },
    { width: 1024, height: 768 },
    { width: 390, height: 844 },
  ])('keeps agreements closed and clears only the corrected warning at $width × $height', async viewport => {
    const page = await harness!.open('screen=display&keyboard=screen', viewport);
    await page.getByRole('button', { name: /3.*Agreements/ }).click();
    const nameWarning = page.getByTestId('consent-need-name');
    const parentWarning = page.getByTestId('consent-need-guardian');
    await nameWarning.waitFor();
    expect(await parentWarning.isVisible()).toBe(true);
    expect(await page.getByRole('button', { name: 'Agree to all' }).count()).toBe(0);
    await page.getByTestId('consent-child-name').click();
    const keys = page.getByTestId('screen-keyboard');
    await keys.waitFor();
    await keys.getByRole('button', { name: /^m$/i }).click();
    await nameWarning.waitFor({ state: 'detached' });
    expect(await parentWarning.isVisible()).toBe(true);
    await keys.getByRole('button', { name: /hide/i }).click();
    await page.getByTestId('consent-age').click();
    const picker = page.getByRole('dialog');
    await picker.getByRole('button', { name: /13.*17/ }).click();
    await picker.getByRole('button', { name: '17', exact: true }).click();
    expect(await page.getByTestId('consent-age').textContent()).toContain('17');
  }, 45_000);
});

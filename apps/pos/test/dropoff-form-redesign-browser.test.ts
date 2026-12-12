import { afterAll, describe, expect, it } from 'vitest';
import { startFamilyFormHarness } from './support/family-form-harness/server';

const { harness, why } = await startFamilyFormHarness();
if (!harness) console.warn('Drop-off browser check skipped:', why);
afterAll(async () => { await harness?.close(); });

describe.skipIf(!harness)('First visit on the redesigned guest form', () => {
  it('follows the nearest theme live and carries it into the age and country dialogs', async () => {
    const page = await harness!.open('screen=display&theme=dark&keyboard=screen', { width: 768, height: 1024 });
    const form = page.getByTestId('display-consent');
    const read = () => form.evaluate(element => ({
      theme: element.classList.contains('dark') ? 'dark' : 'light',
      paint: getComputedStyle(element).backgroundImage,
      height: element.getBoundingClientRect().height,
    }));
    await expect.poll(async () => (await read()).theme).toBe('dark');
    const dark = await read();
    const forward = page.getByRole('button', { name: /^Continue/ });
    expect(await forward.evaluate(element => getComputedStyle(element).backgroundImage)).toContain('linear-gradient');
    await page.getByTestId('consent-age').click();
    const age = page.getByRole('dialog', { name: 'Age in years' });
    await age.waitFor();
    expect(await age.evaluate(element => element.classList.contains('dark'))).toBe(true);
    await age.getByRole('button', { name: '6', exact: true }).click();
    await page.getByRole('button', { name: 'Select country code' }).click();
    const countries = page.getByRole('dialog');
    await countries.waitFor();
    expect(await countries.evaluate(element => element.classList.contains('dark'))).toBe(true);
    // A paired screen can switch independently of the outer page, even with a portal open.
    await form.evaluate(element => element.parentElement!.closest('.dark')!.classList.replace('dark', 'light'));
    await expect.poll(async () => (await read()).theme).toBe('light');
    await expect.poll(() => countries.evaluate(element => element.classList.contains('light'))).toBe(true);
    const light = await read();
    expect(light.paint).not.toBe(dark.paint);
    expect(light.height).toBe(dark.height);
  }, 45_000);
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

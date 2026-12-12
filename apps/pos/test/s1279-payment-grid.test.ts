import { afterAll, expect, it } from 'vitest';
import { startFamilyFormHarness } from './support/family-form-harness/server';

const { harness } = await startFamilyFormHarness();
afterAll(async () => harness?.close());

it.each([{ width: 390, height: 844 }, { width: 1024, height: 768 }])('keeps three methods together at $width px', async size => {
  if (!harness) throw new Error('A browser is required for the payment layout');
  const page = await harness.open('screen=review', size);
  await page.goto(new URL('/test/support/fnb-payment-layout/index.html', page.url()).href);
  const credit = page.getByRole('button', { name: 'Add wristband credit' });
  await credit.waitFor();
  const bands = await page.getByTestId('order-credit-bands').boundingBox();
  const cards = await Promise.all(['Cash', 'Card', 'PromptPay'].map(name =>
    page.getByRole('button', { name: new RegExp('^' + name, 'i') }).first().boundingBox()));
  expect(bands).toBeTruthy();
  for (const card of cards) {
    expect(card).toBeTruthy();
    expect(card!.y).toBe(cards[0]!.y);
    expect(card!.y).toBeGreaterThanOrEqual(bands!.y + bands!.height);
    expect(card!.x + card!.width).toBeLessThanOrEqual(size.width);
  }
  expect(cards[0]!.x).toBeLessThan(cards[1]!.x);
  expect(cards[1]!.x).toBeLessThan(cards[2]!.x);
  await page.close();
}, 90000);

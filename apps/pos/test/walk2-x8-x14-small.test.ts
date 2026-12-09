import * as React from 'react';
import path from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Browser } from '@playwright/test';
import { FnbCart } from '@/components/fnb/FnbCart';
import type { FnbOrderLine, MenuItem } from '@/types';
import { launchBrowser } from './support/splitview-harness/server';
import { startSplitFixHarness, type SplitFixHarness } from './support/splitfix-harness/server';

/**
 * WALK 2, X8 AND X14 — SMALL POINTS ON THE COUNTER'S iPad minis.
 *
 * - X8: the answer of "Print again" on Payment Successful was drawn under the
 *   last printing row, below the screen at 744: it is scrolled into view as
 *   it appears.
 * - X14: at 1024 x 690 the Golden Ticket's third choice, "Redeem a Golden
 *   Ticket", is reached in its list's own scroll; in F&B "Tap to add a note"
 *   goes once a note is saved (the note is drawn under the line).
 *
 * The screens are read under staging's taller chrome (258px: the till's
 * header with its stock and overdue banners), as the walk saw them.
 * `IPAD_SHOTS=<folder>` keeps a picture of each reading. Invented test data.
 */

const SHOTS = process.env.IPAD_SHOTS;

Object.assign(globalThis, { React });

describe('X14 — F&B: the note hint goes once a note is saved', () => {
  const item = (id: string, name: string): MenuItem => ({ id, name, price: 80, category: 'food' }) as unknown as MenuItem;
  const noop = () => undefined;
  const panel = (lines: FnbOrderLine[]) =>
    renderToStaticMarkup(React.createElement(FnbCart, {
      wristband: null, lines, total: 160, manualDiscounts: [], manualAmounts: {},
      taxBreakdown: { netSubtotal: 160, discountTotal: 0, serviceChargeTotal: 0, exclusiveTaxTotal: 0, inclusiveTaxTotal: 0, taxTotal: 0, categories: [], grandTotal: 160 },
      onChangeQty: noop, onEditLine: noop, onClear: noop, onCheckout: noop, onSwitchTab: noop,
      onAddManualDiscount: noop, onRemoveManualDiscount: noop,
    }));

  it('a line with a note shows the note, not the hint; a line without one keeps the hint', () => {
    const out = panel([
      { id: 'l-1', menuItem: item('porridge', 'ZZ TEST Porridge'), qty: 1, selectedModifiers: [], lineTotal: 80, note: 'ZZ TEST no sugar please' },
      { id: 'l-2', menuItem: item('yogurt', 'ZZ TEST Yogurt'), qty: 1, selectedModifiers: [], lineTotal: 80 },
    ]);
    expect(out).toContain('ZZ TEST no sugar please');
    expect(out.split('Tap to add a note')).toHaveLength(2);
    const porridge = out.slice(out.indexOf('ZZ TEST Porridge'), out.indexOf('ZZ TEST Yogurt'));
    expect(porridge).not.toContain('Tap to add a note');
  });
});

const { browser, why } = await launchBrowser();
if (!browser) console.warn(`walk 2 X8/X14 measurement skipped: no browser to lay the page out (${why})`);

let harness: SplitFixHarness;
beforeAll(async () => {
  if (browser) harness = await startSplitFixHarness(browser as Browser);
}, 180_000);
afterAll(async () => {
  await harness?.close();
  await browser?.close();
});

/** On screen and nothing over it at its centre. */
async function onScreen(testId: string): Promise<{ inside: boolean; uncovered: boolean; top: number; bottom: number }> {
  return harness.page.getByTestId(testId).first().evaluate((el) => {
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return {
      inside: r.top >= -0.5 && r.bottom <= window.innerHeight + 0.5,
      uncovered: hit !== null && (hit === el || el.contains(hit)),
      top: Math.round(r.top),
      bottom: Math.round(r.bottom),
    };
  });
}

describe.skipIf(!browser)('X8 — the answer of Print again is seen at 744', () => {
  for (const size of [{ width: 1133, height: 744 }, { width: 1133, height: 660 }, { width: 1024, height: 690 }]) {
    it(`confirm-print, ${size.width}x${size.height}`, async () => {
      await harness.read('screen=confirm-print&split=0&credit=0&chrome=258', size);
      const again = harness.page.getByTestId('sale-print-again-receipt');
      await again.scrollIntoViewIfNeeded();
      await again.click();
      await harness.page.getByTestId('sale-print-note').waitFor({ timeout: 10_000 });
      await harness.page.waitForTimeout(200);
      if (SHOTS) await harness.page.screenshot({ path: path.join(SHOTS, `x8-print-again-${size.width}x${size.height}.png`) });
      const note = await onScreen('sale-print-note');
      expect(note.inside, `the answer inside the window (${note.top}-${note.bottom})`).toBe(true);
      expect(note.uncovered, 'the answer uncovered').toBe(true);
    }, 120_000);
  }
});

describe.skipIf(!browser)('X14 — "Redeem a Golden Ticket" is reached at 1024 x 690', () => {
  it('golden-choice under staging\'s chrome', async () => {
    const size = { width: 1024, height: 690 };
    await harness.read('screen=golden-choice&split=0&chrome=258', size);
    const card = harness.page.getByTestId('golden-choice-entry');
    await card.evaluate((el) => el.scrollIntoView({ block: 'nearest' }));
    await harness.page.waitForTimeout(100);
    if (SHOTS) await harness.page.screenshot({ path: path.join(SHOTS, `x14-golden-choice-${size.width}x${size.height}.png`) });
    const read = await onScreen('golden-choice-entry');
    expect(read.inside, `the card inside the window (${read.top}-${read.bottom})`).toBe(true);
    expect(read.uncovered, 'the card uncovered').toBe(true);
    // The page itself never scrolls: the card is reached in its list.
    expect(await harness.page.evaluate(() => document.scrollingElement?.scrollTop ?? 0)).toBe(0);
  }, 120_000);
});

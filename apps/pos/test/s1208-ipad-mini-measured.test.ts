import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { launchBrowser } from './support/splitview-harness/server';
import { startSplitFixHarness, type SplitFixHarness } from './support/splitfix-harness/server';
import type { SplitFixReading } from './support/splitfix-harness/measure';

/**
 * SCRUM-1208 ON AN iPad mini HELD SIDEWAYS — PAYMENT SUCCESSFUL'S PRINTING ROWS.
 *
 * The counter's tills are iPad minis in landscape. There the till draws its
 * desk layout (`lib/tillChoice.ts`: 1133 and 1024 are over its 768), under the
 * till's chrome, in a window Safari's own bars make shorter still (660 and 690
 * tall). Payment Successful kept its big heading, its tall Start New Sale and a
 * bracelets card whose rows scroll inside the card: at those heights the card
 * had no room left, and the Printing rows (Child bands, Adult bands, Receipt,
 * each with "Print again"), drawn under the bracelet rows, never showed.
 *
 * `support/splitfix-harness` draws the screen with the till's own component in
 * its step-6 frame (`screen=confirm-print`, its chrome at staging's 206px) and
 * reads what the browser laid out. At each size: the first printing row's
 * state and its "Print again" on screen as the screen first stands, every
 * printing row reachable in the screen's own scroll, Start New Sale on screen,
 * and no text cut. Desktop widths (1280 and over) are held by
 * `s959-split-view-measured.test.ts`'s full-width pin, unchanged.
 *
 * `IPAD_SHOTS=<folder>` writes a picture of each reading there.
 */
const SHOTS = process.env.IPAD_SHOTS;

const IPAD_LANDSCAPE = [
  { width: 1133, height: 744 },
  { width: 1024, height: 768 },
  // Safari's address bar and tabs take their share of the screen.
  { width: 1133, height: 660 },
  { width: 1024, height: 690 },
] as const;
const IPAD_PORTRAIT_DESK = [{ width: 768, height: 1024 }] as const;

const { browser, why } = await launchBrowser();
if (!browser) console.warn(`SCRUM-1208 iPad mini measurement skipped: no browser to lay the page out (${why})`);

let harness: SplitFixHarness;
beforeAll(async () => {
  if (browser) {
    harness = await startSplitFixHarness(browser);
    await harness.page.clock.setFixedTime(new Date('2026-11-12T05:00:00Z'));
  }
}, 180_000);
afterAll(async () => {
  await harness?.close();
  await browser?.close();
});

async function readConfirm(credit: boolean, size: { width: number; height: number }): Promise<SplitFixReading> {
  const reading = await harness.read(`screen=confirm-print&split=0&credit=${credit ? 1 : 0}`, size);
  if (SHOTS) {
    await harness.page.screenshot({ path: path.join(SHOTS, `confirm-print${credit ? '-credit' : ''}-${size.width}x${size.height}.png`) });
  }
  return reading;
}

const PRINT_AGAIN = ['sale-print-again-kids_bands', 'sale-print-again-adult_bands', 'sale-print-again-receipt'] as const;

/** Each "Print again" brought into view by the screen's own scrolling, then whole on screen and clear of every clip. */
async function reachable(testId: string): Promise<boolean> {
  const button = harness.page.getByTestId(testId);
  await button.scrollIntoViewIfNeeded();
  return button.evaluate((el) => {
    const r = el.getBoundingClientRect();
    if (r.top < 0 || r.bottom > window.innerHeight || r.left < 0 || r.right > window.innerWidth) return false;
    for (let at = el.parentElement; at; at = at.parentElement) {
      const style = getComputedStyle(at);
      if (style.overflowY === 'visible' && style.overflowX === 'visible') continue;
      const box = at.getBoundingClientRect();
      if (r.top < box.top - 1 || r.bottom > box.bottom + 1 || r.left < box.left - 1 || r.right > box.right + 1) return false;
    }
    // A finger's height: about 40px.
    return r.height >= 40;
  });
}

describe.skipIf(!browser)('SCRUM-1208 on an iPad mini: Payment Successful shows its printing rows', () => {
  for (const credit of [false, true]) {
    for (const size of [...IPAD_LANDSCAPE, ...IPAD_PORTRAIT_DESK]) {
      const at = `${size.width}x${size.height}${credit ? ', with the credit column' : ''}`;
      it(`the first printing row and its Print again on screen, every row reachable, Start New Sale on screen, ${at}`, async () => {
        const r = await readConfirm(credit, size);
        expect(r.faults.filter((f) => f.kind !== 'brokenWord').map((f) => `${f.kind}: ${f.text} — ${f.detail}`)).toEqual([]);
        expect(r.textInView['Child bands'], '"Child bands" on screen as the screen first stands').toBe(true);
        const first = r.controls.find((c) => c.name === 'Bands did not come out? Print again');
        expect(first?.inView, 'the first Print again on screen as the screen first stands').toBe(true);
        expect(r.controls.find((c) => c.name === 'Start New Sale')?.inView, 'Start New Sale on screen').toBe(true);
        for (const id of PRINT_AGAIN) expect(await reachable(id), `${id} reachable`).toBe(true);
        // The page itself never scrolls sideways.
        expect(r.page.scrollWidth).toBeLessThanOrEqual(r.page.innerWidth);
      }, 120_000);
    }
  }
});

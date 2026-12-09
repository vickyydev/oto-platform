import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Browser, Page } from '@playwright/test';
import { launchBrowser, startSplitViewHarness, type SplitViewHarness } from './support/splitview-harness/server';
import { startSplitFixHarness, type SplitFixHarness } from './support/splitfix-harness/server';

/**
 * WALK 2, X9 — THE START SCREEN AND THE PAYMENT STEP ON AN iPad mini HELD SIDEWAYS.
 *
 * At 1133 x 660 (Safari's bars take their share) the Membership Check's
 * waiting block had about 100px between its heading and its row of doors and
 * showed the spinner alone; on Pay, Hold sale stood under Back and Confirm.
 * Each harness draws the till's own component in the till's frame, under
 * staging's chrome, and the browser says where things are:
 *
 * - the waiting block: at least 150px tall, with "Waiting for the customer…"
 *   on screen and uncovered;
 * - Pay: with Cash chosen, Hold sale brought into view by the step's own
 *   scroll lands clear of the foot (nothing found over it), inside the
 *   window; at 1133 x 744 it is on the first view, before a method is chosen.
 *
 * 1440 x 900 is held by `s884-split-view-measured.test.ts` and
 * `s959-split-view-measured.test.ts`, unchanged. `IPAD_SHOTS=<folder>` keeps
 * a picture of each reading.
 */
const SHOTS = process.env.IPAD_SHOTS;
const IPAD_LANDSCAPE = [
  { width: 1133, height: 744 },
  { width: 1133, height: 660 },
  { width: 1024, height: 768 },
  { width: 1024, height: 690 },
] as const;

const { browser, why } = await launchBrowser();
if (!browser) console.warn(`walk 2 X9 measurement skipped: no browser to lay the page out (${why})`);

let fix: SplitFixHarness;
let view: SplitViewHarness;
beforeAll(async () => {
  if (browser) {
    fix = await startSplitFixHarness(browser as Browser);
    view = await startSplitViewHarness(browser as Browser);
  }
}, 240_000);
afterAll(async () => {
  await fix?.close();
  await view?.close();
  await browser?.close();
});

/** Inside the window, and the browser finds the element itself (or a child) at its centre. */
async function clear(page: Page, selector: string): Promise<{ inside: boolean; uncovered: boolean; found: string; top: number; bottom: number }> {
  return page.locator(selector).first().evaluate((el) => {
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return {
      inside: r.top >= -0.5 && r.bottom <= window.innerHeight + 0.5,
      uncovered: hit !== null && (hit === el || el.contains(hit)),
      found: hit ? `<${hit.tagName.toLowerCase()}> ${(hit.textContent ?? '').trim().slice(0, 40)}` : 'nothing',
      top: Math.round(r.top),
      bottom: Math.round(r.bottom),
    };
  });
}

describe.skipIf(!browser)('X9 — Membership Check: the waiting block has room to be read', () => {
  for (const size of IPAD_LANDSCAPE) {
    it(`identify, ${size.width}x${size.height}`, async () => {
      await fix.read('screen=identify&split=0', size);
      if (SHOTS) await fix.page.screenshot({ path: path.join(SHOTS, `x9-identify-${size.width}x${size.height}.png`) });
      const height = await fix.page.locator('[data-testid="identify-scroll"]').evaluate((el) => el.getBoundingClientRect().height);
      expect(height, 'the waiting block\'s height').toBeGreaterThanOrEqual(150);
      const waiting = await clear(fix.page, 'text=Waiting for the customer…');
      expect(waiting.inside, `Waiting… inside the window (${waiting.top}-${waiting.bottom})`).toBe(true);
      expect(waiting.uncovered, `Waiting… uncovered (found ${waiting.found})`).toBe(true);
    }, 120_000);
  }
});

describe.skipIf(!browser)('X9 — Pay: Hold sale never stands under Back and Confirm', () => {
  for (const size of IPAD_LANDSCAPE) {
    it(`payment, ${size.width}x${size.height}`, async () => {
      await view.read('screen=payment&split=0', size);
      const hold = 'button:has-text("Hold sale")';
      if (size.width === 1133 && size.height === 744) {
        const first = await clear(view.page, hold);
        expect(first.inside && first.uncovered, `Hold sale on the first view (${first.top}-${first.bottom}, found ${first.found})`).toBe(true);
      }
      await view.pressAndRead('Cash');
      await view.page.locator(hold).first().evaluate((el) => el.scrollIntoView({ block: 'nearest' }));
      await view.page.waitForTimeout(100);
      if (SHOTS) await view.page.screenshot({ path: path.join(SHOTS, `x9-payment-cash-${size.width}x${size.height}.png`) });
      const after = await clear(view.page, hold);
      expect(after.inside, `Hold sale inside the window (${after.top}-${after.bottom})`).toBe(true);
      expect(after.uncovered, `Hold sale uncovered (found ${after.found})`).toBe(true);
    }, 120_000);
  }
});

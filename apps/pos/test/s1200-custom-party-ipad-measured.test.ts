import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { launchBrowser } from './support/splitview-harness/server';
import { startSplitFixHarness, type SplitFixHarness } from './support/splitfix-harness/server';

/**
 * SCRUM-1200 ON AN iPad mini HELD SIDEWAYS — THE CUSTOM PARTY'S "BUILD THE
 * PARTY" STEP AND THE PARTY PAGE'S "CHANGE LINES" WINDOW.
 *
 * The walk of 10 December found the build step's catalogue in a strip about
 * 140px tall at 1133 x 744 and about 50px at 660 (the ticket cards under Back
 * and Next), and Change lines' list of lines in a strip about 55px tall with
 * the line's controls cut off: both scrolled inside one area that the
 * catalogue's own box (up to 300px) filled first.
 *
 * Below a desk's width the builder now fills the height it is given: the guest
 * rate in one row, then the categories, the catalogue and the lines side by
 * side, each scrolling on its own. SCRUM-1218 — in the booking the lines pane
 * is gone (the order review on the right changes them) and the catalogue takes
 * its width at every size, its search and tabs above its own list. Read in the till's frame
 * (`support/splitfix-harness`, `screen=birthday-build` under the 258px of
 * chrome the walk saw, `screen=custom-lines-window`): the first ticket card and
 * the first line's price buttons on screen and uncovered, each pane at least a
 * card's height and ending above Back / Next or the window's foot. At a desk
 * (1440 x 900) the builder stands as before: the catalogue box up to 300px and
 * the lines under it.
 *
 * `IPAD_SHOTS=<folder>` writes a picture of each reading there.
 */
const SHOTS = process.env.IPAD_SHOTS;

const IPAD_LANDSCAPE = [
  { width: 1133, height: 744 },
  { width: 1133, height: 660 },
  { width: 1024, height: 768 },
  { width: 1024, height: 690 },
] as const;

const { browser, why } = await launchBrowser();
if (!browser) console.warn(`SCRUM-1200 Custom Party measurement skipped: no browser to lay the page out (${why})`);

let harness: SplitFixHarness;
beforeAll(async () => {
  if (browser) harness = await startSplitFixHarness(browser);
}, 180_000);
afterAll(async () => {
  await harness?.close();
  await browser?.close();
});

/** On screen and the element the browser finds at its centre (nothing covers it). */
async function seen(testId: string, nth = 0): Promise<{ ok: boolean; top: number; bottom: number }> {
  return harness.page.getByTestId(testId).nth(nth).evaluate((el) => {
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return { ok: r.top >= 0 && r.bottom <= window.innerHeight && hit !== null && (hit === el || el.contains(hit)), top: Math.round(r.top), bottom: Math.round(r.bottom) };
  });
}

async function box(testId: string) {
  return (await harness.page.getByTestId(testId).first().boundingBox())!;
}

describe.skipIf(!browser)('SCRUM-1200 on an iPad mini: Build the party', () => {
  for (const size of IPAD_LANDSCAPE) {
    it(`the catalogue takes the width beside the categories, above Back / Next, ${size.width}x${size.height}`, async () => {
      const r = await harness.read('screen=birthday-build&split=0', size);
      if (SHOTS) await harness.page.screenshot({ path: path.join(SHOTS, `birthday-build-${size.width}x${size.height}.png`) });
      expect(r.page.scrollWidth).toBeLessThanOrEqual(r.page.innerWidth);
      // Every category's name whole (at 124px "Decoration" and "Reservations" ended in an ellipsis).
      const cut = await harness.page.getByTestId('custom-categories').locator('span.truncate').evaluateAll((spans) =>
        spans.filter((s) => s.scrollWidth > s.clientWidth + 1).map((s) => s.textContent));
      expect(cut, 'category names cut').toEqual([]);
      const buttons = await box('birthday-buttons');
      const build = await box('birthday-build');
      const items = await box('custom-items');
      // SCRUM-1218 — no third pane: the party's lines change in the order review on the right.
      expect(await harness.page.getByTestId('custom-lines').count(), 'no lines pane in the build step').toBe(0);
      expect(items.y + items.height, 'the catalogue ends above Back / Next').toBeLessThanOrEqual(buttons.y + 1);
      expect(items.x + items.width, 'the catalogue takes the width that is left').toBeGreaterThanOrEqual(build.x + build.width - 4);
      // The room that is there: under the walk's 258px of chrome, 1133 x 660 leaves a short pane
      // (the walk saw 50px of catalogue and the cards under the buttons).
      expect(items.height, 'the catalogue its own room').toBeGreaterThanOrEqual(90);
      await harness.page.getByTestId('custom-ticket').first().scrollIntoViewIfNeeded();
      const b = await seen('custom-ticket');
      expect(b.ok, `the first ticket card on screen and uncovered (top ${b.top}, bottom ${b.bottom})`).toBe(true);
      expect(b.bottom, 'the first ticket card above Back / Next').toBeLessThanOrEqual(buttons.y + 1);
      // The Shop's search and its three tabs stand above its list, on screen.
      await harness.page.getByTestId('custom-category-shop').click();
      for (const id of ['custom-search', 'custom-shop-tabs']) {
        const s = await seen(id);
        expect(s.ok, `${id} on screen and uncovered (top ${s.top}, bottom ${s.bottom})`).toBe(true);
        expect(s.bottom, `${id} above Back / Next`).toBeLessThanOrEqual(buttons.y + 1);
      }
      expect(await harness.page.evaluate(() => document.scrollingElement?.scrollTop ?? 0), 'the page itself never scrolls').toBe(0);
    }, 120_000);
  }

  it('at a desk (1440 x 900) the catalogue fills beside the categories, two ticket cards a row', async () => {
    await harness.read('screen=birthday-build&split=0', { width: 1440, height: 900 });
    if (SHOTS) await harness.page.screenshot({ path: path.join(SHOTS, 'birthday-build-1440x900.png') });
    const buttons = await box('birthday-buttons');
    const items = await box('custom-items');
    expect(await harness.page.getByTestId('custom-lines').count(), 'no lines pane in the build step').toBe(0);
    expect(items.height).toBeGreaterThanOrEqual(180);
    expect(items.y + items.height, 'the catalogue ends above Back / Next').toBeLessThanOrEqual(buttons.y + 1);
    const cols = await harness.page.getByTestId('custom-ticket').first().evaluate((el) => getComputedStyle(el.parentElement!).gridTemplateColumns.split(' ').length);
    expect(cols, 'two ticket cards a row').toBe(2);
  }, 120_000);
});

describe.skipIf(!browser)('SCRUM-1200 on an iPad mini: Change lines', () => {
  for (const size of IPAD_LANDSCAPE) {
    it(`the lines list has its room and the first line's controls are on screen, ${size.width}x${size.height}`, async () => {
      await harness.read('screen=custom-lines-window&split=0', size);
      await harness.page.getByTestId('custom-line').first().waitFor({ timeout: 10_000 });
      if (SHOTS) await harness.page.screenshot({ path: path.join(SHOTS, `custom-lines-window-${size.width}x${size.height}.png`) });
      const save = await box('custom-lines-save');
      const lines = await box('custom-lines');
      const items = await box('custom-items');
      expect(lines.height, 'the lines at least a line tall').toBeGreaterThanOrEqual(150);
      expect(items.height, 'the catalogue at least a card tall').toBeGreaterThanOrEqual(150);
      expect(lines.y + lines.height, 'the lines end above the window foot').toBeLessThanOrEqual(save.y);
      for (const id of ['custom-line-catalogue', 'custom-line-agreed', 'custom-line-free']) {
        const b = await seen(id);
        expect(b.ok, `${id} on the first line on screen and uncovered (top ${b.top}, bottom ${b.bottom})`).toBe(true);
      }
      const save2 = await seen('custom-lines-save');
      expect(save2.ok, 'Save lines on screen').toBe(true);
    }, 120_000);
  }
});

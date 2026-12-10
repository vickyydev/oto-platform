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

/**
 * SCRUM-1203 — Park Admission and the Campaigns door at the counter's sizes,
 * in the till's frame (the screen beside the 360px order column): every text
 * whole, the main button reachable in the screen's own scroll, no page wider
 * than the window.
 */
const DOOR_SCREENS: { screen: string; main: RegExp | null }[] = [
  // The three buttons under Park Admission: Campaigns is the last.
  { screen: 'identify', main: /^Campaigns/ },
  { screen: 'campaign-list', main: null },
  { screen: 'campaign-group', main: /^Confirm and take payment$/ },
  // The third choice, "Redeem a Golden Ticket", reachable and whole.
  { screen: 'golden-choice', main: /^Redeem a Golden Ticket/ },
  { screen: 'golden-entry', main: /^Ring up the Golden Ticket$/ },
  { screen: 'golden-sell-now', main: /^Ring up the Golden Ticket ฿1,500$/ },
];

describe.skipIf(!browser)('SCRUM-1203 on an iPad mini: Park Admission and the Campaigns door', () => {
  for (const { screen, main } of DOOR_SCREENS) {
    for (const size of IPAD_LANDSCAPE) {
      it(`${screen}, ${size.width}x${size.height}`, async () => {
        const r = await harness.read(`screen=${screen}&split=0`, size);
        if (SHOTS) await harness.page.screenshot({ path: path.join(SHOTS, `${screen}-${size.width}x${size.height}.png`) });
        expect(r.faults.filter((f) => f.kind !== 'brokenWord').map((f) => `${f.kind}: ${f.text} — ${f.detail}`)).toEqual([]);
        expect(r.page.scrollWidth).toBeLessThanOrEqual(r.page.innerWidth);
        if (main) {
          const button = harness.page.getByRole('button', { name: main });
          await button.scrollIntoViewIfNeeded({ timeout: 5_000 });
          const box = (await button.boundingBox())!;
          expect(box.y + box.height, `${main} inside the window`).toBeLessThanOrEqual(size.height);
          expect(box.height, `${main} a finger's height`).toBeGreaterThanOrEqual(40);
        }
      }, 120_000);
    }
  }
});

/**
 * SCRUM-1200 — the birthday booking's 30-day calendar in the flow's frame:
 * every day's cell whole and inside the column, the page no wider than the
 * window, Next on screen.
 */
describe.skipIf(!browser)('SCRUM-1200 on an iPad mini: the birthday booking calendar', () => {
  for (const size of IPAD_LANDSCAPE) {
    it(`birthday-when, ${size.width}x${size.height}`, async () => {
      const r = await harness.read('screen=birthday-when&split=0', size);
      if (SHOTS) await harness.page.screenshot({ path: path.join(SHOTS, `birthday-when-${size.width}x${size.height}.png`) });
      // A day's party lines end in an ellipsis by design (`truncate`, the whole line on hover).
      const partyLine = /^\d\d:\d\d · /;
      expect(r.faults.filter((f) => f.kind !== 'brokenWord' && !partyLine.test(f.text)).map((f) => `${f.kind}: ${f.text} — ${f.detail}`)).toEqual([]);
      expect(r.page.scrollWidth).toBeLessThanOrEqual(r.page.innerWidth);
      expect(r.rightmost).toBeLessThanOrEqual(r.region.right + 1);
      // Next stands under the scrolling step area, outside the region read.
      const next = (await harness.page.getByRole('button', { name: 'Next', exact: true }).boundingBox())!;
      expect(next.y + next.height, 'Next on screen').toBeLessThanOrEqual(size.height);
      // SCRUM-1218 — on the counter's iPad mini (1133 wide) the day panel (the day's parties and start
      // times) stands beside the calendar; at 1024 the calendar's cells need the width and it stays under.
      const calendar = (await harness.page.getByTestId('party-calendar').boundingBox())!;
      const day = (await harness.page.getByTestId('birthday-day-panel').boundingBox())!;
      if (size.width >= 1100) {
        expect(day.x, 'the day panel right of the calendar').toBeGreaterThanOrEqual(calendar.x + calendar.width);
        expect(day.y, 'the day panel level with the calendar').toBeLessThan(calendar.y + 40);
      } else {
        expect(day.y, 'the day panel under the calendar').toBeGreaterThanOrEqual(calendar.y + calendar.height);
      }
    }, 120_000);
  }
});

/**
 * SCRUM-1203 — Redeem with everything open: "An older paper ticket", "Child
 * left with us", the age picker with an age that needs the Nanny Service, and
 * the collected tick. Each reachable in the screen's scroll, whole, and the
 * Ring up button on screen.
 */
describe.skipIf(!browser)('SCRUM-1203 on an iPad mini: Redeem a Golden Ticket with its age picker and collected tick', () => {
  for (const size of IPAD_LANDSCAPE) {
    it(`golden-entry opened, ${size.width}x${size.height}`, async () => {
      await harness.read('screen=golden-entry&split=0', size);
      const page = harness.page;
      await page.getByText('An older paper ticket', { exact: false }).first().click();
      await page.getByTestId('golden-option-child_dropoff').click();
      await page.getByLabel("Child's age").selectOption('2');
      const tick = page.getByTestId('voucher-collected-tick');
      await tick.scrollIntoViewIfNeeded({ timeout: 5_000 });
      await tick.check();
      const r = await page.evaluate(() => window.__readSplitFix!());
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `golden-entry-open-${size.width}x${size.height}.png`) });
      expect(r.faults.filter((f) => f.kind !== 'brokenWord').map((f) => `${f.kind}: ${f.text} — ${f.detail}`)).toEqual([]);
      for (const testId of ['golden-nanny-notice', 'voucher-collected-tick']) {
        const el = page.getByTestId(testId);
        await el.scrollIntoViewIfNeeded({ timeout: 5_000 });
        const box = (await el.boundingBox())!;
        expect(box.y + box.height, `${testId} inside the window`).toBeLessThanOrEqual(size.height);
      }
      const ring = (await page.getByTestId('golden-confirm').boundingBox())!;
      expect(ring.y + ring.height, 'Ring up on screen').toBeLessThanOrEqual(size.height);
      expect(await page.getByTestId('golden-confirm').isEnabled()).toBe(true);
    }, 120_000);
  }
});

/**
 * SCRUM-1203 — Redeem by code: once Check answers, the answer and the two
 * choices are on screen in the strip above Ring up (each the element the
 * browser finds at its centre), Ring up on screen too. At 1133 x 744 the
 * answer and both cards waited below a strip 201px tall.
 */
describe.skipIf(!browser)('SCRUM-1203 on an iPad mini: the Golden Ticket code checked, its choices in view', () => {
  for (const size of IPAD_LANDSCAPE) {
    it(`golden-entry code checked, ${size.width}x${size.height}`, async () => {
      await harness.read('screen=golden-entry&split=0', size);
      const page = harness.page;
      await page.getByTestId('golden-kind-code').click();
      await page.getByLabel('Golden Ticket code').fill('ZZTESTGOLD1');
      await page.getByTestId('golden-code-check').click();
      await page.getByTestId('golden-code-ok').waitFor({ timeout: 10_000 });
      // The scroll into view runs once the answer is drawn.
      await page.waitForTimeout(300);
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `golden-entry-code-checked-${size.width}x${size.height}.png`) });
      for (const testId of ['golden-code-ok', 'golden-option-child_adult', 'golden-option-child_dropoff', 'golden-confirm']) {
        const seen = await page.getByTestId(testId).evaluate((el) => {
          const r = el.getBoundingClientRect();
          // Ring up is disabled until a choice is made, and a disabled button takes no pointer: read as drawn.
          const style = (el as HTMLElement).style;
          const before = style.pointerEvents;
          style.pointerEvents = 'auto';
          const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          style.pointerEvents = before;
          return r.top >= 0 && r.bottom <= window.innerHeight && hit !== null && (hit === el || el.contains(hit));
        });
        expect(seen, `${testId} on screen and uncovered`).toBe(true);
      }
    }, 120_000);
  }
});

describe.skipIf(!browser)('SCRUM-1203 at a desk (1280 and wider): the Golden Ticket choices stand as before', () => {
  for (const size of [{ width: 1280, height: 800 }, { width: 1440, height: 900 }]) {
    it(`two cards a row, nothing scrolling, ${size.width}x${size.height}`, async () => {
      await harness.read('screen=golden-choice&split=0', size);
      const grid = await harness.page.getByTestId('golden-choice-sell').evaluate((card) => {
        const style = getComputedStyle(card.parentElement!);
        return { columns: style.gridTemplateColumns.split(' ').length, overflowY: style.overflowY };
      });
      expect(grid).toEqual({ columns: 2, overflowY: 'visible' });
    }, 120_000);
  }
});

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

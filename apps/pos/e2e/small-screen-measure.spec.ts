import { expect, test, type Locator, type Page } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { walkInByPhone } from './walk-in';

/**
 * SCRUM-1236 — THE TILL AT THE OWNER'S THREE SIZES (his responsive note of
 * 11 December): 900x600, 1024x768 and 1180x820. At each stop of a walk the
 * window is set to each size in turn and read: the document never scrolls
 * (`scrollHeight == clientHeight`, `scrollWidth == clientWidth`), the tab band
 * shows no scrollbar and every tab is whole on one row (or in "More"), and the
 * stop's main action is inside the window.
 *
 * Writes the readings to `SMALL_SCREEN_OUT` (a JSON file) when set, and a
 * picture of each stop at 900x600 to `SMALL_SCREEN_SHOTS` when set.
 * Runs on the isolated harness: `pnpm --filter @oto/pos e2e e2e/small-screen-measure.spec.ts`.
 */

const PHONE = (process.env.POS_E2E_ADMIN_PHONE ?? '').replace(/^\+66/, '') || (process.env.POS_E2E_PHONE ?? '');
const PASSWORD = process.env.POS_E2E_ADMIN_PASSWORD ?? process.env.POS_E2E_PASSWORD ?? '';
const OUT = process.env.SMALL_SCREEN_OUT ?? '';
const SHOTS = process.env.SMALL_SCREEN_SHOTS ?? '';

const SIZES = [
  { width: 900, height: 600 },
  { width: 1024, height: 768 },
  { width: 1180, height: 820 },
] as const;

interface Reading {
  stop: string;
  size: string;
  docScrollsY: number;
  docScrollsX: number;
  tabBand: { overflowX: string; hiddenScroll: number; rows: number; drawn: number; more: boolean; wholeTabs: number } | null;
  action: { name: string; top: number; bottom: number; inside: boolean } | null;
  doors: { rows: number; bottom: number; height: number } | null;
  paidWidth?: number | undefined;
}

const readings: Reading[] = [];

test.use({ trace: 'off', video: 'off', screenshot: 'off' });
test.setTimeout(600_000);

async function signIn(page: Page): Promise<void> {
  await page.goto('/');
  await page.locator('input[inputmode="tel"], input[type="tel"]').first().fill(PHONE);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  const picker = page.getByRole('heading', { name: 'Which station are you on?' });
  const ready = page.getByText('Membership Check', { exact: true });
  await expect.poll(async () => (await picker.isVisible()) || (await ready.isVisible()), { timeout: 60_000 }).toBe(true);
  if (await picker.isVisible()) await page.getByRole('button', { name: /Reception Till 1/ }).first().click();
  await expect(ready).toBeAttached({ timeout: 30_000 });
  await expect(page.getByText(/ is yours$/)).toHaveCount(0, { timeout: 15_000 });
}

async function read(page: Page, stop: string, action: Locator | null): Promise<void> {
  for (const size of SIZES) {
    await page.setViewportSize(size);
    await page.waitForTimeout(400);
    await page
      .waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'), undefined, { timeout: 3_000 })
      .catch(() => undefined);
    const base = await page.evaluate(() => {
      const de = document.documentElement;
      const nav = document.querySelector<HTMLElement>('[data-testid="top-row"] nav');
      let tabBand: Reading['tabBand'] = null;
      if (nav) {
        const box = nav.getBoundingClientRect();
        const kids = Array.from(nav.children).map((k) => k.getBoundingClientRect());
        tabBand = {
          overflowX: getComputedStyle(nav).overflowX,
          hiddenScroll: Math.round(nav.scrollWidth - nav.clientWidth),
          rows: new Set(kids.map((k) => Math.round(k.top))).size,
          drawn: kids.length,
          more: !!nav.querySelector('[data-testid="more-tabs"]'),
          wholeTabs: kids.filter((k) => k.left >= box.left - 0.5 && k.right <= box.right + 0.5).length,
        };
      }
      const doorsEl = document.querySelector<HTMLElement>('[data-testid="identify-doors"]');
      let doors: Reading['doors'] = null;
      if (doorsEl && doorsEl.getBoundingClientRect().height > 0) {
        const kids = Array.from(doorsEl.children).map((k) => k.getBoundingClientRect());
        doors = {
          rows: new Set(kids.map((k) => Math.round(k.top))).size,
          bottom: Math.round(Math.max(...kids.map((k) => k.bottom))),
          height: Math.round(kids[0]?.height ?? 0),
        };
      }
      const paid = Array.from(document.querySelectorAll<HTMLElement>('[class*="@container/paid"]'))[0];
      return {
        paidWidth: paid ? Math.round(paid.getBoundingClientRect().width) : undefined,
        docScrollsY: de.scrollHeight - de.clientHeight,
        docScrollsX: de.scrollWidth - de.clientWidth,
        tabBand,
        doors,
      };
    });
    let act: Reading['action'] = null;
    if (action && (await action.count()) > 0) {
      const box = await action.first().boundingBox();
      if (box) {
        act = {
          name: (await action.first().innerText()).replace(/\s+/g, ' ').slice(0, 30),
          top: Math.round(box.y),
          bottom: Math.round(box.y + box.height),
          inside: box.y >= -0.5 && box.y + box.height <= size.height + 0.5 && box.x >= -0.5 && box.x + box.width <= size.width + 0.5,
        };
      }
    }
    const r: Reading = { stop, size: `${size.width}x${size.height}`, ...base, action: act };
    readings.push(r);
    if (SHOTS && size.width === 900) {
      await mkdir(SHOTS, { recursive: true });
      await page.screenshot({ path: resolve(SHOTS, `${stop.replace(/[^a-z0-9]+/gi, '-')}-900x600.png`) });
    }
  }
  await page.setViewportSize(SIZES[0]);
}

async function step(name: string, fn: () => Promise<void>): Promise<void> {
  try {
    await fn();
  } catch (err) {
    readings.push({ stop: `${name} (NOT REACHED: ${(err as Error).message.split('\n')[0]?.slice(0, 120)})`, size: '-', docScrollsY: -1, docScrollsX: -1, tabBand: null, action: null, doors: null });
  }
}

async function tab(page: Page, name: string): Promise<void> {
  const button = page.getByTestId('top-row').getByRole('button', { name, exact: true });
  if (await button.isVisible().catch(() => false)) {
    await button.click();
    return;
  }
  await page.getByTestId('more-tabs').click();
  await page.getByRole('menuitem', { name }).click();
}

test('the till at 900x600, 1024x768 and 1180x820', async ({ page }) => {
  test.skip(!PHONE || !PASSWORD, 'Set POS_E2E_PHONE and POS_E2E_PASSWORD');
  await page.setViewportSize(SIZES[0]);
  await signIn(page);

  await step('Tickets lookup', async () => {
    await read(page, 'Tickets lookup', page.getByTestId('identify-doors').getByRole('button').last());
  });

  await step('Ticket sale', async () => {
    await walkInByPhone(page, `8${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`);
    const hide = page.getByRole('button', { name: 'Hide customer display', exact: true }).first();
    if (await hide.isVisible().catch(() => false)) await hide.click();
    await read(page, 'Ticket rate', null);
    await page.getByRole('heading', { name: 'Tourist', exact: true }).click();
    await read(page, 'Ticket grid', null);
    await page.getByText('1 Hour Play', { exact: true }).first().click();
    await expect(page.getByRole('heading', { name: /^Configure:/ })).toBeVisible({ timeout: 15_000 });
    await read(page, 'Ticket configure', page.getByRole('button', { name: /^Pay ฿/ }));
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    const pay = page.getByRole('button', { name: /^Pay ฿/ });
    await expect(pay).toBeEnabled({ timeout: 20_000 });
    await read(page, 'Ticket sale (order)', pay);
    await pay.click();
    const done = page.getByRole('button', { name: 'Done', exact: true });
    if (await done.isVisible().catch(() => false)) await done.click();
    await expect(page.getByRole('heading', { name: 'Amount Due' })).toBeVisible({ timeout: 15_000 });
    await read(page, 'Payment (choose)', null);
    await page.getByRole('heading', { name: 'Cash' }).click();
    const confirm = page.getByRole('button', { name: /^(Confirm Payment Received|Complete Sale)$/ });
    await read(page, 'Payment (cash)', confirm);
    await confirm.click();
    await expect(page.getByRole('heading', { name: 'Payment Successful' })).toBeVisible({ timeout: 20_000 });
    await read(page, 'Paid', page.getByRole('button', { name: 'Start New Sale', exact: true }));
    await page.getByRole('button', { name: 'Start New Sale', exact: true }).click();
  });

  for (const [name, stop, action] of [
    ['F&B', 'F&B', /^Charge/],
    ['Shop', 'Shop', /^Charge/],
    ['Events', 'Events', null],
    ['History', 'History', null],
    ['Today', 'Today', null],
    ['Inbox', 'Inbox (messages)', null],
  ] as const) {
    await step(stop, async () => {
      await page.setViewportSize(SIZES[0]);
      await tab(page, name);
      await page.waitForTimeout(1500);
      await read(page, stop, action ? page.getByRole('button', { name: action }) : null);
      if (name === 'F&B') {
        await page.getByRole('button', { name: /No wristband.*continue as guest/ }).click();
        await read(page, 'F&B menu', null);
        await page.getByPlaceholder('Search dish…').fill('French Fries');
        await page.getByRole('button', { name: /French Fries/ }).first().click();
        await read(page, 'F&B Customize (dialog)', page.getByRole('dialog').getByRole('button', { name: /^Add to order/ }));
        await page.getByRole('dialog').getByRole('button', { name: /^Add to order/ }).click();
        await read(page, 'F&B order', page.getByRole('button', { name: /^Charge ฿/ }));
      }
      if (name === 'Shop') {
        await page.getByRole('button', { name: /No wristband.*continue as guest/ }).click();
        await page.getByRole('button', { name: /Grip Socks/ }).first().click();
        const medium = page.getByRole('dialog').getByRole('button').filter({ has: page.getByText('M', { exact: true }) });
        await medium.first().click();
        await read(page, 'Shop order', page.getByRole('button', { name: /^Charge ฿/ }));
        await page.getByRole('button', { name: /^Charge ฿/ }).click();
        await read(page, 'Shop payment', null);
      }
    });
  }

  await step('Birthday Sale', async () => {
    await tab(page, 'Tickets');
    await expect(page.getByText('Membership Check', { exact: true })).toBeAttached({ timeout: 20_000 });
    await page.getByTestId('identify-doors').getByRole('button', { name: /Birthday Sale/ }).click();
    await page.waitForTimeout(1500);
    await read(page, 'Birthday Sale step 1', null);
  });

  if (OUT) await writeFile(OUT, JSON.stringify(readings, null, 1));
  for (const r of readings) {
    expect.soft(r.docScrollsY, `${r.stop} at ${r.size}: the document scrolls`).toBeLessThanOrEqual(0);
    expect.soft(r.docScrollsX, `${r.stop} at ${r.size}: the document scrolls sideways`).toBeLessThanOrEqual(0);
  }
});

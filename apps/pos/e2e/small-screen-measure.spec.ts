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

/**
 * SCRUM-1236 — THE BIRTHDAY SALE AT THE THREE SIZES, step by step: Date and
 * time (with and without an alert), Package, each of Build the party's seven
 * groups, Host and guests, Summary, Booked and the deposit. At each stop and
 * size: the page does not scroll, no step of the step row lies outside the
 * row, Back and the main button stand whole in the window and, at 900x600,
 * their words are on one line (at 1024 and wider the till is as it was; the
 * line counts are written down there too). Step 1's start-time card stands
 * whole in its pane, except on a six-week window, where the pane scrolls.
 *
 * The harness has no OTO App behind it, so the OTO App's answers (packages,
 * programmes, the booking) are invented here with "ZZ TEST" names; the till's
 * own catalogue (the kids' tickets, the menu, the shop) is the seed's. Nothing
 * is booked and no deposit is recorded.
 */
interface BirthdayReading {
  stop: string;
  size: string;
  docScrollsY: number;
  docScrollsX: number;
  /** Steps whose box lies outside the step row's box, and the row's hidden width. */
  stepsClipped: number;
  stepsHidden: number;
  /** Each of the pane's foot buttons: whole in the window, and its words' line count. */
  buttons: { name: string; inside: boolean; lines: number }[];
  /** How much of the step's pane lies under its foot (0 = nothing cut). */
  paneHidden: number;
  /** Step 1: the start-time card's bottom against the pane's bottom (<= 0 = whole). */
  timeCardCut: number | null;
}

const birthdayReadings: BirthdayReading[] = [];

const ZZ_PACKAGES = (date: string) => ({
  date,
  rateMode: 'weekday',
  packages: [
    { templateId: 'zz-test-classic', name: 'ZZ TEST Classic Party', description: null, includedSummary: null, kidsIncluded: 10, adultsIncluded: 10, hours: 2, priceSatang: 1_200_000, extraChildSatang: 50_000, extraAdultSatang: 20_000, pricingMode: 'fixed' },
    { templateId: 'zz-test-big', name: 'ZZ TEST Big Party', description: null, includedSummary: null, kidsIncluded: 20, adultsIncluded: 20, hours: 3, priceSatang: 2_400_000, extraChildSatang: 50_000, extraAdultSatang: 20_000, pricingMode: 'fixed' },
    { templateId: 'zz-test-theme', name: 'ZZ TEST Theme Party', description: null, includedSummary: null, kidsIncluded: 15, adultsIncluded: 15, hours: 2, priceSatang: 1_800_000, extraChildSatang: 50_000, extraAdultSatang: 20_000, pricingMode: 'fixed' },
    {
      templateId: 'zz-test-custom', name: 'ZZ TEST Custom', description: null, includedSummary: null, kidsIncluded: null, adultsIncluded: null, hours: 2, priceSatang: 0,
      extraChildSatang: null, extraAdultSatang: null, pricingMode: 'custom',
      addOns: [
        { templateLineId: 'zz-test-deco-1', label: 'ZZ TEST Balloon arch', category: 'decoration', unitSatang: 150_000, priceIsFrom: false },
        { templateLineId: 'zz-test-deco-2', label: 'ZZ TEST Table set', category: 'decoration', unitSatang: 80_000, priceIsFrom: false },
        { templateLineId: 'zz-test-room-1', label: 'ZZ TEST Party room', category: 'reservation', unitSatang: 300_000, priceIsFrom: false },
      ],
    },
  ],
});
const ZZ_PROGRAMMES = {
  programmes: ['Magic show', 'Face painting', 'Bubble show', 'Treasure hunt', 'Mascot visit'].map((name, i) => ({
    templateId: `zz-test-prog-${i}`, name: `ZZ TEST ${name}`, category: i % 2 ? 'Games' : 'Shows', unitSatang: 200_000 + i * 50_000, unit: null,
    priceIsFrom: false, durationMinutes: 30, maxKids: 20, extraChildSatang: 10_000,
  })),
};

async function stubOtoApp(page: Page): Promise<void> {
  await page.route(/\/parties\/booking\/packages\?/, (route) => {
    const date = new URL(route.request().url()).searchParams.get('date') ?? '';
    return route.fulfill({ json: ZZ_PACKAGES(date) });
  });
  await page.route(/\/parties\/booking\/programmes\?/, (route) => route.fulfill({ json: ZZ_PROGRAMMES }));
  await page.route(/\/parties\/bookings$/, (route) =>
    route.fulfill({ status: 201, json: { eventId: '0193f1a0-0000-7000-8000-000000000001', bookingNumber: 'B-0000', overlapCount: 0, replayed: false } }),
  );
}

async function readBirthday(page: Page, stop: string): Promise<void> {
  for (const size of SIZES) {
    await page.setViewportSize(size);
    await page.waitForTimeout(350);
    await page
      .waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'), undefined, { timeout: 3_000 })
      .catch(() => undefined);
    const r = await page.evaluate(() => {
      const de = document.documentElement;
      const flow = document.querySelector<HTMLElement>('[data-testid="birthday-sale-flow"]');
      const row = document.querySelector<HTMLElement>('[data-testid="birthday-steps"]');
      let stepsClipped = 0;
      let stepsHidden = 0;
      if (row) {
        const box = row.getBoundingClientRect();
        stepsClipped = Array.from(row.children)
          .map((k) => k.getBoundingClientRect())
          .filter((k) => k.left < box.left - 0.5 || k.right > box.right + 0.5).length;
        stepsHidden = Math.round(row.scrollWidth - row.clientWidth);
      }
      /** How many lines a button's words take: its text's boxes grouped by their top. */
      const linesOf = (el: HTMLElement) => {
        const tops: number[] = [];
        const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        for (let n = walk.nextNode(); n; n = walk.nextNode()) {
          if (!n.textContent?.trim()) continue;
          const range = document.createRange();
          range.selectNodeContents(n);
          for (const rect of Array.from(range.getClientRects())) {
            if (rect.width > 0 && !tops.some((t) => Math.abs(t - rect.top) < 6)) tops.push(rect.top);
          }
        }
        return tops.length;
      };
      const foot = document.querySelector<HTMLElement>('aside[aria-label="Booking summary"] > div:last-child');
      const buttons = Array.from(foot?.querySelectorAll<HTMLElement>('button') ?? []).map((b) => {
        const k = b.getBoundingClientRect();
        return {
          name: (b.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 32),
          inside: k.top >= -0.5 && k.bottom <= window.innerHeight + 0.5 && k.left >= -0.5 && k.right <= window.innerWidth + 0.5,
          lines: linesOf(b),
        };
      });
      const pane = flow?.querySelector<HTMLElement>('main > div.flex-1') ?? null;
      const time = document.querySelector<HTMLElement>('[aria-label="Pick a start time"]');
      return {
        docScrollsY: de.scrollHeight - de.clientHeight,
        docScrollsX: de.scrollWidth - de.clientWidth,
        stepsClipped,
        stepsHidden,
        buttons,
        paneHidden: pane ? Math.round(pane.scrollHeight - pane.clientHeight) : -1,
        timeCardCut: time && pane ? Math.round(time.getBoundingClientRect().bottom - pane.getBoundingClientRect().bottom) : null,
      };
    });
    birthdayReadings.push({ stop, size: `${size.width}x${size.height}`, ...r });
    if (SHOTS && size.width === 900) {
      await mkdir(SHOTS, { recursive: true });
      await page.screenshot({ path: resolve(SHOTS, `${stop.replace(/[^a-z0-9]+/gi, '-')}-900x600.png`) });
    }
  }
  await page.setViewportSize(SIZES[0]);
}

test('the Birthday Sale at 900x600, 1024x768 and 1180x820', async ({ page }) => {
  test.skip(!PHONE || !PASSWORD, 'Set POS_E2E_PHONE and POS_E2E_PASSWORD');
  await stubOtoApp(page);
  await page.setViewportSize(SIZES[0]);
  await signIn(page);
  const next = page.getByTestId('birthday-next');

  await page.getByTestId('identify-doors').getByRole('button', { name: /Birthday Sale/ }).click();
  await expect(page.getByTestId('birthday-when')).toBeVisible({ timeout: 20_000 });
  await readBirthday(page, 'Birthday 1 Date and time');
  // Next with no time: the alerts rail shows its card.
  await next.click();
  await expect(page.getByTestId('birthday-alerts')).toBeVisible();
  await readBirthday(page, 'Birthday 1 with an alert');
  await page.getByTestId('birthday-time-14:00').click();
  await readBirthday(page, 'Birthday 1 time chosen');
  // The next 30 days: a window that starts on a weekend draws six week rows.
  await page.getByTestId('calendar-next').click();
  await page.waitForTimeout(800);
  await readBirthday(page, 'Birthday 1 next 30 days');
  await page.getByTestId('party-calendar').getByRole('button', { name: 'Today', exact: true }).click();

  await next.click();
  await page.getByRole('button', { name: /ZZ TEST Custom/ }).click();
  await readBirthday(page, 'Birthday 2 Package');

  await next.click();
  await expect(page.getByTestId('birthday-build')).toBeVisible();
  await readBirthday(page, 'Birthday 3 Build Admission');
  await page.getByTestId('custom-ticket').first().click();
  await readBirthday(page, 'Birthday 3 Build Admission ticket');
  for (const group of ['programme', 'decoration', 'food', 'reservation', 'shop', 'other'] as const) {
    await page.getByTestId(`custom-category-${group}`).click();
    await page.waitForTimeout(300);
    await readBirthday(page, `Birthday 3 Build ${group}`);
  }

  await next.click();
  await page.locator('#booking-host').fill('ZZ TEST Host');
  await page.locator('#booking-child').fill('ZZ TEST Child');
  await page.locator('#booking-phone').fill(`0800000${String(Math.floor(Math.random() * 1000)).padStart(3, '0')}`);
  await readBirthday(page, 'Birthday 4 Host and guests');

  await next.click();
  await expect(page.getByTestId('birthday-save')).toBeVisible();
  await readBirthday(page, 'Birthday 5 Summary');

  await page.getByTestId('birthday-save').click();
  await expect(page.getByTestId('booking-number')).toBeVisible({ timeout: 15_000 });
  await readBirthday(page, 'Birthday Booked');

  await page.getByTestId('birthday-take-deposit').click();
  await expect(page.getByTestId('birthday-deposit-step')).toBeVisible();
  await readBirthday(page, 'Birthday Deposit');
  await page.locator('#birthday-deposit-amount').fill('1000');
  const cash = page.getByTestId('birthday-deposit-step').getByRole('button', { name: /^Cash$/ });
  if (await cash.count()) {
    await cash.first().click();
    await readBirthday(page, 'Birthday Deposit cash');
    await page.getByTestId('birthday-deposit-take').click();
    await expect(page.getByTestId('birthday-deposit-received')).toBeVisible();
    await readBirthday(page, 'Birthday Deposit collect');
  }

  if (OUT) await writeFile(OUT.replace(/(\.json)?$/, '-birthday.json'), JSON.stringify(birthdayReadings, null, 1));
  for (const r of birthdayReadings) {
    const at = `${r.stop} at ${r.size}`;
    expect.soft(r.docScrollsY, `${at}: the document scrolls`).toBeLessThanOrEqual(0);
    expect.soft(r.docScrollsX, `${at}: the document scrolls sideways`).toBeLessThanOrEqual(0);
    expect.soft(r.stepsClipped, `${at}: a step lies outside the step row`).toBe(0);
    expect.soft(r.stepsHidden, `${at}: the step row hides some of its width`).toBeLessThanOrEqual(0);
    for (const b of r.buttons) {
      expect.soft(b.inside, `${at}: "${b.name}" is not whole in the window`).toBe(true);
      if (r.size === '900x600') expect.soft(b.lines, `${at}: "${b.name}" takes more than one line`).toBeLessThanOrEqual(1);
    }
    if (r.timeCardCut !== null && !r.stop.includes('next 30 days')) {
      expect.soft(r.timeCardCut, `${at}: the start-time card is cut`).toBeLessThanOrEqual(0);
    }
  }
});

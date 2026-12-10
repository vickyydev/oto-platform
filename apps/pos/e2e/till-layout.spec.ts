import { expect, test, type Locator, type Page } from '@playwright/test';
import { walkInByPhone } from './walk-in';

/**
 * SCRUM-1213 — THE TILL LAYOUT FOR THE iPad mini, MEASURED.
 *
 * The owner's approved layout (docs/progress/plans/till-layout/PLAN.md), read
 * from the page by bounding box at the three sizes its rule 6 names: 1133 x 744
 * (the iPad mini held sideways), 1133 x 660 (the same inside Safari) and
 * 1024 x 690 (the older tills inside Safari). At each size:
 *
 *   - the top row is one row, at most 56 px high, and nothing on it, nor the
 *     page, scrolls sideways;
 *   - the Settings button carries the red count (a printer of this station is
 *     answered as not reachable, so there is always something to count);
 *   - a reception account has no Check-in tab, and a manager has one;
 *   - with a ticket on the order, Pay is whole inside the window and nothing
 *     covers it, with the order panel open and folded to its rail;
 *   - Focus mode shows its strip and hides the tabs, and Pay stays in view.
 *
 * Runs on the isolated harness: `pnpm --filter @oto/pos e2e e2e/till-layout.spec.ts`.
 */

const PHONE = process.env.POS_E2E_PHONE ?? '';
const PASSWORD = process.env.POS_E2E_PASSWORD ?? '';
const MANAGER_PHONE = (process.env.POS_E2E_ADMIN_PHONE ?? '').replace(/^\+66/, '');
const MANAGER_PASSWORD = process.env.POS_E2E_ADMIN_PASSWORD ?? '';

const SIZES = [
  { width: 1133, height: 744 },
  { width: 1133, height: 660 },
  { width: 1024, height: 690 },
] as const;
type Size = (typeof SIZES)[number];

test.use({ trace: 'off', video: 'off', screenshot: 'off' });
test.setTimeout(150_000);

/** A printer of the signed-in station, answered as not reachable: the count has one thing in it. */
async function onePrinterDown(page: Page): Promise<void> {
  await page.route(
    (url) => /^\/api\/stations\/[^/]+\/printers$/.test(url.pathname),
    (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          printers: [
            {
              deviceId: '0193f1a0-0000-7000-8000-000000001213',
              label: 'ZZ TEST Bar printer',
              role: 'bar',
              kind: 'receipt',
              reachability: 'unreachable',
              paperStatus: 'ok',
              lastError: null,
              lastSeenAt: null,
              queued: 0,
            },
          ],
        }),
      }),
  );
}

async function signIn(page: Page, account: 'reception' | 'manager'): Promise<void> {
  await page.goto('/');
  await page.locator('input[inputmode="tel"], input[type="tel"]').first().fill(account === 'manager' ? MANAGER_PHONE : PHONE);
  await page.locator('input[type="password"]').first().fill(account === 'manager' ? MANAGER_PASSWORD : PASSWORD);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  const picker = page.getByRole('heading', { name: 'Which station are you on?' });
  const ready = page.getByText('Membership Check', { exact: true });
  await expect.poll(async () => (await picker.isVisible()) || (await ready.isVisible()), { timeout: 30_000 }).toBe(true);
  if (await picker.isVisible()) await page.getByRole('button', { name: /Reception Till 1/ }).first().click();
  await expect(ready).toBeVisible({ timeout: 30_000 });
  // The station's "… is yours" note closes on its own; it is not part of the layout read here.
  await expect(page.getByText(/ is yours$/)).toHaveCount(0, { timeout: 15_000 });
}

/** The top row: one row, at most 56 px, nothing on it outside it, nothing scrolling sideways. */
async function expectOneTopRow(page: Page, size: Size, who: string): Promise<void> {
  const at = `${who} at ${size.width}x${size.height}`;
  const row = page.getByTestId('top-row');
  await expect(row, `${at}: the top row is drawn`).toBeVisible({ timeout: 20_000 });
  const read = await row.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const nav = el.querySelector('nav');
    const strays: string[] = [];
    for (const item of Array.from(el.querySelectorAll('a, button, nav > span, img'))) {
      const b = item.getBoundingClientRect();
      if (b.width === 0 || b.height === 0) continue;
      if (b.top < r.top - 0.5 || b.bottom > r.bottom + 0.5 || b.left < -0.5 || b.right > window.innerWidth + 0.5) {
        strays.push((item.getAttribute('aria-label') || item.textContent || item.tagName).trim().slice(0, 30));
      }
    }
    return {
      height: r.height,
      rowScrolls: el.scrollWidth > el.clientWidth + 0.5,
      tabsScroll: nav ? nav.scrollWidth > nav.clientWidth + 0.5 : true,
      pageScrolls: document.documentElement.scrollWidth > window.innerWidth + 0.5,
      strays,
    };
  });
  expect.soft(read.height, `${at}: the top row is at most 56 px high`).toBeLessThanOrEqual(56.5);
  expect.soft(read.rowScrolls, `${at}: the top row does not scroll sideways`).toBe(false);
  expect.soft(read.tabsScroll, `${at}: every tab is whole, the tabs do not scroll sideways`).toBe(false);
  expect.soft(read.pageScrolls, `${at}: the page does not scroll sideways`).toBe(false);
  expect.soft(read.strays, `${at}: everything on the row sits inside it, on one line`).toEqual([]);
}

/** Whole inside the window, and what the browser finds at its centre is the element itself. */
async function expectOnScreen(target: Locator, label: string, size: Size): Promise<void> {
  const at = `${label} at ${size.width}x${size.height}`;
  await expect(target, `${at}: drawn`).toBeVisible({ timeout: 20_000 });
  await target
    .page()
    .waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'), undefined, { timeout: 3_000 })
    .catch(() => undefined);
  const read = await target.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const style = (el as HTMLElement).style;
    const before = style.pointerEvents;
    style.pointerEvents = 'auto';
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    style.pointerEvents = before;
    return {
      top: Math.round(r.top),
      bottom: Math.round(r.bottom),
      inside: r.top >= -0.5 && r.bottom <= window.innerHeight + 0.5 && r.left >= -0.5 && r.right <= window.innerWidth + 0.5,
      uncovered: hit !== null && (hit === el || el.contains(hit)),
      found: hit ? `<${hit.tagName.toLowerCase()}> "${(hit.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 50)}"` : 'nothing',
    };
  });
  expect.soft(read.inside, `${at}: whole inside the window (top ${read.top}, bottom ${read.bottom})`).toBe(true);
  expect.soft(read.uncovered, `${at}: not covered (the browser finds ${read.found} at its centre)`).toBe(true);
}

/** Step one of the order panel's steppers to `target`. */
async function stepTo(panel: Locator, label: 'Kids' | 'Adults', target: number): Promise<void> {
  const add = panel.getByRole('button', { name: `Add one ${label}` }).first();
  const remove = panel.getByRole('button', { name: `Remove one ${label}` }).first();
  const value = add.locator('xpath=preceding-sibling::span[1]');
  for (let i = 0; i < 6; i += 1) {
    const now = Number(await value.textContent());
    if (now === target) return;
    await (now < target ? add : remove).click();
  }
  await expect(value).toHaveText(String(target));
}

const digits = () => `8${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;

/** A walk-in Tourist family on the seeded 1 Hour Play, one child and one adult, the customer half hidden. */
async function ringUpTicket(page: Page): Promise<void> {
  await walkInByPhone(page, digits());
  const hide = page.getByRole('button', { name: 'Hide customer display', exact: true }).first();
  if (await hide.isVisible().catch(() => false)) await hide.click();
  await page.getByRole('heading', { name: 'Tourist', exact: true }).click();
  await page.getByRole('heading', { name: '1 Hour Play', exact: true }).click();
  await expect(page.getByRole('heading', { name: /^Configure:/ })).toBeVisible({ timeout: 15_000 });
  const order = page.getByRole('heading', { name: 'Current Order' }).locator('../..');
  await stepTo(order, 'Kids', 1);
  await stepTo(order, 'Adults', 1);
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
}

for (const size of SIZES) {
  const at = `${size.width}x${size.height}`;

  test(`${at}: reception — one top row with the count, no Check-in, Pay in view open, folded and in Focus mode`, async ({ page }) => {
    test.skip(!PHONE || !PASSWORD, 'Set POS_E2E_PHONE and POS_E2E_PASSWORD (a reception account)');
    await page.setViewportSize(size);
    await onePrinterDown(page);
    await signIn(page, 'reception');

    await expectOneTopRow(page, size, 'reception');
    const row = page.getByTestId('top-row');
    // The red count on Settings: in its accessible name, and drawn on the button.
    const settings = row.getByRole('button', { name: /^Settings, \d+ needs? attention$/ });
    await expect(settings, `${at}: Settings carries the count`).toBeVisible({ timeout: 30_000 });
    await expect(settings.locator('span').filter({ hasText: /^\d+$/ })).toBeVisible();
    // Reception has no Check-in tab (PLAN.md part 4).
    await expect(row.getByRole('button', { name: 'History', exact: true })).toBeVisible();
    await expect(row.getByRole('button', { name: 'Check-in', exact: true })).toHaveCount(0);

    await ringUpTicket(page);
    const pay = page.getByRole('button', { name: /^Pay ฿/ });
    await expect(pay).toBeEnabled({ timeout: 20_000 });
    await expectOnScreen(pay, 'the order panel open: Pay', size);

    // Folded to its 96 px rail: the rail's Pay is the panel's Pay.
    await page.getByRole('button', { name: 'Fold the order panel', exact: true }).click();
    const rail = page.getByTestId('order-rail');
    await expect(rail).toBeVisible();
    const railBox = await rail.boundingBox();
    expect.soft(railBox?.width ?? 0, `${at}: the rail is at most 96 px wide`).toBeLessThanOrEqual(96.5);
    await expect(pay).toBeEnabled({ timeout: 20_000 });
    await expectOnScreen(pay, 'the order panel folded: Pay', size);
    await page.getByRole('button', { name: 'Open the order panel', exact: true }).first().click();
    await expect(rail).toHaveCount(0);

    // Focus mode: the strip in place of the top row, the tabs gone, Pay still in view.
    await row.getByRole('button', { name: 'Focus', exact: true }).click();
    const strip = page.getByTestId('focus-strip');
    await expect(strip).toBeVisible();
    await expect(page.getByTestId('top-row')).toHaveCount(0);
    for (const tab of ['Events', 'History', 'Today']) {
      await expect(page.getByRole('button', { name: tab, exact: true }), `${at}: ${tab} is hidden in Focus mode`).toHaveCount(0);
    }
    const stripBox = await strip.boundingBox();
    expect.soft(stripBox?.height ?? 0, `${at}: the Focus strip is slimmer than the top row`).toBeLessThanOrEqual(56.5);
    await expect(strip.getByRole('button', { name: /need(s)? attention$/ })).toBeVisible();
    await expectOnScreen(pay, 'Focus mode: Pay', size);
    await strip.getByRole('button', { name: 'Exit focus', exact: true }).click();
    await expect(page.getByTestId('top-row')).toBeVisible();

    // The sale is taken in cash, so the next size's sign-in starts on a new sale
    // rather than resuming this one (a sale left at this till is resumed).
    await pay.click();
    const done = page.getByRole('button', { name: 'Done', exact: true });
    if (await done.isVisible().catch(() => false)) await done.click();
    await expect(page.getByRole('heading', { name: 'Amount Due' })).toBeVisible({ timeout: 15_000 });
    await page.getByRole('heading', { name: 'Cash' }).click();
    await page.getByRole('button', { name: /^(Confirm Payment Received|Complete Sale)$/ }).click();
    await expect(page.getByRole('heading', { name: 'Payment Successful' })).toBeVisible({ timeout: 20_000 });
  });

  test(`${at}: a manager — one top row with the Check-in tab`, async ({ page }) => {
    test.skip(!MANAGER_PHONE || !MANAGER_PASSWORD, 'Set POS_E2E_ADMIN_PHONE and POS_E2E_ADMIN_PASSWORD (a manager account)');
    await page.setViewportSize(size);
    await signIn(page, 'manager');
    await expectOneTopRow(page, size, 'a manager');
    await expect(page.getByTestId('top-row').getByRole('button', { name: 'Check-in', exact: true })).toBeVisible();
  });
}

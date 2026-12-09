import { expect, test, type Locator, type Page } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { walkInByPhone } from './walk-in';

/**
 * THE TILL ON AN iPad mini HELD SIDEWAYS, WALKED END TO END.
 *
 * The counter's tills are iPad minis in landscape: 1133 x 744, about 1133 x
 * 660 inside Safari, and the older ones 1024 x 768 (about 1024 x 690). At
 * each size the till is walked as staff walk it, on the real platform:
 *
 *   1. a ticket sale: the order panel's Pay and Cancel and the order's line
 *      on screen, the payment's confirm button on screen, and after the sale
 *      every printing row's "Print again" reachable with Start New Sale on
 *      screen;
 *   2. a sale of one child playing alone, aged 3: the form's child row (the
 *      name box) and "Continue to payment" on screen;
 *   3. a Shop sale: Charge, then "Record cash", then the confirmation's item
 *      row and New Sale, each on screen;
 *   4. an F&B order: Charge on screen.
 *
 * "On screen" is read from the page: the element's box inside the window and
 * the element itself (or a child of it) what the browser finds at its centre
 * (`document.elementFromPoint`), so nothing covers it. A row inside a list
 * that scrolls on its own is first scrolled into view in that list.
 *
 * Not walked here, as the seed has neither: the birthday booking's deposit
 * step (no party package is seeded) and the Golden Ticket's code step (the
 * seed sells no Golden Ticket item). `test/s1208-ipad-mini-measured.test.ts`
 * measures both screens in the till's frame.
 *
 * Runs on the isolated harness: `pnpm --filter @oto/pos e2e e2e/ipad-mini-walk.spec.ts`.
 * `IPAD_SHOTS` names a folder to keep a picture of each stop in.
 */

const PHONE = process.env.POS_E2E_PHONE ?? '';
const PASSWORD = process.env.POS_E2E_PASSWORD ?? '';
const SHOTS = process.env.IPAD_SHOTS ?? '';

const SIZES = [
  { width: 1133, height: 744 },
  { width: 1133, height: 660 },
  { width: 1024, height: 768 },
  { width: 1024, height: 690 },
] as const;
type Size = (typeof SIZES)[number];

test.use({ trace: 'off', video: 'off', screenshot: 'off' });
test.setTimeout(150_000);

function requireFixture(): void {
  test.skip(!PHONE || !PASSWORD, 'Set POS_E2E_PHONE and POS_E2E_PASSWORD (a reception account)');
}

async function shot(page: Page, name: string, size: Size): Promise<void> {
  if (!SHOTS) return;
  await mkdir(SHOTS, { recursive: true });
  await page.waitForTimeout(300);
  await page.screenshot({ path: resolve(SHOTS, `${name}-${size.width}x${size.height}.png`) });
}

async function signIn(page: Page): Promise<void> {
  await page.goto('/');
  await page.locator('input[inputmode="tel"], input[type="tel"]').first().fill(PHONE);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  const picker = page.getByRole('heading', { name: 'Which station are you on?' });
  const ready = page.getByText('Membership Check', { exact: true });
  await expect.poll(async () => (await picker.isVisible()) || (await ready.isVisible()), { timeout: 30_000 }).toBe(true);
  if (await picker.isVisible()) await page.getByRole('button', { name: /Reception Till 1/ }).first().click();
  await expect(ready).toBeVisible({ timeout: 30_000 });
  // The station's "… is yours" note closes on its own; it is not part of any screen read here.
  await expect(page.getByText(/ is yours$/)).toHaveCount(0, { timeout: 15_000 });
}

/**
 * Where `target` is drawn: inside the window, and the element the browser
 * finds at its centre is `target` or inside it. Soft, so one run reads every
 * stop at every size; the walk goes on regardless.
 */
async function expectOnScreen(target: Locator, label: string, size: Size): Promise<void> {
  const at = `${label} at ${size.width}x${size.height}`;
  await expect(target, `${at}: drawn`).toBeVisible({ timeout: 20_000 });
  // A screen still sliding in is not yet where it will stand (on a busy machine the
  // read caught the incoming pane over the order panel): read once its animations end.
  await target
    .page()
    .waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'), undefined, { timeout: 3_000 })
    .catch(() => undefined);
  const read = await target.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    // A disabled button takes no pointer (`disabled:pointer-events-none`): it is
    // read as drawn, so what covers it is what the browser finds there.
    const style = (el as HTMLElement).style;
    const before = style.pointerEvents;
    style.pointerEvents = 'auto';
    const hit = document.elementFromPoint(x, y);
    style.pointerEvents = before;
    const describe = (n: Element | null) =>
      n ? `<${n.tagName.toLowerCase()}> "${(n.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 50)}"` : 'nothing';
    return {
      top: Math.round(r.top),
      bottom: Math.round(r.bottom),
      inside: r.top >= -0.5 && r.bottom <= window.innerHeight + 0.5 && r.left >= -0.5 && r.right <= window.innerWidth + 0.5,
      uncovered: hit !== null && (hit === el || el.contains(hit)),
      found: describe(hit),
      pageScrolled: (document.scrollingElement?.scrollTop ?? 0) > 0,
    };
  });
  expect.soft(read.inside, `${at}: inside the window (top ${read.top}, bottom ${read.bottom})`).toBe(true);
  expect.soft(read.uncovered, `${at}: not covered (the browser finds ${read.found} at its centre)`).toBe(true);
  expect.soft(read.pageScrolled, `${at}: the page itself never scrolls`).toBe(false);
}

/**
 * A row inside a part that scrolls on its own: brought to the middle of that
 * part first, as staff scroll to it (a row already in the window may still lie
 * under a foot that stays put).
 */
async function expectReachable(target: Locator, label: string, size: Size): Promise<void> {
  await expect(target, `${label}: drawn`).toBeAttached({ timeout: 20_000 });
  await target.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  // Scrolling may move the page as well; the check is the part's own scroll.
  await target.page().evaluate(() => document.scrollingElement?.scrollTo(0, 0));
  await expectOnScreen(target, label, size);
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

/** Back to a new sale's first screen on the Tickets tab. */
async function newTicketSale(page: Page): Promise<void> {
  // The tab is a button only while another tab is open.
  const tab = page.getByRole('button', { name: 'Tickets', exact: true });
  if (await tab.isVisible().catch(() => false)) await tab.click();
  const start = page.getByRole('button', { name: 'Start New Sale', exact: true });
  if (await start.isVisible().catch(() => false)) await start.click();
  await expect(page.getByText('Membership Check', { exact: true })).toBeVisible({ timeout: 20_000 });
}

/** Walk-in Tourist family, the seeded 1 Hour Play, kids and adults as given. */
async function ringUpTicket(page: Page, kids: number, adults: number): Promise<Locator> {
  await walkInByPhone(page, digits());
  // At the counter the customer's screen is its own device: the till is read
  // without the test harness's customer half beside it.
  const hide = page.getByRole('button', { name: 'Hide customer display', exact: true }).first();
  if (await hide.isVisible().catch(() => false)) await hide.click();
  await page.getByRole('heading', { name: 'Tourist', exact: true }).click();
  await page.getByRole('heading', { name: '1 Hour Play', exact: true }).click();
  await expect(page.getByRole('heading', { name: /^Configure:/ })).toBeVisible({ timeout: 15_000 });
  const order = page.getByRole('heading', { name: 'Current Order' }).locator('../..');
  await stepTo(order, 'Kids', kids);
  await stepTo(order, 'Adults', adults);
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  return order;
}

for (const size of SIZES) {
  const at = `${size.width}x${size.height}`;

  test(`${at}: a ticket sale — Pay, the payment and the printing rows on screen`, async ({ page }) => {
    requireFixture();
    await page.setViewportSize(size);
    await signIn(page);
    await newTicketSale(page);
    const order = await ringUpTicket(page, 1, 1);
    const pay = page.getByRole('button', { name: /^Pay ฿/ });
    await expect(pay).toBeEnabled({ timeout: 20_000 });
    await shot(page, '01-ticket-order-panel', size);
    await expectOnScreen(pay, 'the order panel: Pay', size);
    await expectOnScreen(page.getByRole('button', { name: 'Cancel', exact: true }).first(), 'the order panel: Cancel', size);
    await expectReachable(order.getByRole('button', { name: 'Add one Kids' }).first(), "the order panel: the ticket line's Kids", size);

    await pay.click();
    const done = page.getByRole('button', { name: 'Done', exact: true });
    if (await done.isVisible().catch(() => false)) await done.click();
    await expect(page.getByRole('heading', { name: 'Amount Due' })).toBeVisible({ timeout: 15_000 });
    await page.getByRole('heading', { name: 'Cash' }).click();
    const confirm = page.getByRole('button', { name: /^(Confirm Payment Received|Complete Sale)$/ });
    await shot(page, '02-ticket-amount-due', size);
    await expectOnScreen(confirm, 'Amount Due: Confirm Payment Received', size);
    await confirm.click();
    await expect(page.getByRole('heading', { name: 'Payment Successful' })).toBeVisible({ timeout: 20_000 });
    // Each kind of paper's row comes once its job is filed.
    await expect(page.getByTestId('sale-print-again-receipt')).toBeAttached({ timeout: 30_000 });
    await shot(page, '03-ticket-payment-successful', size);
    await expectOnScreen(page.getByRole('button', { name: 'Start New Sale', exact: true }), 'Payment Successful: Start New Sale', size);
    for (const id of ['sale-print-again-kids_bands', 'sale-print-again-adult_bands', 'sale-print-again-receipt']) {
      await expectReachable(page.getByTestId(id), `Payment Successful: ${id}`, size);
    }
  });

  test(`${at}: one child playing alone, aged 3 — the child row and Continue on screen`, async ({ page }) => {
    requireFixture();
    await page.setViewportSize(size);
    await signIn(page);
    await newTicketSale(page);
    await ringUpTicket(page, 1, 0);
    // A child alone goes to the form; where Pay is offered first, it leads there.
    const gate = page.getByRole('heading', { name: 'Children playing alone', exact: true });
    const pay = page.getByRole('button', { name: /^Pay ฿/ });
    await expect.poll(async () => (await gate.isVisible()) || (await pay.isEnabled().catch(() => false)), { timeout: 20_000 }).toBe(true);
    if (!(await gate.isVisible())) await pay.click();
    await expect(gate).toBeVisible({ timeout: 20_000 });
    const name = page.getByPlaceholder("Child's name").first();
    await name.fill('ZZ TEST Kid');
    // Aged 3: the age, then a month and a day of birth, then Confirm.
    await page.getByRole('button', { name: /Tap to set|yrs/ }).first().click();
    const dob = page.getByRole('dialog');
    await dob.getByRole('button', { name: '3', exact: true }).click();
    await dob.getByRole('button', { name: /^Jan/ }).click();
    await dob.getByRole('button', { name: '1', exact: true }).click();
    await dob.getByRole('button', { name: /Confirm/ }).click();
    await expect(dob).toHaveCount(0);
    await shot(page, '04-child-alone-form', size);
    await expectOnScreen(name, "the form: the child's name box", size);
    await expectOnScreen(page.getByRole('button', { name: 'Continue to payment', exact: true }), 'the form: Continue to payment', size);
  });

  test(`${at}: a Shop sale — Charge, Record cash and the confirmation on screen; an F&B order — Charge on screen`, async ({ page }) => {
    requireFixture();
    await page.setViewportSize(size);
    await signIn(page);
    await page.getByRole('button', { name: 'Shop', exact: true }).click();
    await page.getByRole('button', { name: /No wristband.*continue as guest/ }).click();
    await page.getByRole('button', { name: /Grip Socks/ }).click();
    const medium = page.getByRole('dialog', { name: 'Choose size — Grip Socks', exact: true })
      .getByRole('button').filter({ has: page.getByText('M', { exact: true }) });
    await medium.click();
    const charge = page.getByRole('button', { name: /^Charge ฿/ });
    await expect(charge).toBeEnabled({ timeout: 20_000 });
    await shot(page, '05-shop-sale', size);
    await expectOnScreen(charge, 'the Shop: Charge', size);
    await charge.click();
    await page.getByRole('button', { name: /^Cash / }).click();
    const record = page.getByRole('button', { name: 'Record cash', exact: true });
    await shot(page, '06-shop-cash', size);
    await expectOnScreen(record, 'the Shop: Record cash', size);
    await record.click();
    await expect(page.getByRole('heading', { name: 'Sale Confirmed', exact: true })).toBeVisible({ timeout: 20_000 });
    await shot(page, '07-shop-confirmed', size);
    await expectReachable(page.getByText('1×', { exact: true }).first(), "the Shop's confirmation: the item's row", size);
    await expectOnScreen(page.getByRole('button', { name: 'New Sale', exact: true }), "the Shop's confirmation: New Sale", size);
    await page.getByRole('button', { name: 'New Sale', exact: true }).click();

    await page.getByRole('button', { name: 'F&B', exact: true }).click();
    await page.getByRole('button', { name: /No wristband.*continue as guest/ }).click();
    await page.getByPlaceholder('Search dish…').fill('French Fries');
    await page.getByRole('button', { name: /French Fries/ }).click();
    await page.getByRole('dialog').getByRole('button', { name: /^Add to order/ }).click();
    const fnbCharge = page.getByRole('button', { name: /^Charge ฿/ });
    await expect(fnbCharge).toBeEnabled({ timeout: 20_000 });
    await shot(page, '08-fnb-order', size);
    await expectOnScreen(fnbCharge, 'F&B: Charge', size);
  });
}

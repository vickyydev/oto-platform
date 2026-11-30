import { chromium, expect, request, test, type Browser, type Locator, type Page } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chooseLanguageFirst } from './walk-in';

/**
 * SCRUM-1088 — THE TILL'S BUTTON TAKES THE GUEST PHOTO WITH THE CUSTOMER
 * DISPLAY'S CAMERA.
 *
 * A till page and a separate, paired display page on one station. The display
 * runs in its own Chromium with the browser's fake camera and fake permission
 * prompt, so the only picture anywhere is Chromium's test pattern. The till
 * takes a drop-off walk-in to the form step, opens Private child details and
 * presses "Take it on the customer display":
 *
 *   1. the display shows whose photo it is and counts down, the picture comes
 *      back to the till with "Taken on the customer display. Keep it, or take
 *      it again.", and the display goes back to the family's form as they
 *      left it (the child's name still there);
 *   2. again, with Cancel pressed on the display: "Cancelled on the customer
 *      display.", and a note the family typed that had not reached the till
 *      when staff asked is still on their form, and reaches the till after;
 *   3. again, with the display's camera refused: the till's "not allowed" line.
 *
 * The harness has no file storage, so the picture's two platform routes are
 * answered here as the smoke's family-photo case answers them; the routes
 * themselves are proved in apps/api/test/s1088-display-camera.test.ts.
 *
 * Runs on the isolated harness, by name:
 * `POS_E2E_BROWSER=chromium pnpm --filter @oto/pos e2e e2e/display-camera.spec.ts`
 * (`POS_E2E_SHOTS=<folder>` keeps screens of the till and the display.)
 */

const PHONE = process.env.POS_E2E_PHONE ?? '';
const PASSWORD = process.env.POS_E2E_PASSWORD ?? '';
const ADMIN_PHONE = process.env.POS_E2E_ADMIN_PHONE ?? '';
const ADMIN_PASSWORD = process.env.POS_E2E_ADMIN_PASSWORD ?? '';
const STATION_NAME = 'Reception Till 1';
const CHILD = 'ZZ TEST Display camera child';
const UNSENT_NOTE = 'ZZ TEST no nuts, typed before the photo';

process.env.PLAYWRIGHT_NO_COPY_PROMPT = '1';
test.use({ trace: 'off', video: 'off', screenshot: 'off' });
test.setTimeout(240_000);

function requireLocalFixture(baseURL: string | undefined): asserts baseURL is string {
  if (process.env.POS_E2E_DATABASE_URL && (!PHONE || !PASSWORD || !ADMIN_PHONE || !ADMIN_PASSWORD)) {
    throw new Error('The isolated till harness must supply all four sign-in settings');
  }
  test.skip(!PHONE || !PASSWORD || !ADMIN_PHONE || !ADMIN_PASSWORD,
    'Set POS_E2E_PHONE, POS_E2E_PASSWORD, POS_E2E_ADMIN_PHONE and POS_E2E_ADMIN_PASSWORD');
  test.skip(!baseURL || !['localhost', '127.0.0.1', '[::1]'].includes(new URL(baseURL).hostname),
    'This flow requires a disposable seeded local API');
}

async function signIn(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Oto POS is locked' })).toBeVisible();
  await page.locator('input[inputmode="tel"], input[type="tel"]').first().fill(PHONE);
  await page.locator('input[type="password"][autocomplete="current-password"]').fill(PASSWORD);
  const signedIn = page.waitForResponse(response => response.url().endsWith('/api/auth/sign-in') && response.request().method() === 'POST');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  expect((await signedIn).status(), 'The real staff sign-in must succeed').toBe(200);
  const picker = page.getByRole('heading', { name: 'Which station are you on?' });
  await expect.poll(async () => (await picker.isVisible()) || (await page.getByText('Membership Check', { exact: true }).isVisible()),
    { timeout: 30_000 }).toBe(true);
  if (await picker.isVisible()) await page.getByRole('button', { name: new RegExp(STATION_NAME) }).click();
  await expect(page.getByText('Membership Check', { exact: true })).toBeVisible({ timeout: 20_000 });
}

/** Keep a screen for the ticket when asked to: Chromium's fake camera pattern is the only picture on it. */
async function shot(page: Page, name: string): Promise<void> {
  const directory = process.env.POS_E2E_SHOTS;
  if (!directory) return;
  await mkdir(directory, { recursive: true });
  await page.screenshot({ path: resolve(directory, name), fullPage: true,
    mask: [page.getByTestId('display-pairing-code'), page.locator('input[type="password"]')] });
}

/** A display in its own browser (the fake camera), paired to the staff page's station through the Console's pairing. */
async function pairDisplay(displayBrowser: Browser, staff: Page, baseURL: string) {
  const context = await displayBrowser.newContext({ baseURL, viewport: { width: 1024, height: 768 } });
  const display = await context.newPage();
  const admin = await request.newContext({ baseURL });
  let credentialId: string | null = null;
  let stationId: string | null = null;
  let ownLeaseId: string | null = null;
  const observeLease = (response: import('@playwright/test').Response) => {
    if (!stationId || response.url().split('?')[0] !== new URL(`/api/box/v1/station/${stationId}/lease`, baseURL).href
      || response.request().method() !== 'POST' || response.status() !== 200) return;
    void response.json().then(body => { if (typeof body.lease?.leaseId === 'string') ownLeaseId = body.lease.leaseId; }).catch(() => undefined);
  };
  staff.on('response', observeLease);
  const releaseLease = async () => {
    if (!stationId || !ownLeaseId) return;
    await staff.request.post(`/api/box/v1/station/${stationId}/lease/release`, {
      data: { leaseId: ownLeaseId }, headers: { 'Idempotency-Key': `display-camera-release-${crypto.randomUUID()}` },
    }).catch(() => undefined);
    ownLeaseId = null;
  };
  const cleanup = async () => {
    staff.off('response', observeLease);
    try {
      if (credentialId) {
        const revoked = await admin.post(`/api/credentials/${credentialId}/revoke`, {
          data: { reason: 'Local display camera check cleanup' },
          headers: { 'Idempotency-Key': `display-camera-revoke-${crypto.randomUUID()}` },
        });
        expect(revoked.status()).toBe(200);
      }
    } finally {
      await display.goto('about:blank').catch(() => undefined);
      await context.close();
      await admin.post('/api/auth/sign-out').catch(() => undefined);
      await admin.dispose();
    }
  };
  try {
    expect((await admin.post('/api/auth/sign-in', { data: { phone: ADMIN_PHONE, password: ADMIN_PASSWORD } })).status()).toBe(200);
    const link = await (await staff.request.get('/api/me/station/link')).json();
    expect(typeof link.stationId === 'string' && typeof link.boxId === 'string').toBe(true);
    stationId = link.stationId as string;
    expect((await admin.put('/api/me/session/station', { data: { stationId },
      headers: { 'Idempotency-Key': `display-camera-station-${crypto.randomUUID()}` } })).status()).toBe(200);
    await display.goto('/display');
    await expect(display.getByRole('heading', { name: 'Set up this display' })).toBeVisible();
    const code = await display.getByTestId('display-pairing-code').textContent();
    expect(typeof code === 'string' && /^\d{6}$/.test(code)).toBe(true);
    const claimed = await admin.post(`/api/stations/${stationId}/displays/claim`, {
      data: { pairingCode: code, name: `ZZ TEST camera display ${crypto.randomUUID().slice(0, 8)}` },
      headers: { 'Idempotency-Key': `display-camera-claim-${crypto.randomUUID()}` },
    });
    expect(claimed.status()).toBe(200);
    credentialId = (await claimed.json()).device.id as string;
    await expect(display.getByTestId('display-station')).toContainText(STATION_NAME, { timeout: 20_000 });
    await expect(display.getByTestId('language-choice')).toBeVisible({ timeout: 20_000 });
    return { display, cleanup, releaseLease };
  } catch (error) {
    try { await releaseLease(); } finally { await cleanup(); }
    throw error;
  }
}

/** A Thai mobile nobody has: the till makes the member by itself, held under the number. */
function freshDigits(): string {
  return `9${String(Math.floor(10_000_000 + Math.random() * 89_999_999))}`;
}

async function newNumberOnDisplay(page: Page, display: Page, digits: string): Promise<void> {
  for (const digit of digits) await display.getByRole('button', { name: digit, exact: true }).click();
  const created = page.waitForResponse(response => new URL(response.url()).pathname === '/api/members'
    && response.request().method() === 'POST');
  await display.getByRole('button', { name: 'Continue', exact: true }).click();
  expect((await created).ok()).toBe(true);
  await page.getByRole('heading', { name: 'Tourist', exact: true }).click();
}

/** The family names a child and sets the age on their own screen's picker. */
async function nameChildOnDisplay(display: Page, consent: Locator, name: string, years: number): Promise<void> {
  await consent.getByTestId('consent-child-name').fill(name);
  await consent.getByRole('button', { name: /Tap to set age/ }).click();
  const picker = display.getByRole('dialog');
  await picker.getByRole('button', { name: String(years), exact: true }).click();
  await picker.getByRole('button', { name: 'Jan', exact: true }).click();
  await picker.getByRole('button', { name: '15', exact: true }).click();
  await picker.getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(picker).toHaveCount(0);
}

test('SCRUM-1088: staff take the child’s photo with the customer display’s camera, cancel it there, and hear when it is refused', async ({ page, baseURL }) => {
  requireLocalFixture(baseURL);
  const displayBrowser = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
  try {
    await signIn(page);
    const fixture = await pairDisplay(displayBrowser, page, baseURL);
    const uploads: { id: string; visitorId: string; slotId: string; dataUrl: string }[] = [];
    try {
      await fixture.display.route(url => url.pathname === '/api/display/consent-photos', async route => {
        const body = route.request().postDataJSON();
        expect(/^Bearer /.test(route.request().headers().authorization ?? '') && body.contentType === 'image/jpeg').toBe(true);
        uploads.push({ id: body.id, visitorId: body.visitorId, slotId: body.slotId, dataUrl: `data:${body.contentType};base64,${body.data}` });
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ fileId: body.id }) });
      });
      await page.route(url => /^\/api\/stations\/[^/]+\/consent-photos\/[^/]+$/.test(url.pathname), async route => {
        const url = new URL(route.request().url());
        const upload = uploads.find(item => url.pathname.endsWith(`/consent-photos/${item.id}`));
        expect(!!upload && url.searchParams.get('visitorId') === upload.visitorId && url.searchParams.get('slotId') === upload.slotId).toBe(true);
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ dataUrl: upload!.dataUrl, contentType: 'image/jpeg' }) });
      });

      // A drop-off walk-in, to the form on the display, the child named and aged there.
      await chooseLanguageFirst(fixture.display, 'en');
      await newNumberOnDisplay(page, fixture.display, freshDigits());
      await page.getByRole('heading', { name: '1 Hour Play', exact: true }).click();
      await page.getByRole('button', { name: 'Remove one Adults', exact: true }).first().click();
      await page.getByRole('button', { name: 'Continue', exact: true }).click();
      const consent = fixture.display.getByTestId('display-consent');
      await expect(consent).toBeVisible({ timeout: 20_000 });
      await nameChildOnDisplay(fixture.display, consent, CHILD, 6);

      await page.getByRole('button', { name: 'Private child details', exact: true }).click();
      const privateForm = page.getByRole('dialog', { name: 'Private child details', exact: true });
      await expect(privateForm.getByRole('button', { name: "Use this tablet's camera", exact: true })).toBeVisible({ timeout: 20_000 });

      // 1. Taken on the display, kept on the till.
      await privateForm.getByRole('button', { name: 'Take it on the customer display', exact: true }).click();
      const screen = fixture.display.getByTestId('display-photo-request');
      await expect(screen).toBeVisible({ timeout: 20_000 });
      await expect(screen.getByRole('heading', { name: 'Photo of child with parent / guardian', exact: true })).toBeVisible();
      await expect(screen.getByText(/^Photo in [1-3]…$/)).toBeVisible({ timeout: 20_000 });
      await shot(fixture.display, 'scrum-1088-display-countdown.png');
      await expect(privateForm.getByText('Taken on the customer display. Keep it, or take it again.', { exact: true }))
        .toBeVisible({ timeout: 30_000 });
      await expect(privateForm.getByAltText('Captured', { exact: true })).toHaveAttribute('src', /^data:image\/jpeg;base64,/);
      expect(uploads.length).toBe(1);
      expect(uploads[0]!.slotId).toBe('child_with_guardian');
      expect(uploads[0]!.visitorId).toMatch(/^[0-9a-f-]{36}$/);
      await privateForm.getByAltText('Captured', { exact: true }).scrollIntoViewIfNeeded();
      await shot(page, 'scrum-1088-till-taken.png');
      // The display goes back to the family's form, as they left it (plan decision 6).
      await expect(screen).toBeHidden({ timeout: 20_000 });
      await expect(consent).toBeVisible({ timeout: 20_000 });
      await expect(consent.getByTestId('consent-child-name')).toHaveValue(CHILD);

      // 2. Cancel on the display, with a note the family typed that had not reached the till when
      //    staff asked for the photo: their fill is held back until the photo screen is up, so it
      //    meets the photo request at the station rather than their form.
      await consent.getByRole('button', { name: 'Continue', exact: true }).click();
      const dietary = consent.getByTestId('consent-dietary');
      await expect(dietary).toBeVisible({ timeout: 20_000 });
      let letGo: () => void = () => undefined;
      const heldBack = new Promise<void>(resolve => { letGo = resolve; });
      await fixture.display.route('**/display/intents', async route => {
        if (route.request().postDataJSON()?.type === 'display.consent') await heldBack;
        // A fill the display gave up on meanwhile (its own 8-second limit) is already gone.
        await route.continue().catch(() => undefined);
      });
      await dietary.fill(UNSENT_NOTE);
      await privateForm.getByRole('button', { name: 'Take it again on the customer display', exact: true }).click();
      await expect(screen).toBeVisible({ timeout: 20_000 });
      letGo();
      await screen.getByTestId('display-photo-cancel').click();
      await expect(privateForm.getByText('Cancelled on the customer display.', { exact: true })).toBeVisible({ timeout: 20_000 });
      await expect(consent).toBeVisible({ timeout: 20_000 });
      await expect(consent.getByTestId('consent-care')).toContainText(CHILD);
      await expect(consent.getByTestId('consent-dietary')).toHaveValue(UNSENT_NOTE);
      await fixture.display.unroute('**/display/intents');
      // Once the line lets it through, the note reaches the till.
      await expect(privateForm.getByTestId('consent-dietary')).toHaveValue(UNSENT_NOTE, { timeout: 20_000 });
      expect(uploads.length).toBe(1);

      // 3. The display's camera refused.
      await fixture.display.evaluate(() => {
        Object.defineProperty(navigator.mediaDevices, 'getUserMedia', { configurable: true,
          value: async () => { throw new DOMException('Permission denied', 'NotAllowedError'); } });
      });
      await privateForm.getByRole('button', { name: 'Take it on the customer display', exact: true }).click();
      await expect(privateForm.getByText("The customer display's camera was not allowed. Use this tablet's camera, or allow the camera on the display and try again.", { exact: true }))
        .toBeVisible({ timeout: 20_000 });
      await expect(privateForm.getByRole('button', { name: "Use this tablet's camera", exact: true })).toBeVisible();
      await privateForm.getByText('No photo yet', { exact: true }).scrollIntoViewIfNeeded();
      await shot(page, 'scrum-1088-till-refused.png');
      await expect(consent).toBeVisible({ timeout: 20_000 });
      await expect(consent.getByTestId('consent-care')).toContainText(CHILD);
      await expect(consent.getByTestId('consent-dietary')).toHaveValue(UNSENT_NOTE);
      await privateForm.getByRole('button', { name: 'Close', exact: true }).click();
    } finally {
      try { await fixture.releaseLease(); } finally { await fixture.cleanup(); }
    }
  } finally {
    await displayBrowser.close();
  }
});

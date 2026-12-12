import { expect, request, test, type Browser, type Locator, type Page, type Request, type Response } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chooseLanguageFirst } from './walk-in';
import { releaseLocalTill } from './release-local-till';

const PHONE = process.env.POS_E2E_PHONE ?? '';
const PASSWORD = process.env.POS_E2E_PASSWORD ?? '';
const ADMIN_PHONE = process.env.POS_E2E_ADMIN_PHONE ?? '';
const ADMIN_PASSWORD = process.env.POS_E2E_ADMIN_PASSWORD ?? '';
const MEMBER_PHONE = '0811111111';
/** SCRUM-863 — a ZZ TEST number the family changes to on the drop-off form. */
const FORM_PHONE = '0898630001';
const STATION_NAME = 'Reception Till 1';
const signedOutPages = new WeakSet<Page>();

// Playwright's failure DOM attachment is unmasked even when trace/video are off.
process.env.PLAYWRIGHT_NO_COPY_PROMPT = '1';
test.use({ trace: 'off', video: 'off', screenshot: 'off' });
test.setTimeout(120_000);
test.afterEach(releaseLocalTill);

function requireLocalFixture(baseURL: string | undefined): asserts baseURL is string {
  if (process.env.POS_E2E_DATABASE_URL && (!PHONE || !PASSWORD || !ADMIN_PHONE || !ADMIN_PASSWORD)) {
    throw new Error('The isolated till harness must supply all four sign-in settings');
  }
  test.skip(!PHONE || !PASSWORD || !ADMIN_PHONE || !ADMIN_PASSWORD,
    'Set POS_E2E_PHONE, POS_E2E_PASSWORD, POS_E2E_ADMIN_PHONE and POS_E2E_ADMIN_PASSWORD');
  test.skip(!baseURL || !['localhost', '127.0.0.1', '[::1]'].includes(new URL(baseURL).hostname),
    'This smoke flow requires a disposable seeded local API');
}

async function signIn(page: Page): Promise<void> {
  signedOutPages.delete(page);
  await expect(page.getByRole('heading', { name: 'Oto POS is locked' })).toBeVisible();
  await page.locator('input[inputmode="tel"], input[type="tel"]').first().fill(PHONE)
    .catch(() => { throw new Error('The staff phone field could not be filled'); });
  await page.locator('input[type="password"][autocomplete="current-password"]').fill(PASSWORD)
    .catch(() => { throw new Error('The staff password field could not be filled'); });
  const signedIn = page.waitForResponse(response => response.url().endsWith('/api/auth/sign-in')
    && response.request().method() === 'POST');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  expect((await signedIn).status(), 'The real staff sign-in must succeed').toBe(200);
  const stationPicker = page.getByRole('heading', { name: 'Which station are you on?' });
  await expect.poll(async () => (await stationPicker.isVisible())
    || (await page.getByText('Membership Check', { exact: true }).isVisible())).toBe(true);
  if (await stationPicker.isVisible()) {
    await page.getByRole('button', { name: new RegExp(STATION_NAME) }).click();
  }
  await expect(page.getByText('Membership Check', { exact: true })).toBeVisible({ timeout: 20_000 });
}

async function unlock(page: Page): Promise<void> {
  await expect(page.getByRole('heading', { name: 'Locked', exact: true })).toBeVisible();
  await page.locator('input[type="password"][autocomplete="current-password"]').fill(PASSWORD)
    .catch(() => { throw new Error('The unlock password field could not be filled'); });
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Locked', exact: true })).toBeHidden({ timeout: 20_000 });
  await expect(page.getByLabel('Lock screen')).toBeVisible();
}

async function signOut(page: Page): Promise<void> {
  await page.getByLabel('Lock screen').click();
  const completed = page.waitForResponse(response => response.url().endsWith('/api/auth/sign-out')
    && response.request().method() === 'POST');
  await page.getByRole('button', { name: 'Sign out and free this till', exact: true }).click();
  expect((await completed).status()).toBe(200);
  signedOutPages.add(page);
  await expect(page.getByRole('heading', { name: 'Oto POS is locked' })).toBeVisible();
}

/**
 * SCRUM-1213 — the till's Settings window, opened at one section. The words
 * that used to sit on the till's top row (pricing today, the display's
 * connection, the theme) are read there.
 */
async function openSettings(page: Page, section: 'This till' | 'Display'): Promise<Locator> {
  await page.getByRole('button', { name: /^Settings(, \d+ needs? attention)?$/ }).click();
  const settings = page.getByTestId('settings-window');
  await expect(settings).toBeVisible();
  await settings.getByRole('tab', { name: section, exact: true }).click();
  return settings;
}

/** Closes the Settings window with Escape, as staff do. */
async function closeSettings(page: Page): Promise<void> {
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('settings-window')).toHaveCount(0);
}

async function clearStaffPage(page: Page): Promise<void> {
  try {
    if (!signedOutPages.has(page)) {
      const session = await page.request.get('/api/me').catch(() => null);
      if (session?.status() === 200) await page.request.post('/api/auth/sign-out').catch(() => undefined);
    }
  } finally {
    await page.goto('about:blank').catch(() => undefined);
  }
}

/**
 * SCRUM-857 — the drop-off and nanny form cases end by handing the till over
 * the way staff do: the lease is released and the till signs out through its own screen,
 * which lets go of any lease it claimed again after the release. Leaving the
 * page instead can keep the station leased to a closed page for the lease's
 * minute, and the next case's till then cannot publish to its display.
 */
async function handOverTill(page: Page, fixture: { releaseLease: () => Promise<void> }): Promise<void> {
  if (await page.getByRole('heading', { name: 'Locked', exact: true }).isVisible()) await unlock(page);
  if (await page.getByLabel('Lock screen').isVisible()) {
    await fixture.releaseLease();
    await signOut(page);
  } else {
    await fixture.releaseLease();
  }
}

async function displayPrompt(page: Page, expectedId?: string): Promise<string> {
  const response = await page.waitForResponse(async candidate => {
    if (!candidate.url().endsWith('/display/session') || candidate.request().method() !== 'GET'
      || candidate.status() !== 200) return false;
    return expectedId === undefined || (await candidate.json()).document?.prompt?.requestId === expectedId;
  });
  const body = await response.json();
  expect(typeof body.document?.prompt?.requestId === 'string').toBe(true);
  return body.document.prompt.requestId;
}

async function typePhone(page: Page, phone: string): Promise<void> {
  for (const digit of phone) await page.getByRole('button', { name: digit, exact: true }).click();
}

async function captureLocalCheck(page: Page, name: string): Promise<void> {
  const directory = process.env.POS_E2E_EVIDENCE_DIR;
  if (!directory) return;
  await expect.poll(() => page.evaluate(() => document.body.getAnimations({ subtree: true })
    .every(animation => animation.effect?.getComputedTiming().iterations === Infinity
      || !animation.pending && animation.playState !== 'running')
    && Array.from(document.querySelectorAll('.animate-in'))
      .filter(element => element.getBoundingClientRect().width > 0 && element.getBoundingClientRect().height > 0)
      .every(element => Number(getComputedStyle(element).opacity) >= 0.99)), { timeout: 5000 }).toBe(true);
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  await mkdir(directory, { recursive: true });
  await page.evaluate(() => {
    const stamp = document.createElement('div');
    stamp.dataset.localCheck = 'true';
    stamp.textContent = 'LOCAL CHECK';
    stamp.style.cssText = 'position:fixed;right:12px;bottom:12px;z-index:2147483647;padding:8px 12px;background:#111;color:#fff;font:700 14px sans-serif';
    document.body.append(stamp);
  });
  try {
    await page.screenshot({ path: resolve(directory, name), fullPage: true,
      mask: [page.getByTestId('display-pairing-code'), page.locator('input[type="password"]')] });
  } finally {
    await page.locator('[data-local-check="true"]').evaluateAll(elements => elements.forEach(element => element.remove()));
  }
}

async function pairedDisplay(browser: Browser, staff: Page, baseURL: string, streaming = false) {
  const context = await browser.newContext({ baseURL, viewport: { width: 1024, height: 768 } });
  const display = await context.newPage();
  // These six journeys inspect poll replies and lost replies deliberately.
  // Keep them on the supported fallback; the stream journey below exercises SSE.
  if (!streaming) await display.route('**/display/channel', route => route.abort('failed'));
  const opened = streaming ? display.waitForResponse(response => response.url().endsWith('/display/channel')
    && response.status() === 200).catch(() => null) : null;
  const admin = await request.newContext({ baseURL });
  const publicationChecks: string[] = [];
  const observePublication = async (response: Response) => {
    const path = new URL(response.url()).pathname;
    if (/\/stations\/[^/]+\/(displays|lease|intents|session)$/.test(path)) {
      const name = path.split('/').at(-1);
      publicationChecks.push(`${name}:${response.status()}`);
      if (name === 'displays' && response.ok()) {
        const body = await response.json().catch(() => null);
        publicationChecks.push(`connected:${body?.displays?.filter((item: { connected: boolean }) => item.connected).length ?? 'unknown'}`);
      }
    }
  };
  staff.on('response', observePublication);
  let credentialId: string | null = null;
  let stationId: string | null = null;
  let ownLeaseId: string | null = null;
  const pendingClaims = new Set<Promise<void>>();
  const observeLease = (response: Response) => {
    if (!stationId || response.url().split('?')[0] !== new URL(`/api/box/v1/station/${stationId}/lease`, baseURL).href
      || response.request().method() !== 'POST' || response.status() !== 200) return;
    const pending = response.json().then(body => {
      if (body.document?.stationId === stationId && typeof body.lease?.leaseId === 'string') ownLeaseId = body.lease.leaseId;
    }).catch(() => undefined);
    pendingClaims.add(pending);
    void pending.finally(() => pendingClaims.delete(pending));
  };
  staff.on('response', observeLease);
  const releaseLease = async () => {
    await Promise.allSettled([...pendingClaims]);
    if (!stationId || !ownLeaseId) return;
    const response = await staff.request.post(`/api/box/v1/station/${stationId}/lease/release`, {
      data: { leaseId: ownLeaseId }, headers: { 'Idempotency-Key': `display-smoke-release-${crypto.randomUUID()}` },
    });
    expect(response.status()).toBe(200);
    ownLeaseId = null;
  };
  let revoked = false;
  const revoke = async () => {
    if (!credentialId || revoked) return;
    const response = await admin.post(`/api/credentials/${credentialId}/revoke`, {
      data: { reason: 'Local separate-display smoke cleanup' },
      headers: { 'Idempotency-Key': `display-smoke-revoke-${crypto.randomUUID()}` },
    });
    expect(response.status()).toBe(200);
    revoked = true;
  };
  const cleanup = async () => {
    let revokeFailed = false;
    try { await revoke(); } catch { revokeFailed = true; }
    // The browser-held credential never leaves this context or enters an artifact.
    await display.evaluate(async () => {
      const bearer = localStorage.getItem('oto.display.credential');
      if (bearer) await fetch('/api/display/pairing/expire', {
        method: 'POST', credentials: 'omit',
        headers: { authorization: `Bearer ${bearer}`, 'content-type': 'application/json' }, body: '{}',
      });
    }).catch(() => undefined);
    await display.goto('about:blank').catch(() => undefined);
    await context.close();
    staff.off('response', observeLease);
    staff.off('response', observePublication);
    await admin.post('/api/auth/sign-out').catch(() => undefined);
    await admin.dispose();
    if (revokeFailed) throw new Error('The dedicated display credential could not be revoked');
  };
  try {
    const signedIn = await admin.post('/api/auth/sign-in', { data: { phone: ADMIN_PHONE, password: ADMIN_PASSWORD } })
      .catch(() => { throw new Error('The local setup account could not sign in'); });
    expect(signedIn.status()).toBe(200);
    const meResponse = await staff.request.get('/api/me');
    expect(meResponse.status()).toBe(200);
    const me = await meResponse.json();
    expect(typeof me.branch?.id === 'string').toBe(true);
    const linkResponse = await staff.request.get('/api/me/station/link');
    expect(linkResponse.status()).toBe(200);
    const link = await linkResponse.json();
    expect(typeof link.stationId === 'string' && typeof link.boxId === 'string' && link.offline === false).toBe(true);
    stationId = link.stationId;
    const stationResponse = await admin.get(`/api/stations/${link.stationId}`);
    expect(stationResponse.status()).toBe(200);
    const { station } = await stationResponse.json();
    expect(station.name === STATION_NAME && station.branchId === me.branch.id && station.boxId === link.boxId).toBe(true);
    // The cashier keeps the station while the manager pairs its customer display.

    await display.goto('/display');
    await expect(display.getByRole('heading', { name: 'Set up this display' })).toBeVisible();
    const code = await display.getByTestId('display-pairing-code').textContent();
    expect(typeof code === 'string' && /^\d{6}$/.test(code)).toBe(true);
    const publication = staff.waitForResponse(response => response.url().endsWith(`/api/box/v1/station/${link.stationId}/intents`)
      && response.request().method() === 'POST' && response.status() === 200
      && response.request().postDataJSON()?.type === 'session.publish_display'
      && response.request().postDataJSON()?.payload?.stage === 'identify').catch(() => null);
    const claimed = await admin.post(`/api/stations/${link.stationId}/displays/claim`, {
      data: { pairingCode: code, name: `Local smoke display ${crypto.randomUUID().slice(0, 8)}` },
      headers: { 'Idempotency-Key': `display-smoke-claim-${crypto.randomUUID()}` },
    }).catch(() => { throw new Error('The dedicated display pairing request failed'); });
    expect(claimed.status()).toBe(200);
    const paired = await claimed.json();
    expect(typeof paired.device?.id === 'string').toBe(true);
    credentialId = paired.device.id;
    expect(paired.station?.id === link.stationId).toBe(true);
    const published = await publication;
    expect(published !== null, `Display publication: ${publicationChecks.slice(-20).join(', ')}`).toBe(true);
    if (!published) throw new Error('The staff till did not publish its new display prompt');
    const payload = published.request().postDataJSON()?.payload;
    expect(payload?.stage === 'identify' && typeof payload.prompt?.requestId === 'string').toBe(true);
    if (streaming) expect(await opened).not.toBeNull();
    else await displayPrompt(display, payload.prompt.requestId);
    await expect(display.getByTestId('display-station')).toContainText(STATION_NAME, { timeout: 20_000 });
    // SCRUM-763 — the sale opens on the guest's language, before the phone number.
    await expect(display.getByTestId('language-choice')).toBeVisible({ timeout: 20_000 });
    await expect(display.getByRole('button', { name: 'Continue', exact: true })).toHaveCount(0);
    await captureLocalCheck(display, 'ticket-display-language-choice-local.png');
    await chooseLanguageFirst(display, 'en');
    await expect(display.getByRole('button', { name: 'Continue', exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(staff.getByRole('button', { name: 'Continue', exact: true })).toHaveCount(0);
    expect((await display.request.get('/api/me')).status()).toBe(401);
    return { display, admin, revoke, releaseLease, cleanup };
  } catch (error) {
    try {
      await releaseLease();
    } finally {
      try { await cleanup(); } finally {
        await clearStaffPage(staff);
      }
    }
    throw error;
  }
}

// Seeded member Mali and the two saved children must survive the independent staff lock.
test('lock → sign in → membership lookup → child confirm → sign out', async ({ page, browser, baseURL }) => {
  requireLocalFixture(baseURL);
  await page.goto('/');
  await signIn(page);
  // SCRUM-1213 — today's pricing is said in Settings → This till.
  const settings = await openSettings(page, 'This till');
  await expect(settings.getByText(/Weekday pricing|Weekend pricing/).first()).toBeVisible();
  await closeSettings(page);
  const fixture = await pairedDisplay(browser, page, baseURL);
  try {
    const originalResponse = await page.request.get('/api/members/lookup', { params: { phone: MEMBER_PHONE } });
    expect(originalResponse.status()).toBe(200);
    const original = (await originalResponse.json()).member;
    expect(original.nickname === 'Mali' && original.children?.length === 2).toBe(true);
    const originalChildIds = original.children.map((child: { id: string }) => child.id).sort();
    const promptId = await displayPrompt(fixture.display);
    await typePhone(fixture.display, MEMBER_PHONE);
    await page.getByLabel('Lock screen').click();
    await expect(page.getByRole('heading', { name: 'Locked', exact: true })).toBeVisible();
    expect((await displayPrompt(fixture.display)) === promptId).toBe(true);
    const answered = fixture.display.waitForResponse((response) => response.url().endsWith('/display/intents')
      && response.request().method() === 'POST' && response.request().postDataJSON()?.type === 'display.identify');
    await fixture.display.getByRole('button', { name: 'Continue', exact: true }).click();
    expect((await answered).status()).toBe(200);
    await expect(page.getByText("Who's visiting today?", { exact: true })).toHaveCount(0);
    const lookup = page.waitForResponse((response) => response.url().includes('/api/members/lookup?') && response.status() === 200);
    await unlock(page);
    const found = (await (await lookup).json()).member;
    expect(found.id === original.id && JSON.stringify(found.children.map((child: { id: string }) => child.id).sort())
      === JSON.stringify(originalChildIds)).toBe(true);
    await expect(page.getByText("Who's visiting today?", { exact: true })).toBeVisible({ timeout: 20_000 });
    const childrenDialog = page.getByRole('dialog');
    await expect(childrenDialog.getByText('Nong Ploy', { exact: true })).toBeVisible();
    await expect(childrenDialog.getByText('Nong Tan', { exact: true })).toBeVisible();
    await expect(fixture.display.getByText('Nong Ploy', { exact: true })).toHaveCount(0);
    await expect(fixture.display.getByText('Nong Tan', { exact: true })).toHaveCount(0);
    const details = childrenDialog.getByRole('button', { name: /^Details/ });
    await expect(details).toHaveCount(2);
    for (const button of await details.all()) {
      if (await button.getAttribute('aria-expanded') === 'true') await button.click();
    }
    await expect(childrenDialog.getByText('Nong Ploy', { exact: true })).toBeInViewport();
    await expect(childrenDialog.getByText('Nong Tan', { exact: true })).toBeInViewport();
    await expect(childrenDialog.getByRole('button', { name: /Confirm 2 children/ })).toBeInViewport();
    await captureLocalCheck(page, 'ticket-children-local.png');
    await page.getByRole('button', { name: /Confirm 2 children/ }).click();
    await expect(page.getByText('Visit confirmed', { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText('Thai · verified')).toBeVisible();
    await expect(fixture.display.getByRole('heading', { name: 'Welcome back, Mali!', exact: true })).toBeVisible({ timeout: 20_000 });
    await captureLocalCheck(fixture.display, 'ticket-display-welcome-local.png');
    await page.getByLabel('Lock screen').click();
    await unlock(page);
    await expect(page.getByRole('heading', { name: 'Select Customer Type', exact: true })).toBeVisible();
    await expect(page.getByText('Mali', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('Thai · verified')).toBeVisible();
    await signOut(page);
    const idleSession = fixture.display.waitForResponse(response => response.url().endsWith('/display/session') && response.ok());
    await fixture.display.reload();
    // SCRUM-870 — the sign-out releases the lease, which returns the paired
    // display to its welcome screen: no sale on it, still this station's.
    await expect(fixture.display.getByTestId('display-waiting').getByRole('heading', { name: 'Welcome to OTO Play Park', exact: true })).toBeVisible({ timeout: 20_000 });
    expect((await (await idleSession).json()).station.name).toBe(STATION_NAME);
    await signIn(page);
    const rejected = fixture.display.waitForResponse((response) => response.url().endsWith('/display/session') && response.status() === 401);
    await fixture.revoke();
    expect((await rejected).status()).toBe(401);
    await expect(fixture.display.getByRole('heading', { name: 'Set up this display' })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText('Membership Check', { exact: true })).toBeVisible();
    await signOut(page);
  } finally {
    try {
      if (await page.getByRole('heading', { name: 'Locked', exact: true }).isVisible()) await unlock(page);
      if (await page.getByLabel('Lock screen').isVisible()) {
        await fixture.releaseLease();
        await signOut(page);
      }
    } finally {
      try { await fixture.cleanup(); } finally {
        await clearStaffPage(page);
      }
    }
  }
});

// SCRUM-31, as the owner answered on 19 November (SCRUM-1019 R1): a number
// nobody has, typed with no name, makes the member by itself, held under the
// number as its name until one is given; no "New member?" box is asked.
test('unknown phone with no name makes the member by itself (SCRUM-31, SCRUM-1019 R1)', async ({ page, browser, baseURL }) => {
  requireLocalFixture(baseURL);
  await page.goto('/');
  await signIn(page);
  const fixture = await pairedDisplay(browser, page, baseURL);
  let createdMemberId: string | null = null;
  try {
    await captureLocalCheck(fixture.display, 'ticket-fresh-display-local.png');
    const unknown = `06${String(Math.floor(10000000 + Math.random() * 89999999))}`;
    const expectedPhone = `+66${unknown.slice(1)}`;
    await typePhone(fixture.display, unknown.slice(1));
    const answered = fixture.display.waitForResponse(response => response.url().endsWith('/display/intents')
      && response.request().method() === 'POST' && response.request().postDataJSON()?.type === 'display.identify');
    const lookup = page.waitForResponse(response => response.url().includes('/api/members/lookup?')
      && response.request().method() === 'GET').catch(() => null);
    // SCRUM-885 — every welcome the till publishes from here, with the member it creates.
    const welcomes: unknown[] = [];
    const recordWelcome = (request: Request) => {
      const path = new URL(request.url()).pathname;
      if (!path.startsWith('/api/box/v1/station/') || !path.endsWith('/intents') || request.method() !== 'POST') return;
      const body = request.postDataJSON();
      if (body?.type === 'session.publish_display' && body.payload?.stage === 'welcome') welcomes.push(body.payload.member ?? null);
    };
    page.on('request', recordWelcome);
    const created = page.waitForResponse((response) => response.url().endsWith('/api/members') && response.request().method() === 'POST');
    await fixture.display.getByRole('button', { name: 'Continue', exact: true }).click();
    const answer = await answered;
    expect(answer.status()).toBe(200);
    expect(answer.request().postDataJSON()?.payload?.phone === expectedPhone).toBe(true);
    const lookedUp = await lookup;
    expect(lookedUp?.status() === 200).toBe(true);
    if (!lookedUp) throw new Error('The staff till did not look up the entered phone');
    expect(new URL(lookedUp.url()).searchParams.get('phone') === expectedPhone).toBe(true);
    expect((await lookedUp.json()).member === null).toBe(true);
    // The till makes the member itself, under the number, with no box for staff.
    const response = await created;
    expect(response.ok()).toBe(true);
    const member = (await response.json()).member;
    expect(typeof member?.id === 'string').toBe(true);
    createdMemberId = member.id;
    expect(member.phone === expectedPhone).toBe(true);
    expect(String(member.nickname).replace(/\D/g, '').endsWith(unknown.slice(1))).toBe(true);
    expect(/[A-Za-z]/.test(String(member.nickname))).toBe(false);
    await expect(page.getByText('Member created', { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText('New member?', { exact: true })).toHaveCount(0);
    // SCRUM-885 — the family registered a moment ago is welcomed on the display
    // as a first visit, never "Welcome back": two of the display's own reads
    // after the create, and no welcome the till published names the member.
    for (let read = 0; read < 2; read += 1) {
      await fixture.display.waitForResponse(response => response.url().endsWith('/display/session')
        && response.request().method() === 'GET' && response.status() === 200);
    }
    page.off('request', recordWelcome);
    expect(welcomes.length > 0 && welcomes.every(shown => shown === null)).toBe(true);
    await expect(fixture.display.getByRole('heading', { name: 'Welcome to Oto', exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(fixture.display.getByText("Thailand's happiest indoor play park. Let's get you ready to play!", { exact: true })).toBeVisible();
    await expect(fixture.display.getByRole('heading', { name: /^Welcome back/ })).toHaveCount(0);
    await captureLocalCheck(fixture.display, 'ticket-display-new-member-welcome-local.png');
    await signOut(page);
  } finally {
    try {
      if (await page.getByRole('heading', { name: 'Locked', exact: true }).isVisible()) await unlock(page);
      if (await page.getByLabel('Lock screen').isVisible()) {
        await fixture.releaseLease();
        await signOut(page);
      }
      if (createdMemberId) {
        const archived = await fixture.admin.delete(`/api/members/${createdMemberId}`, {
          headers: { 'Idempotency-Key': `display-smoke-member-cleanup-${crypto.randomUUID()}` },
        });
        expect(archived.ok()).toBe(true);
      }
    } finally {
      try { await fixture.cleanup(); } finally {
        await clearStaffPage(page);
      }
    }
  }
});

/**
 * SCRUM-1018 — the children staff tick as visiting at the membership check
 * fill the drop-off form, already confirmed there, so the display no longer
 * asks the family "still correct?" about them (that review screen is gone).
 * These cases keep the form to one child, as it had one before: Nong Ploy,
 * whose saved allergy note the form now shows the family (SCRUM-1020).
 */
async function visitWithPloyAlone(page: Page): Promise<void> {
  await expect(page.getByText("Who's visiting today?", { exact: true })).toBeVisible({ timeout: 20_000 });
  const visiting = page.getByRole('dialog');
  for (const button of await visiting.getByRole('button', { name: /^Details/ }).all()) {
    if (await button.getAttribute('aria-expanded') === 'true') await button.click();
  }
  await visiting.locator('label').filter({ hasText: 'Nong Tan' }).getByRole('checkbox').uncheck();
  await visiting.getByRole('button', { name: 'Confirm 1 child', exact: true }).click();
}

/**
 * SCRUM-857 — the park's display has no webcam yet: this screen reports none,
 * so its form says reception takes the photo, and staff take it on the till.
 */
async function displayWithoutCamera(display: Page): Promise<void> {
  await display.evaluate(() => {
    Object.defineProperty(navigator.mediaDevices, 'enumerateDevices', { configurable: true, value: async () => [] });
  });
}

/** A deterministic local camera frame for the till's own staff-only capture component. */
async function staffCamera(page: Page): Promise<void> {
  await page.evaluate(() => {
    const canvas = document.createElement('canvas'); canvas.width = 320; canvas.height = 240;
    const context = canvas.getContext('2d')!; context.fillStyle = '#285646'; context.fillRect(0, 0, 320, 240);
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', { configurable: true, value: async () => {
      const stream = canvas.captureStream(5);
      const repaint = window.setInterval(() => context.fillRect(0, 0, 320, 240), 100);
      stream.getVideoTracks()[0].addEventListener('ended', () => window.clearInterval(repaint), { once: true });
      return stream;
    } });
  });
}

/**
 * Staff take the child's photo in Edit details and close it. A
 * display is paired here, so the till offers it beside its own camera
 * (SCRUM-1088); staff use the till's own.
 */
async function staffTakesPhoto(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Edit details', exact: true }).click();
  const privateForm = page.getByRole('dialog', { name: 'Edit details', exact: true });
  await privateForm.getByRole('button', { name: "Use this tablet's camera", exact: true }).click();
  await privateForm.getByRole('button', { name: 'Take photo', exact: true }).click();
  await expect(privateForm.getByAltText('Captured', { exact: true })).toBeVisible();
  await privateForm.getByRole('button', { name: 'Close', exact: true }).click();
}

/**
 * SCRUM-1018 — a family new to the park still gets the whole form on their
 * screen: the children named and aged there, their care, then the agreements
 * with the parent's own name. (A returning family is asked the agreements
 * alone.) A number nobody has, typed with no name: the till makes the member
 * by itself, held under the number until a name is given, with no "New
 * member?" box (SCRUM-1019 R1), and they go on at the Tourist rate. Such a
 * member has no name yet, so the form still asks the parent's name.
 */
function freshDigits(): string {
  // A Thai mobile (09x): the form's number has to be one that can take the
  // child's messages, or the family's Done waits for staff to change it.
  return `9${String(Math.floor(10_000_000 + Math.random() * 89_999_999))}`;
}

async function newNumberOnDisplay(page: Page, display: Page, digits: string): Promise<void> {
  await typePhone(display, digits);
  const created = page.waitForResponse(response => new URL(response.url()).pathname === '/api/members'
    && response.request().method() === 'POST');
  await display.getByRole('button', { name: 'Continue', exact: true }).click();
  expect((await created).ok()).toBe(true);
  await page.getByRole('heading', { name: 'Tourist', exact: true }).click();
  await expect(page.getByText('New member?', { exact: true })).toHaveCount(0);
}

// Keep the form open while the test installs its observers for automatic submission.
async function leaveLastConfirmationOpen(form: Locator): Promise<Locator> {
  const checks = await form.getByRole('checkbox').all();
  const last = checks.at(-1);
  if (!last) throw new Error('The drop-off form has no confirmations');
  for (const check of checks.slice(0, -1)) await check.check();
  await expect(last).not.toBeChecked();
  return last;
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

/** What the care-note case saw of the family's write and its retry. */
interface CareNoteRetry {
  patchCount: number;
  firstPatch: { key: string | undefined; body: Record<string, unknown> } | undefined;
  retriedPatch: { key: string | undefined; body: Record<string, unknown> } | undefined;
  /** The `child.update` audit rows of this child written from the family's first Done on. */
  audited: unknown[];
}

/**
 * SCRUM-1020 — A SAVED CHILD'S CARE NOTE, CHANGED BY THE FAMILY ON THE
 * DISPLAY, IS ON THE CHILD'S RECORD BEFORE THE SALE MOVES ON, AND A REPLY
 * LOST ON THE WAY BACK IS NOT LOST.
 *
 * The case at this place pinned the same guarantee on the display's
 * saved-child review ("still correct?"): an edit there was saved before Done,
 * and a save whose reply was lost was retried under the same key, so the
 * platform answered from the first write. SCRUM-1018 removed that review; the
 * care notes are where a family changes a saved child's record on the display
 * now, written by the family's Done ahead of the registration
 * (`lib/displayCareNotes`, `lib/gateChildren`). The two tests below run it.
 */
async function careNoteLostReply(page: Page, browser: Browser, baseURL: string): Promise<CareNoteRetry> {
  await page.goto('/');
  await signIn(page);
  const fixture = await pairedDisplay(browser, page, baseURL);
  let releaseLostReply: (() => void) | undefined;
  let restore: { id: string; allergies: string | null } | undefined;
  const writes: string[] = [];
  const observeWrites = (request: Request) => {
    const pathname = new URL(request.url()).pathname;
    if (request.method() === 'PATCH' && restore && pathname === `/api/members/children/${restore.id}`) writes.push('care');
    if (request.method() === 'POST' && pathname === '/api/checkin/registrations') writes.push('registration');
  };
  try {
    const lookup = page.waitForResponse(response => response.url().includes('/api/members/lookup?') && response.status() === 200);
    await typePhone(fixture.display, MEMBER_PHONE);
    await fixture.display.getByRole('button', { name: 'Continue', exact: true }).click();
    const original = (await (await lookup).json()).member;
    const saved = original?.children?.find((child: { name: string }) => child.name === 'Nong Ploy');
    expect(typeof saved?.id === 'string' && typeof saved.allergies === 'string' && saved.allergies.trim().length > 0).toBe(true);
    restore = { id: saved.id, allergies: saved.allergies };
    await visitWithPloyAlone(page);
    await expect(page.getByText('Visit confirmed', { exact: true })).toBeVisible();
    await page.getByRole('heading', { name: 'Thai', exact: true }).click();
    await page.getByRole('heading', { name: '1 Hour Play', exact: true }).click();
    await page.getByRole('button', { name: 'Remove one Adults', exact: true }).first().click();
    await displayWithoutCamera(fixture.display);
    const published = fixture.display.waitForResponse(async response => response.url().endsWith('/display/session')
      && response.status() === 200 && (await response.json()).document?.prompt?.kind === 'consent');
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    const prompt = (await (await published).json()).document.prompt;
    // SCRUM-1018 — the ticked child goes straight to the form: the agreements
    // alone, the child shown from the profile. SCRUM-1020 — with her saved
    // allergy note, for the family to update.
    expect(prompt.agreementsOnly === true && prompt.slots.length === 1 && prompt.slots[0].saved === true
      && prompt.slots[0].careShown === true && prompt.slots[0].allergiesMedical === saved.allergies).toBe(true);
    const consent = fixture.display.getByTestId('display-consent');
    await expect(consent).toBeVisible({ timeout: 20_000 });
    await expect(fixture.display.getByTestId('display-child-review')).toHaveCount(0);
    for (const viewport of [{ width: 1024, height: 768 }, { width: 1280, height: 800 }]) {
      await fixture.display.setViewportSize(viewport);
      expect(await fixture.display.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    }
    await fixture.display.setViewportSize({ width: 1024, height: 768 });
    const allergies = consent.getByTestId('consent-saved-allergies');
    await expect(allergies).toHaveValue(saved.allergies);

    // The family updates the note on their screen; the till tells staff as it happens.
    const edited = `${saved.allergies.trim()} ZZ TEST sesame too`;
    await allergies.fill(edited);
    await expect(page.getByTestId('consent-display-care')).toContainText('ZZ TEST sesame too', { timeout: 20_000 });
    const finalConfirmation = await leaveLastConfirmationOpen(consent);
    await staffCamera(page);
    await staffTakesPhoto(page);
    await expect(consent.getByTestId('consent-photo-received')).toBeVisible({ timeout: 20_000 });
    const done = consent.getByRole('button', { name: 'Done', exact: true });
    await expect(done).toBeEnabled({ timeout: 20_000 });

    const seen: CareNoteRetry = { patchCount: 0, firstPatch: undefined, retriedPatch: undefined, audited: [] };
    let signalCommitted: (() => void) | undefined;
    const committed = new Promise<void>(resolve => { signalCommitted = resolve; });
    const lostReply = new Promise<void>(resolve => { releaseLostReply = resolve; });
    await page.route(`**/api/members/children/${saved.id}`, async route => {
      if (route.request().method() !== 'PATCH') { await route.continue(); return; }
      seen.patchCount += 1;
      const sent = { key: route.request().headers()['idempotency-key'], body: route.request().postDataJSON() };
      if (seen.patchCount === 1) {
        seen.firstPatch = sent;
        const actual = await route.fetch();
        expect(actual.status()).toBe(200);
        signalCommitted?.();
        await lostReply;
        // The write reached the platform but its upstream reply was lost.
        // A socket abort now correctly moves the till to the box (OD-1),
        // which completes this write; it cannot exercise the platform retry.
        await route.fulfill({ status: 504, contentType: 'application/json',
          body: JSON.stringify({ error: { code: 'UPSTREAM_TIMEOUT', message: 'The upstream save reply was lost' } }) });
      } else {
        seen.retriedPatch = sent;
        await route.continue();
      }
    });
    const startedAt = new Date(Date.now() - 1_000).toISOString();
    page.on('request', observeWrites);
    // The last confirmation submits automatically. Install the lost-reply probe first.
    await finalConfirmation.click();
    await committed;
    // The family's change alone, named as theirs, for the family identified here,
    // under the action id its key was minted for (SCRUM-1060: the box's fact
    // for the same change carries it too).
    const firstKey = seen.firstPatch?.key ?? '';
    expect(seen.firstPatch?.body).toEqual({ source: 'customer_display', memberId: original.id, allergies: edited,
      actionId: firstKey.slice(firstKey.indexOf(':') + 1) });
    expect(firstKey).toMatch(/^gate-child:[0-9a-f-]{36}$/);
    // On the child's record before anything is registered or the sale moves on.
    const profile = await fixture.admin.get(`/api/members/${original.id}`);
    expect(profile.status()).toBe(200);
    const written = (await profile.json()).member.children.find((child: { id: string }) => child.id === saved.id);
    expect(written?.allergies).toBe(edited);
    expect(writes).toEqual(['care']);
    await captureLocalCheck(fixture.display, 'ticket-display-care-save-pending-local.png');
    releaseLostReply?.();
    // The reply is lost: the Done could not be saved. Nothing is registered,
    // the form and the family's note stay, and staff are told why.
    await expect(consent.getByTestId('consent-not-saved')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('consent-staff-status')).toContainText('could not be saved');
    await expect(page.getByTestId('staff-guest-form')).toBeVisible();
    await expect(allergies).toHaveValue(edited);
    expect(writes).toEqual(['care']);
    await captureLocalCheck(fixture.display, 'ticket-display-care-retry-local.png');

    // The family presses Done again: the change is sent again, the child
    // registered once, and the sale moves on.
    const movedOn = fixture.display.waitForResponse(async response => {
      if (!response.url().endsWith('/display/session') || response.status() !== 200) return false;
      const document = (await response.json().catch(() => null))?.document;
      return document?.stage === (prompt.slots[0].requirement === 'nanny' ? 'order' : 'payment');
    }, { timeout: 45_000 });
    await expect(done).toBeEnabled({ timeout: 20_000 });
    await done.click();
    await movedOn;
    await expect(page.getByRole('heading', { name: 'Children playing alone', exact: true })).toBeHidden({ timeout: 30_000 });
    await expect(consent).toBeHidden({ timeout: 30_000 });
    expect(writes).toEqual(['care', 'care', 'registration']);
    const after = await fixture.admin.get(`/api/members/${original.id}`);
    expect((await after.json()).member.children.find((child: { id: string }) => child.id === saved.id)?.allergies).toBe(edited);
    const trail = await fixture.admin.get('/api/audit', {
      params: { entityType: 'child', entityId: saved.id, action: 'child.update', from: startedAt },
    });
    expect(trail.status()).toBe(200);
    seen.audited = (await trail.json()).entries;
    // Leave the counter as the next case finds it.
    await page.getByRole('button', { name: 'Cancel', exact: true }).first().click();
    await expect(page.getByText('Membership Check', { exact: true })).toBeVisible({ timeout: 30_000 });
    return seen;
  } finally {
    releaseLostReply?.();
    page.off('request', observeWrites);
    try {
      if (restore) {
        await page.unroute(`**/api/members/children/${restore.id}`);
        const restored = await fixture.admin.patch(`/api/members/children/${restore.id}`, {
          data: { allergies: restore.allergies },
          headers: { 'Idempotency-Key': `display-smoke-child-cleanup-${crypto.randomUUID()}` },
        });
        expect(restored.status()).toBe(200);
      }
      await handOverTill(page, fixture);
    } finally {
      try { await fixture.cleanup(); } finally { await clearStaffPage(page); }
    }
  }
}

test('separate display care-note edit persists before Done and retries a lost upstream save reply', async ({ page, browser, baseURL }) => {
  test.setTimeout(150_000);
  requireLocalFixture(baseURL);
  const retry = await careNoteLostReply(page, browser, baseURL);
  // Retried, not lost: the same change sent again after the lost reply.
  expect(retry.patchCount).toBe(2);
  expect(retry.retriedPatch?.body).toEqual(retry.firstPatch?.body);
});

/**
 * SCRUM-1053 — THE RETRY OF A CARE NOTE WHOSE REPLY WAS LOST IS THE FIRST
 * WRITE, NOT A SECOND ONE. The care-note write goes under the key the gate
 * holds for that change (`gateWriteKey` in `lib/gateChildren`), as the
 * display's saved-child review held its write: the next Done sends the same
 * key and body, the platform answers from the first write, and the child's
 * audit trail shows the family's one edit once.
 */
test('separate display care-note retry after a lost reply is the same write, audited once', async ({ page, browser, baseURL }) => {
  test.setTimeout(150_000);
  requireLocalFixture(baseURL);
  const retry = await careNoteLostReply(page, browser, baseURL);
  expect(typeof retry.firstPatch?.key === 'string' && retry.retriedPatch?.key === retry.firstPatch.key,
    'the retried care-note write carries the first write\'s idempotency key').toBe(true);
  expect(retry.audited, 'one audited change for the family\'s one edit').toHaveLength(1);
});

test('separate display guest F&B uses the captured order through lock, cash payment and pickup', async ({ page, browser, baseURL }) => {
  test.setTimeout(120_000);
  requireLocalFixture(baseURL);
  await page.goto('/');
  await signIn(page);
  const fixture = await pairedDisplay(browser, page, baseURL);
  const fnbSession = (stage: string, discounted = false) => {
    let lastStatus: number | null = null;
    let lastStage = 'none';
    let lastKind = 'none';
    let lastSupported = false;
    return fixture.display.waitForResponse(async response => {
      if (!response.url().endsWith('/display/session')) return false;
      lastStatus = response.status();
      if (lastStatus !== 200) return false;
      const document = (await response.json().catch(() => null))?.document;
      lastStage = ['identify', 'welcome', 'order', 'input', 'payment', 'thankyou'].includes(document?.stage) ? document.stage : 'other';
      lastKind = document?.cart?.kind === 'fnb' ? 'fnb' : 'other';
      lastSupported = document?.cart?.supported === true;
      return document?.stage === stage && lastKind === 'fnb' && lastSupported
        && (!discounted || document.cart.manualDiscounts?.length === 1);
    }).catch(() => {
      throw new Error(`F&B display ${stage} response missing (status=${lastStatus}, stage=${lastStage}, kind=${lastKind}, supported=${lastSupported})`);
    });
  };
  try {
    const welcome = fnbSession('welcome');
    await page.getByRole('button', { name: 'F&B', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Scan Wristband', exact: true })).toBeVisible();
    await welcome;
    const publicFnb = fixture.display.getByTestId('display-fnb');
    await expect(publicFnb.getByRole('heading', { name: 'Order here', exact: true })).toBeVisible({ timeout: 20_000 });
    await page.getByRole('button', { name: /No wristband.*continue as guest/ }).click();
    await page.getByPlaceholder('Search dish…').fill('French Fries');
    await page.getByRole('button', { name: /French Fries/ }).click();
    const options = page.getByRole('dialog');
    await options.getByRole('button', { name: /Cheese sauce/ }).click();
    await options.getByRole('button', { name: 'Add one French Fries', exact: true }).click();
    await options.getByPlaceholder('e.g. no pickles, extra crispy').fill('Local menu note');
    const added = fnbSession('order');
    await options.getByRole('button', { name: /^Add to order/ }).click();
    await added;
    await expect(publicFnb.getByTestId('fnb-display-line')).toHaveCount(1, { timeout: 20_000 });
    await expect(publicFnb.getByText('Cheese sauce', { exact: true })).toBeVisible();
    await expect(publicFnb.getByText('Local menu note', { exact: true })).toBeVisible();

    // SCRUM-1213 — the manual discount opens from the "Discount or voucher" window, which closes for it.
    await page.getByRole('button', { name: /^Discount or voucher/ }).click();
    await page.getByRole('dialog', { name: 'Discount or voucher' }).getByRole('button', { name: 'Add manual discount', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Discount or voucher' })).toHaveCount(0);
    const discount = page.getByRole('dialog');
    await discount.getByRole('button', { name: '1', exact: true }).click();
    await discount.getByRole('button', { name: '0', exact: true }).click();
    await discount.getByText(/^Reason/).locator('..').getByRole('button').first().click();
    const quoted = page.waitForResponse(response => response.url().endsWith('/api/sales/quote')
      && response.request().method() === 'POST' && response.status() === 200
      && response.request().postDataJSON()?.manualDiscounts?.length === 1);
    const discounted = fnbSession('order', true);
    await discount.getByRole('button', { name: /^Apply/ }).click();
    const quote = (await (await quoted).json()).quote;
    const document = (await (await discounted).json()).document;
    const line = document.cart.lines[0];
    expect(document.step === null && document.member === null && document.prompt === null).toBe(true);
    expect(line.qty === 2 && line.name === 'French Fries' && line.basePrice === 90
      && line.modifiers.some((modifier: { optionName: string; price: number }) => modifier.optionName === 'Cheese sauce' && modifier.price === 25)).toBe(true);
    expect(Math.round(document.totals.total * 100) === quote.totals.grossSatang).toBe(true);
    const discountId = document.cart.manualDiscounts[0].id;
    expect(document.totals.manualAmounts[discountId] > 0).toBe(true);
    await expect(publicFnb.getByText(`฿${line.basePrice} base`, { exact: true })).toBeVisible();
    await expect(publicFnb.getByText(`฿${line.lineTotal}`, { exact: true })).toBeVisible();
    await expect(publicFnb.getByText(`−฿${document.totals.manualAmounts[discountId]}`, { exact: true })).toBeVisible();
    await expect(publicFnb.getByText(`฿${document.totals.total}`, { exact: true })).toBeVisible();
    await expect(publicFnb.getByText(/credit balance|remaining credit|allergy|medical|prepaid|staff benefit/i)).toHaveCount(0);
    for (const viewport of [{ width: 1024, height: 768 }, { width: 1280, height: 800 }]) {
      await fixture.display.setViewportSize(viewport);
      expect(await fixture.display.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    }
    await fixture.display.setViewportSize({ width: 1024, height: 768 });
    await captureLocalCheck(fixture.display, 'fnb-display-order-local.png');

    await page.getByLabel('Lock screen').click();
    await expect(page.getByRole('heading', { name: 'Locked', exact: true })).toBeVisible();
    const locked = (await (await fnbSession('order', true)).json()).document;
    expect(JSON.stringify(locked.cart) === JSON.stringify(document.cart)
      && JSON.stringify(locked.totals) === JSON.stringify(document.totals)).toBe(true);
    await unlock(page);
    await expect(page.getByRole('button', { name: `Charge ฿${document.totals.total}`, exact: true })).toBeVisible();
    await expect(publicFnb.getByText('Local menu note', { exact: true })).toBeVisible();
    await publicFnb.getByLabel('Change language').click();
    const languageSet = fixture.display.waitForResponse(response => response.url().endsWith('/display/intents')
      && response.request().postDataJSON()?.type === 'display.set_language'
      && response.request().postDataJSON()?.payload?.language === 'fr' && response.status() === 200);
    await publicFnb.getByRole('button', { name: 'Français', exact: true }).click();
    // The publisher may advance the sequence before the language gesture.
    // The display rehydrates and retries; prove the eventual accepted response.
    expect((await (await languageSet).json()).document?.language === 'fr').toBe(true);
    await expect(publicFnb.getByText('Frites', { exact: true })).toBeVisible();
    // The pill's own name follows the language it has just been set to (SCRUM-729).
    await publicFnb.getByLabel('Changer de langue').click();
    const languageReset = fixture.display.waitForResponse(response => response.url().endsWith('/display/intents')
      && response.request().postDataJSON()?.type === 'display.set_language'
      && response.request().postDataJSON()?.payload?.language === 'en' && response.status() === 200);
    await publicFnb.getByRole('button', { name: 'English', exact: true }).click();
    expect((await (await languageReset).json()).document?.language === 'en').toBe(true);
    await expect(publicFnb.getByLabel('Change language')).toBeVisible();

    const payment = fnbSession('payment');
    await page.getByRole('button', { name: `Charge ฿${document.totals.total}`, exact: true }).click();
    const pickup = page.getByRole('dialog', { name: 'Pick-up code', exact: true });
    await pickup.getByRole('button', { name: '1', exact: true }).click();
    await pickup.getByRole('button', { name: '2', exact: true }).click();
    await pickup.getByRole('button', { name: /^Continue to payment/ }).click();
    const paymentDocument = (await (await payment).json()).document;
    expect(paymentDocument.cart.completion === null && paymentDocument.prompt === null
      && paymentDocument.payment.amountSatang === Math.round(document.totals.total * 100)).toBe(true);
    await expect(publicFnb.getByText('Amount to pay', { exact: true })).toBeVisible({ timeout: 20_000 });
    await captureLocalCheck(fixture.display, 'fnb-display-payment-local.png');
    await page.getByRole('button', { name: /^Cash / }).click();
    await page.getByLabel('Cash received', { exact: true }).fill((document.totals.total + 10).toFixed(2));
    const finalised = page.waitForResponse(response => /\/api\/sales\/[^/]+\/finalise$/.test(new URL(response.url()).pathname)
      && response.request().method() === 'POST' && response.status() === 200);
    const thankyou = fnbSession('thankyou');
    await page.getByRole('button', { name: 'Record cash', exact: true }).click();
    const finalResponse = await finalised;
    const written = (await finalResponse.json()).sale;
    expect(written?.status === 'finalised' && written.totals.grossSatang === quote.totals.grossSatang).toBe(true);
    const completed = (await (await thankyou).json()).document;
    const summary = completed.cart.completion;
    expect(summary?.saleId === written.id && typeof summary.pickupCode === 'string' && summary.pickupCode.length > 0
      && Math.round(summary.total * 100) === written.totals.grossSatang
      && summary.payment.cash === summary.total && summary.payment.card === 0 && summary.payment.promptpay === 0).toBe(true);
    await expect(page.getByRole('heading', { name: 'Order Confirmed', exact: true })).toBeVisible();
    await expect(publicFnb.getByRole('heading', { name: 'Thank you!', exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(publicFnb.getByText(summary.pickupCode, { exact: true })).toBeVisible();
    await expect(publicFnb.getByText('Cash', { exact: true })).toBeVisible();
    await expect(publicFnb.getByText(/credit balance|remaining credit|fnb credit/i)).toHaveCount(0);
    await captureLocalCheck(fixture.display, 'fnb-display-completed-local.png');
  } finally {
    try {
      if (await page.getByRole('heading', { name: 'Locked', exact: true }).isVisible()) await unlock(page);
      if (await page.getByLabel('Lock screen').isVisible()) { await fixture.releaseLease(); await signOut(page); }
    } finally {
      try { await fixture.cleanup(); } finally { await clearStaffPage(page); }
    }
  }
});

test('separate display guardian acknowledgement retains lock and retry, while staff authorises private readiness', async ({ page, browser, baseURL }) => {
  test.setTimeout(150_000);
  requireLocalFixture(baseURL);
  await page.goto('/');
  await signIn(page);
  const fixture = await pairedDisplay(browser, page, baseURL);
  let blockRead = false;
  let publicWrites = 0;
  let businessWrites = 0;
  const observe = (request: Request) => {
    if (!['POST', 'PATCH', 'PUT', 'DELETE'].includes(request.method())) return;
    const pathname = new URL(request.url()).pathname;
    if (/^\/api\/(payments|check-?ins?|registrations?|visits|checkout)(\/|$)/.test(pathname)
      || pathname === '/api/sales' || /^\/api\/sales\/[^/]+\/finalise$/.test(pathname)
      || /^\/api\/members\/[^/]+\/children(\/|$)/.test(pathname)) businessWrites += 1;
  };
  const readConsent = (ready?: boolean, completed?: boolean) => fixture.display.waitForResponse(async response => {
    if (!response.url().endsWith('/display/session') || response.status() !== 200) return false;
    const document = (await response.json()).document;
    return document?.prompt?.kind === 'consent' && (ready === undefined || document.prompt.canContinue === ready)
      && (completed === undefined || document.prompt.completed === completed);
  });
  try {
    const lookup = page.waitForResponse(response => response.url().includes('/api/members/lookup?') && response.status() === 200);
    await typePhone(fixture.display, MEMBER_PHONE);
    await fixture.display.getByRole('button', { name: 'Continue', exact: true }).click();
    await lookup;
    await visitWithPloyAlone(page);
    await page.getByRole('heading', { name: 'Thai', exact: true }).click();
    await page.getByRole('heading', { name: '1 Hour Play', exact: true }).click();
    await page.getByRole('button', { name: 'Remove one Adults', exact: true }).first().click();
    // SCRUM-857 — the park's display has no webcam yet: this screen reports
    // none, so the form says reception takes the photo, and staff take it on
    // the till below, as the demo will.
    await displayWithoutCamera(fixture.display);
    // SCRUM-1018 — the till's Continue opens the form itself: the child ticked
    // at the membership check was confirmed there (no "still correct?" review).
    const opened = readConsent(false);
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    const document = (await (await opened).json()).document;
    expect(document.step === null && document.prompt.slots.length === 1 && document.prompt.staffReady === false).toBe(true);
    const consent = fixture.display.getByTestId('display-consent');
    await expect(consent).toBeVisible({ timeout: 20_000 });
    await expect(fixture.display.getByTestId('display-child-review')).toHaveCount(0);
    // Returning guests start with their saved contact and can correct it on this form.
    expect(document.prompt.agreementsOnly).toBe(true);
    expect(document.prompt.guardianFixed).toBeUndefined();
    expect(document.prompt.phoneFixed).toBeUndefined();
    // SCRUM-857 — `photo` (needed or taken, never the picture) marks the child
    // whose photo the family may take on this screen. SCRUM-1020 — a saved
    // child in care: the family sees the allergy and medical notes the till
    // holds and may update them (SCRUM-764 kept them off the public form;
    // SCRUM-1020 replaced that). SCRUM-1021 — the food credit, included and extra.
    expect(document.prompt.slots.every((slot: Record<string, unknown>) => Object.keys(slot).every(key =>
      ['id', 'name', 'ageYears', 'requirement', 'dateOfBirth', 'saved', 'photo', 'careShown', 'allergiesMedical',
        'medicalNotes', 'medicalAlert', 'allergiesNone', 'includedCreditTHB', 'extraCreditTHB'].includes(key)))).toBe(true);
    expect(document.prompt.slots.every((slot: Record<string, unknown>) => slot.photo === undefined || slot.photo === 'needed')).toBe(true);
    // Still never on the family's screen: food notes, the photo, waivers, the saved record's id, the policy.
    expect(/foodRestrictions|childPhotoUrl|data:image|waived|savedChildId|policy/.test(JSON.stringify(document))).toBe(false);
    await expect(consent.locator('video, canvas, input[type="file"]')).toHaveCount(0);
    for (const viewport of [{ width: 1024, height: 768 }, { width: 1280, height: 800 }]) {
      await fixture.display.setViewportSize(viewport);
      expect(await fixture.display.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    }
    await fixture.display.setViewportSize({ width: 1024, height: 768 });
    page.on('request', observe); fixture.display.on('request', observe);
    // SCRUM-1018 — one step on the family's screen (it was three, SCRUM-764):
    // the child shown from the saved profile, with the care notes to update
    // (SCRUM-1020), then the agreements.
    await expect(consent.getByTestId('consent-steps')).toHaveCount(0);
    await expect(consent.getByTestId('consent-child-shown')).toHaveCount(1);
    await expect(consent.getByTestId('consent-saved-care')).toHaveCount(1);
    await expect(consent.getByTestId('consent-photo-fallback')).toHaveText(
      'No camera available · Reception will take the photo of you both at the counter instead.');
    await expect(consent.locator('video')).toHaveCount(0);
    const guestName = consent.getByLabel('Parent / guardian name', { exact: true });
    const guestPhone = consent.locator('input[type="tel"]');
    await expect(guestName).toHaveValue('Mali');
    await expect(guestPhone).toBeEditable();
    expect((await guestPhone.inputValue()).replace(/\D/g, '').endsWith(MEMBER_PHONE.replace(/^0/, ''))).toBe(true);
    await expect(consent.getByTestId('public-consent-contact-confirm')).toHaveCount(0);
    for (const channel of ['WhatsApp', 'Telegram', 'LINE']) await expect(consent.getByTitle(channel, { exact: true })).toBeVisible();
    await consent.getByTitle('Telegram', { exact: true }).click();
    // The confirmations are ticked now; the guardian's acknowledgement goes in
    // after the staff lock below, so one live fill is sent then: the one whose
    // reply is lost and retried.
    const acknowledgement = consent.getByTestId('public-consent-ack');
    for (const checkbox of await consent.getByRole('checkbox').all()) {
      if (await checkbox.getAttribute('data-testid') !== 'public-consent-ack') await checkbox.check();
    }
    // SCRUM-857 — the form travels as it is filled: with everything taken by
    // the till, the agreements step offers Done (not Continue) without a press.
    await expect(consent.getByRole('button', { name: 'Done', exact: true })).toBeVisible({ timeout: 20_000 });
    await page.getByLabel('Lock screen').click();
    await expect(page.getByRole('heading', { name: 'Locked', exact: true })).toBeVisible();
    await expect(guestName).toHaveValue('Mali');
    let originalGesture: { actionId: string; payload: unknown } | undefined;
    await fixture.display.route('**/display/session', async route => {
      if (blockRead) await route.abort('failed'); else await route.continue();
    });
    await fixture.display.route('**/display/intents', async route => {
      const body = route.request().postDataJSON();
      if (body.type !== 'display.consent' || body.payload.action !== 'fill') { await route.continue(); return; }
      publicWrites += 1;
      if (publicWrites === 1) {
        originalGesture = { actionId: body.actionId, payload: body.payload };
        blockRead = true;
        const actual = await route.fetch();
        expect(actual.status()).toBe(200);
        await route.abort('failed');
      } else {
        expect(body.actionId === originalGesture?.actionId && JSON.stringify(body.payload) === JSON.stringify(originalGesture?.payload)).toBe(true);
        blockRead = false;
        await route.continue();
      }
    });
    // SCRUM-857 — no Continue press: the family's tick is sent by itself,
    // and it is that fill whose reply is lost here.
    await acknowledgement.check();
    await expect(fixture.display.getByRole('button', { name: 'Retry', exact: true })).toBeVisible({ timeout: 20_000 });
    await fixture.display.getByRole('button', { name: 'Retry', exact: true }).click();
    await expect.poll(() => publicWrites).toBe(2);
    await fixture.display.unroute('**/display/intents');
    await unlock(page);
    await expect(acknowledgement).toBeChecked();
    // SCRUM-1220 — Done is never greyed: pressed before the photo, it would say so at the photo.
    await expect(consent.getByRole('button', { name: 'Done', exact: true })).toBeEnabled();
    await captureLocalCheck(fixture.display, 'ticket-display-consent-pending-local.png');

    // Ask for help while the photo is outstanding, before the form can auto-submit.
    await expect(consent.getByRole('button', { name: 'Ask the team', exact: true })).toBeVisible({ timeout: 20_000 });
    await consent.getByRole('button', { name: 'Ask the team', exact: true }).click();
    // SCRUM-764 — the form stays on the family's screen (the ticks are theirs);
    // the till says they asked, and reception helps with the details there.
    await expect(consent.getByText('The team is coming to help you.', { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(/The family asked for help/)).toBeVisible({ timeout: 20_000 });
    expect(businessWrites === 0).toBe(true);
    // A reception help request belongs to this visit. Reloading the guest
    // screen keeps the acknowledgement and cannot call the team twice.
    await fixture.display.reload();
    await expect(consent.getByText('The team is coming to help you.', { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(consent.getByRole('button', { name: 'Ask the team', exact: true })).toBeDisabled();
    await expect(page.getByText(/The family asked for help/)).toBeVisible();

    await staffCamera(page);
    await page.getByRole('button', { name: 'Edit details', exact: true }).click();
    const privateForm = page.getByRole('dialog', { name: 'Edit details', exact: true });
    // SCRUM-1018 — staff's copy holds the profile's name and the number the
    // family started with: staff correct them here, the family cannot.
    await expect(privateForm.getByPlaceholder('Your full name', { exact: true })).toHaveValue('Mali', { timeout: 20_000 });
    await expect(privateForm.locator('input[type="tel"]')).toHaveValue(new RegExp(`^0?${MEMBER_PHONE.slice(1)}$`));
    // SCRUM-863 — the channel the family chose on their screen.
    await expect(privateForm.getByTitle('Telegram', { exact: true })).toHaveClass(/bg-sky-500\/15/);
    await privateForm.locator('input[type="tel"]').fill(FORM_PHONE.slice(1));
    // The food notes of a saved child stay off the family's screen (SCRUM-1020
    // shows the allergy and medical notes there now, so the private marker is here).
    await privateForm.getByTestId('consent-dietary').fill('Private local health marker');
    // SCRUM-1088 — a display is paired: the till's own camera is the one beside it.
    await privateForm.getByRole('button', { name: "Use this tablet's camera", exact: true }).click();
    await privateForm.getByRole('button', { name: 'Take photo', exact: true }).click();
    await expect(privateForm.getByAltText('Captured', { exact: true })).toBeVisible();
    const ready = readConsent(true);
    await privateForm.getByRole('button', { name: 'Close', exact: true }).click();
    const valid = (await (await ready).json()).document;
    expect(valid.prompt.guardianPhone).toBe(`+66${FORM_PHONE.slice(1)}`);
    expect(valid.prompt.contactChannel).toBe('telegram');
    // SCRUM-1018 — the number staff changed is shown, not confirmed: no tick is asked or sent.
    expect(valid.prompt.phoneFixed).toBeUndefined();
    expect(valid.prompt.contactConfirmed).toBeUndefined();
    expect(valid.prompt.staffReady === true && valid.prompt.consentAcknowledged === true
      && valid.prompt.confirmations.every((item: { required: boolean; acknowledged: boolean }) => !item.required || item.acknowledged)).toBe(true);
    expect(/Private local health marker|childPhotoUrl|data:image|foodRestrictions|waived/.test(JSON.stringify(valid))).toBe(false);
    await expect.poll(async () => (await guestPhone.inputValue()).replace(/\D/g, '').endsWith(FORM_PHONE.slice(1))).toBe(true);
    await expect(consent.getByRole('button', { name: 'Done', exact: true })).toBeEnabled({ timeout: 20_000 });

    // SCRUM-857 — staff's correction and the family's call for help come
    // before Done now: the family's Done moves the sale on by itself, so the
    // form is no longer there to correct after it (the owner's ruling of 8
    // November). What these steps prove is unchanged.
    await page.getByRole('button', { name: 'Edit details', exact: true }).click();
    await privateForm.getByPlaceholder('Your full name', { exact: true }).fill('ZZ TEST Mali corrected');
    await privateForm.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(guestName).toHaveValue('ZZ TEST Mali corrected', { timeout: 20_000 });
    // SCRUM-857 — THE FAMILY'S DONE MOVES THE SALE ON WITHOUT STAFF: the
    // registration is written once, the till leaves the form for what follows
    // (payment, or the nanny for a child who needs one) with no staff press,
    // and the display follows it instead of asking the family to wait.
    const registrations: { status: number; replay: boolean }[] = [];
    const countRegistration = (response: Response) => {
      if (response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/checkin/registrations') {
        registrations.push({ status: response.status(), replay: response.headers()['x-oto-replay'] === 'true' });
      }
    };
    page.on('response', countRegistration);
    const needsNanny = valid.prompt.slots[0].requirement === 'nanny';
    const movedOn = fixture.display.waitForResponse(async response => {
      if (!response.url().endsWith('/display/session') || response.status() !== 200) return false;
      const document = (await response.json().catch(() => null))?.document;
      return document?.stage === (needsNanny ? 'order' : 'payment');
    }, { timeout: 45_000 });
    await expect(consent.getByRole('button', { name: 'Done', exact: true })).toBeEnabled({ timeout: 20_000 });
    await consent.getByRole('button', { name: 'Done', exact: true }).click();
    await movedOn;
    await expect(page.getByRole('heading', { name: 'Children playing alone', exact: true })).toBeHidden({ timeout: 30_000 });
    if (!needsNanny) await expect(page.getByRole('heading', { name: 'Amount Due', exact: true })).toBeVisible({ timeout: 30_000 });
    await expect(consent).toBeHidden({ timeout: 30_000 });
    expect(registrations).toEqual([{ status: 200, replay: false }]);
    page.off('response', countRegistration);
    await captureLocalCheck(fixture.display, 'ticket-display-consent-complete-local.png');
    // Leave the counter as the next case finds it: the sale is cancelled at the
    // till, so no sale is left open on this station to be resumed there.
    await page.getByRole('button', { name: 'Cancel', exact: true }).first().click();
    await expect(page.getByText('Membership Check', { exact: true })).toBeVisible({ timeout: 30_000 });
  } catch (error) {
    await captureLocalCheck(page, 'consent-failure-staff-local.png').catch(() => undefined);
    throw error;
  } finally {
    blockRead = false;
    page.off('request', observe); fixture.display.off('request', observe);
    try {
      await handOverTill(page, fixture);
    } finally {
      try { await fixture.cleanup(); } finally { await clearStaffPage(page); }
    }
  }
});

/**
 * SCRUM-857 / SCRUM-874 — STAFF WATCH THE FAMILY FILL THE FORM, LIVE, AND A
 * DISPLAY THAT DROPS MID-FORM COMES BACK WITH IT. The owner's ruling of 12
 * November: the drop-off and nanny form on the paired display shows on the
 * till as the family fills it — the same form, on their step, every value as
 * they type, without anyone pressing Continue. A display reloaded mid-form
 * (as after a dropped connection or a new pairing) opens on the same step
 * with what the till holds and what it had not sent yet.
 *
 * SCRUM-1018 — a returning family is asked the agreements alone (the children,
 * the name and the number come from the profile), so this case follows a
 * family new to the park through the whole form: a number nobody has, held
 * under the number until named (SCRUM-1019 R1), who names the child, steps
 * through the care and types the parent's name.
 */
test('separate display drop-off form is mirrored live on the till and survives a reload mid-form', async ({ page, browser, baseURL }) => {
  test.setTimeout(150_000);
  requireLocalFixture(baseURL);
  await page.goto('/');
  await signIn(page);
  const fixture = await pairedDisplay(browser, page, baseURL);
  try {
    const coach = page.getByTestId('identify-coach');
    const observedHints: unknown[] = [];
    fixture.display.on('request', req => {
      if (req.method() !== 'POST' || !req.url().endsWith('/display/intents')) return;
      const intent = req.postDataJSON();
      if (intent?.type === 'display.identify_progress') observedHints.push(intent.payload.progress);
    });
    await fixture.display.getByRole('button', { name: '9', exact: true }).click();
    await expect(coach).toContainText('Phone number is incomplete', { timeout: 10_000 });
    const typedNickname = 'ZZ TEST Private nickname';
    await fixture.display.getByPlaceholder('e.g. Mama, John').fill(typedNickname);
    await expect(coach).toContainText('Entering an optional nickname');
    await expect(coach).toContainText('Nickname entered.');
    await expect(page.getByText(typedNickname, { exact: true })).toHaveCount(0);
    expect(observedHints.every(value => Object.keys(value as object).sort().join(',') === 'field,nicknameEntered,phoneState')).toBe(true);
    const proof = process.env.POS_FORMS_PROOF;
    if (proof) {
      await mkdir(proof, { recursive: true });
      await coach.screenshot({ path: resolve(proof, 'cashier-identification-coach.png') });
    }
    await fixture.display.getByPlaceholder('e.g. Mama, John').fill('');
    const eraser = fixture.display.getByRole('button', { name: /backspace|delete last/i }).first();
    if (await eraser.count()) await eraser.click();
    else await fixture.display.locator('input[type="tel"]').fill('');
    await newNumberOnDisplay(page, fixture.display, freshDigits());
    await expect(coach).toHaveCount(0);
    await page.getByRole('heading', { name: '1 Hour Play', exact: true }).click();
    await page.getByRole('button', { name: 'Remove one Adults', exact: true }).first().click();
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    const consent = fixture.display.getByTestId('display-consent');
    await expect(consent).toBeVisible({ timeout: 20_000 });

    // The till shows the same form beside the staff gate, on the family's step, read-only.
    const mirror = page.getByTestId('consent-mirror');
    await expect(mirror).toBeVisible({ timeout: 20_000 });
    await expect(mirror.getByTestId('consent-mirror-status')).toHaveText('The customer is filling this in');
    await expect(mirror.getByTestId('consent-child')).toHaveCount(1);
    await expect(mirror.getByTestId('read-only-guest-fields')).toHaveAttribute('inert', '');
    // The family names the child on their screen; the till's copy follows.
    await nameChildOnDisplay(fixture.display, consent, 'ZZ TEST Live child', 6);
    await expect(mirror.getByTestId('consent-child-name')).toHaveValue('ZZ TEST Live child', { timeout: 3_000 });
    // Focusing an existing value changes no answers. Reception should still see which child needs help.
    await consent.getByTestId('consent-child-name').focus();
    await expect(mirror.locator('[data-guest-active]')).toContainText('Child', { ignoreCase: true, timeout: 10_000 });
    await captureLocalCheck(page, 's857-mirror-children-local.png');

    // The family moves on: the till follows them, step by step.
    await consent.getByRole('button', { name: 'Continue', exact: true }).click();
    await expect(mirror.getByTestId('consent-care')).toHaveCount(1, { timeout: 3_000 });
    await consent.getByRole('button', { name: 'Continue', exact: true }).click();
    const staffName = mirror.getByLabel('Parent / guardian name', { exact: true });
    await expect(staffName).toBeVisible({ timeout: 3_000 });

    // What they type is on the till within a second, with no Continue pressed.
    const familyName = consent.locator('#public-consent-guardian');
    await familyName.pressSequentially('Live guardian', { delay: 40 });
    const typed = Date.now();
    await expect.poll(() => staffName.inputValue(), { timeout: 1_000, intervals: [20] }).toBe('Live guardian');
    expect(Date.now() - typed).toBeLessThan(1_000);

    // The family switches their screen to Thai: staff keep reading it in English, values as typed.
    await consent.getByRole('button', { name: 'Change language', exact: true }).click();
    await fixture.display.getByRole('button', { name: 'ไทย', exact: true }).click();
    await expect(consent.getByText('ข้อตกลง', { exact: false }).first()).toBeVisible({ timeout: 5_000 });
    await expect(mirror.getByTestId('consent-mirror-status')).toHaveText('The customer is filling this in');
    await expect(mirror.getByRole('heading', { name: /Agreements/ })).toBeVisible();
    await expect(staffName).toHaveValue('Live guardian');
    await captureLocalCheck(page, 's857-mirror-agreements-local.png');

    // SCRUM-874 — the line drops while they type: nothing reaches the till...
    await fixture.display.route('**/display/intents', route => route.abort('failed'));
    await familyName.fill('Live guardian Two');
    await fixture.display.waitForTimeout(800);
    await expect(staffName).toHaveValue('Live guardian');
    // ...and the display is reloaded (as after a re-pair) once the line is back.
    await fixture.display.unroute('**/display/intents');
    await fixture.display.reload();
    const back = fixture.display.getByTestId('display-consent');
    await expect(back).toBeVisible({ timeout: 20_000 });
    await expect(back.locator('#public-consent-guardian')).toHaveValue('Live guardian Two', { timeout: 5_000 });
    await expect(staffName).toHaveValue('Live guardian Two', { timeout: 5_000 });

    // Reloaded again with nothing unsent: the step and the values come back from the till.
    await fixture.display.reload();
    await expect(fixture.display.locator('#public-consent-guardian')).toHaveValue('Live guardian Two', { timeout: 20_000 });
    await captureLocalCheck(fixture.display, 's874-reloaded-mid-form-local.png');

    // Staff help from the till: the family's screen follows it.
    await page.getByRole('button', { name: 'Edit details', exact: true }).click();
    const privateForm = page.getByRole('dialog', { name: 'Edit details', exact: true });
    await expect(privateForm.getByPlaceholder('Your full name', { exact: true })).toHaveValue('Live guardian Two', { timeout: 20_000 });
    await privateForm.getByPlaceholder('Your full name', { exact: true }).fill('Live guardian Staff');
    await privateForm.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(fixture.display.locator('#public-consent-guardian')).toHaveValue('Live guardian Staff', { timeout: 5_000 });
    await expect(staffName).toHaveValue('Live guardian Staff');

    // Reception reloads during a live Thai form. Both screens resume on the
    // same family and step, with the original request for help intact.
    await consent.getByRole('button', { name: 'เปลี่ยนภาษา', exact: true }).first().click();
    await fixture.display.getByRole('button', { name: 'English', exact: true }).click();
    await consent.getByRole('button', { name: 'Ask the team', exact: true }).click();
    await expect(page.getByText(/The family asked for help/)).toBeVisible();
    let warned = false;
    page.once('dialog', async dialog => { warned = dialog.type() === 'beforeunload'; await dialog.accept(); });
    await page.reload();
    await expect(page.getByTestId('consent-mirror')).toBeVisible({ timeout: 20_000 });
    await expect(staffName).toHaveValue('Live guardian Staff');
    await expect(page.getByText(/The family asked for help/)).toBeVisible();
    await expect(familyName).toHaveValue('Live guardian Staff');
    await expect(consent.getByText('The team is coming to help you.', { exact: true })).toBeVisible();
    const formProof = process.env.POS_FORMS_PROOF;
    if (formProof) {
      await mkdir(formProof, { recursive: true });
      await staffName.screenshot({ path: resolve(formProof, 'cashier-reload-restored-field.png') });
      await consent.getByText('The team is coming to help you.', { exact: true }).screenshot({ path: resolve(formProof, 'guest-help-after-reload.png') });
      await page.getByText(/The family asked for help/).first().screenshot({ path: resolve(formProof, 'cashier-help-after-reload.png') });
    }
    expect(warned).toBe(true);

    // Reception can correct a bad number without leaving the paired form.
    const editor = page.getByTestId('edit-details');
    await page.getByTestId('edit-details-open').filter({ visible: true }).click();
    const mobile = editor.locator('input[type=tel]');
    await mobile.fill('123');
    await editor.getByRole('button', { name: 'Close', exact: true }).click();
    const warning = page.getByTestId('payment-contact-warning');
    await expect(warning).toContainText('mobile number and country code');
    await expect(page.getByRole('button', { name: 'Continue to payment' })).toBeDisabled();
    await expect(consent.getByTestId('consent-contact-invalid')).toBeVisible();
    await warning.getByRole('button', { name: 'Edit guardian contact' }).click();
    await mobile.fill(freshDigits());
    await editor.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(warning).toBeHidden();
    await expect(consent.getByTestId('consent-contact-invalid')).toBeHidden();
  } catch (error) {
    await captureLocalCheck(page, 's857-mirror-failure-staff-local.png').catch(() => undefined);
    await captureLocalCheck(fixture.display, 's857-mirror-failure-display-local.png').catch(() => undefined);
    throw error;
  } finally {
    try {
      await handOverTill(page, fixture);
    } finally {
      try { await fixture.cleanup(); } finally { await clearStaffPage(page); }
    }
  }
});

/**
 * SCRUM-857 — THE DROP-OFF FORM ON THE FAMILY'S SCREEN, ALL OF IT TOGETHER.
 * The family takes the child's photo on the paired display (a painted canvas
 * stands in for the webcam the park will mount), staff watch the form on the
 * till as it is filled, the photo included, and a form left half-done writes
 * nothing. On the next sale the family's own Done, once every check passes,
 * registers the child with that photo and moves the sale on with no staff
 * press (the owner's rulings of 8 and 12 November).
 *
 * SCRUM-1018 — a returning family is asked the agreements alone and no new
 * photo while staff decide on the last one, so each sale here is a family new
 * to the park (a number nobody has, held under the number until named,
 * SCRUM-1019 R1): the whole form, the child named and photographed and the
 * parent's name typed on their screen. The
 * number they gave at the start is shown on the form, not asked again.
 *
 * The local harness has no object storage (nor has CI), so the two photo
 * routes are answered here: the display's upload (POST
 * /api/display/consent-photos) and the till's collection of it (GET
 * /api/stations/:id/consent-photos/:fileId). Everything between them is the
 * real one: the photo answer through the station, the till keeping the
 * picture on the child, the mark coming back to the display, the family's
 * Done and the registration. The two routes have their own api test
 * (apps/api/test/s857-display-photo.test.ts).
 */
test('separate display drop-off: the family takes the photo, a half-done form writes nothing, and their Done moves the sale on', async ({ page, browser, baseURL }) => {
  test.setTimeout(240_000);
  requireLocalFixture(baseURL);
  await page.goto('/');
  await signIn(page);
  const fixture = await pairedDisplay(browser, page, baseURL);
  const uploads: { id: string; visitorId: string; slotId: string; dataUrl: string }[] = [];
  const registrations: { id: string | null; status: number; replay: boolean }[] = [];
  const registrationFiles: { ownerEntityId: string; contentType: string }[] = [];
  const watchFiles = (request: Request) => {
    if (request.method() !== 'POST' || new URL(request.url()).pathname !== '/api/files') return;
    const body = request.postDataJSON();
    if (body?.ownerEntityType === 'registration') registrationFiles.push({ ownerEntityId: body.ownerEntityId, contentType: body.contentType });
  };
  const countRegistration = async (response: Response) => {
    if (response.request().method() !== 'POST' || new URL(response.url()).pathname !== '/api/checkin/registrations') return;
    const entry = { id: null as string | null, status: response.status(), replay: response.headers()['x-oto-replay'] === 'true' };
    registrations.push(entry);
    entry.id = (await response.json().catch(() => null))?.id ?? null;
  };
  try {
    // The display's webcam, before any form opens (the form asks once whether there is one).
    await fixture.display.evaluate(() => {
      const canvas = document.createElement('canvas'); canvas.width = 640; canvas.height = 480;
      const context = canvas.getContext('2d')!; context.fillStyle = '#3a6f8f'; context.fillRect(0, 0, 640, 480);
      Object.defineProperty(navigator.mediaDevices, 'enumerateDevices', { configurable: true,
        value: async () => [{ kind: 'videoinput', deviceId: 'zz-test-camera', groupId: 'zz-test', label: '' }] });
      Object.defineProperty(navigator.mediaDevices, 'getUserMedia', { configurable: true, value: async () => {
        const stream = canvas.captureStream(5);
        window.setInterval(() => context.fillRect(0, 0, 640, 480), 100);
        return stream;
      } });
    });
    await fixture.display.route(url => url.pathname === '/api/display/consent-photos', async route => {
      const request = route.request();
      const body = request.postDataJSON();
      expect(/^Bearer /.test(request.headers().authorization ?? '') && body.contentType === 'image/jpeg').toBe(true);
      uploads.push({ id: body.id, visitorId: body.visitorId, slotId: body.slotId, dataUrl: `data:${body.contentType};base64,${body.data}` });
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ fileId: body.id }) });
    });
    await page.route(url => /^\/api\/stations\/[^/]+\/consent-photos\/[^/]+$/.test(url.pathname), async route => {
      const url = new URL(route.request().url());
      const upload = uploads.find(item => url.pathname.endsWith(`/consent-photos/${item.id}`));
      expect(!!upload && url.searchParams.get('visitorId') === upload.visitorId && url.searchParams.get('slotId') === upload.slotId).toBe(true);
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ dataUrl: upload!.dataUrl, contentType: 'image/jpeg' }) });
    });
    page.on('request', watchFiles);
    page.on('response', countRegistration);

    const consent = fixture.display.getByTestId('display-consent');
    const mirror = page.getByTestId('consent-mirror');
    const openForm = async (digits: string, child: string): Promise<{ needsNanny: boolean }> => {
      await newNumberOnDisplay(page, fixture.display, digits);
      await page.getByRole('heading', { name: '1 Hour Play', exact: true }).click();
      await page.getByRole('button', { name: 'Remove one Adults', exact: true }).first().click();
      await page.getByRole('button', { name: 'Continue', exact: true }).click();
      await expect(consent).toBeVisible({ timeout: 20_000 });
      await expect(mirror).toBeVisible({ timeout: 20_000 });
      // The family names the child; once aged, the till asks this display for
      // the photo of each child who needs the consent.
      const asked = fixture.display.waitForResponse(async response => {
        if (!response.url().endsWith('/display/session') || response.status() !== 200) return false;
        const prompt = (await response.json().catch(() => null))?.document?.prompt;
        return prompt?.kind === 'consent' && prompt.slots?.[0]?.ageYears !== null && prompt.slots?.[0]?.photo !== undefined;
      });
      await nameChildOnDisplay(fixture.display, consent, child, 6);
      const prompt = (await (await asked).json()).document.prompt;
      expect(prompt.slots.length === 1 && prompt.slots[0].photo === 'needed').toBe(true);
      return { needsNanny: prompt.slots[0].requirement === 'nanny' };
    };
    /** On the care step: the family's own camera, as the till's customer half has it. */
    const takePhoto = async () => {
      const photo = consent.getByTestId('consent-photo');
      await expect(photo.getByTestId('consent-photo-fallback')).toHaveCount(0);
      // The family opens the camera, frames the photo, then starts the countdown with the shutter.
      await photo.getByRole('button', { name: 'Take photo', exact: true }).click();
      await photo.getByRole('button', { name: 'Take the photo', exact: true }).click();
      await expect(photo.getByTestId('consent-photo-received')).toHaveText('The team has this photo.', { timeout: 20_000 });
      // Staff see it where the family took it, on the till's copy of their screen.
      await expect(mirror.getByTestId('consent-mirror-photo').locator('img'))
        .toHaveAttribute('src', /^data:image\/jpeg;base64,/, { timeout: 20_000 });
      await expect(page.getByText(/needs a photo taken/)).toHaveCount(0);
    };
    // The starting number is editable on the guest display and belongs to this visit.
    const expectGuestNumber = async (digits: string) => {
      const phone = consent.locator('input[type="tel"]');
      await expect(phone).toBeEditable();
      expect((await phone.inputValue()).replace(/\D/g, '').endsWith(digits.replace(/^0/, ''))).toBe(true);
      await expect(consent.getByTestId('public-consent-contact-confirm')).toHaveCount(0);
    };

    // 1. A form left half-done writes nothing: staff go back and cancel the sale.
    const halfDone = freshDigits();
    await openForm(halfDone, 'ZZ TEST Half-done child');
    await consent.getByRole('button', { name: 'Continue', exact: true }).click();
    await takePhoto();
    await consent.getByRole('button', { name: 'Continue', exact: true }).click();
    await consent.locator('#public-consent-guardian').fill('ZZ TEST Half-done guardian');
    await expect(mirror.getByLabel('Parent / guardian name', { exact: true })).toHaveValue('ZZ TEST Half-done guardian', { timeout: 5_000 });
    expect(uploads.length).toBe(1);
    await page.getByRole('button', { name: 'Back', exact: true }).first().click();
    await expect(consent).toBeHidden({ timeout: 30_000 });
    await page.getByRole('button', { name: 'Cancel', exact: true }).first().click();
    await expect(page.getByText('Membership Check', { exact: true })).toBeVisible({ timeout: 30_000 });
    await chooseLanguageFirst(fixture.display, 'en');
    expect(registrations).toEqual([]);
    expect(await fixture.display.evaluate(() => sessionStorage.getItem('oto.display.consentDraft.v1'))).toBeNull();
    // The half-done form changed no member either: the one the number made at
    // the start (SCRUM-1019 R1) is still held under the number, with no child.
    const held = await fixture.admin.get('/api/members/lookup', { params: { phone: `+66${halfDone}` } });
    expect(held.status()).toBe(200);
    const heldMember = (await held.json()).member;
    expect(String(heldMember?.nickname ?? '').replace(/\D/g, '').endsWith(halfDone)).toBe(true);
    expect(/[A-Za-z]/.test(String(heldMember?.nickname ?? ''))).toBe(false);
    expect(heldMember?.children ?? []).toEqual([]);

    // 2. The next family: back and forward through the form, then their own Done.
    const completedNumber = freshDigits();
    const { needsNanny } = await openForm(completedNumber, 'ZZ TEST Photo child');
    await consent.getByRole('button', { name: 'Continue', exact: true }).click();
    await takePhoto();
    expect(uploads.length).toBe(2);
    expect(uploads[1]!.visitorId === uploads[0]!.visitorId || uploads[1]!.id === uploads[0]!.id).toBe(false);
    await consent.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(consent.getByTestId('consent-child')).toHaveCount(1);
    await expect(mirror.getByTestId('consent-child')).toHaveCount(1, { timeout: 5_000 });
    await consent.getByRole('button', { name: 'Continue', exact: true }).click();
    await expect(consent.getByTestId('consent-photo-received')).toBeVisible();
    await consent.getByRole('button', { name: 'Continue', exact: true }).click();
    await consent.locator('#public-consent-guardian').fill('ZZ TEST Photo guardian');
    await expectGuestNumber(completedNumber);
    await expect(consent.getByTestId('consent-missing')).toContainText('Still needed before Done:');
    const finalConfirmation = await leaveLastConfirmationOpen(consent);
    await expect(consent.getByTestId('consent-missing')).toBeVisible();
    await expect(mirror.getByLabel('Parent / guardian name', { exact: true })).toHaveValue('ZZ TEST Photo guardian');
    await captureLocalCheck(page, 's857-joined-before-done-local.png');
    expect(registrations).toEqual([]);
    const movedOn = fixture.display.waitForResponse(async response => {
      if (!response.url().endsWith('/display/session') || response.status() !== 200) return false;
      const document = (await response.json().catch(() => null))?.document;
      return document?.stage === (needsNanny ? 'order' : 'payment');
    }, { timeout: 45_000 });
    await finalConfirmation.click();
    await movedOn;
    await expect(page.getByRole('heading', { name: 'Children playing alone', exact: true })).toBeHidden({ timeout: 30_000 });
    if (!needsNanny) await expect(page.getByRole('heading', { name: 'Amount Due', exact: true })).toBeVisible({ timeout: 30_000 });
    await expect(consent).toBeHidden({ timeout: 30_000 });
    await expect(mirror).toBeHidden();
    // One registration, written by the family's Done, and the photo they took went with it.
    expect(registrations.map(({ status, replay }) => ({ status, replay }))).toEqual([{ status: 200, replay: false }]);
    await expect.poll(() => registrationFiles.length, { timeout: 20_000 }).toBe(1);
    expect(registrationFiles[0]).toEqual({ ownerEntityId: registrations[0]!.id, contentType: 'image/jpeg' });
    await captureLocalCheck(fixture.display, 's857-joined-after-done-local.png');
    await page.getByRole('button', { name: 'Cancel', exact: true }).first().click();
    await expect(page.getByText('Membership Check', { exact: true })).toBeVisible({ timeout: 30_000 });

    // 3. Staff go back and cancel while the family's Done is being saved (the
    //    visit write held open): the cancelled sale registers nobody, and the
    //    next sale, which skips the children, carries no visit of theirs.
    await chooseLanguageFirst(fixture.display, 'en');
    const cancelled = freshDigits();
    await openForm(cancelled, 'ZZ TEST Cancelled child');
    await consent.getByRole('button', { name: 'Continue', exact: true }).click();
    await takePhoto();
    await consent.getByRole('button', { name: 'Continue', exact: true }).click();
    await consent.locator('#public-consent-guardian').fill('ZZ TEST Cancelled guardian');
    await expectGuestNumber(cancelled);
    const cancelledFinalConfirmation = await leaveLastConfirmationOpen(consent);
    let releaseVisit = () => undefined as void;
    const visitReleased = new Promise<void>(resolve => { releaseVisit = resolve; });
    let visitHeld = () => undefined as void;
    const visitReached = new Promise<void>(resolve => { visitHeld = resolve; });
    const visitWrite = (url: URL) => /^\/api\/visits(\/[^/]+\/children)?$/.test(url.pathname);
    await page.route(visitWrite, async route => {
      if (route.request().method() !== 'POST') { await route.continue(); return; }
      visitHeld();
      await visitReleased;
      await route.continue();
    });
    await cancelledFinalConfirmation.click();
    await visitReached;
    await page.getByRole('button', { name: 'Back', exact: true }).first().click();
    // Pay from the cart while the Done is still being saved: the gate does not
    // open afresh under its own run (which would clear the ids it writes with).
    await page.getByRole('button', { name: /^Pay ฿/ }).click();
    await expect(page.getByText('Still registering the children', { exact: true }).first()).toBeVisible({ timeout: 10_000 });
    await expect(page.getByRole('heading', { name: 'Children playing alone', exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Cancel', exact: true }).first().click();
    await expect(page.getByText('Membership Check', { exact: true })).toBeVisible({ timeout: 30_000 });
    // The next family: the same family again (a member since their number, and
    // the cancelled run saved their child before its visit write), the
    // children skipped, so no visit is theirs.
    await chooseLanguageFirst(fixture.display, 'en');
    const nextLookup = page.waitForResponse(response => response.url().includes('/api/members/lookup?') && response.status() === 200);
    await typePhone(fixture.display, cancelled);
    await fixture.display.getByRole('button', { name: 'Continue', exact: true }).click();
    await nextLookup;
    await expect(page.getByText("Who's visiting today?", { exact: true })).toBeVisible({ timeout: 20_000 });
    await page.getByRole('button', { name: 'Skip for now', exact: true }).click();
    // Only now does the cancelled run's visit write come back.
    const visitAnswered = page.waitForResponse(response => visitWrite(new URL(response.url())) && response.request().method() === 'POST');
    releaseVisit();
    await visitAnswered;
    await page.unroute(visitWrite);
    await page.waitForTimeout(2_000);
    // Soft, so the next sale's visit is checked as well when this fails.
    expect.soft(registrations, 'a sale cancelled mid-save registers nobody').toHaveLength(1);
    await expect(page.getByRole('heading', { name: 'Children playing alone', exact: true })).toHaveCount(0);
    await page.getByRole('heading', { name: 'Tourist', exact: true }).click();
    await page.getByRole('heading', { name: '1 Hour Play', exact: true }).click();
    const nextSale = page.waitForRequest(request => new URL(request.url()).pathname === '/api/sales' && request.method() === 'POST',
      { timeout: 30_000 });
    await page.getByRole('button', { name: /^Pay ฿/ }).click();
    const nextBody = (await nextSale).postDataJSON();
    expect(nextBody?.visitId, 'the next sale carries no visit of the cancelled family').toBeUndefined();
    await expect(page.getByRole('heading', { name: 'Amount Due', exact: true })).toBeVisible({ timeout: 30_000 });
    expect(registrations).toHaveLength(1);
    // Leave the counter as the next case finds it.
    await page.getByRole('button', { name: 'Cancel', exact: true }).first().click();
    await expect(page.getByText('Membership Check', { exact: true })).toBeVisible({ timeout: 30_000 });
  } catch (error) {
    await captureLocalCheck(page, 's857-joined-failure-staff-local.png').catch(() => undefined);
    await captureLocalCheck(fixture.display, 's857-joined-failure-display-local.png').catch(() => undefined);
    throw error;
  } finally {
    page.off('request', watchFiles);
    page.off('response', countRegistration);
    try {
      await handOverTill(page, fixture);
    } finally {
      try { await fixture.cleanup(); } finally { await clearStaffPage(page); }
    }
  }
});

test('separate display guest shop uses captured sizes, lock retention, disconnect fallback and settled cash split', async ({ page, browser, baseURL }) => {
  test.setTimeout(120_000);
  requireLocalFixture(baseURL);
  await page.goto('/');
  await signIn(page);
  const fixture = await pairedDisplay(browser, page, baseURL);
  const shopSession = (stage: string, quantity?: number, amountSatang?: number) => {
    let lastStatus: number | null = null;
    let lastStage = 'none';
    let lastSupported = false;
    return fixture.display.waitForResponse(async response => {
      if (!response.url().endsWith('/display/session')) return false;
      lastStatus = response.status();
      if (lastStatus !== 200) return false;
      const document = (await response.json().catch(() => null))?.document;
      lastStage = ['welcome', 'order', 'payment', 'thankyou'].includes(document?.stage) ? document.stage : 'other';
      lastSupported = document?.cart?.kind === 'merch' && document.cart.supported === true;
      return lastStage === stage && lastSupported
        && (quantity === undefined || document.cart.lines[0]?.qty === quantity)
        && (amountSatang === undefined || document.payment?.amountSatang === amountSatang);
    }).catch(() => { throw new Error(`Shop display ${stage} response missing (status=${lastStatus}, stage=${lastStage}, supported=${lastSupported})`); });
  };
  try {
    const welcome = shopSession('welcome');
    await page.getByRole('button', { name: 'Shop', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Retail Sale', exact: true })).toBeVisible();
    await welcome;
    const publicShop = fixture.display.getByTestId('display-merch');
    await expect(publicShop.getByRole('heading', { name: 'Oto Shop', exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(publicShop.getByText(/wristband|credit balance|remaining credit/i)).toHaveCount(0);
    await page.getByRole('button', { name: /No wristband.*continue as guest/ }).click();
    await page.getByRole('button', { name: /Grip Socks/ }).click();
    // Stocked sizes include their live quantity in the button's accessible name.
    const medium = page.getByRole('dialog', { name: 'Choose size — Grip Socks', exact: true })
      .getByRole('button').filter({ has: page.getByText('M', { exact: true }) });
    await expect(medium).toBeEnabled();
    const picked = shopSession('order', 1);
    await medium.click();
    await picked;
    const quoted = page.waitForResponse(response => response.url().endsWith('/api/sales/quote')
      && response.request().method() === 'POST' && response.status() === 200
      && response.request().postDataJSON()?.items?.some((item: { quantity: number }) => item.quantity === 2));
    const doubled = shopSession('order', 2);
    await page.getByRole('button', { name: 'Add one Grip Socks', exact: true }).click();
    const quote = (await (await quoted).json()).quote;
    const document = (await (await doubled).json()).document;
    const line = document.cart.lines[0];
    const captured = Object.values(quote.itemPresentation)[0] as { name: string; basePriceSatang: number };
    expect(line.qty === 2 && line.name === captured.name && line.name.includes('Grip Socks') && line.name.includes('M')
      && Math.round(line.unitPrice * 100) === captured.basePriceSatang
      && Math.round(line.lineTotal * 100) === captured.basePriceSatang * 2
      && Math.round(document.totals.total * 100) === quote.totals.grossSatang
      && document.step === null && document.member === null && document.prompt === null).toBe(true);
    await expect(publicShop.getByTestId('merch-display-line')).toHaveCount(1);
    await expect(publicShop.getByText(line.name, { exact: true })).toBeVisible();
    await expect(publicShop.getByText(`฿${line.unitPrice} each`, { exact: true })).toBeVisible();
    await expect(publicShop.getByText(`฿${document.totals.total}`, { exact: true }).last()).toBeVisible();
    await expect(publicShop.getByText(/medical|allergy|wallet|remaining credit|stock|cost/i)).toHaveCount(0);
    for (const viewport of [{ width: 1024, height: 768 }, { width: 1280, height: 800 }]) {
      await fixture.display.setViewportSize(viewport);
      expect(await fixture.display.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    }
    await fixture.display.setViewportSize({ width: 1024, height: 768 });
    await captureLocalCheck(fixture.display, 'shop-display-order-local.png');

    await page.getByLabel('Lock screen').click();
    await expect(page.getByRole('heading', { name: 'Locked', exact: true })).toBeVisible();
    const locked = (await (await shopSession('order', 2)).json()).document;
    expect(JSON.stringify(locked.cart) === JSON.stringify(document.cart)
      && JSON.stringify(locked.totals) === JSON.stringify(document.totals)).toBe(true);
    await unlock(page);
    await expect(page.getByRole('button', { name: `Charge ฿${document.totals.total}`, exact: true })).toBeVisible();

    // SCRUM-1203 — the customer half is never drawn on a staff screen by
    // itself: when the separate display drops, the till stops calling it
    // connected and the fallback is staff pressing Show customer display,
    // which draws the same captured line (name with its size) inline.
    // SCRUM-1213 — the display's connection is said in Settings → Display.
    await fixture.display.context().setOffline(true);
    const offline = await openSettings(page, 'Display');
    await expect(offline.getByTestId('settings-customer-screen')).toBeVisible();
    await expect(offline.getByText(/Display connected:/)).toHaveCount(0, { timeout: 25_000 });
    await closeSettings(page);
    await expect(page.getByTestId('merch-display-line')).toHaveCount(0);
    await page.getByRole('button', { name: 'Show customer display', exact: true }).click();
    await expect(page.getByTestId('merch-display-line')).toHaveCount(1);
    await expect(page.getByTestId('merch-display-line').getByText(line.name, { exact: true })).toBeVisible();
    await captureLocalCheck(page, 'shop-display-disconnected-inline-local.png');
    const reconnected = shopSession('order', 2);
    await fixture.display.context().setOffline(false);
    await reconnected;
    const online = await openSettings(page, 'Display');
    await expect(online.getByText(/Display connected:/)).toBeVisible({ timeout: 20_000 });
    await closeSettings(page);
    await expect(page.getByTestId('merch-display-line')).toHaveCount(0, { timeout: 20_000 });

    const payment = shopSession('payment', 2);
    await page.getByRole('button', { name: `Charge ฿${document.totals.total}`, exact: true }).click();
    await payment;
    await expect(publicShop.getByText('Amount to pay', { exact: true })).toBeVisible({ timeout: 20_000 });
    await page.getByRole('button', { name: /^Cash / }).click();
    // SCRUM-796 — the tender takes the whole amount unless Partial payment is chosen.
    await expect(page.getByLabel('Payment amount', { exact: true })).toHaveCount(0);
    await expect(page.getByLabel('Cash received', { exact: true })).toHaveValue((quote.totals.grossSatang / 100).toFixed(2));
    await page.getByRole('button', { name: 'Partial payment', exact: true }).click();
    await expect(page.getByLabel('Payment amount', { exact: true })).toHaveValue((quote.totals.grossSatang / 100).toFixed(2));
    await page.getByLabel('Payment amount', { exact: true }).fill('100.00');
    await page.getByLabel('Cash received', { exact: true }).fill('110.00');
    const partial = page.waitForResponse(response => /\/api\/sales\/[^/]+\/finalise$/.test(new URL(response.url()).pathname)
      && response.request().method() === 'POST' && response.status() === 200);
    const remainingSatang = quote.totals.grossSatang - 10_000;
    const remainder = shopSession('payment', 2, remainingSatang);
    await page.getByRole('button', { name: 'Record cash', exact: true }).click();
    const part = (await (await partial).json());
    expect(part.sale?.status === 'tendering' && part.outstandingSatang === remainingSatang).toBe(true);
    const unpaid = (await (await remainder).json()).document;
    expect(unpaid.cart.completion === null && unpaid.payment.amountSatang === remainingSatang).toBe(true);
    await expect(page.getByRole('heading', { name: 'Sale Confirmed', exact: true })).toHaveCount(0);
    await expect(publicShop.getByRole('heading', { name: 'Thank you!', exact: true })).toHaveCount(0);
    await captureLocalCheck(fixture.display, 'shop-display-payment-partial-local.png');
    await page.getByRole('button', { name: /^Cash / }).click();
    await page.getByLabel('Cash received', { exact: true }).fill((remainingSatang / 100 + 10).toFixed(2));
    const finalised = page.waitForResponse(response => /\/api\/sales\/[^/]+\/finalise$/.test(new URL(response.url()).pathname)
      && response.request().method() === 'POST' && response.status() === 200);
    const thankyou = shopSession('thankyou', 2);
    await page.getByRole('button', { name: 'Record cash', exact: true }).click();
    const written = (await (await finalised).json()).sale;
    const completed = (await (await thankyou).json()).document;
    const summary = completed.cart.completion;
    expect(written?.status === 'finalised' && summary?.saleId === written.id
      && Math.round(summary.total * 100) === written.totals.grossSatang
      && summary.payment.cash === summary.total && summary.payment.card === 0 && summary.payment.promptpay === 0).toBe(true);
    await expect(page.getByRole('heading', { name: 'Sale Confirmed', exact: true })).toBeVisible();
    await expect(publicShop.getByRole('heading', { name: 'Thank you!', exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(publicShop.getByText('Cash', { exact: true })).toBeVisible();
    await expect(publicShop.getByText(/wallet|remaining credit|credit balance/i)).toHaveCount(0);
    await captureLocalCheck(fixture.display, 'shop-display-completed-local.png');
  } finally {
    await fixture.display.context().setOffline(false).catch(() => undefined);
    try {
      if (await page.getByRole('heading', { name: 'Locked', exact: true }).isVisible()) await unlock(page);
      if (await page.getByLabel('Lock screen').isVisible()) { await fixture.releaseLease(); await signOut(page); }
    } finally {
      try { await fixture.cleanup(); } finally { await clearStaffPage(page); }
    }
  }
});


test('SCRUM-929 separate display takes the till Display theme live and keeps it through a reload', async ({ page, browser, baseURL }) => {
  test.setTimeout(120_000);
  requireLocalFixture(baseURL);
  await page.goto('/');
  await signIn(page);
  const fixture = await pairedDisplay(browser, page, baseURL, true);
  const screen = () => fixture.display.getByTestId('separate-display');
  const look = (theme: 'light' | 'dark') => (theme === 'light' ? /(^|\s)light(\s|$)/ : /(^|\s)dark(\s|$)/);
  try {
    // SCRUM-1203 — never told: the customer screen starts light, and the
    // till's switch shows what the display shows, so the first press is to
    // dark. Dark is the told look from here on: unlike light it cannot be the
    // display's own default, so each check below proves the told look held.
    await expect(screen()).toHaveClass(look('light'));
    // SCRUM-1213 — the theme menu is in Settings → Display: Escape closes the menu, then the window.
    await openSettings(page, 'Display');
    await page.getByRole('button', { name: 'Theme settings', exact: true }).click();
    await page.getByRole('button', { name: 'Switch display theme to dark', exact: true }).click();
    await expect(screen()).toHaveClass(look('dark'), { timeout: 10_000 });
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);
    await closeSettings(page);
    await expect(fixture.display.getByRole('button', { name: 'Continue', exact: true })).toBeVisible({ timeout: 20_000 });
    await captureLocalCheck(fixture.display, 'scrum929-phone-dark.png');
    const lookup = page.waitForResponse(response => response.url().includes('/api/members/lookup?') && response.status() === 200);
    await typePhone(fixture.display, MEMBER_PHONE);
    await fixture.display.getByRole('button', { name: 'Continue', exact: true }).click();
    await lookup;
    await expect(page.getByText("Who's visiting today?", { exact: true })).toBeVisible();
    const greeting = fixture.display.getByRole('heading', { level: 1 });
    await expect.poll(() => greeting.evaluate(element => Number(getComputedStyle(element.closest('.animate-in') ?? element).opacity)),
      { timeout: 10_000 }).toBeGreaterThan(0.99);
    await captureLocalCheck(fixture.display, 'scrum929-after-lookup-dark.png');
    await page.getByRole('dialog').getByRole('button', { name: 'Skip for now', exact: true }).click();
    await page.getByRole('button', { name: 'F&B', exact: true }).click();
    await expect(fixture.display.getByTestId('display-fnb').getByRole('heading', { name: 'Order here', exact: true })).toBeVisible();
    await expect(screen()).toHaveClass(look('dark'));
    await captureLocalCheck(fixture.display, 'scrum929-fnb-welcome-dark.png');

    // A reload comes back in the look it was told, from its own browser.
    await fixture.display.reload();
    await expect(screen()).toHaveClass(look('dark'));
    expect(await fixture.display.evaluate(() => localStorage.getItem('oto.display.theme'))).toBe('dark');
    await expect(fixture.display.getByTestId('display-fnb')).toBeVisible({ timeout: 20_000 });
    await fixture.display.context().setOffline(true);
    await expect(fixture.display.getByText('Reconnecting', { exact: true })).toBeVisible();
    await captureLocalCheck(fixture.display, 'scrum929-reconnecting-dark.png');
    await fixture.display.context().setOffline(false);
    await expect(fixture.display.getByTestId('display-fnb')).toBeVisible({ timeout: 20_000 });

    // And back and forth from the F&B screen, with nothing else on the order changed.
    await openSettings(page, 'Display');
    await page.getByRole('button', { name: 'Theme settings', exact: true }).click();
    await page.getByRole('button', { name: 'Switch display theme to light', exact: true }).click();
    await expect(screen()).toHaveClass(look('light'), { timeout: 10_000 });
    await page.getByRole('button', { name: 'Switch display theme to dark', exact: true }).click();
    await expect(screen()).toHaveClass(look('dark'), { timeout: 10_000 });
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);
    await closeSettings(page);
    // Unpaired, the setup screen keeps the look it remembers.
    await fixture.revoke();
    await expect(fixture.display.getByRole('heading', { name: 'Set up this display' })).toBeVisible({ timeout: 20_000 });
    await expect(screen()).toHaveClass(look('dark'));
    await captureLocalCheck(fixture.display, 'scrum929-pairing-dark.png');
    await fixture.releaseLease();
    await signOut(page);
  } finally {
    await fixture.display.context().setOffline(false);
    try { await fixture.releaseLease(); } finally { await fixture.cleanup(); await clearStaffPage(page); }
  }
});

test('separate display streams till changes and customer answers, then holds and pauses on disconnect', async ({ page, browser, baseURL }) => {
  test.setTimeout(120_000);
  requireLocalFixture(baseURL);
  await page.goto('/');
  await signIn(page);
  const fixture = await pairedDisplay(browser, page, baseURL, true);
  try {
    const lookup = page.waitForResponse(response => response.url().includes('/api/members/lookup?') && response.status() === 200);
    await typePhone(fixture.display, MEMBER_PHONE);
    await fixture.display.getByRole('button', { name: 'Continue', exact: true }).click();
    await lookup;
    await expect(page.getByText("Who's visiting today?", { exact: true })).toBeVisible();
    await page.getByRole('dialog').getByRole('button', { name: 'Skip for now', exact: true }).click();
    await page.getByRole('button', { name: 'F&B', exact: true }).click();
    await expect(fixture.display.getByTestId('display-fnb').getByRole('heading', { name: 'Order here', exact: true })).toBeVisible();
    await fixture.display.context().setOffline(true);
    await expect(fixture.display.getByText('Reconnecting', { exact: true })).toBeVisible();
    await fixture.display.waitForTimeout(10_000);
    await expect(fixture.display.getByTestId('display-fnb')).toBeVisible();
    await expect(fixture.display.getByText('Connection paused, your order is safe', { exact: true })).toBeVisible({ timeout: 10_000 });
    await expect(fixture.display.getByTestId('display-fnb')).toHaveCount(0);
    await fixture.display.context().setOffline(false);
    await expect(fixture.display.getByTestId('display-fnb')).toBeVisible({ timeout: 20_000 });
    await fixture.revoke();
    await expect(fixture.display.getByRole('heading', { name: 'Set up this display' })).toBeVisible({ timeout: 20_000 });
    await fixture.releaseLease();
    await signOut(page);
  } finally {
    await fixture.display.context().setOffline(false);
    try { await fixture.releaseLease(); } finally { await fixture.cleanup(); await clearStaffPage(page); }
  }
});

test('reception hands child review back to the paired guest on the same sale', async ({ page, browser, baseURL }) => {
  test.setTimeout(150_000);
  requireLocalFixture(baseURL);
  await page.goto('/');
  await signIn(page);
  const fixture = await pairedDisplay(browser, page, baseURL);
  try {
    await typePhone(fixture.display, MEMBER_PHONE);
    await fixture.display.getByRole('button', { name: 'Continue', exact: true }).click();
    await page.getByRole('button', { name: 'Skip for now' }).click();
    await page.getByRole('heading', { name: 'Thai', exact: true }).click();
    await page.getByRole('heading', { name: '1 Hour Play', exact: true }).click();
    await page.getByRole('button', { name: 'Remove one Adults', exact: true }).first().click();
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    const review = fixture.display.getByTestId('display-child-review');
    for (let turn = 0; turn < 2; turn++) {
      await expect(review).toBeVisible({ timeout: 20_000 });
      await expect(review.getByRole('button', { name: 'Continue on staff screen' })).toBeVisible();
      await review.getByRole('button', { name: 'Continue on staff screen' }).click();
      const handBack = page.getByRole('button', { name: 'Continue on customer display' });
      await expect(handBack).toBeEnabled({ timeout: 20_000 });
      await expect(fixture.display.getByRole('heading', { name: 'Our staff will help you at the counter' })).toBeVisible({ timeout: 20_000 });
      await handBack.click();
      await expect(review).toBeVisible({ timeout: 20_000 });
    }
  } finally {
    try { await fixture.releaseLease(); } finally { await fixture.cleanup(); await clearStaffPage(page); }
  }
});

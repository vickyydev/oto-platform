// SCRUM-1061 staging proof: a set-up or reset request that sends no code says why, on the same
// step, on the launcher's sign-in page and on the till's lock screen.
//
//   node proof.mjs <out dir>
//
// Asks for codes ONLY for the reserved fictional numbers of fixture.mjs (+1 202 555 0170-0174),
// and only in the cases that refuse: every other code request from this browser is aborted before
// it leaves. Nothing is signed in, so nothing else is written. Every picture is taken with the
// phone field masked (Playwright paints a box over it). Prints statuses, refusal codes and the
// words shown; never a real number.
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const out = process.argv[2];
if (!out) throw new Error('usage: node proof.mjs <out dir>');
mkdirSync(out, { recursive: true });
const require = createRequire(resolve('C:/oto-lanes/signin-refusals-1061-20261203/apps/pos/package.json'));
const { chromium } = require('@playwright/test');

const LAUNCHER = 'https://oto-launcher-staging.onrender.com';
const TILL = 'https://oto-pos-web-staging.onrender.com';

/** mode, the fictional number's last two digits, what the api must answer. */
const CASES = [
  { id: 'no-account-setup', mode: 'setup', n: '70', status: 404, code: 'AUTH_NO_ACCOUNT' },
  { id: 'no-account-reset', mode: 'reset', n: '70', status: 404, code: 'AUTH_NO_ACCOUNT' },
  { id: 'already-set-up', mode: 'setup', n: '71', status: 409, code: 'AUTH_ALREADY_SET_UP' },
  { id: 'not-confirmed', mode: 'reset', n: '71', status: 409, code: 'AUTH_PHONE_NOT_CONFIRMED' },
  { id: 'switched-off-setup', mode: 'setup', n: '72', status: 403, code: 'AUTH_ACCOUNT_OFF' },
  { id: 'switched-off-reset', mode: 'reset', n: '72', status: 403, code: 'AUTH_ACCOUNT_OFF' },
  { id: 'not-set-up', mode: 'reset', n: '73', status: 409, code: 'AUTH_NOT_SET_UP' },
  { id: 'reset-unavailable', mode: 'reset', n: '74', status: 409, code: 'AUTH_RESET_UNAVAILABLE' },
];
const full = (n) => `+120255501${n}`;
const ROUTE = { setup: '/auth/setup/start', reset: '/auth/password-reset/request' };
/** The only requests for a code this browser may send. */
const allowed = new Set(CASES.map((c) => `${ROUTE[c.mode]} ${full(c.n)}`));

const browser = await chromium.launch();
const results = [];
const blocked = [];

async function surface(name, origin, enterPhone) {
  for (const c of CASES) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'en-GB', timezoneId: 'Asia/Bangkok' });
    ctx.setDefaultTimeout(60000);
    await ctx.route(/\/auth\/(setup\/start|password-reset\/request)$/, (route) => {
      const path = new URL(route.request().url()).pathname.replace(/^\/api/, '');
      let phone = '';
      try { phone = JSON.parse(route.request().postData() ?? '{}').phone ?? ''; } catch { phone = ''; }
      const digits = String(phone).replace(/[^\d+]/g, '');
      if (!allowed.has(`${path} ${digits}`)) {
        blocked.push({ surface: name, case: c.id, path });
        return route.abort('blockedbyclient');
      }
      return route.continue();
    });
    const page = await ctx.newPage();
    const row = { surface: name, case: c.id, mode: c.mode, expected: `${c.status} ${c.code}` };
    try {
      await page.goto(origin, { waitUntil: 'domcontentloaded', timeout: 120000 });
      const link = c.mode === 'setup' ? /First shift\? Set up account/ : /Forgot password\?/;
      await page.getByRole('button', { name: link }).click({ timeout: 90000 });
      await enterPhone(page, c.n);
      const answer = page.waitForResponse((r) => r.url().endsWith(ROUTE[c.mode]) && r.request().method() === 'POST', { timeout: 60000 });
      await page.getByRole('button', { name: /^Send code$/ }).click();
      const res = await answer;
      let body = null;
      try { body = await res.json(); } catch { body = null; }
      row.status = res.status();
      row.code = body?.error?.code ?? (body?.ok === true ? 'ok' : null);
      row.apiWords = body?.error?.message ?? null;
      await page.waitForTimeout(800);
      row.shown = (await page.locator('.text-destructive').allInnerTexts()).map((t) => t.trim()).filter(Boolean);
      row.codeBox = await page.locator('input[placeholder="123456"]').count();
      row.codeSentNotice = await page.getByText(/Code sent by SMS/).count();
      row.receivedButton = await page.getByRole('button', { name: /I received my code/ }).count();
      row.generalList = await page.getByText(/Text messages can take a minute or two to arrive/).count();
      row.sendStillThere = await page.getByRole('button', { name: /^Send code$/ }).count();
      row.pass = row.status === c.status && row.code === c.code && row.codeBox === 0 && row.codeSentNotice === 0 &&
        row.receivedButton === 0 && row.sendStillThere === 1 && row.shown.includes(row.apiWords);
      const file = resolve(out, `${name}-${c.id}.png`);
      // The till repeats the number under its field ("Stored as: +1…"): masked too. The run of
      // 3 December masked only the field; its till pictures had that line painted over afterwards
      // by mask-stored-line.mjs, and this line is the fix for any later run.
      await page.screenshot({ path: file, mask: [page.locator('input[type="tel"]'), page.getByText(/^Stored as:/)], maskColor: '#111111' });
      row.picture = file;
    } catch (err) {
      row.error = String(err?.message ?? err).split('\n')[0].slice(0, 200);
      row.pass = false;
    }
    results.push(row);
    console.log(JSON.stringify(row));
    await ctx.close();
  }
}

await surface('launcher', LAUNCHER, async (page, n) => {
  await page.locator('input[type="tel"]').fill(full(n));
});

await surface('till', TILL, async (page, n) => {
  // The till's field has a country picker in front of the national number.
  await page.getByRole('button', { name: 'Select country code' }).first().click();
  await page.getByPlaceholder('Search country or code…').fill('United States');
  await page.locator('div.absolute.z-50 button').filter({ hasText: 'United States' }).first().click();
  await page.locator('input[type="tel"]').first().fill(`20255501${n}`);
});

await browser.close();
writeFileSync(resolve(out, 'results.json'), JSON.stringify({ at: new Date().toISOString(), results, blocked }, null, 2));
const passed = results.filter((r) => r.pass).length;
console.log(`passed ${passed} of ${results.length}; blocked requests ${blocked.length}`);
if (passed !== results.length || blocked.length) process.exitCode = 1;

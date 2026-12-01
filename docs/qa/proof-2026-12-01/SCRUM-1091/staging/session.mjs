// Shared by the SCRUM-1091 staging proof scripts: signs in to staging through
// the launcher as the staging admin (or the staging manager), opens the HR app,
// and returns a browser page plus a request helper that carries the HR app
// session. Reads the staging phone and password from the repo-root .env;
// prints neither. Adapted from the SCRUM-1090 proof's session.mjs.
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { need } from 'file:///C:/Users/waqar/OneDrive/Desktop/Projects/oto-pos/scripts/agent/env.mjs';

const lane = 'C:/oto-lanes/codex-payment-handover-20261113';
export const { chromium, expect } = createRequire(resolve(lane, 'apps/pos/package.json'))('@playwright/test');
export const origins = { app: 'https://oto-app-staging.onrender.com', launcher: 'https://oto-launcher-staging.onrender.com' };

export async function openApp({ as = 'admin', viewport = { width: 1440, height: 1000 } } = {}) {
  const key = as === 'manager' ? 'STAGING_MANAGER' : 'STAGING_ADMIN';
  const browser = await chromium.launch({ channel: 'msedge' });
  const context = await browser.newContext({ viewport, timezoneId: 'Asia/Bangkok', acceptDownloads: true });
  const page = await context.newPage();
  page.setDefaultTimeout(45000);
  await page.goto(origins.launcher);
  await page.locator('input[type="tel"]').fill(need(`${key}_PHONE`).replace(/^\+66/, '0'));
  await page.locator('input[type="password"]').fill(need(`${key}_PASSWORD`));
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  const handoff = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/auth/handoff');
  await page.getByRole('button', { name: 'Open OTO App', exact: true }).click();
  await page.waitForURL((url) => url.origin === origins.app && !url.hash.includes('handoff'));
  await (await handoff).finished();
  await expect.poll(() => page.evaluate(async () => (await fetch('/api/user')).status)).toBe(200);
  const call = async (path, method = 'GET', data) =>
    context.request.fetch(origins.app + path, {
      method,
      ...(data === undefined ? {} : { data }),
      headers: method === 'GET' ? {} : { origin: origins.app },
      maxRedirects: 0,
    });
  const close = async () => {
    for (const [origin, path] of [[origins.app, '/api/logout'], [origins.launcher, '/api/auth/sign-out']]) {
      await context.request.post(origin + path, { data: {}, headers: { origin } }).catch(() => {});
    }
    await browser.close();
  };
  return { browser, context, page, call, close };
}

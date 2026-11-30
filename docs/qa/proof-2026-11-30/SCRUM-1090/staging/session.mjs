// Shared by the SCRUM-1090 / SCRUM-1057 staging proof scripts: signs in to
// staging as the staging admin through the launcher, opens the HR app, and
// returns a browser context whose requests carry the HR app session. Reads the
// staging admin's phone and password from the repo-root .env; prints neither.
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { need } from 'file:///C:/Users/waqar/OneDrive/Desktop/Projects/oto-pos/scripts/agent/env.mjs';

const lane = 'C:/oto-lanes/codex-payment-handover-20261113';
export const { chromium, expect } = createRequire(resolve(lane, 'apps/pos/package.json'))('@playwright/test');
export const origins = { app: 'https://oto-app-staging.onrender.com', launcher: 'https://oto-launcher-staging.onrender.com' };

export async function openApp({ viewport = { width: 1440, height: 1000 } } = {}) {
  const browser = await chromium.launch({ channel: 'msedge' });
  const context = await browser.newContext({ viewport, timezoneId: 'Asia/Bangkok', acceptDownloads: true });
  const page = await context.newPage();
  page.setDefaultTimeout(45000);
  await page.goto(origins.launcher);
  await page.locator('input[type="tel"]').fill(need('STAGING_ADMIN_PHONE').replace(/^\+66/, '0'));
  await page.locator('input[type="password"]').fill(need('STAGING_ADMIN_PASSWORD'));
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  const handoff = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/auth/handoff');
  await page.getByRole('button', { name: 'Open OTO App', exact: true }).click();
  await page.waitForURL((url) => url.origin === origins.app && !url.hash.includes('handoff'));
  await (await handoff).finished();
  await expect.poll(() => page.evaluate(async () => (await fetch('/api/user')).status)).toBe(200);
  const call = async (path, method = 'GET', data) => {
    const r = await context.request.fetch(origins.app + path, {
      method,
      ...(data === undefined ? {} : { data }),
      headers: method === 'GET' ? {} : { origin: origins.app },
      maxRedirects: 0,
    });
    return r;
  };
  const close = async () => {
    for (const [origin, path] of [[origins.app, '/api/logout'], [origins.launcher, '/api/auth/sign-out']]) {
      await context.request.post(origin + path, { data: {}, headers: { origin } }).catch(() => {});
    }
    await browser.close();
  };
  return { browser, context, page, call, close };
}

/** A ZZ TEST signature picture: a real RGBA PNG of scattered strokes, never anyone's signature. */
import { deflateSync } from 'node:zlib';
import { randomBytes } from 'node:crypto';
const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (b) => { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
};
export function zzSignature(width = 220, height = 70) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0); header.writeUInt32BE(height, 4); header.set([8, 6, 0, 0, 0], 8);
  const rows = [];
  const seed = randomBytes(8);
  for (let y = 0; y < height; y += 1) {
    const row = Buffer.alloc(1 + width * 4);
    for (let x = 0; x < width; x += 1) {
      // A wavy "ZZ" scribble: two sine strokes, ink where the pixel sits on one.
      const a = Math.abs(y - (height / 2 + Math.sin((x + seed[0]) / 9) * height * 0.3)) < 2.2;
      const b = Math.abs(y - (height / 2 + Math.cos((x + seed[1]) / 14) * height * 0.22)) < 1.6 && x > width * 0.35;
      row.set(a || b ? [20, 30, 90, 255] : [255, 255, 255, 0], 1 + x * 4);
    }
    rows.push(row);
  }
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', header), chunk('IDAT', deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0))]);
  return `data:image/png;base64,${png.toString('base64')}`;
}

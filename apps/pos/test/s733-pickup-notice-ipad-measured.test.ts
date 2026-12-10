import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { createServer, type ViteDevServer } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { launchBrowser } from './support/splitview-harness/server';

/**
 * SCRUM-733 ON AN iPad mini HELD SIDEWAYS — "SEND PICKUP NOTICE".
 *
 * The tills are iPad minis in landscape (1133 x 744, and 1133 x 660 under
 * Safari's bars; 1024 wide the other way round). `support/pickup-harness`
 * draws two families side by side as the Check-in board's grid does, each
 * with two children in care and a notice line, and the choice of texts; this
 * reads what the browser laid out: the action and its line inside their
 * card, nothing wider than the screen, the choice and the check-and-send
 * window whole on screen with Send reachable.
 */
const here = path.dirname(fileURLToPath(import.meta.url));
const posRoot = path.resolve(here, '..');

const SIZES = [
  { width: 1133, height: 744 },
  { width: 1133, height: 660 },
  { width: 1024, height: 690 },
] as const;

const { browser, why } = await launchBrowser();
if (!browser) console.warn(`SCRUM-733 pickup notice measurement skipped: no browser to lay the page out (${why})`);

let server: ViteDevServer | null = null;
let page: Page;
let url = '';

beforeAll(async () => {
  if (!browser) return;
  server = await createServer({
    configFile: false,
    root: posRoot,
    cacheDir: path.join(posRoot, 'node_modules/.vite-pickup-harness'),
    logLevel: 'error',
    plugins: [react(), tailwindcss()],
    resolve: { alias: { '@': path.join(posRoot, 'src') }, dedupe: ['react', 'react-dom'] },
    server: { host: '127.0.0.1', port: 0, strictPort: false, hmr: false, watch: null },
    optimizeDeps: { entries: [path.join(here, 'support/pickup-harness/index.html')] },
  });
  await server.listen();
  const address = server.httpServer?.address() as AddressInfo;
  url = `http://127.0.0.1:${address.port}/test/support/pickup-harness/index.html`;
  page = await browser.newPage();
}, 180_000);

afterAll(async () => {
  await page?.close();
  await server?.close();
  await browser?.close();
});

async function open(screen: string, size: { width: number; height: number }) {
  await page.setViewportSize(size);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  for (let attempt = 1; ; attempt++) {
    await page.goto(`${url}?screen=${screen}`);
    try {
      await page.waitForFunction(() => window.__pickupReady === true && document.fonts.status === 'loaded', null, { timeout: 30_000 });
      break;
    } catch (err) {
      if (attempt >= 5) throw new Error(`${(err as Error).message}; page errors: ${errors.join(' | ')}`);
    }
  }
}

/** The element's box whole on screen and inside every clipping ancestor. */
function wholeOnScreen(selector: string) {
  return page.locator(selector).first().evaluate((el) => {
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return 'not drawn';
    if (r.top < 0 || r.left < 0 || r.bottom > window.innerHeight + 0.5 || r.right > window.innerWidth + 0.5) {
      return `off screen: ${JSON.stringify(r)}`;
    }
    for (let at = el.parentElement; at; at = at.parentElement) {
      const style = getComputedStyle(at);
      if (style.overflowY === 'visible' && style.overflowX === 'visible') continue;
      const box = at.getBoundingClientRect();
      if (r.top < box.top - 1 || r.bottom > box.bottom + 1 || r.left < box.left - 1 || r.right > box.right + 1) return 'clipped';
    }
    return 'ok';
  });
}

describe.skipIf(!browser)('SCRUM-733 — the pickup notice on an iPad mini held sideways', () => {
  for (const size of SIZES) {
    it(`${size.width} x ${size.height}: the action and its line sit inside their card, nothing wider than the screen`, async () => {
      await open('card', size);
      const reading = await page.evaluate(() => {
        const buttons = [...document.querySelectorAll('button')].filter((b) => b.textContent?.includes('Send pickup notice'));
        const lines = [...document.querySelectorAll('span')].filter((s) => s.textContent?.startsWith('Pickup notice '));
        const inside = (el: Element) => {
          const card = el.closest('.rounded-xl, [class*="card"], div.p-4') as HTMLElement | null;
          if (!card) return false;
          const r = el.getBoundingClientRect();
          const c = card.getBoundingClientRect();
          return r.left >= c.left - 0.5 && r.right <= c.right + 0.5;
        };
        return {
          buttons: buttons.length,
          buttonsInside: buttons.every(inside),
          buttonHeights: buttons.map((b) => Math.round(b.getBoundingClientRect().height)),
          lines: lines.length,
          linesInside: lines.every(inside),
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
        };
      });
      expect(reading.buttons).toBe(4);
      expect(reading.buttonsInside).toBe(true);
      expect(Math.min(...reading.buttonHeights)).toBeGreaterThanOrEqual(36);
      expect(reading.lines).toBe(4);
      expect(reading.linesInside).toBe(true);
      expect(reading.scrollWidth).toBeLessThanOrEqual(reading.innerWidth);
    }, 120_000);

    it(`${size.width} x ${size.height}: the choice and the check-and-send window are whole on screen, Send reachable`, async () => {
      await open('dialog', size);
      await page.getByText('Please collect', { exact: true }).waitFor();
      expect(await wholeOnScreen('[role="dialog"]')).toBe('ok');
      await page.getByText('Time almost up', { exact: true }).click();
      await page.getByText('Check and send', { exact: true }).waitFor();
      expect(await wholeOnScreen('[role="dialog"]')).toBe('ok');
      const send = page.getByRole('button', { name: 'Send', exact: true });
      await send.scrollIntoViewIfNeeded();
      expect(await send.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return r.top >= 0 && r.bottom <= window.innerHeight && r.height >= 36;
      })).toBe(true);
      // The window says who, the number and which number it is, and the exact words.
      const text = await page.locator('[role="dialog"]').innerText();
      expect(text).toContain('ZZ TEST Guardian with a rather long family name');
      expect(text).toContain('The number confirmed on the Drop-Off form');
      expect(text).toContain("Mia's session ends at 16:05. Please head back to reception.");
    }, 120_000);
  }
});

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { chromium, type Browser, type Page } from '@playwright/test';
import { startHeaderHarness, type HarnessServer } from './support/header-harness/server';
import type { ControlBox, HeaderReading } from './support/header-harness/measure';

/**
 * SCRUM-505 — THE TILL HEADER, MEASURED IN A BROWSER AT NINE WIDTHS.
 *
 * On an upright tablet (768-820px) the header drew the Cash button over the
 * park chip, squeezed the logo to a sliver and left the tab band 8px wide, so
 * no tab showed. The cause was the row itself: its two clusters were allowed
 * to shrink under their own content, and the actions cluster, aligned to the
 * end, spilled leftwards over the park chip. `StationHeader` now keeps each
 * cluster at its content width and wraps the row instead; its comment has the
 * three rules and the numbers.
 *
 * Unlike the rest of this runner, this file needs a layout engine, so it
 * brings one. `support/header-harness` serves a page that draws the header
 * `App` draws for a signed-in till at the window's width — the station
 * header from 768px, the phone shell below — from the till's own source, with
 * only the three contexts it reads and the platform's answers given rather
 * than fetched. The browser is the machine's own Edge or Chrome (Playwright's
 * `channel`), or Playwright's Chromium where installed; with none of them the
 * file is skipped and says so.
 *
 * At every width it reads the boxes the browser laid out — not class names —
 * and asserts:
 *  - no two header controls overlap, and none is drawn outside the window
 *    (from 768px; the phone bar is below);
 *  - the logo is drawn at its own width, not squeezed;
 *  - the tab band shows at least two whole tabs, every label on one line,
 *    and scrolls to the rest;
 *  - the park's name is whole on two lines from 768px (SCRUM-443) and on its
 *    one line in the phone bar.
 *
 * THE PHONE BAR'S OWN WIDTH (SCRUM-509): at 360 and 400px the phone top bar
 * (`MobileShell`) used to be wider than the phone — 501px with a live count
 * and Som, 601px with staging's "no gate" and Khun Anan — and the shell's
 * `overflow-hidden` cut its end off, the Lock button first. The rule adopted
 * on 14 October: on a narrow phone the theme and Station setup buttons fold
 * into one overflow menu first, and the Lock button always stays on screen;
 * the start cluster (logo, occupancy, park) gives way instead, and the logo
 * keeps its width. Asserted below at both phone widths.
 *
 * SCRUM-1213 — THE TILL'S ONE TOP ROW, FOR AN iPAD MINI. From 768px the
 * header is one row, 56px high: the logo, Settings, the account chip and
 * Lock; the tabs; the Customer screen button and Focus. Nothing wraps and the
 * row never scrolls sideways; the park chip, the Cash action and the other
 * chips are in the Settings window. At 1024px and up a manager's eight tabs are
 * all whole on the row, and the account chip gives way first (its name cut
 * shorter). The Customer screen button shows its words from 1100px, its icon
 * alone below. The iPad mini's own sizes (1133 and 1024 wide) are among the
 * widths, and the Focus mode strip is measured at them too.
 */

const WIDTHS = [360, 400, 768, 790, 820, 900, 1024, 1133, 1280, 1600] as const;
const PHONE_BELOW = 768;
const PARK = 'Oto Play Park, Central Floresta';

interface Variant {
  label: string;
  query: string;
}

const VARIANTS: Variant[] = [
  { label: "staging's own header (no gate reporting, Khun Anan)", query: '' },
  { label: 'a live gate and a short name (Som)', query: 'gate=live&operator=Som' },
  {
    label: 'everything long at once (a printer fault, a holiday, a stale gate)',
    query: 'printer=bad&pricing=holiday&gate=stale',
  },
  { label: 'a reception account (no Check-in tab)', query: 'role=staff&operator=ZZ%20TEST%20reception' },
];

/** SCRUM-1213 — whether the Customer screen button's words are drawn, read in the page. */
const CUSTOMER_SCREEN_WORDS = `(() => {
  const row = document.querySelector('#till > div');
  const span = Array.from(row.querySelectorAll('button span')).find((el) => el.textContent.trim() === 'Customer screen');
  if (!span) return false;
  const cs = getComputedStyle(span);
  const r = span.getBoundingClientRect();
  return cs.display !== 'none' && r.width > 0;
})()`;

async function launch(): Promise<{ browser: Browser | null; why: string }> {
  const tried: string[] = [];
  for (const channel of ['msedge', 'chrome', undefined] as const) {
    try {
      return { browser: await chromium.launch(channel ? { channel } : {}), why: '' };
    } catch (err) {
      tried.push(`${channel ?? 'chromium'}: ${(err as Error).message.split('\n')[0]}`);
    }
  }
  return { browser: null, why: tried.join('; ') };
}

const { browser, why } = await launch();
if (!browser) console.warn(`SCRUM-505 header measurement skipped: no browser to lay the page out (${why})`);

/**
 * Opens the page. The first load of a fresh dev server can be answered "504
 * Outdated Optimize Dep" while Vite pre-bundles what it found on the way, and
 * a reload is what it asks for.
 */
async function open(page: Page, url: string): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    await page.goto(url);
    try {
      await page.waitForFunction(() => !!window.__readHeader && document.fonts.status === 'loaded', null, {
        timeout: 30_000,
      });
      return;
    } catch (err) {
      if (attempt >= 5) throw err;
    }
  }
}

async function readAt(page: Page, width: number): Promise<HeaderReading & { customerScreenWords?: boolean }> {
  await page.setViewportSize({ width, height: 900 });
  await page.waitForFunction(
    (want) => document.documentElement.dataset.layout === want,
    width < PHONE_BELOW ? 'phone' : 'till',
  );
  // The occupancy chip, the pricing chip and the printer chip each answer from
  // a fetch; wait until two reads a frame apart agree.
  let last = '';
  const read = async () => {
    const header = await page.evaluate(() => window.__readHeader!());
    if (header.layout !== 'till') return header;
    return { ...header, customerScreenWords: (await page.evaluate(CUSTOMER_SCREEN_WORDS)) as boolean };
  };
  for (let i = 0; i < 20; i++) {
    const now = JSON.stringify(await read());
    if (now === last) return JSON.parse(now) as HeaderReading & { customerScreenWords?: boolean };
    last = now;
    await page.waitForTimeout(100);
  }
  return JSON.parse(last) as HeaderReading & { customerScreenWords?: boolean };
}

const named = (reading: HeaderReading, name: string): ControlBox | undefined =>
  reading.controls.find((c) => c.name === name);

describe.skipIf(!browser)('SCRUM-505 — the header at nine widths', () => {
  let server: HarnessServer;
  let page: Page;

  beforeAll(async () => {
    server = await startHeaderHarness();
    page = await browser!.newPage({ viewport: { width: 1600, height: 900 } });
  }, 120_000);

  afterAll(async () => {
    await browser?.close();
    await server?.close();
  });

  for (const variant of VARIANTS) {
    describe(variant.label, () => {
      const readings = new Map<number, HeaderReading & { customerScreenWords?: boolean }>();

      beforeAll(async () => {
        await open(page, `${server.url}${variant.query ? `?${variant.query}` : ''}`);
        for (const width of WIDTHS) readings.set(width, await readAt(page, width));
      }, 180_000);

      for (const width of WIDTHS) {
        it(`${width}px`, () => {
          const r = readings.get(width)!;
          // Nothing is drawn over anything, at any width.
          expect(r.overlaps).toEqual([]);

          if (width < PHONE_BELOW) {
            // The phone shell's top bar: the park's name on its one line, as on main.
            expect(r.layout).toBe('phone');
            expect(r.chip!.text).toBe(PARK);
            expect(r.chip!.lines).toBe(1);
            expect(r.row.height).toBeCloseTo(56, 0);
            // SCRUM-509 — nothing drawn past the edge, the Lock button and the
            // overflow menu on screen, the theme and settings buttons folded
            // into that menu, and the logo at its own width.
            expect(r.outside).toEqual([]);
            expect(r.row.scrollWidth).toBeLessThanOrEqual(r.row.width + 0.5);
            const lock = named(r, 'Lock screen')!;
            expect(lock).toBeDefined();
            expect(lock.right).toBeLessThanOrEqual(width + 0.5);
            expect(named(r, 'Theme and station setup')).toBeDefined();
            expect(named(r, 'Theme settings')).toBeUndefined();
            expect(named(r, 'Station setup')).toBeUndefined();
            expect(r.logo.width).toBeGreaterThanOrEqual(r.logo.natural - 0.5);
            return;
          }

          expect(r.layout).toBe('till');
          expect(r.outside).toEqual([]);
          expect(r.row.scrollWidth).toBeLessThanOrEqual(r.row.width + 0.5);
          // The logo at its own width, not squeezed.
          expect(r.logo.width).toBeGreaterThanOrEqual(r.logo.natural - 0.5);
          // SCRUM-1213 — one row, 56px high, with the tabs on it rather than under it.
          expect(r.row.height).toBeCloseTo(56, 0);
          const band = named(r, 'tab band')!;
          const logo = named(r, 'Oto home')!;
          expect(band.top).toBeLessThan(logo.bottom);
          expect(band.bottom).toBeLessThanOrEqual(56.5);
          // Settings (with its count when something needs attention), the account and Lock on the row.
          const attention = variant.query.includes('printer=bad') ? 'Settings, 1 needs attention' : 'Settings';
          expect(named(r, attention)).toBeDefined();
          // The account chip (named by its tooltip, the whole name); SCRUM-1236 — Lock is at the row's right end.
          expect(named(r, new URLSearchParams(variant.query).get('operator') ?? 'Khun Anan')).toBeDefined();
          expect(named(r, 'Show customer display')).toBeDefined();
          expect(named(r, 'Focus')).toBeDefined();
          expect(named(r, 'Lock screen')).toBeDefined();
          // The park chip, the Cash action and the other chips are in Settings, not on the row.
          expect(r.chip).toBeNull();
          expect(named(r, 'Paid-out or safe drop')).toBeUndefined();
          // The tab band: every tab the account has, each label on one line; at
          // 1024px and up all of them whole, below it at least two and the rest
          // a scroll away.
          // SCRUM-1236 (the owner's responsive note) — never a scrollbar or a
          // hidden part: every tab drawn is whole, and the last ones a narrow
          // row has no room for are in "More".
          const nav = r.nav!;
          const all = variant.query.includes('role=staff') ? 7 : 8;
          if (nav.more) expect(nav.tabs).toBeLessThan(all);
          else expect(nav.tabs).toBe(all);
          expect(nav.tabs).toBeGreaterThanOrEqual(2);
          expect(nav.rows).toBe(1);
          expect(nav.labelsWhole).toBe(true);
          expect(nav.scrollWidth).toBeLessThanOrEqual(nav.width + 0.5);
          expect(nav.wholeTabsVisible).toBe(nav.tabs + (nav.more ? 1 : 0));
          if (width >= 1024) expect(nav.more).toBe(false);
          // SCRUM-1236 — the Customer screen button is the monitor icon alone at every width (the owner's design).
          expect(r.customerScreenWords).toBe(false);
        });
      }
    });
  }

  describe('SCRUM-1213 — the Focus mode strip', () => {
    /** The strip's box, its controls' boxes, and whether any two meet or one leaves the window. */
    const STRIP = `(() => {
      const strip = document.querySelector('[data-testid="focus-strip"]');
      if (!strip) return null;
      const r = strip.getBoundingClientRect();
      const kids = [];
      for (const el of Array.from(strip.querySelectorAll('button, nav > span'))) {
        const b = el.getBoundingClientRect();
        if (b.width > 0 && b.height > 0) kids.push({ name: el.getAttribute('aria-label') || el.textContent.trim().slice(0, 30), l: b.left, r: b.right, t: b.top, b: b.bottom, h: b.height });
      }
      const overlaps = [];
      for (let i = 0; i < kids.length; i++) for (let j = i + 1; j < kids.length; j++) {
        const x = Math.min(kids[i].r, kids[j].r) - Math.max(kids[i].l, kids[j].l);
        const y = Math.min(kids[i].b, kids[j].b) - Math.max(kids[i].t, kids[j].t);
        if (x > 0.5 && y > 0.5) overlaps.push(kids[i].name + ' / ' + kids[j].name);
      }
      const vw = document.documentElement.clientWidth;
      return { height: r.height, scrollWidth: strip.scrollWidth, width: r.width, names: kids.map((k) => k.name),
        short: kids.filter((k) => k.h < 43.5).map((k) => k.name),
        overlaps, outside: kids.filter((k) => k.l < -0.5 || k.r > vw + 0.5).map((k) => k.name), row: !!document.querySelector('nav[class*="overflow-x-auto"]') };
    })()`;

    for (const width of [1024, 1133]) {
      it(`${width}px: 48px high with every control 44px, everything on it, and the top row gone`, async () => {
        await open(page, `${server.url}?focus=on&printer=bad`);
        await page.setViewportSize({ width, height: 744 });
        await page.waitForFunction(() => document.documentElement.dataset.layout === 'till');
        await page.waitForFunction(() => !!document.querySelector('[data-testid="focus-strip"]'));
        // The attention count arrives with the printers' first read.
        await page.waitForFunction(() => document.body.textContent?.includes('1 needs attention') ?? false, null, { timeout: 15_000 });
        const strip = (await page.evaluate(STRIP)) as {
          height: number; scrollWidth: number; width: number; names: string[]; short: string[]; overlaps: string[]; outside: string[]; row: boolean;
        };
        // Slim, yet each press on it is 44px (PLAN.md rule 4).
        expect(strip.height).toBeCloseTo(48, 0);
        expect(strip.short).toEqual([]);
        expect(strip.overlaps).toEqual([]);
        expect(strip.outside).toEqual([]);
        expect(strip.scrollWidth).toBeLessThanOrEqual(strip.width + 0.5);
        expect(strip.names).toEqual(
          expect.arrayContaining(['Exit focus', 'Tickets', 'F&B', 'Shop', '1 needs attention', 'Show customer display', 'Lock screen']),
        );
        // The full row and its tab band are not drawn under the strip.
        expect(strip.row).toBe(false);
      }, 120_000);
    }
  });
});

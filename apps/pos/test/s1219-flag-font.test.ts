import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * SCRUM-1219 — EVERY DEVICE DRAWS THE COUNTRY FLAGS.
 *
 * The counter's customer screen (Chromium on a Raspberry Pi, no emoji font)
 * drew each flag in the phone field as two empty boxes. The till now carries
 * a flags-only colour font, declares it for the regional-indicator letters
 * alone, names it first in its sans stack and precaches it with the page.
 * That the built page holds and precaches the file is checked by building.
 */
const pos = (rel: string) => path.resolve(import.meta.dirname, '..', rel);
const read = (rel: string) => readFileSync(pos(rel), 'utf8');

describe('SCRUM-1219 — the flag face travels with the till', () => {
  it('fonts.css declares Twemoji Country Flags from the app’s own file, for flags only', () => {
    const faces = read('src/fonts.css').match(/@font-face\s*\{[^}]*font-family:\s*'Twemoji Country Flags'[^}]*\}/g) ?? [];
    expect(faces).toHaveLength(1);
    const face = faces[0]!;
    expect(face).toContain("src: url('./assets/fonts/TwemojiCountryFlags.woff2') format('woff2');");
    // The 26 regional-indicator letters a flag is written with, and nothing else.
    expect(face).toContain('unicode-range: U+1F1E6-1F1FF;');
    expect(face).toContain('font-display: swap;');
    expect(face).not.toMatch(/https?:/);
  });

  it('the range covers the letters of every flag in the phone field’s country list, and no other text', async () => {
    const { COUNTRIES } = await import('@/data/countries');
    for (const country of COUNTRIES) {
      for (const point of Array.from(country.flag, (ch) => ch.codePointAt(0)!)) {
        expect(point >= 0x1f1e6 && point <= 0x1f1ff, `${country.iso2} ${point.toString(16)}`).toBe(true);
      }
    }
  });

  it('the file is in the app, about 80 KB, with its licence notice beside it', () => {
    const font = pos('src/assets/fonts/TwemojiCountryFlags.woff2');
    expect(existsSync(font)).toBe(true);
    const bytes = readFileSync(font);
    expect(bytes.subarray(0, 4).toString('latin1')).toBe('wOF2');
    expect(statSync(font).size).toBeGreaterThan(50_000);
    expect(statSync(font).size).toBeLessThan(120_000);
    const notice = read('src/assets/fonts/TwemojiCountryFlags.LICENSE.md');
    expect(notice).toContain('CC BY 4.0');
    expect(notice).toContain('MIT');
    expect(notice).toContain('country-flag-emoji-polyfill');
  });

  it('the till’s sans stack names it first, and no dependency or CDN brings it', () => {
    expect(read('src/index.css')).toContain("--app-font-sans: 'Twemoji Country Flags', 'Inter', 'Till Thai', sans-serif;");
    expect(read('package.json')).not.toContain('country-flag-emoji-polyfill');
  });

  it('a .woff2 is precached for an offline load and served as a font', () => {
    expect(read('vite.config.ts')).toMatch(/const PRECACHE_EXTENSIONS = \[[^\]]*'\.woff2'[^\]]*\];/);
    expect(read('server/static.ts')).toContain("'.woff2': 'font/woff2'");
  });
});

import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setSaleOpen } from '@/pwa/openSale';
import {
  NEW_VERSION_READY,
  NEW_VERSION_RELOAD,
  NEW_VERSION_SALE_OPEN,
  screenOrNewVersion,
} from '@/pwa/lazyScreen';

/**
 * A LAZILY LOADED SCREEN WHOSE FILE IS GONE never leaves a blank till: it says
 * "A new version of the till is ready" with one Reload button, and keeps a
 * sale open elsewhere safe (Reload waits, "Back to the sale" leaves the screen).
 */

Object.assign(globalThis, { React });

const markup = (el: React.ReactElement) =>
  renderToStaticMarkup(el).replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/&quot;/g, '"');

const gone = () => Promise.reject(new TypeError('Failed to fetch dynamically imported module: /assets/ZZ-old.js'));

afterEach(() => {
  setSaleOpen('till', false);
  setSaleOpen('birthday-booking', false);
});

describe('W6 — a screen that cannot be loaded', () => {
  it('a screen that loads is the screen', async () => {
    const Screen = () => createElement('div', null, 'ZZ TEST screen');
    const mod = await screenOrNewVersion(() => Promise.resolve({ default: Screen }), { surface: 'zz' });
    expect(mod.default).toBe(Screen);
  });

  it('a file gone after a new version: the new-version notice with one Reload button', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    setSaleOpen('birthday-booking', true);
    const mod = await screenOrNewVersion(gone, { surface: 'birthday-booking', onBack: () => {} });
    const html = markup(createElement(mod.default));
    expect(html).toContain(NEW_VERSION_READY);
    expect(html).toContain(NEW_VERSION_RELOAD);
    expect(html.match(/<button/g)?.length).toBe(1);
    expect(html).toContain('Reload');
    expect(html).not.toMatch(/disabled=""/);
  });

  it('a sale open elsewhere: Reload waits and Back to the sale is offered', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    setSaleOpen('birthday-booking', true);
    setSaleOpen('till', true);
    const mod = await screenOrNewVersion(gone, { surface: 'birthday-booking', onBack: () => {} });
    const html = markup(createElement(mod.default));
    expect(html).toContain(NEW_VERSION_SALE_OPEN);
    expect(html).toContain('Back to the sale');
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*data-testid="new-version-reload"|<button[^>]*data-testid="new-version-reload"[^>]*disabled=""/);
  });
});

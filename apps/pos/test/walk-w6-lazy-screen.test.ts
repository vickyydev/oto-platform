import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setSaleAtStake, setSaleOpen, subscribeSaleWork, workAtStakeOtherThan } from '@/pwa/openSale';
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
  setSaleAtStake('till', false);
  setSaleOpen('birthday-booking', false);
  setSaleOpen('ticket-display', false);
  setSaleOpen('mobile-till-display', false);
});

const reloadDisabled = /<button[^>]*disabled=""[^>]*data-testid="new-version-reload"|<button[^>]*data-testid="new-version-reload"[^>]*disabled=""/;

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

  it('a sale with something at stake elsewhere: Reload waits and Back to the sale is offered', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    setSaleOpen('birthday-booking', true);
    setSaleOpen('till', true);
    setSaleAtStake('till', true);
    const mod = await screenOrNewVersion(gone, { surface: 'birthday-booking', onBack: () => {} });
    const html = markup(createElement(mod.default));
    expect(html).toContain(NEW_VERSION_SALE_OPEN);
    expect(html).toContain('Back to the sale');
    expect(html).toMatch(reloadDisabled);
  });

  it('a connected customer display alone never holds Reload back', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    setSaleOpen('birthday-booking', true);
    setSaleOpen('ticket-display', true);
    setSaleOpen('mobile-till-display', true);
    const mod = await screenOrNewVersion(gone, { surface: 'birthday-booking', onBack: () => {} });
    const html = markup(createElement(mod.default));
    expect(html).toContain(NEW_VERSION_RELOAD);
    expect(html).not.toContain(NEW_VERSION_SALE_OPEN);
    expect(html).not.toMatch(reloadDisabled);
  });

  it('a till with only a number typed (nothing at stake) does not hold Reload back', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    setSaleOpen('till', true);
    const mod = await screenOrNewVersion(gone, { surface: 'birthday-booking', onBack: () => {} });
    expect(markup(createElement(mod.default))).not.toMatch(reloadDisabled);
  });

  it('a booking being built is kept by another screen that failed', () => {
    setSaleOpen('birthday-booking', true);
    expect(workAtStakeOtherThan('birthday-booking')).toBe(false);
    expect(workAtStakeOtherThan('zz-other-screen')).toBe(true);
  });

  it('Reload enables itself when the other sale is finished', () => {
    let told = 0;
    const stop = subscribeSaleWork(() => {
      told += 1;
    });
    try {
      setSaleAtStake('till', true);
      expect(workAtStakeOtherThan('birthday-booking')).toBe(true);
      const before = told;
      setSaleAtStake('till', false);
      expect(told).toBeGreaterThan(before);
      expect(workAtStakeOtherThan('birthday-booking')).toBe(false);
    } finally {
      stop();
    }
  });
});

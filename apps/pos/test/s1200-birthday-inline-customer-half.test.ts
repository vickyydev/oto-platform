// @vitest-environment jsdom
//
// SCRUM-1200 — THE TILL'S CUSTOMER HALF WHILE A BIRTHDAY IS BOOKED. With no
// separate display linked and the customer half shown, Birthday Sale drew the
// hidden ticket sale's phone screen on that half: the host step said the
// family can fill in the host's details there, and a number typed there
// identified a member on the ticket sale. Now that half is the booking, drawn
// as a linked display draws it, and the ticket sale's screens are not drawn.
// Every name and figure here is invented test data.
import * as React from 'react';
import { act } from 'react';
import { readFileSync } from 'node:fs';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/i18n/LanguageContext', async () => {
  const actual = await vi.importActual<typeof import('@/i18n/LanguageContext')>('@/i18n/LanguageContext');
  return { ...actual, useLanguage: () => ({ lang: 'en', setLang: () => undefined, t: actual.tFor('en') }) };
});

const { BirthdayInlineDisplay } = await import('@/components/parties/booking/BirthdayInlineDisplay');
const { birthdaySale } = await import('@/components/parties/booking/birthdaySaleStore');

// The screens are compiled with the classic JSX runtime, as the unit runner has no React plugin.
Object.assign(globalThis, { React });
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  birthdaySale.close();
  birthdaySale.open('2099-12-10', 'account-1');
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  birthdaySale.close();
});

describe('the customer half while a birthday is booked', () => {
  it('draws the booking on its host step, with the family form, not the ticket sale', () => {
    birthdaySale.update((s) => ({ ...s, step: 'host', draft: { ...s.draft, startTime: '11:00', hostName: 'ZZ TEST Host' } }));
    act(() => root.render(React.createElement(BirthdayInlineDisplay, { sale: birthdaySale.get()! })));
    const shown = document.querySelector('[data-testid="display-birthday"]');
    expect(shown).not.toBeNull();
    expect(shown!.getAttribute('data-step')).toBe('host');
  });

  it('the till draws it in place of the ticket sale\'s customer screens, and wires no identify while it is open', () => {
    const till = read('../src/pages/Till.tsx');
    expect(till).toMatch(/\{inlineDisplay && <div[^>]*>\{guestSurface\}/);
    const surface = till.slice(till.indexOf('const guestSurface ='), till.indexOf('onIdentify={handleIdentify}') + 'onIdentify={handleIdentify}'.length);
    expect(surface).toMatch(/\{birthday && \([\s\S]*?<BirthdayInlineDisplay sale=\{birthday\} \/>/);
    expect(surface).toContain('{customerWindowOpen && !birthday && step === 7 && consent && (');
    expect(surface).toContain('{!birthday && step === 7 && !customerWindowOpen && (');
    expect(surface).toContain('{!birthday && step === 8 && tier && (');
    const sale = surface.slice(surface.indexOf('{!birthday && step !== 7 && step !== 8 && ('));
    expect(sale).toMatch(/<CustomerDisplay\b[^>]*onIdentify=\{handleIdentify\}/);
  });
});

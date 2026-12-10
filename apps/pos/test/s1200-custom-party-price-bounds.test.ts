// @vitest-environment jsdom
//
// SCRUM-1200 — a Custom Party line's agreed price has bounds, in words (walk of 10 December, X3):
// 99,999,999 baht on a decoration was taken without a word and a typed -50 was silently taken
// as 0. Now a price above the shared ceiling (CUSTOM_PARTY_UNIT_MAX_SATANG, the bound the
// platform refuses) or below 0 is never taken: the field says why and the line keeps its price.
// The typed "Other" line refuses the same (s1200-custom-party-dom.test.ts). Every name and figure
// here is invented test data.
import * as React from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CustomPartyLine } from '@oto/shared';
import { CustomPartyLineRow } from '@/components/parties/booking/custom/CustomPartyLineRow';

Object.assign(globalThis, { React });
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const decoration: CustomPartyLine = {
  id: '0193f9a0-0000-7000-8000-000000000301',
  category: 'decoration',
  source: { kind: 'package_line_template', ref: 'decor-1' },
  name: 'ZZ TEST Decoration Classic',
  quantity: 1,
  unitSatang: 400_000,
  priceBasis: 'agreed',
  catalogueUnitSatang: 400_000,
  totalSatang: 400_000,
};

let host: HTMLDivElement;
let root: Root;
const onPrice = vi.fn();
beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  onPrice.mockClear();
  act(() =>
    root.render(React.createElement(CustomPartyLineRow, { line: decoration, total: 400_000, onQuantity: vi.fn(), onPrice, onRemove: vi.fn() })),
  );
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const field = () => host.querySelector<HTMLInputElement>('[data-testid="custom-line-agreed-price"]')!;
const problem = () => host.querySelector('[data-testid="custom-line-price-problem"]')?.textContent ?? null;
const type = async (value: string) => {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field(), value);
    field().dispatchEvent(new Event('input', { bubbles: true }));
  });
};

describe('a Custom Party line: the agreed price has its bounds, in words', () => {
  it('99,999,999 is not taken: the field says the ceiling and the line keeps its price', async () => {
    await type('99999999');
    expect(onPrice).not.toHaveBeenCalled();
    expect(problem()).toBe('A price can be at most ฿2,000,000 a unit. Check the price. The line keeps ฿4000.');
    expect(field().getAttribute('aria-invalid')).toBe('true');
  });

  it('a negative is not taken as 0: the field says a price cannot be below 0', async () => {
    await type('-50');
    expect(onPrice).not.toHaveBeenCalled();
    expect(problem()).toBe('A price cannot be below ฿0. The line keeps ฿4000.');
  });

  it('a price inside the bounds is taken as before, and the words go', async () => {
    await type('-50');
    await type('3500');
    expect(onPrice).toHaveBeenLastCalledWith('agreed', 3500);
    expect(problem()).toBeNull();
    await type('200000');
    expect(onPrice).toHaveBeenLastCalledWith('agreed', 200000);
    expect(problem()).toBeNull();
    // SCRUM-1200 (10 December): the ceiling is ฿2,000,000 a unit.
    await type('2000000');
    expect(onPrice).toHaveBeenLastCalledWith('agreed', 2000000);
    expect(problem()).toBeNull();
    await type('2000000.01');
    expect(onPrice).toHaveBeenLastCalledWith('agreed', 2000000);
    expect(problem()).toBe('A price can be at most ฿2,000,000 a unit. Check the price. The line keeps ฿4000.');
  });

  it('pressing Agreed price with a refused figure in the field keeps the line price', async () => {
    await type('99999999');
    const agreed = host.querySelector<HTMLButtonElement>('[data-testid="custom-line-agreed"]')!;
    await act(async () => agreed.click());
    expect(onPrice).toHaveBeenLastCalledWith('agreed', 4000);
  });
});

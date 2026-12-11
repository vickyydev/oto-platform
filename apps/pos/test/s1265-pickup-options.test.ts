// @vitest-environment jsdom
import * as React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { PickupCodeModal } from '@/components/fnb/PickupCodeModal';
import { reprintOptions } from '@/api/history';
import { buildPrepTickets } from '@/lib/fnb';
import type { FnbOrder } from '@/types';

afterEach(() => vi.unstubAllGlobals());

it('keeps independent switches and the required number, restores the saved order and clears the next one', () => {
  vi.stubGlobal('React', React);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const root = createRoot(document.createElement('div'));
  const confirmed = vi.fn();
  const opened = vi.fn();
  const draw = (open: boolean, options = {}, code = '', hasPrepItems = true) => act(() => root.render(
    React.createElement(PickupCodeModal, { open, total: 230, initialCode: code, initialOptions: options, hasPrepItems, onOpenChange: opened, onConfirm: confirmed }),
  ));
  const toggle = (name: string) => document.querySelector<HTMLButtonElement>(`[role="switch"][aria-label="${name}"]`)!;
  const button = (words: string) => [...document.querySelectorAll('button')].find(b => b.textContent?.includes(words))!;
  try {
    draw(true);
    expect(toggle('Takeaway').getAttribute('aria-checked')).toBe('false');
    expect(toggle('No Serve').getAttribute('aria-checked')).toBe('false');
    act(() => toggle('No Serve').click());
    expect(document.body.textContent).toContain('No kitchen or bar slip will print for this order.');
    expect(button('Continue to payment').disabled).toBe(true);
    expect(toggle('Takeaway').getAttribute('aria-checked')).toBe('false');
    act(() => toggle('Takeaway').click());
    expect(document.body.textContent).toContain('TAKEAWAY');
    act(() => button('5').click());
    act(() => button('Continue to payment').click());
    expect(confirmed).toHaveBeenCalledWith('5', undefined, { takeaway: true, noServe: true });
    draw(false);
    draw(true, { takeaway: true, noServe: true }, '5', false);
    expect(toggle('No Serve').getAttribute('aria-checked')).toBe('true');
    expect(document.body.textContent).not.toContain('No kitchen or bar slip will print');
    act(() => toggle('Takeaway').click());
    act(() => button('Cancel').click());
    expect(opened).toHaveBeenCalledWith(false);
    expect(confirmed).toHaveBeenCalledTimes(1);
    draw(false);
    draw(true);
    expect(toggle('No Serve').getAttribute('aria-checked')).toBe('false');
  } finally {
    act(() => root.unmount());
  }
});

it('offers the receipt alone and ignores both prep stations for a No Serve order', () => {
  const lines = [{ menuItem: { prepStationOverride: 'bar' } }, { menuItem: { prepStationOverride: 'kitchen' } }];
  expect(buildPrepTickets({ noServe: true, lines } as FnbOrder, [])).toEqual([]);
  expect(buildPrepTickets({ lines } as FnbOrder, []).map(ticket => ticket.station)).toEqual(['kitchen', 'bar']);
  expect(reprintOptions({ lines: [{ kind: 'fnb_item' }] as never, noServe: true, pickupCode: '5' }, 'fnb').map(o => o.kind)).toEqual(['receipt']);
});

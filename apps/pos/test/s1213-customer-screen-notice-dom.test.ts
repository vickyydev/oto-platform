// @vitest-environment jsdom
//
// SCRUM-1213 — the Customer screen button never does nothing. While a paired
// display carries the customer screen the page draws no customer half, so a
// press opens a notice under the button saying where the screen is; with no
// working paired display the press toggles the half as before.
import * as React from 'react';
import { act } from 'react';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { customerScreenOnDisplay, pairedDisplayNotice } from '@/lib/customerDisplayPref';

const { CustomerScreenButton } = await import('@/components/shared/StationHeader');

Object.assign(globalThis, { React });
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const src = (rel: string) => readFileSync(path.resolve(import.meta.dirname, '..', 'src', rel), 'utf8');
const WORDS =
  'The customer screen is on the paired display: Till 1 display. Nothing is shown here while it is connected. Paired displays are in Settings → Display.';

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});

const draw = (control: Parameters<typeof CustomerScreenButton>[0]['control']) =>
  act(() => root.render(React.createElement(CustomerScreenButton, { control, compact: false })));
const press = (el: Element) => act(() => { (el as HTMLElement).click(); });
const notice = () => host.querySelector('[data-testid="customer-screen-notice"]');

describe('which displays carry the customer screen', () => {
  const display = { name: 'Till 1 display' };
  it('lists a connected display that can take the flow and has no fault', () => {
    expect(customerScreenOnDisplay({ connected: [display], supported: true, error: null })).toEqual(['Till 1 display']);
    expect(customerScreenOnDisplay({ connected: [display, { name: 'Till 2 display' }], supported: true, error: null }))
      .toEqual(['Till 1 display', 'Till 2 display']);
  });
  it('lists none when the page would draw the half itself (the inlineDisplay rule)', () => {
    expect(customerScreenOnDisplay({ connected: [], supported: true, error: null })).toEqual([]);
    expect(customerScreenOnDisplay({ connected: [display], supported: false, error: null })).toEqual([]);
    expect(customerScreenOnDisplay({ connected: [display], supported: true, error: 'The display could not connect.' })).toEqual([]);
  });
  it('says where the screen is, in the agreed words', () => {
    expect(pairedDisplayNotice(['Till 1 display'])).toBe(WORDS);
  });
});

describe('the Customer screen button', () => {
  it('toggles the half as before when no paired display carries the screen', () => {
    const onToggle = vi.fn();
    draw({ shown: false, onToggle, status: '', onDisplay: [] });
    const button = host.querySelector('button[aria-label="Show customer display"]');
    expect(button).not.toBeNull();
    press(button!);
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(notice()).toBeNull();
  });

  it('opens the notice instead while a paired display carries it, and a second press closes it', () => {
    const onToggle = vi.fn();
    draw({ shown: false, onToggle, status: '', onDisplay: ['Till 1 display'] });
    const button = host.querySelector('button[aria-label="Customer screen: on the paired display"]');
    expect(button).not.toBeNull();
    press(button!);
    expect(onToggle).not.toHaveBeenCalled();
    expect(notice()?.getAttribute('role')).toBe('status');
    expect(notice()?.textContent).toBe(WORDS);
    expect(button!.getAttribute('aria-expanded')).toBe('true');
    press(button!);
    expect(notice()).toBeNull();
  });

  it('closes the notice on a press elsewhere', () => {
    draw({ shown: false, onToggle: () => undefined, status: '', onDisplay: ['Till 1 display'] });
    press(host.querySelector('button')!);
    expect(notice()).not.toBeNull();
    act(() => { document.body.dispatchEvent(new Event('pointerdown', { bubbles: true })); });
    expect(notice()).toBeNull();
  });

  it('closes the notice by itself after a few seconds', () => {
    vi.useFakeTimers();
    draw({ shown: false, onToggle: () => undefined, status: '', onDisplay: ['Till 1 display'] });
    press(host.querySelector('button')!);
    expect(notice()).not.toBeNull();
    act(() => { vi.advanceTimersByTime(6000); });
    expect(notice()).toBeNull();
  });

  it('floats under the button, so the row never moves', () => {
    draw({ shown: false, onToggle: () => undefined, status: '', onDisplay: ['Till 1 display'] });
    press(host.querySelector('button')!);
    expect(notice()!.className).toContain('absolute');
    expect(host.querySelector('button')!.className).toContain('h-11');
  });

  it('is handed the displays by Tickets, F&B and Shop', () => {
    expect(src('pages/Till.tsx')).toContain('onDisplay: customerScreenOnDisplay(linkedDisplay),');
    expect(src('pages/OrderStation.tsx')).toContain('onDisplay: customerScreenOnDisplay(separateDisplay),');
    expect(src('pages/MerchStation.tsx')).toContain('onDisplay: customerScreenOnDisplay(separateDisplay),');
  });
});

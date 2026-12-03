// @vitest-environment jsdom
import * as React from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AmountInput } from '@/components/eod/AmountInput';

let root: Root;
let host: HTMLDivElement;
beforeEach(() => {
  vi.stubGlobal('React', React);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  host = document.createElement('div');
  document.body.replaceChildren(host);
  root = createRoot(host);
});
afterEach(() => act(() => root.unmount()));

function enter(input: HTMLInputElement, raw: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  act(() => {
    setter.call(input, raw);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

function controlledInput(unit: 'baht' | 'count') {
  const changed = vi.fn();
  function Field() {
    const [value, setValue] = React.useState<number | null>(null);
    return React.createElement(AmountInput, { unit, value, onChange(next) {
      setValue(next);
      changed(next);
    } });
  }
  act(() => root.render(React.createElement(Field)));
  return { input: host.querySelector('input')!, changed };
}

it('keeps both satang digits as a cashier types, clears or replaces the amount', () => {
  const { input, changed } = controlledInput('baht');
  expect(input.inputMode).toBe('decimal');
  for (const entry of ['25515', '25515.2', '25515.25']) enter(input, entry);
  expect(input.value).toBe('25515.25');
  expect(changed).toHaveBeenLastCalledWith(25515.25);
  enter(input, '25515.259');
  expect(input.value).toBe('25515.25');
  enter(input, '');
  expect(changed).toHaveBeenLastCalledWith(null);
  enter(input, '0');
  expect(changed).toHaveBeenLastCalledWith(0);
  enter(input, '0.01');
  expect(changed).toHaveBeenLastCalledWith(0.01);
});

it('accepts only whole voucher counts', () => {
  const { input, changed } = controlledInput('count');
  expect(input.inputMode).toBe('numeric');
  enter(input, '2');
  // Number inputs temporarily expose an empty value while "2." is incomplete.
  enter(input, '');
  enter(input, '2.5');
  expect(input.value).toBe('2');
  expect(changed.mock.calls.map(([count]) => count)).toEqual([2, null, 2]);
});

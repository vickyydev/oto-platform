// @vitest-environment jsdom
//
// SCRUM-1203 — the group sale's "Adults free" / "Adults pay" choice, in a DOM:
// free is the starting choice, "Adults pay" charges the ticket's own adult
// price, and the choice is greyed, in words, when the ticket sets no adult
// price or the till is offline. Every name and figure here is invented.
import * as React from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TicketCampaign } from '@oto/shared';
import { CampaignsDoor } from '@/components/till/campaigns/CampaignsDoor';
import { groupCampaigns } from '@/lib/campaigns';
import { todayRateMode } from '@/lib/pricingMode';
import type { TicketType } from '@/types';

Object.assign(globalThis, { React });
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

const campaign = (name: string): TicketCampaign => ({
  name, mode: 'group', validFrom: null, validUntil: null, voucherRequired: false, fixedTier: null, goldenOption: null,
});
const school: TicketType = {
  id: 't-school', name: 'ZZ TEST School Admission', durationLabel: 'Full Day', hours: 8,
  prices: { tourist: { weekday: 250, weekend: 250 } },
  adultRules: { tourist: { kind: 'set_price', price: { weekday: 350, weekend: 500 } } },
  campaign: campaign('ZZ TEST School'),
};
const international: TicketType = {
  id: 't-intl', name: 'ZZ TEST International Admission', durationLabel: 'Full Day', hours: 8,
  prices: { tourist: { weekday: 300, weekend: 300 } },
  campaign: campaign('ZZ TEST International'),
};
const groups = groupCampaigns([school, international], '2026-12-10');
// The adult price the screen reads is the day's, as every ticket's is.
const adultToday = todayRateMode().mode === 'weekend' ? 500 : 350;

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const byTestId = (id: string) => host.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const press = (el: Element | null) => {
  expect(el).not.toBeNull();
  act(() => (el as HTMLElement).click());
};
const buttonNamed = (text: string) =>
  [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === text) ?? null;
const cardNamed = (name: string) =>
  [...host.querySelectorAll('[data-testid="campaign-card"]')].find((c) => c.textContent?.includes(name)) ?? null;
const addAdult = () => press(host.querySelector('button[aria-label="Add one Accompanying adults"]'));
const open = (name: string, offline = false) => {
  const onGroupSale = vi.fn();
  act(() => root.render(React.createElement(CampaignsDoor, {
    campaigns: groups, onBack: vi.fn(), onStandard: vi.fn(), onGroupSale, onGolden: vi.fn(), requirementForAge: () => 'none', offline,
  })));
  press(cardNamed(name));
  return onGroupSale;
};

describe('the accompanying adults on a group sale', () => {
  it('"Adults free" is the starting choice: the total is children × price, as before', () => {
    const onGroupSale = open('ZZ TEST School');
    press(buttonNamed('1'));
    press(buttonNamed('2'));
    addAdult();
    addAdult();
    expect(byTestId('group-adults-free')?.getAttribute('aria-checked')).toBe('true');
    expect(byTestId('group-adults-pay')?.getAttribute('aria-checked')).toBe('false');
    expect(byTestId('group-adults-included')?.textContent).toBe('2 accompanying adultsIncluded');
    expect(byTestId('group-total')?.textContent).toBe('฿3000');
    press(byTestId('group-sale-confirm'));
    expect(onGroupSale).toHaveBeenCalledWith(groups[0], school, 12, false, 2, false);
  });

  it('"Adults pay": each adult at the ticket\'s adult price for the day, on the price to confirm and its total', () => {
    const onGroupSale = open('ZZ TEST School');
    press(buttonNamed('1'));
    press(buttonNamed('2'));
    addAdult();
    addAdult();
    expect(byTestId('group-adults-pay')?.textContent).toBe(`Adults pay · ฿${adultToday} each`);
    press(byTestId('group-adults-pay'));
    expect(byTestId('group-adults-pay')?.getAttribute('aria-checked')).toBe('true');
    expect(byTestId('group-adults-included')).toBeNull();
    expect(byTestId('group-adults-paid')?.textContent).toBe(`2 accompanying adults × ฿${adultToday}฿${2 * adultToday}`);
    expect(byTestId('group-total')?.textContent).toBe(`฿${3000 + 2 * adultToday}`);
    press(byTestId('group-sale-confirm'));
    expect(onGroupSale).toHaveBeenCalledWith(groups[0], school, 12, false, 2, true);
    // And back to free, to the cent.
    press(byTestId('group-adults-free'));
    expect(byTestId('group-total')?.textContent).toBe('฿3000');
  });

  it('a ticket with no adult price set in the Console: "Adults pay" is greyed, in words', () => {
    const onGroupSale = open('ZZ TEST International');
    press(buttonNamed('5'));
    addAdult();
    const pay = byTestId('group-adults-pay') as HTMLButtonElement;
    expect(pay.disabled).toBe(true);
    expect(byTestId('group-adults-pay-blocked')?.textContent).toBe('No adult price is set on this ticket in the Console.');
    press(pay);
    expect(byTestId('group-adults-free')?.getAttribute('aria-checked')).toBe('true');
    expect(byTestId('group-total')?.textContent).toBe('฿1500');
    press(byTestId('group-sale-confirm'));
    expect(onGroupSale).toHaveBeenCalledWith(groups[1], international, 5, false, 1, false);
  });

  it('offline: "Adults pay" is greyed and says why; "Adults free" still sells', () => {
    const onGroupSale = open('ZZ TEST School', true);
    press(buttonNamed('4'));
    addAdult();
    expect((byTestId('group-adults-pay') as HTMLButtonElement).disabled).toBe(true);
    expect(byTestId('group-adults-pay-blocked')?.textContent).toBe('Adults pay needs the internet: this counter is offline. Adults free still sells.');
    press(byTestId('group-sale-confirm'));
    expect(onGroupSale).toHaveBeenCalledWith(groups[0], school, 4, false, 1, false);
  });
});

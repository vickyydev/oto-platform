// @vitest-environment jsdom
//
// SCRUM-1203 — Park Admission's Campaigns button and the Campaigns door, in
// a DOM: what each press opens, and what each campaign path hands the till.
// Every name and figure here is invented test data.
import * as React from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TicketCampaign } from '@oto/shared';
import { StepIdentify } from '@/components/till/StepIdentify';
import { CampaignsDoor } from '@/components/till/campaigns/CampaignsDoor';
import { groupCampaigns } from '@/lib/campaigns';
import type { TicketType } from '@/types';

// The screens are compiled with the classic JSX runtime, as the unit runner has no React plugin.
Object.assign(globalThis, { React });
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
// The scroll areas measure themselves; jsdom has nothing to measure with.
(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

const campaign = (over: Partial<TicketCampaign> & { name: string }): TicketCampaign => ({
  mode: 'standard', validFrom: null, validUntil: null, voucherRequired: false, fixedTier: null, goldenOption: null, ...over,
});
const ticket = (id: string, name: string, priceTHB: number, c: TicketCampaign): TicketType => ({
  id, name, durationLabel: name, hours: 2,
  prices: { tourist: { weekday: priceTHB, weekend: priceTHB }, thai: { weekday: priceTHB, weekend: priceTHB } },
  campaign: c,
});
const school = ticket('t-school', 'ZZ TEST School Admission', 250, campaign({ name: 'ZZ TEST School', mode: 'group' }));
const thaiKid = ticket('t-thai-kid', 'ZZ TEST Thai Kid Voucher', 200,
  campaign({ name: 'ZZ TEST Thai Kid', voucherRequired: true, fixedTier: 'thai' }));
const goldenAdult = ticket('t-golden-adult', 'ZZ TEST Golden Child + Adult', 0,
  campaign({ name: 'ZZ TEST Golden', voucherRequired: true, goldenOption: 'child_adult' }));
const goldenDrop = ticket('t-golden-drop', 'ZZ TEST Golden Child + Drop-Off', 0,
  campaign({ name: 'ZZ TEST Golden', voucherRequired: true, goldenOption: 'child_dropoff' }));
const groups = groupCampaigns([school, thaiKid, goldenAdult, goldenDrop], '2026-12-09');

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

const render = (el: React.ReactElement) => act(() => root.render(el));
const byTestId = (id: string) => host.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const press = (el: Element | null) => {
  expect(el).not.toBeNull();
  act(() => (el as HTMLElement).click());
};
const buttonNamed = (text: string) =>
  [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === text) ?? null;
const cardNamed = (name: string) =>
  [...host.querySelectorAll('[data-testid="campaign-card"]')].find((c) => c.textContent?.includes(name)) ?? null;

describe('Park Admission, the screen the till rests on', () => {
  it('its Campaigns button opens the list with no phone asked; Redeem Booking and Birthday Sale stay beside it', () => {
    const onRedeemBooking = vi.fn();
    const onCampaigns = vi.fn();
    render(React.createElement(StepIdentify, { phone: '', nickname: '', member: null, onRedeemBooking, onCampaigns, campaignCount: 3 }));
    expect(host.textContent).toContain('Membership Check');
    expect(byTestId('campaigns-count')?.textContent).toBe('3');
    press(byTestId('campaigns-door'));
    expect(onCampaigns).toHaveBeenCalledTimes(1);
    expect(onRedeemBooking).not.toHaveBeenCalled();
    expect(byTestId('birthday-sale-door')).not.toBeNull();
    expect(buttonNamed('Redeem Booking')).not.toBeNull();
    expect(byTestId('reception-doors')).toBeNull();
  });

  it('with no campaign on sale the button still opens the list, which says so', () => {
    const onCampaigns = vi.fn();
    render(React.createElement(StepIdentify, { phone: '', nickname: '', member: null, onCampaigns, campaignCount: 0 }));
    expect(byTestId('campaigns-count')).toBeNull();
    press(byTestId('campaigns-door'));
    expect(onCampaigns).toHaveBeenCalledTimes(1);
    render(React.createElement(CampaignsDoor, {
      campaigns: [], onBack: vi.fn(), onStandard: vi.fn(), onGroupSale: vi.fn(), onGolden: vi.fn(), requirementForAge: () => 'none',
    }));
    expect(host.textContent).toContain('No campaign is on sale today');
  });
});

describe('the Campaigns door', () => {
  const setup = (requirement = 'none') => {
    const handlers = { onBack: vi.fn(), onStandard: vi.fn(), onGroupSale: vi.fn(), onGolden: vi.fn() };
    render(React.createElement(CampaignsDoor, { campaigns: groups, requirementForAge: () => requirement, ...handlers }));
    return handlers;
  };

  it('a group campaign: the number of children on the keypad, the price confirmed, then payment', () => {
    const h = setup();
    press(cardNamed('ZZ TEST School'));
    expect(byTestId('campaign-group-sale')).not.toBeNull();
    expect((byTestId('group-sale-confirm') as HTMLButtonElement).disabled).toBe(true);
    press(buttonNamed('2'));
    press(buttonNamed('3'));
    expect(byTestId('group-total')?.textContent).toBe('฿5750');
    press(byTestId('group-sale-confirm'));
    expect(h.onGroupSale).toHaveBeenCalledWith(groups[0], school, 23, false, 0, false);
    expect(h.onStandard).not.toHaveBeenCalled();
  });

  it('a group campaign takes its accompanying adults, included at no charge (SCRUM-1203)', () => {
    const h = setup();
    press(cardNamed('ZZ TEST School'));
    press(buttonNamed('1'));
    press(buttonNamed('2'));
    expect(byTestId('group-adults-included')).toBeNull();
    press(host.querySelector('button[aria-label="Add one Accompanying adults"]'));
    press(host.querySelector('button[aria-label="Add one Accompanying adults"]'));
    expect(byTestId('group-adults-included')?.textContent).toBe('2 accompanying adultsIncluded');
    // The total stays children × price.
    expect(byTestId('group-total')?.textContent).toBe('฿3000');
    press(byTestId('group-sale-confirm'));
    expect(h.onGroupSale).toHaveBeenCalledWith(groups[0], school, 12, false, 2, false);
  });

  it('a standard campaign goes on to the till’s own steps', () => {
    const h = setup();
    press(cardNamed('ZZ TEST Thai Kid'));
    expect(h.onStandard).toHaveBeenCalledWith(groups[1]);
  });

  it('Golden Ticket Entry: a Nanny age goes on with the Nanny included, once the ticket is ticked collected', () => {
    const h = setup('nanny');
    press(cardNamed('ZZ TEST Golden'));
    expect(byTestId('campaign-golden')?.textContent).toContain('already paid when it was bought. Nothing to pay now.');
    press(byTestId('golden-option-child_dropoff'));
    const age = host.querySelector<HTMLSelectElement>('select[aria-label="Child\'s age"]')!;
    act(() => {
      age.value = '3';
      age.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(byTestId('golden-nanny-notice')?.textContent).toBe('A child this age is looked after by a Nanny: included.');
    expect(host.textContent).not.toContain('No Nanny');
    expect((byTestId('golden-confirm') as HTMLButtonElement).disabled).toBe(true);
    // SCRUM-1203 — the Redeem screen asks first which ticket this is; a paper ticket keeps the tick.
    press(byTestId('golden-kind-paper'));
    press(byTestId('voucher-collected-tick'));
    press(byTestId('golden-confirm'));
    expect(h.onGolden).toHaveBeenCalledWith(groups[2], goldenDrop, 3);
  });

  it('Back returns to Park Admission from the list, and to the list from a campaign', () => {
    const h = setup();
    press(cardNamed('ZZ TEST School'));
    press(byTestId('campaign-back'));
    expect(byTestId('campaign-list')).not.toBeNull();
    expect(byTestId('campaign-back')?.textContent).toContain('Back to Park Admission');
    press(byTestId('campaign-back'));
    expect(h.onBack).toHaveBeenCalledTimes(1);
  });
});

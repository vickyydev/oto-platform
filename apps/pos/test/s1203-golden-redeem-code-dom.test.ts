// @vitest-environment jsdom
//
// SCRUM-1203 — REDEEM A GOLDEN TICKET: the Redeem screen asks first which
// ticket this is. A ticket with a code is checked with the platform and its
// code goes to the till with the entry; an older paper ticket keeps the
// "Golden Ticket collected" tick. Every name and figure here is invented.
import * as React from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TicketCampaign } from '@oto/shared';
import { CampaignsDoor } from '@/components/till/campaigns/CampaignsDoor';
import { goldenCodeAnswer } from '@/components/till/campaigns/GoldenTicketKind';
import { vouchersApi } from '@/api/vouchers';
import { buildGoldenLine, groupCampaigns, withGoldenCode } from '@/lib/campaigns';
import { VOUCHER_NOT_GOLDEN } from '@/lib/tillVoucher';
import type { TicketType } from '@/types';

Object.assign(globalThis, { React });
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

const campaign = (over: Partial<TicketCampaign> & { name: string }): TicketCampaign => ({
  mode: 'standard', validFrom: null, validUntil: null, voucherRequired: false, fixedTier: null, goldenOption: null, ...over,
});
const goldenAdult: TicketType = {
  id: 't-golden-adult', name: 'ZZ TEST Golden Child + Adult', durationLabel: 'All Day', hours: 8,
  prices: { tourist: { weekday: 0, weekend: 0 } },
  campaign: campaign({ name: 'ZZ TEST Golden', voucherRequired: true, goldenOption: 'child_adult' }),
};
const campaigns = groupCampaigns([goldenAdult], '2026-12-09');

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
  vi.restoreAllMocks();
});

const byTestId = (id: string) => host.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const press = (el: Element | null) => {
  expect(el).not.toBeNull();
  act(() => (el as HTMLElement).click());
};
const type = (el: HTMLInputElement, value: string) => {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  act(() => {
    setter.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
};
const openRedeem = (onGolden: (...args: unknown[]) => void) => {
  act(() => root.render(
    React.createElement(CampaignsDoor, {
      campaigns, onBack: () => {}, onStandard: () => {}, onGroupSale: () => {}, onGolden, requirementForAge: () => 'none',
    }),
  ));
  press([...host.querySelectorAll('[data-testid="campaign-card"]')].find((c) => c.textContent?.includes('ZZ TEST Golden')) ?? null);
};
const confirm = () => byTestId('golden-confirm') as HTMLButtonElement;

describe('SCRUM-1203 — the Redeem screen asks which ticket this is', () => {
  it('asks first; nothing can be rung up until a ticket is chosen and checked', () => {
    openRedeem(() => {});
    expect(byTestId('golden-kind')?.textContent).toContain('Which ticket is this?');
    expect(byTestId('golden-kind-code')?.textContent).toContain('The ticket has a code');
    expect(byTestId('golden-kind-paper')?.textContent).toContain('An older paper ticket with no code');
    press(byTestId('golden-option-child_adult'));
    expect(confirm().disabled).toBe(true);
  });

  it('a ticket with a code: checked with the platform, then rung up with its code', async () => {
    const lookup = vi.spyOn(vouchersApi, 'lookup').mockResolvedValue({
      voucher: { code: 'T1ZZTESTCODE', effect: { type: 'gift_ticket', package: { id: 'p', name: 'Full Day' }, dropOffMinAge: 5 } },
    } as unknown as Awaited<ReturnType<typeof vouchersApi.lookup>>);
    const onGolden = vi.fn();
    openRedeem(onGolden);
    press(byTestId('golden-kind-code'));
    expect(host.textContent).not.toContain('Golden Ticket collected');
    press(byTestId('golden-option-child_adult'));
    type(host.querySelector('input[aria-label="Golden Ticket code"]') as HTMLInputElement, 't1zztestcode');
    await act(async () => { byTestId('golden-code-check')!.click(); });
    expect(lookup).toHaveBeenCalledWith('T1ZZTESTCODE');
    expect(byTestId('golden-code-ok')?.textContent).toContain('T1ZZTESTCODE');
    expect(confirm().disabled).toBe(false);
    press(confirm());
    expect(onGolden).toHaveBeenCalledWith(expect.anything(), goldenAdult, null, null, 'T1ZZTESTCODE');
  });

  it('a used code is refused in the platform\'s words, and nothing can be rung up', async () => {
    vi.spyOn(vouchersApi, 'lookup').mockRejectedValue(new Error('This voucher has already been used'));
    openRedeem(() => {});
    press(byTestId('golden-kind-code'));
    press(byTestId('golden-option-child_adult'));
    type(host.querySelector('input[aria-label="Golden Ticket code"]') as HTMLInputElement, 'T1USEDCODE');
    await act(async () => { byTestId('golden-code-check')!.click(); });
    expect(byTestId('golden-code-refused')?.textContent).toBe('This voucher has already been used');
    expect(confirm().disabled).toBe(true);
  });

  it('an older paper ticket: the collected tick, as before, and no code', () => {
    const onGolden = vi.fn();
    openRedeem(onGolden);
    press(byTestId('golden-kind-paper'));
    press(byTestId('golden-option-child_adult'));
    expect(confirm().disabled).toBe(true);
    press(byTestId('voucher-collected-tick'));
    expect(confirm().disabled).toBe(false);
    press(confirm());
    // The paper path hands on exactly what it did before: no code.
    expect(onGolden).toHaveBeenCalledWith(expect.anything(), goldenAdult, null);
  });

  it('only a Golden Ticket passes the check', () => {
    expect(goldenCodeAnswer('gift_ticket')).toBeNull();
    expect(goldenCodeAnswer('free_item')).toBe(VOUCHER_NOT_GOLDEN);
  });

  it('the line rung up on a code carries no collected tick and is the gift\'s line', () => {
    const line = withGoldenCode(buildGoldenLine(goldenAdult, 'tourist', 'zz-line'));
    expect(line.voucherGift).toBe(true);
    expect(line.voucherCollected).toBeUndefined();
    expect(line.kids).toBe(1);
    expect(line.adults).toBe(1);
  });
});

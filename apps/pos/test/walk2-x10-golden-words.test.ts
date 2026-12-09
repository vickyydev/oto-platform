import React, { createElement } from 'react';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { TicketCampaign } from '@oto/shared';
import { OrderSummary } from '@/components/till/OrderSummary';
import { goldenCampaignSummary, goldenTicketLineName, GOLDEN_NANNY_INCLUDED } from '@/lib/campaigns';
import type { CartLine, TicketType } from '@/types';

/**
 * WALK 2, X10 AND W15 — THE GOLDEN TICKET'S WORDS AGREE WITH EACH OTHER.
 *
 * On the Campaigns door's redeem, a child of 3 left with us is offered "a
 * Nanny: included", while the voucher's card beside it said "parent free, or
 * drop-off from age 5". A child left with a Nanny then read "Golden Ticket
 * Child + Drop-Off" on the order and "needs a nanny before payment" under
 * Before payment, though the Nanny is part of the ticket. Invented test data.
 */

Object.assign(globalThis, { React });

const campaign = (goldenOption: 'child_adult' | 'child_dropoff'): TicketCampaign => ({
  name: 'ZZ TEST Golden Ticket Entry', mode: 'standard', validFrom: null, validUntil: null,
  voucherRequired: false, fixedTier: 'tourist', goldenOption,
});
const ticket = (name: string, option: 'child_adult' | 'child_dropoff' | null): TicketType => ({
  id: `t-${name}`, name, durationLabel: 'Full Day', hours: 8,
  prices: { tourist: { weekday: 0, weekend: 0 } },
  ...(option ? { campaign: campaign(option) } : {}),
} as TicketType);

const leftWith = (service: 'nanny' | 'drop_off', t = ticket('Golden Ticket Child + Drop-Off', 'child_dropoff')): CartLine => ({
  id: 'zz-gold', ticketType: t, tier: 'tourist', kids: 1, adults: 0, socks: 0, addOns: [], lineTotal: 0,
  dropOff: { childName: 'ZZ TEST Child', service, lengthChosen: true, serviceFeeTHB: 0, nannyId: 'n1', nannyName: 'ZZ TEST Nanny' },
} as unknown as CartLine);

describe('X10 — the card beside the redeem says what the redeem offers', () => {
  it('no "drop-off from age 5" where a Nanny is offered for a younger child', () => {
    const said = goldenCampaignSummary('Full Day Pass');
    expect(said).not.toMatch(/from age 5/);
    expect(said).toContain('a Nanny, included');
    expect(GOLDEN_NANNY_INCLUDED).toContain('Nanny: included');
  });

  it('the till passes the campaign wording to the card only on a campaign Golden line', () => {
    const till = readFileSync(path.join(import.meta.dirname, '..', 'src', 'pages', 'Till.tsx'), 'utf8');
    expect(till).toMatch(/effect\.type === 'gift_ticket' && lines\.some\(\(l\) => l\.voucherGift && l\.ticketType\.campaign\)\s*\n\s*\? \{ summary: goldenCampaignSummary\(/);
  });
});

describe('W15 — a child left with a Nanny reads as one', () => {
  it('the order line names the Nanny, Drop-Off stays Drop-Off, other tickets keep their names', () => {
    expect(goldenTicketLineName(leftWith('nanny'))).toBe('Golden Ticket Child + Nanny');
    expect(goldenTicketLineName(leftWith('drop_off'))).toBe('Golden Ticket Child + Drop-Off');
    expect(goldenTicketLineName(leftWith('nanny', ticket('1 Hour Play Drop-Off', null)))).toBe('1 Hour Play Drop-Off');
  });

  it('the order panel draws it', () => {
    const html = renderToStaticMarkup(createElement(OrderSummary, {
      tier: 'tourist', lines: [leftWith('nanny')], discounts: [], manualDiscounts: [], onUpdateLine: () => {},
      onRemoveLine: () => {}, onRemoveDiscount: () => {}, onAddManualDiscount: () => {}, onRemoveManualDiscount: () => {},
      onPay: () => {}, onCancel: () => {}, canPay: true,
    } as Parameters<typeof OrderSummary>[0]));
    expect(html).toContain('Golden Ticket Child + Nanny');
    expect(html).not.toContain('Golden Ticket Child + Drop-Off');
  });

  it('Before payment says the Nanny is included, not that one is needed', () => {
    const gate = readFileSync(path.join(import.meta.dirname, '..', 'src', 'components', 'till', 'SupervisionGate.tsx'), 'utf8');
    expect(gate).toContain("is looked after by a Nanny — included with the ticket.");
    expect(gate).toMatch(/supervisionIncluded\(r\.slot\.ticketType\)\s*\n\s*\? `\$\{who\} \(age \$\{slotAge\(r\.slot\)\}\) is looked after by a Nanny/);
  });
});

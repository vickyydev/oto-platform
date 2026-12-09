import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PartyBandAnswer, PartyOrderPayer } from '@oto/shared';
import { PartyOrderBanner, type PartyOrderState } from '@/components/fnb/PartyOrderBanner';
import { PartyGuestOrders } from '@/components/parties/PartyGuestOrders';
import type { PartyBooking } from '@/types';

/**
 * SCRUM-1200 (wave 2) — the food counter's party banner (the default payer from
 * the host's answer, and the one-order switch) and the party page's block of
 * the guests' own orders, apart from the party bill.
 */

type Hit = Extract<PartyBandAnswer, { status: 'party' }>;

const hit = (payer: PartyOrderPayer): Hit => ({
  status: 'party',
  band: { id: 'band-1', kind: 'adult', label: 'ZZ TEST Guest Parent · T1-ABC123' },
  party: {
    eventId: 'event-1',
    title: 'ZZ TEST party',
    bookingNumber: 'B-2001',
    date: '2099-07-11',
    startTime: '14:00',
    endTime: '16:00',
    guestOrdersPaidBy: payer === 'guest' ? 'guests_pay' : 'host_pays',
    payer,
  },
});

const stateOf = (party: Hit | null, payer: PartyOrderPayer, refusal: PartyOrderState['refusal'] = null): PartyOrderState => ({
  party,
  refusal,
  payer,
  setPayer: vi.fn(),
  chargesToParty: party !== null && payer === 'host',
  chargeIds: () => ({ id: 'a', actionId: 'b' }),
  forgetChargeIds: vi.fn(),
  hostPaysHere: true,
});

const banner = (state: PartyOrderState) => renderToStaticMarkup(React.createElement(PartyOrderBanner, { state }));

describe('the party banner at the food counter', () => {
  beforeEach(() => vi.stubGlobal('React', React));

  it('shows the booking, the time and the host default, and says nothing is paid here', () => {
    const html = banner(stateOf(hit('host'), 'host'));
    expect(html).toContain('Party B-2001');
    expect(html).toContain('14:00 to 16:00');
    expect(html).toContain('The host pays for guests&#x27; orders');
    expect(html).toContain('Nothing is paid here');
    expect(html).not.toContain('Changed for this order only');
  });

  it('shows the guests-pay default, and marks a one-order switch to the host', () => {
    const guests = banner(stateOf(hit('guest'), 'guest'));
    expect(guests).toContain('Each guest pays their own order');
    expect(guests).not.toContain('Nothing is paid here');
    const switched = banner(stateOf(hit('guest'), 'host'));
    expect(switched).toContain('Each guest pays their own order');
    expect(switched).toContain('Changed for this order only');
    expect(switched).toContain('Nothing is paid here');
  });

  it('at the shop: no switch, the guest pays here, and the host-paid items go on at the party page', () => {
    const shop = banner({ ...stateOf(hit('host'), 'guest'), chargesToParty: false, hostPaysHere: false });
    expect(shop).toContain('Party B-2001');
    expect(shop).toContain('The host pays for guests&#x27; orders');
    expect(shop).toContain('At the shop the guest pays here');
    expect(shop).toContain('go on the party bill from the party page');
    expect(shop).not.toContain('radiogroup');
    expect(shop).not.toContain('Changed for this order only');
    expect(shop).not.toContain('Nothing is paid here');
    // The food counter's banner carries no shop line.
    expect(banner(stateOf(hit('host'), 'host'))).not.toContain('At the shop');
  });

  it('shows a refusal in plain words, and nothing for a band of no party', () => {
    const refused = banner(
      stateOf(null, 'host', { status: 'refused', code: 'PARTY_CANCELLED', message: 'This party was cancelled. Orders cannot be linked to it.', eventId: 'e' }),
    );
    expect(refused).toContain('This party was cancelled.');
    expect(refused).toContain('ordinary order, paid here');
    expect(banner(stateOf(null, 'host'))).toBe('');
  });
});

describe("the party page's guests' own orders", () => {
  beforeEach(() => vi.stubGlobal('React', React));

  it('lists each guest order with its time, total and paid state, and sums the paid ones apart from the bill', () => {
    const party = {
      guestOrders: [
        { id: 'g1', saleId: 's1', receiptNumber: 'T1-0042', state: 'paid', totalSatang: 24_000, bandId: 'b1', bandLabel: 'ZZ TEST Guest Parent · T1-ABC123', orderedAt: '2099-07-11T07:30:00.000Z' },
        { id: 'g2', saleId: 's2', receiptNumber: null, state: 'voided', totalSatang: 9_000, bandId: 'b2', bandLabel: 'ZZ TEST Guest Child · T1-XYZ789', orderedAt: '2099-07-11T07:45:00.000Z' },
      ],
      bandCharges: [{ chargeId: 'c1', bandLabel: 'ZZ TEST Guest Child · T1-XYZ789', chargedAt: '2099-07-11T08:00:00.000Z', totalSatang: 18_000 }],
    } as unknown as PartyBooking;
    const html = renderToStaticMarkup(React.createElement(PartyGuestOrders, { party }));
    expect(html).toContain('Guests&#x27; own orders');
    expect(html).toContain('Not on the party bill');
    expect(html).toContain('Receipt T1-0042');
    expect(html).toContain('Paid');
    expect(html).toContain('Voided');
    // The sum counts the paid order only.
    expect(html).toMatch(/Paid by guests<\/span><span[^>]*>฿240(\.00)?</);
    expect(html).toContain('Party bill orders by wristband');
    expect(html).toContain('ZZ TEST Guest Child · T1-XYZ789');
  });

  it('shows nothing for a party with neither', () => {
    expect(renderToStaticMarkup(React.createElement(PartyGuestOrders, { party: {} as PartyBooking }))).toBe('');
  });
});

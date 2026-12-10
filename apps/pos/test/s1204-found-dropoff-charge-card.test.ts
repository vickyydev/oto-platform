import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { LeftBehindSaleNotice } from '@/components/till/RedeemVoucher';

/**
 * SCRUM-1204 — THE CARD FOR AN ADD DROP-OFF CHARGE LEFT UNPAID AT THIS TILL.
 * Two actions: Pay it (the add's own window, on the same charge) and Cancel it
 * (the void, as before). Never "Resume this sale": the charge is no ticket
 * order. A charge that cannot be paid says why in plain words, beside Cancel.
 */
// The card is compiled with the classic JSX runtime, as the unit runner has no React plugin.
Object.assign(globalThis, { React });

const markup = (el: Parameters<typeof renderToStaticMarkup>[0]) =>
  renderToStaticMarkup(el).replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/&quot;/g, '"');

const sale = {
  saleId: 'charge-1',
  stationName: 'Reception Till 1',
  occurredAt: '2026-12-10T03:00:00.000Z',
  grossSatang: 22_500,
  dropOffCharge: { mayPay: true },
};
const noop = () => undefined;

describe('the left-behind card for an Add Drop-Off charge', () => {
  it('offers Pay it and Cancel it, and no ticket resume', () => {
    const html = markup(createElement(LeftBehindSaleNotice, { sale, onDismiss: noop, onVoid: noop, onPayDropOff: noop, onResume: noop }));
    expect(html).toContain('An Add Drop-Off payment at this till was left unpaid');
    expect(html).toContain('data-testid="left-behind-dropoff-charge"');
    expect(html).toContain('data-testid="pay-dropoff-charge"');
    expect(html).toContain('Pay it');
    expect(html).toContain('Cancel it');
    expect(html).not.toContain('Resume this sale');
    expect(html.indexOf('Pay it')).toBeLessThan(html.indexOf('Cancel it'));
  });

  it("a colleague's charge, or an account without the void, keeps only what it may do", () => {
    const html = markup(createElement(LeftBehindSaleNotice, { sale: { ...sale, dropOffCharge: { mayPay: false } }, onDismiss: noop }));
    expect(html).not.toContain('Pay it');
    expect(html).toContain('Voiding a sale needs the till');
  });

  it('a charge that cannot be paid says why, and keeps Cancel it', () => {
    const why = "ZZ TEST Child's wristband is no longer active: the child has left or the wristband was replaced. Cancel this charge.";
    const html = markup(createElement(LeftBehindSaleNotice, { sale, onDismiss: noop, onVoid: noop, onPayDropOff: noop, payRefusal: why }));
    expect(html).toContain(why);
    expect(html).not.toContain('data-testid="pay-dropoff-charge"');
    expect(html).toContain('Cancel it');
  });

  it('while Pay it reads the charge, both presses wait and Cancel it never says it is voiding', () => {
    const html = markup(createElement(LeftBehindSaleNotice, { sale, onDismiss: noop, onVoid: noop, onPayDropOff: noop, paying: true }));
    expect(html).toContain('Cancel it');
    expect(html).not.toContain('Voiding the sale');
    expect(html.match(/<button[^>]*disabled=""/g)?.length).toBe(2);
    // A void in progress still says so.
    const voiding = markup(createElement(LeftBehindSaleNotice, { sale, onDismiss: noop, onVoid: noop, onPayDropOff: noop, busy: true }));
    expect(voiding).toContain('Voiding the sale');
  });

  it('an ordinary unpaid sale keeps its card as before', () => {
    const { dropOffCharge: _drop, ...plain } = sale;
    const html = markup(createElement(LeftBehindSaleNotice, { sale: plain, onDismiss: noop, onVoid: noop, onResume: noop }));
    expect(html).toContain('Resume this sale');
    expect(html).toContain('Void that unpaid sale');
    expect(html).not.toContain('Pay it');
  });
});

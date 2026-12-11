import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { LeftBehindSaleNotice } from '@/components/till/RedeemVoucher';

/**
 * SCRUM-1204 — THE CARD FOR AN ADD DROP-OFF CHARGE LEFT UNPAID AT THIS TILL.
 * Two actions, for every staff member at that till who may add a Drop-Off:
 * Resume (the add's own form and window, on the same charge) and Cancel (the
 * void, as before). Never "Resume this sale": the charge is no ticket order.
 * A charge that cannot be resumed says why in plain words, beside Cancel.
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
  dropOffCharge: { mayResume: true },
};
const noop = () => undefined;

describe('the left-behind card for an Add Drop-Off charge', () => {
  it('offers Resume and Cancel, and no ticket resume', () => {
    const html = markup(createElement(LeftBehindSaleNotice, { sale, onDismiss: noop, onVoid: noop, onResumeDropOff: noop, onResume: noop }));
    expect(html).toContain('An Add Drop-Off payment at this till was left unpaid');
    expect(html).toContain('data-testid="left-behind-dropoff-charge"');
    expect(html).toContain('data-testid="resume-dropoff-charge"');
    expect(html).toMatch(/>Resume<\/button>/);
    expect(html).toMatch(/>Cancel<\/button>/);
    expect(html).not.toContain('Resume this sale');
    expect(html).not.toContain('Pay it');
    expect(html.indexOf('>Resume<')).toBeLessThan(html.indexOf('>Cancel<'));
  });

  it('a staff member without the Add Drop-Off permission sees both actions disabled with a reason', () => {
    const html = markup(createElement(LeftBehindSaleNotice, { sale, onDismiss: noop }));
    expect(html).toMatch(/<button[^>]*disabled[^>]*data-testid="resume-dropoff-charge"/);
    expect(html).toMatch(/<button[^>]*disabled[^>]*>Cancel<\/button>/);
    expect(html).toContain('Voiding a sale needs the till');
  });

  it('a charge that cannot be resumed says why, and keeps Cancel', () => {
    const why = "ZZ TEST Child's wristband is no longer active: the child has left or the wristband was replaced. Cancel this charge.";
    const html = markup(createElement(LeftBehindSaleNotice, { sale, onDismiss: noop, onVoid: noop, onResumeDropOff: noop, resumeRefusal: why }));
    expect(html).toContain(why);
    expect(html).toMatch(/<button[^>]*disabled[^>]*data-testid="resume-dropoff-charge"/);
    expect(html).toMatch(/>Cancel<\/button>/);
  });

  it('while Resume reads the charge, both presses wait and Cancel never says it is voiding', () => {
    const html = markup(createElement(LeftBehindSaleNotice, { sale, onDismiss: noop, onVoid: noop, onResumeDropOff: noop, paying: true }));
    expect(html).toMatch(/>Cancel<\/button>/);
    expect(html).not.toContain('Voiding the sale');
    expect(html.match(/<button[^>]*disabled=""/g)?.length).toBe(2);
    // A void in progress still says so.
    const voiding = markup(createElement(LeftBehindSaleNotice, { sale, onDismiss: noop, onVoid: noop, onResumeDropOff: noop, busy: true }));
    expect(voiding).toContain('Voiding the sale');
  });

  it('an ordinary unpaid sale keeps its card as before', () => {
    const { dropOffCharge: _drop, ...plain } = sale;
    const html = markup(createElement(LeftBehindSaleNotice, { sale: plain, onDismiss: noop, onVoid: noop, onResume: noop }));
    expect(html).toContain('Resume this sale');
    expect(html).toContain('Void that unpaid sale');
    expect(html).not.toContain('data-testid="resume-dropoff-charge"');
  });
});

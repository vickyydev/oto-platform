import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { payLaterAddedLine, type PayLaterOwed } from '@oto/shared';
import { PayLaterOwedCard } from '@/components/eod/PayLaterOwedCard';

// The till's runner has no React plugin: the components' JSX reads a global React (as eod-r1.test.ts).
Object.assign(globalThis, { React });

/**
 * SCRUM-1223 — End of Day's "Owed, Pay later": the day's Pay later still
 * unpaid, who added each and when; a manager marks one not collected with a
 * reason, anybody else is told who can.
 */

const card = (payLater: PayLaterOwed | undefined, canMark: boolean) =>
  React.createElement(PayLaterOwedCard, { payLater, branchApiId: 'b', canMark, onChanged: () => {} });

const html = (el: React.ReactElement) =>
  renderToStaticMarkup(el).replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/&quot;/g, '"');

const owed: PayLaterOwed = {
  totalSatang: 60_000,
  items: [
    { extensionId: '0190f1a2-0000-7000-8000-000000000001', sourceSaleId: '0190f1a2-0000-7000-8000-000000000002',
      chargeSaleId: '0190f1a2-0000-7000-8000-000000000003', label: '+1 hour', amountSatang: 30_000,
      addedAt: '2026-12-11T07:05:00.000Z', addedByName: 'Front desk', businessDate: '2026-12-11', receiptNumber: 'T1-000101' },
    { extensionId: '0190f1a2-0000-7000-8000-000000000004', sourceSaleId: '0190f1a2-0000-7000-8000-000000000002',
      chargeSaleId: '0190f1a2-0000-7000-8000-000000000005', label: '+1 hour', amountSatang: 30_000,
      addedAt: '2026-12-11T08:10:00.000Z', addedByName: null, businessDate: '2026-12-11', receiptNumber: 'T1-000101' },
  ],
};

describe('Owed, Pay later on End of Day', () => {
  it('shows nothing when nothing is owed', () => {
    expect(html(card({ totalSatang: 0, items: [] }, true))).toBe('');
    expect(html(card(undefined, true))).toBe('');
  });

  it('lists each amount, the receipt and who added it, with the total', () => {
    const out = html(card(owed, false));
    expect(out).toContain('Owed, Pay later');
    expect(out).toContain('฿600');
    expect(out).toContain('T1-000101');
    expect(out).toContain('added as Pay later by Front desk at 14:05');
    expect(out).toContain('added as Pay later by recorded staff at 15:10');
    // Not a manager: told who can, and no mark control.
    expect(out).toContain('Only a manager can mark an amount not collected');
    expect(out).not.toContain('Not collected</button>');
  });

  it('gives a manager a reason box and Not collected on every row', () => {
    const out = html(card(owed, true));
    expect(out.match(/Reason not collected/g)?.length).toBe(4);
    expect(out.match(/>Not collected</g)?.length).toBe(2);
  });

  it('says who added it and when, in the branch clock', () => {
    expect(payLaterAddedLine({ addedAt: '2026-12-11T07:05:00.000Z', addedByName: 'Front desk' }, 'Asia/Bangkok'))
      .toBe('added as Pay later by Front desk at 14:05');
  });
});

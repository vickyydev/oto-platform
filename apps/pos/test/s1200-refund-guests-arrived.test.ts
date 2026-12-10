// @vitest-environment jsdom
//
// SCRUM-1200 — A SETTLED PARTY'S REFUND AFTER ITS GUESTS ARRIVED, in the
// refund window: the warning in plain words before anything can be confirmed,
// the guests on the party's tab each with "Discard wristband", and one tick
// needed for Confirm. A party with no arrivals and every other sale see the
// window as before. The phone till sends staff to a counter till; the party
// page says why Settle party is refused once a refund left guests on the tab.
// Every name here is invented test data.
import React, { act, createElement, type ReactNode } from 'react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  PARTY_GUESTS_ARRIVED_AT_COUNTER,
  PARTY_GUESTS_ARRIVED_REFUSAL,
  PARTY_REFUND_ACK_LABEL,
  type PartyRefundNotice,
} from '@oto/shared';

// The dialog's portal is drawn in place, so the window's content is in the DOM.
vi.mock('@/components/ui/dialog', () => {
  const pass = ({ children, ...rest }: { children?: ReactNode; 'data-testid'?: string }) =>
    createElement('div', rest['data-testid'] ? { 'data-testid': rest['data-testid'] } : null, children);
  return {
    Dialog: ({ open, children }: { open: boolean; children?: ReactNode }) => (open ? createElement('div', null, children) : null),
    DialogContent: pass,
    DialogHeader: pass,
    DialogTitle: pass,
    DialogDescription: pass,
  };
});

const { RefundModal } = await import('@/components/history/RefundModal');
type RefundResult = import('@/components/history/RefundModal').RefundResult;

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
Object.assign(globalThis, { React });

const notice = (o: Partial<PartyRefundNotice> = {}): PartyRefundNotice => ({
  eventId: 'zz-test-party',
  settlementId: '00000000-0000-7000-8000-000000000003',
  bandsIssued: 4,
  bandsActive: 4,
  onTab: [
    {
      linkId: '00000000-0000-7000-8000-000000000001',
      guestName: 'ZZ TEST Guest 3',
      bandId: '00000000-0000-7000-8000-000000000002',
      bandKind: 'kid',
      bandShortCode: 'T1-7KMQ4X',
      bandStatus: 'active',
      priceSatang: 30_000,
      unpaid: true,
    },
  ],
  ...o,
});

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

function render(partyArrivals: PartyRefundNotice | null, onConfirm: (r: RefundResult) => void) {
  act(() => {
    root.render(
      createElement(RefundModal, {
        open: true,
        onOpenChange: () => {},
        maxRefund: 5000,
        restorableCredit: 0,
        lines: [{ id: 'row-1', label: 'ZZ TEST Party package', amount: 5000 }],
        reasons: ['Other'],
        operatorName: 'ZZ TEST Manager',
        onConfirm,
        partyArrivals,
        mayDiscardBands: true,
      }),
    );
  });
}

const buttons = () => [...host.querySelectorAll('button')];
const buttonNamed = (text: string) => buttons().find((b) => b.textContent?.includes(text));
const confirmButton = () => buttons()[buttons().length - 1]!;
const click = (el: Element) => act(() => (el as HTMLElement).click());

describe("the refund window of a settled party whose guests arrived", () => {
  it('warns first: the numbers, that a settled party is not normally refunded, and the guest on the tab with Discard wristband', () => {
    render(notice(), () => {});
    const warning = host.querySelector('[data-testid="refund-party-arrivals"]')!;
    expect(warning.textContent).toContain("This party's guests have already arrived");
    expect(warning.textContent).toContain('4 guest wristbands issued, 4 still active.');
    expect(warning.textContent).toContain('not normally refunded after its guests have arrived');
    expect(warning.textContent).toContain('ZZ TEST Guest 3');
    expect(warning.textContent).toContain('Kids band T1-7KMQ4X · ฿300 unpaid');
    expect(warning.querySelector('[data-testid="party-tab-guest-discard"]')?.textContent).toContain('Discard wristband');
    // The warning comes before the choice of what to refund.
    expect(host.textContent!.indexOf("guests have already arrived")).toBeLessThan(host.textContent!.indexOf('Whole sale'));
  });

  it('Confirm needs the reason and the one tick; the result carries the tick', () => {
    const confirmed: RefundResult[] = [];
    render(notice(), (r) => confirmed.push(r));
    click(buttonNamed('Other')!);
    expect(confirmButton().disabled).toBe(true);
    expect(confirmButton().textContent).toBe('Tick the warning to refund');
    const tick = host.querySelector('[data-testid="refund-arrivals-ack"] input') as HTMLInputElement;
    expect(host.querySelector('[data-testid="refund-arrivals-ack"]')!.textContent).toBe(PARTY_REFUND_ACK_LABEL);
    click(tick);
    expect(confirmButton().disabled).toBe(false);
    click(confirmButton());
    expect(confirmed).toHaveLength(1);
    expect(confirmed[0]).toMatchObject({ mode: 'full', reason: 'Other', arrivalsAcknowledged: true, amountSatang: 500_000 });
  });

  it('"Discard wristband" opens the band discard window for that band; nothing is discarded by itself', () => {
    render(notice(), () => {});
    expect(host.querySelector('[data-testid="band-discard-dialog"]')).toBeNull();
    click(host.querySelector('[data-testid="party-tab-guest-discard"]')!);
    const discard = host.querySelector('[data-testid="band-discard-dialog"]')!;
    expect(discard.textContent?.toLowerCase()).toContain('discard kids band t1-7kmq4x?');
    expect(discard.textContent).toContain('Issued to ZZ TEST Guest 3.');
  });
});

describe('the refund window as before', () => {
  for (const [name, arrivals] of [
    ['any sale that is not a party settlement', null],
    ['a party settled with no guest banded', notice({ bandsIssued: 0, bandsActive: 0, onTab: [] })],
  ] as const) {
    it(`${name}: no warning, no tick, Confirm with the reason alone`, () => {
      const confirmed: RefundResult[] = [];
      render(arrivals, (r) => confirmed.push(r));
      expect(host.querySelector('[data-testid="refund-party-arrivals"]')).toBeNull();
      expect(host.querySelector('[data-testid="refund-arrivals-ack"]')).toBeNull();
      click(buttonNamed('Other')!);
      expect(confirmButton().disabled).toBe(false);
      click(confirmButton());
      expect(confirmed).toHaveLength(1);
      expect(confirmed[0]).not.toHaveProperty('arrivalsAcknowledged');
    });
  }
});

const source = (file: string) => readFileSync(resolve(import.meta.dirname, '../src', file), 'utf8');

describe('the phone till and the party page', () => {
  it('the phone till refuses such a settlement in words that send staff to a counter till', () => {
    const phone = source('components/mobile/history/MobileTransactionDetail.tsx');
    expect(phone).toContain('disabled={!refundable || !state.mayRefund || partyGuestsArrived(state.partyArrivals)}');
    expect(phone).toContain('{PARTY_GUESTS_ARRIVED_REFUSAL.message}');
    expect(PARTY_GUESTS_ARRIVED_REFUSAL.message).toContain('Refund it at a counter till');
  });

  it('the counter sends the tick, and reads the guests again when the platform says they arrived', () => {
    const detail = source('components/history/SaleDetail.tsx');
    expect(detail).toContain("...(result.arrivalsAcknowledged ? { arrivalsAcknowledged: true } : {}),");
    expect(detail).toContain('err.code === PARTY_GUESTS_ARRIVED_REFUSAL.code) reloadPartyArrivals();');
    // A counter till never tells staff to go to a counter till: it says what to do in its own window.
    expect(detail).toContain('? PARTY_GUESTS_ARRIVED_AT_COUNTER');
    expect(PARTY_GUESTS_ARRIVED_AT_COUNTER).not.toContain('at a counter till');
    expect(detail).toContain('partyArrivals={partyArrivals}');
  });

  it('the party page says why Settle party is refused after a refund left guests on the tab, with the discard', () => {
    expect(source('components/parties/PartyDetail.tsx')).toContain('<PartyTabAfterRefund');
    const block = source('components/parties/PartyTabAfterRefund.tsx');
    expect(block).toContain("settlement.state === 'refunded'");
    expect(block).toContain('partySettleBlockedByTabNote(notice.onTab.length, onTabSatang)');
    expect(block).toContain('<PartyTabGuestList');
  });
});

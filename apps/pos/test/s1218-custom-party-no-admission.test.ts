// @vitest-environment jsdom
//
// SCRUM-1218 — A CUSTOM PARTY WITH NO ADMISSION LINES, prepared for the lane
// that makes admission optional (`CUSTOM_PARTY_ADMISSION_REQUIRED` stays true
// until the server takes such a party). Every till path is pinned null-safe
// here with the switch off: the party builds, totals, shows in the order review
// (its Guests row then changes the booking's own Kids and Adults), publishes to
// the customer screen, and makes a booking body whose `custom.lines` hold no
// admission line and whose kids and adults are the booking's counts. With the
// switch on, the till asks for the kids' ticket as before. Every name and figure
// here is invented test data.
import * as React from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PartyBookingPackage, PartyBookingPackagesAnswer } from '@oto/shared';

// The order review reads the switch as the next lane will set it.
vi.mock('@/components/parties/booking/custom/customPartyDraft', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/components/parties/booking/custom/customPartyDraft')>()),
  CUSTOM_PARTY_ADMISSION_REQUIRED: false,
}));

const draftModule = await vi.importActual<typeof import('@/components/parties/booking/custom/customPartyDraft')>('@/components/parties/booking/custom/customPartyDraft');
const { customBuildOf, customDraftProblemOf, customDraftSummaryOf, newCustomPartyDraft, ticketShapeOf, withItem, withKidTicket, withoutLine, withTypedLine } = draftModule;
const { bookingBodyOf } = await import('@/components/parties/booking/bookingDraft');
const { birthdayDisplayCartOf } = await import('@/components/parties/booking/birthdayDisplayCart');
const { newBirthdaySale } = await import('@/components/parties/booking/birthdaySaleStore');
const { BirthdayOrderPanel } = await import('@/components/parties/booking/BirthdayOrderPanel');
type CustomPartyDraft = import('@/components/parties/booking/custom/customPartyDraft').CustomPartyDraft;
type BirthdaySaleState = import('@/components/parties/booking/birthdaySaleStore').BirthdaySaleState;

Object.assign(globalThis, { React });
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const BRANCH = '0193f9a0-0000-7000-8000-000000000002';
const TICKET = '0193f9a0-0000-7000-8000-0000000000f1';
const PKG: PartyBookingPackage = {
  templateId: 'custom', name: 'ZZ TEST Custom Party', description: null, priceSatang: 0, kidsIncluded: 0, adultsIncluded: 0, hours: 3,
  includedSummary: null, extraChildSatang: null, extraAdultSatang: null, pricingMode: 'custom',
} as PartyBookingPackage;

/** A party of a decoration and a typed banner: no kids' ticket. */
function noAdmission(): CustomPartyDraft {
  let d = newCustomPartyDraft('tourist');
  d = withItem(d, { category: 'decoration', kind: 'package_line_template', ref: 'decor-1', name: 'ZZ TEST Decoration', unitSatang: 400_000 }, '0193f9a0-0000-7000-8000-0000000000d1');
  return withTypedLine(d, 'ZZ TEST Banner', 2, 150, '0193f9a0-0000-7000-8000-0000000000d2');
}
const withTicket = (d: CustomPartyDraft) =>
  withKidTicket(d, { id: TICKET, name: 'ZZ TEST Full Day Pass', shape: ticketShapeOf({ prices: { tourist: { weekday: 500, weekend: 600 } } }), kidsCredit: false }, 'weekday');

function saleOf(custom: CustomPartyDraft, step: BirthdaySaleState['step'], counts = { kidsText: '8', adultsText: '3' }): BirthdaySaleState {
  const s = newBirthdaySale('account-1', '2099-12-12');
  return {
    ...s,
    step,
    draft: { ...s.draft, startTime: '14:00', packageTemplateId: 'custom', phone: '0800000001', ...counts },
    packages: { branchId: BRANCH, date: '2099-12-12', rateMode: 'weekday', packages: [PKG] } as unknown as PartyBookingPackagesAnswer,
    packagesFor: '2099-12-12',
    custom,
  };
}

describe('SCRUM-1218: a Custom Party with no admission lines, every till path', () => {
  it('with admission required (as today) the kids\' ticket is asked for; with it optional the party builds', () => {
    expect(customDraftProblemOf(noAdmission(), { withFood: true }, true)).toBe('Choose the kids’ ticket first, under Admission.');
    expect(customDraftProblemOf(noAdmission(), { withFood: true }, false)).toBeNull();
    // Something must be on it: a booking always carries its build.
    expect(customDraftProblemOf(newCustomPartyDraft('tourist'), { withFood: true }, false)).toContain('Add the party’s first line');
    expect(customDraftProblemOf(null, { withFood: true }, false)).toContain('Add the party’s first line');
    // The lines' own rules still hold on such a party.
    const unpriced = withItem(noAdmission(), { category: 'reservation', kind: 'package_line_template', ref: 'room-1', name: 'ZZ TEST Room', unitSatang: null });
    expect(customDraftProblemOf(unpriced, { withFood: true }, false)).toBe('Type the agreed price, or choose Free as agreed.');
  });

  it('totals with no free adults and no counts of its own', () => {
    const s = customDraftSummaryOf(noAdmission());
    expect(s).toMatchObject({ hasAdmission: false, kids: 0, adults: 0, adultsIncluded: 0, totalSatang: 430_000 });
    expect(customDraftSummaryOf(withTicket(noAdmission())).hasAdmission).toBe(true);
  });

  it('the kids\' ticket is removed with its adults\' entry once admission is optional, never while it is required', () => {
    const d = withTicket(noAdmission());
    const kids = d.lines.find((l) => l.audience === 'kids')!;
    expect(withoutLine(d, kids.id, true).lines).toHaveLength(d.lines.length);
    const gone = withoutLine(d, kids.id, false);
    expect(gone.lines.some((l) => l.category === 'admission')).toBe(false);
    expect(gone).toMatchObject({ freePerKid: 0, kidsTicketHasCredit: false });
    const adults = d.lines.find((l) => l.audience === 'adults')!;
    expect(withoutLine(d, adults.id, false).lines.filter((l) => l.category === 'admission').map((l) => l.audience)).toEqual(['kids']);
  });

  it('the booking body carries the lines with no admission line, and the booking\'s own kids and adults', () => {
    const sale = saleOf(noAdmission(), 'summary');
    const body = bookingBodyOf(sale.draft, BRANCH, undefined, customBuildOf(sale.custom!));
    expect(body.custom!.lines.map((l) => l.category)).toEqual(['decoration', 'other']);
    expect(body).toMatchObject({ kids: 8, adults: 3, guestOrdersPaidBy: 'host_pays' });
    // With the kids' ticket the counts are the admission lines', as before.
    const ticketed = bookingBodyOf(sale.draft, BRANCH, undefined, customBuildOf(withTicket(noAdmission())));
    expect(ticketed.kids).toBeUndefined();
    expect(ticketed.adults).toBeUndefined();
  });

  it('publishes to the customer screen: the booking\'s counts, the lines\' total and its summary', () => {
    const host = birthdayDisplayCartOf(saleOf(noAdmission(), 'host'), PKG, 'weekday')!;
    expect(host.cart).toMatchObject({ step: 'host', kids: 8, adults: 3, package: { priceSatang: 430_000 } });
    const summary = birthdayDisplayCartOf(saleOf(noAdmission(), 'summary'), PKG, 'weekday')!;
    expect(summary.cart.summary).toMatchObject({ totalSatang: 430_000, lines: [{ label: 'ZZ TEST Decoration × 1' }, { label: 'ZZ TEST Banner × 2' }] });
    const unsaid = birthdayDisplayCartOf(saleOf(noAdmission(), 'host', { kidsText: '', adultsText: '' }), PKG, 'weekday')!;
    expect(unsaid.cart).toMatchObject({ kids: null, adults: null });
  });
});

describe('SCRUM-1218: the order review of a party with no admission lines', () => {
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
  const press = async (el: Element | null) => {
    expect(el).not.toBeNull();
    await act(async () => (el as HTMLElement).click());
  };

  it('shows its lines and total; the Guests row changes the booking\'s own Kids and Adults', async () => {
    const onCounts = vi.fn();
    const onCustom = vi.fn();
    const sale = saleOf(noAdmission(), 'build');
    act(() => root.render(React.createElement(BirthdayOrderPanel, { sale, pkg: PKG, rateMode: 'weekday', edit: { lines: true, onCustom, onCounts } })));
    expect([...host.querySelectorAll('[data-testid="birthday-panel-line"]')].map((l) => l.textContent)).toEqual(['ZZ TEST Decoration × 1฿4000', 'ZZ TEST Banner × 2฿300']);
    expect(byTestId('birthday-panel-total')!.textContent).toBe('฿4300');
    expect(byTestId('birthday-panel-guests')!.textContent).toContain('8 kids · 3 adults');
    await press(byTestId('birthday-panel-guests-toggle'));
    await press(byTestId('birthday-panel-guests')!.querySelector('[aria-label="Add one kid"]'));
    expect(onCounts).toHaveBeenLastCalledWith('9', '3');
    await press(byTestId('birthday-panel-guests')!.querySelector('[aria-label="Remove one adult"]'));
    expect(onCounts).toHaveBeenLastCalledWith('8', '2');
    expect(onCustom).not.toHaveBeenCalled();
    // A line opens its controls on a press, and goes with Remove.
    await press([...host.querySelectorAll('[data-testid="birthday-panel-line"]')][1]!);
    await press(byTestId('custom-line-remove'));
    expect(onCustom).toHaveBeenCalledTimes(1);
    expect((onCustom.mock.calls[0]![0] as CustomPartyDraft).lines.map((l) => l.name)).toEqual(['ZZ TEST Decoration']);
  });
});

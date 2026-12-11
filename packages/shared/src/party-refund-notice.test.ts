import { describe, expect, it } from 'vitest';
import {
  partyGuestsArrived,
  partyRefundWarning,
  partySettleBlockedByTabNote,
  partyTabGuestLine,
  type PartyRefundNotice,
} from './party-refund-notice';

const guest = {
  linkId: '00000000-0000-7000-8000-000000000001',
  guestName: 'Guest 3',
  bandId: '00000000-0000-7000-8000-000000000002',
  bandKind: 'kid' as const,
  bandShortCode: 'T1-7KMQ4X',
  bandStatus: 'active',
  priceSatang: 30_000,
  unpaid: true,
};

const notice = (o: Partial<PartyRefundNotice> = {}): PartyRefundNotice => ({
  eventId: 'zz-test-party',
  settlementId: '00000000-0000-7000-8000-000000000003',
  bandsIssued: 4,
  bandsActive: 4,
  onTab: [guest],
  ...o,
});

describe('SCRUM-1200 — the refund warning of a settled party whose guests arrived', () => {
  it('warns when any guest wristband was issued; never for none, or for no party', () => {
    expect(partyGuestsArrived(notice())).toBe(true);
    expect(partyGuestsArrived(notice({ bandsIssued: 1, bandsActive: 0, onTab: [] }))).toBe(true);
    expect(partyGuestsArrived(notice({ bandsIssued: 0, bandsActive: 0, onTab: [] }))).toBe(false);
    expect(partyGuestsArrived(null)).toBe(false);
  });

  it('says how many arrived, that a settled party is not normally refunded, and who is on the tab unpaid', () => {
    const w = partyRefundWarning(notice());
    expect(w.title).toBe("This party's guests have already arrived");
    expect(w.lines[0]).toBe('4 guest wristbands issued, 4 still active.');
    expect(w.lines[1]).toContain('not normally refunded after its guests have arrived');
    expect(w.lines[2]).toBe(
      "1 guest is on the party's tab (฿300 unpaid). Guests paid separately keep their payment after a refund. An unpaid guest on the tab can block a new settlement.",
    );
    expect(partyRefundWarning(notice({ onTab: [] })).lines).toHaveLength(2);
  });

  it("names each guest's band, its price and whether it is still unpaid", () => {
    expect(partyTabGuestLine({ ...guest, unpaid: true, discardChargeState: 'paid' })).toMatch(/already paid$/);
    expect(partyTabGuestLine({ ...guest, discardChargeState: 'payment_waiting' })).toMatch(/payment waiting$/);
    expect(partyTabGuestLine({ ...guest, discardChargeState: 'unavailable' })).toMatch(/payment status unavailable$/);
    expect(partyTabGuestLine(guest)).toBe('Kids band T1-7KMQ4X · ฿300 unpaid');
    expect(partyTabGuestLine({ ...guest, bandKind: 'adult', unpaid: false, bandStatus: 'revoked' })).toBe(
      'Adult band T1-7KMQ4X (stopped) · ฿300 already paid',
    );
  });

  it("the party page says why Settle party is refused and what to do", () => {
    expect(partySettleBlockedByTabNote(2, 60_000)).toBe(
      "Settle party is refused: 2 guests are still on this party's tab (฿600), banded after the settlement that was refunded. Discard those wristbands below to take the unpaid charge off, then settle.",
    );
  });
});

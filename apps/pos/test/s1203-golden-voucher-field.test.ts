import { describe, expect, it } from 'vitest';
import type { VoucherView } from '@/api/vouchers';
import {
  VOUCHER_AT_THE_RESTAURANT,
  VOUCHER_GOLDEN_FROM_CAMPAIGNS,
  ticketTillRefusesVoucher,
} from '@/lib/tillVoucher';

/**
 * SCRUM-1203 — THE ORDER PANEL'S VOUCHER CODE FIELD AND A GOLDEN TICKET.
 *
 * A Golden Ticket's entry is the Campaigns one (Golden Ticket, Redeem), so the
 * ticket till's field answers where to go and holds nothing; a code used there
 * could otherwise admit a second time beside the Campaigns entry. Every other
 * voucher type is answered exactly as before: a menu item goes to the
 * restaurant till, everything else may be held.
 */

const base: Omit<VoucherView, 'effect' | 'kind'> = {
  id: '0190a0a0-0000-7000-8000-0000000f1203',
  code: 'T1ABCDEFGHJ',
  source: 'manual',
  state: 'available',
  prize: { nameEn: 'ZZ TEST prize', nameTh: null },
  definitionCode: 'zz-test',
  summary: 'ZZ TEST',
  issuedAt: '2026-12-09T05:00:00.000Z',
  issuedBooth: null,
  issuedBranch: { id: 'b', name: 'ZZ TEST Park' },
  expiresAt: null,
  legacyFormat: false,
  hold: null,
  redeemableOffline: false,
  staffLabel: null,
  issuedBy: null,
};
const viewOf = (kind: string, effect: VoucherView['effect']): VoucherView => ({ ...base, kind, effect }) as VoucherView;

describe('SCRUM-1203 — the ticket till refuses a Golden Ticket in the Voucher code field', () => {
  it('a Golden Ticket is sent to Campaigns, in plain words', () => {
    const golden = viewOf('free_ticket', {
      type: 'gift_ticket',
      package: { id: 'p', name: 'Full Day Pass' },
      dropOffMinAge: 5,
    });
    expect(ticketTillRefusesVoucher(golden)).toBe(VOUCHER_GOLDEN_FROM_CAMPAIGNS);
    expect(VOUCHER_GOLDEN_FROM_CAMPAIGNS).toBe('This is a Golden Ticket: redeem it from Campaigns, Golden Ticket, Redeem');
  });

  it('every other voucher type is answered as before', () => {
    const menu = viewOf('free_item', {
      type: 'free_item',
      product: { id: 'm', name: 'ZZ TEST Pizza', kind: 'menu', priceSatang: 100, weekendPriceSatang: 100 },
    });
    expect(ticketTillRefusesVoucher(menu)).toBe(VOUCHER_AT_THE_RESTAURANT);
    const shop = viewOf('free_item', {
      type: 'free_item',
      product: { id: 's', name: 'ZZ TEST Plush', kind: 'merch', priceSatang: 100, weekendPriceSatang: 100 },
    });
    expect(ticketTillRefusesVoucher(shop)).toBeNull();
    expect(ticketTillRefusesVoucher(viewOf('free_ticket', { type: 'free_kids_ticket', package: { id: 'p', name: 'ZZ TEST' } }))).toBeNull();
    expect(ticketTillRefusesVoucher(viewOf('manual', { type: 'hand_over' }))).toBeNull();
    expect(ticketTillRefusesVoucher(viewOf('wallet_credit', { type: 'wallet_credit', valueSatang: 10_000 }))).toBeNull();
  });
});

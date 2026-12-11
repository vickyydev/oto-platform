import { describe, expect, it } from 'vitest';
import type { ApiSaleDetail, SaleAdditionsRead } from '@/api/history';
import { setCorrectedOrder, takeCorrectedOrder, takeShopAddition } from '@/lib/correctedOrder';
import { additionActionId, additionHandoff, additionTargetOf } from '@/lib/orderAddition';
import type { Member } from '@/types';

/** SCRUM-1204 — "Edit order": the hand-over that opens a selling screen to add to a paid order. */

const SOURCE = '0193a000-0000-7000-8000-000000000001';
const ORIGINAL = '0193a000-0000-7000-8000-000000000002';
const BRANCH = '0193a000-0000-7000-8000-00000000000b';
const MEMBER = '0193a000-0000-7000-8000-00000000000c';

function detail(over: Partial<ApiSaleDetail['sale']> = {}): Pick<ApiSaleDetail, 'sale'> {
  return {
    sale: { id: SOURCE, receiptNumber: 'T1-000123', branchId: BRANCH, memberId: MEMBER, customerTier: 'expat', ...over },
  } as unknown as Pick<ApiSaleDetail, 'sale'>;
}

const member = { id: MEMBER, phone: '+66800000000', nickname: 'ZZ TEST Parent' } as unknown as Member;

describe('Add to this order', () => {
  it('opens the till with an empty cart and the order’s customer and rate carried over', () => {
    const target = additionTargetOf(detail(), null);
    expect(target).toEqual({ sourceSaleId: SOURCE, receiptNumber: 'T1-000123' });
    const handoff = additionHandoff(detail(), 'till', target, member);
    expect(handoff).toMatchObject({
      kind: 'ticket', branchId: BRANCH, tier: 'expat', lines: [], memberId: MEMBER, member,
      customerPhone: '+66800000000', customerNickname: 'ZZ TEST Parent', addTo: target,
    });
  });

  it('carries a walk-in’s rate with no member', () => {
    const handoff = additionHandoff(detail({ memberId: null, customerTier: 'tourist' }), 'till', additionTargetOf(detail(), null));
    expect(handoff).toMatchObject({ kind: 'ticket', tier: 'tourist', lines: [] });
    expect(handoff).not.toHaveProperty('memberId');
  });

  it('opens the food station or the shop empty, linked to the order', () => {
    const target = additionTargetOf(detail(), null);
    expect(additionHandoff(detail(), 'fnb', target)).toMatchObject({ kind: 'fnb', lines: [], addTo: target });
    const food = { ...detail(), pickupCode: '5', takeaway: true, noServe: true };
    expect(additionHandoff(food, 'fnb', target)).toMatchObject({ kind: 'fnb', pickupCode: '5', takeaway: true, noServe: true });
    // The shop carries the order's customer over, as the window says.
    expect(additionHandoff(detail(), 'shop', target, member)).toEqual({
      kind: 'shop', branchId: BRANCH, addTo: target,
      customer: { memberId: MEMBER, name: 'ZZ TEST Parent', phone: '+66800000000' },
    });
    // A walk-in's order has nobody to carry over.
    expect(additionHandoff(detail({ memberId: null }), 'shop', target)).toEqual({ kind: 'shop', branchId: BRANCH, addTo: target });
  });

  it('adds to the original when the sale on screen was itself added', () => {
    const read: SaleAdditionsRead = {
      addedTo: { saleId: ORIGINAL, receiptNumber: 'T1-000100', status: 'finalised', finalisedAt: null },
      added: [],
    };
    expect(additionTargetOf(detail(), read)).toEqual({ sourceSaleId: ORIGINAL, receiptNumber: 'T1-000100' });
  });

  it('keys the link by the added sale, so a retry replays', () => {
    expect(additionActionId(SOURCE)).toBe(`sale-addition:${SOURCE}`);
  });

  it('the shop takes only its own hand-over and leaves the till’s for the till', () => {
    const target = additionTargetOf(detail(), null);
    setCorrectedOrder(additionHandoff(detail(), 'till', target, member));
    expect(takeShopAddition()).toBeNull();
    expect(takeCorrectedOrder()).toMatchObject({ kind: 'ticket', addTo: target });
    setCorrectedOrder(additionHandoff(detail(), 'shop', target));
    expect(takeShopAddition()).toEqual({ kind: 'shop', branchId: BRANCH, addTo: target, customer: { memberId: MEMBER, name: null, phone: null } });
    expect(takeCorrectedOrder()).toBeNull();
  });
});

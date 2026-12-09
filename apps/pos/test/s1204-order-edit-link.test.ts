import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from './support/hooks';
import { settle } from './support/fixtures';
import type { SaleWriteState } from '@/lib/saleWriter';

const linkSaleAddition = vi.fn();
vi.mock('@/api/history', () => ({ linkSaleAddition: (...args: unknown[]) => linkSaleAddition(...args) }));
vi.mock('react', () => import('./support/hooks'));

const { useAddedSaleLink } = await import('@/lib/orderAddition');

/** SCRUM-1204 — a selling screen links the next sale it finishes to the order, once, and never another one. */

const ORDER = { sourceSaleId: '0193a000-0000-7000-8000-000000000001', receiptNumber: 'T1-000123' };
const written = (saleId: string) => ({ kind: 'written', saleId, sale: {}, replay: false }) as unknown as SaleWriteState;
const committed = (saleId: string) => ({ kind: 'committed', saleId, sale: {} }) as unknown as SaleWriteState;
const idle = { kind: 'idle' } as SaleWriteState;

beforeEach(() => {
  linkSaleAddition.mockReset();
  linkSaleAddition.mockResolvedValue({ replay: false });
});

describe('useAddedSaleLink', () => {
  it('links the next sale finished after it is armed, once', async () => {
    const toast = vi.fn();
    const hook = renderHook((state: SaleWriteState) => useAddedSaleLink(state, toast), idle);
    hook.result.current.arm(ORDER);
    hook.rerender(committed('sale-b'));
    expect(linkSaleAddition).not.toHaveBeenCalled();
    hook.rerender(written('sale-b'));
    await settle();
    expect(linkSaleAddition).toHaveBeenCalledWith(ORDER.sourceSaleId, { actionId: 'sale-addition:sale-b', addedSaleId: 'sale-b' });
    expect(toast).toHaveBeenCalledWith({ title: 'Added to order T1-000123' });
    hook.rerender(idle);
    hook.rerender(written('sale-c'));
    await settle();
    expect(linkSaleAddition).toHaveBeenCalledTimes(1);
  });

  it('never links the sale already on screen when it was armed', async () => {
    const hook = renderHook((state: SaleWriteState) => useAddedSaleLink(state, vi.fn()), committed('sale-a'));
    hook.result.current.arm(ORDER);
    hook.rerender(written('sale-a'));
    await settle();
    expect(linkSaleAddition).not.toHaveBeenCalled();
  });

  it('links nothing once the cart is cancelled', async () => {
    const hook = renderHook((state: SaleWriteState) => useAddedSaleLink(state, vi.fn()), idle);
    hook.result.current.arm(ORDER);
    hook.result.current.clear();
    hook.rerender(written('sale-b'));
    await settle();
    expect(linkSaleAddition).not.toHaveBeenCalled();
  });

  it('says plainly when the sale was paid but not linked', async () => {
    linkSaleAddition.mockRejectedValue(new Error('No connection'));
    const toast = vi.fn();
    const hook = renderHook((state: SaleWriteState) => useAddedSaleLink(state, toast), idle);
    hook.result.current.arm(ORDER);
    hook.rerender(written('sale-b'));
    await settle();
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Paid, but not added to the order', variant: 'destructive' }));
  });
});

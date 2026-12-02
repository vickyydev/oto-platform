import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ShopPaymentRecovery } from '@/components/merch/ShopPaymentRecovery';
import { salesApi } from '@/api/sales';
import { forgetShopPayment, rememberShopPayment, shopPaymentBookmark } from '@/lib/shopPaymentBookmark';
import { apiSale } from './support/fixtures';
import { renderHook } from './support/hooks';

vi.mock('react', () => import('./support/hooks'));
vi.mock('@/components/ui/button', () => ({ Button: 'button' }));
beforeEach(() => {
  const entries = new Map<string, string>();
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => entries.set(key, value),
    removeItem: (key: string) => entries.delete(key),
  });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('reopens the same recorded retail payment after reload and never adopts another station or cashier’s sale', async () => {
  const original = apiSale({ id: 'original', stationId: 'station', lineKinds: ['merch_item'], status: 'tendering',
    soldBy: { accountId: 'cashier', name: null } });
  vi.spyOn(salesApi, 'list').mockResolvedValue({ sales: [original] });
  const onOpen = vi.fn();
  rememberShopPayment('branch', 'station', original.id);
  const screen = (accountId: string, stationId: string) => renderHook(() => ShopPaymentRecovery({
    branchId: 'branch', stationId, accountId, manager: false, onOpen,
  }));
  const stranger = screen('other', 'station');
  await vi.waitFor(() => expect(salesApi.list).toHaveBeenCalledTimes(1));
  stranger.unmount();
  const otherStation = screen('cashier', 'elsewhere');
  await vi.waitFor(() => expect(salesApi.list).toHaveBeenCalledTimes(2));
  otherStation.unmount();
  expect(onOpen).not.toHaveBeenCalled();
  const reopened = screen('cashier', 'station');
  await vi.waitFor(() => expect(onOpen).toHaveBeenCalledWith(original));
  expect(onOpen).toHaveBeenCalledTimes(1);
  forgetShopPayment('branch', 'station', 'other');
  expect(shopPaymentBookmark('branch', 'station')).toBe('original');
  forgetShopPayment('branch', 'station', original.id);
  expect(shopPaymentBookmark('branch', 'station')).toBeNull();
  reopened.unmount();
});

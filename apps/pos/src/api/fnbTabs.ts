import { newId, type FnbTabLookup, type FnbTabOrderInput } from '@oto/shared';
import type { ApiResponse } from '@oto/api-types';
import { api } from './client';

export const tabSettings = (park: string) =>
  api.get<ApiResponse<'/branches/{branchId}/fnb-tabs/settings', 'get'>>(
    `/branches/${encodeURIComponent(park)}/fnb-tabs/settings`,
  );

export function findFnbTabs(park: string, query: FnbTabLookup = {}) {
  if (query.band || query.search) {
    return api.post<ApiResponse<'/branches/{branchId}/fnb-tabs/lookup', 'post'>>(
      `/branches/${encodeURIComponent(park)}/fnb-tabs/lookup`, query,
    );
  }
  const params = new URLSearchParams(Object.entries(query));
  return api.get<ApiResponse<'/branches/{branchId}/fnb-tabs', 'get'>>(
    `/branches/${encodeURIComponent(park)}/fnb-tabs?${params}`,
  );
}

export const readFnbTab = (park: string, tab: string) =>
  api.get<ApiResponse<'/branches/{branchId}/fnb-tabs/{tabId}', 'get'>>(
    `/branches/${encodeURIComponent(park)}/fnb-tabs/${encodeURIComponent(tab)}`,
  );

export const sendFnbTabOrder = (park: string, input: FnbTabOrderInput) =>
  api.post<ApiResponse<'/branches/{branchId}/fnb-tabs/orders', 'post'>>(
    `/branches/${encodeURIComponent(park)}/fnb-tabs/orders`, input,
    { idempotencyKey: 'fnb-tab-order-' + input.saleId + '-' + input.tabId },
  );

export const collectFnbTab = (park: string, tab: string, expectedTotalSatang: number, action: string) =>
  api.post<ApiResponse<'/branches/{branchId}/fnb-tabs/{tabId}/settlement', 'post'>>(
    `/branches/${encodeURIComponent(park)}/fnb-tabs/${encodeURIComponent(tab)}/settlement`,
    { expectedTotalSatang }, { idempotencyKey: action },
  );

export const releaseFnbTabCollection = (park: string, tab: string) =>
  api.post<ApiResponse<'/branches/{branchId}/fnb-tabs/{tabId}/release-collection', 'post'>>(
    `/branches/${encodeURIComponent(park)}/fnb-tabs/${encodeURIComponent(tab)}/release-collection`,
    {}, { idempotencyKey: newId() },
  );

export const leaveFnbTabUnpaid = (park: string, tab: string) =>
  api.post<ApiResponse<'/branches/{branchId}/fnb-tabs/{tabId}/left-unpaid', 'post'>>(
    `/branches/${encodeURIComponent(park)}/fnb-tabs/${encodeURIComponent(tab)}/left-unpaid`,
    {}, { idempotencyKey: newId() },
  );

export const writeOffFnbTab = (park: string, tab: string, reason: string) =>
  api.post<ApiResponse<'/branches/{branchId}/fnb-tabs/{tabId}/write-off', 'post'>>(
    `/branches/${encodeURIComponent(park)}/fnb-tabs/${encodeURIComponent(tab)}/write-off`,
    { reason }, { idempotencyKey: newId() },
  );

export const cancelFnbTabOrder = (park: string, tab: string, sale: string, reason: string, stock: 'prepared' | 'returned') =>
  api.post<ApiResponse<'/branches/{branchId}/fnb-tabs/{tabId}/orders/{saleId}/cancel', 'post'>>(
    `/branches/${encodeURIComponent(park)}/fnb-tabs/${encodeURIComponent(tab)}/orders/${encodeURIComponent(sale)}/cancel`,
    { reason, stock }, { idempotencyKey: newId() },
  );

export const reprintFnbTabSlip = (park: string, tab: string, sale: string, slip: string) =>
  api.post<ApiResponse<'/branches/{branchId}/fnb-tabs/{tabId}/orders/{saleId}/slips/{slipId}/reprint', 'post'>>(
    `/branches/${encodeURIComponent(park)}/fnb-tabs/${encodeURIComponent(tab)}/orders/${encodeURIComponent(sale)}/slips/${encodeURIComponent(slip)}/reprint`,
    {}, { idempotencyKey: newId() },
  );

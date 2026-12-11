import { newId, type FnbTabLookup, type FnbTabOrderInput, type FnbTabRead, type FnbTabRow } from '@oto/shared';
import { api } from './client';

const base = (park: string) => '/branches/' + encodeURIComponent(park) + '/fnb-tabs';
export const tabSettings = (park: string) => api.get<{ enabled: boolean }>(base(park) + '/settings');
export function findFnbTabs(park: string, query: FnbTabLookup = {}) {
  type List = { enabled: boolean; tabs: FnbTabRow[] };
  if (query.band || query.search) return api.post<List>(base(park) + '/lookup', query);
  return api.get<List>(base(park) + '?' + new URLSearchParams(Object.entries(query)));
}
export const readFnbTab = (park: string, tab: string) => api.get<FnbTabRead>(base(park) + '/' + encodeURIComponent(tab));
export const sendFnbTabOrder = (park: string, input: FnbTabOrderInput) =>
  api.post<FnbTabRead>(base(park) + '/orders', input, { idempotencyKey: 'fnb-tab-order-' + input.saleId + '-' + input.tabId });
export const collectFnbTab = (park: string, tab: string, expectedTotalSatang: number, action: string) =>
  api.post<{ saleId: string }>(base(park) + '/' + tab + '/settlement', { expectedTotalSatang }, { idempotencyKey: action });
export const changeFnbTab = (park: string, tab: string, path: string, body: object = {}, action = newId()) =>
  api.post<FnbTabRead>(base(park) + '/' + tab + '/' + path, body, { idempotencyKey: action });

/** A reload returns this browser tab to the original shop charge. The server confirms its status. */
const keyFor = (branchId: string, stationId: string) => 'oto.shop.payment:' + branchId + ':' + stationId;

export function shopPaymentBookmark(branchId: string, stationId: string): string | null {
  try { return sessionStorage.getItem(keyFor(branchId, stationId)); } catch { return null; }
}

export function rememberShopPayment(branchId: string, stationId: string, saleId: string): void {
  try { sessionStorage.setItem(keyFor(branchId, stationId), saleId); } catch { /* The server list still works. */ }
}

export function forgetShopPayment(branchId: string, stationId: string, saleId: string): void {
  if (shopPaymentBookmark(branchId, stationId) !== saleId) return;
  try { sessionStorage.removeItem(keyFor(branchId, stationId)); } catch { /* The server confirms every recovery. */ }
}

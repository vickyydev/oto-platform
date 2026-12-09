import { Gift } from 'lucide-react';
import { Card } from '@/components/ui/card';
import type { ApiIssuedVoucher } from '@/api/history';
import { formatVoucherStamp } from '@/lib/tillVoucher';

/**
 * SCRUM-1203 — THE GOLDEN TICKETS A SALE SOLD, on its History detail, for staff
 * who may reprint: each code in full, as the receipt prints it, and where it
 * stands. A ticket used by its own sale (sell and enter now) shows as used and
 * gives no code to hand over; the receipt does not print it either. Nothing
 * when the sale sold none.
 */
export function voucherStateText(v: Pick<ApiIssuedVoucher, 'status' | 'usedOnIssuingSale' | 'expiresAt'>): string {
  if (v.usedOnIssuingSale) return 'Bought and used on this sale';
  if (v.status === 'redeemed') return 'Used';
  if (v.status === 'void') return 'No longer valid';
  if (v.status === 'expired') return 'Expired';
  return v.expiresAt ? `Not used yet · valid until ${formatVoucherStamp(v.expiresAt)}` : 'Not used yet';
}

/**
 * WALK 2, X4 — A GOLDEN TICKET SOLD FOR LATER WHOSE CODE IS ALREADY USED.
 *
 * The platform refuses to pay it back as unused, whole sale or by its item
 * (`SOLD_VOUCHER_USED`), so the refund window says so before staff choose:
 * which ticket, and when it was used. `lineIds` are the refund rows whose
 * item sold a used code (they are refused by item, and Whole sale with them).
 * A ticket used by its own sale (sell and enter now) is not counted: the
 * whole sale takes it back with its entry. Null when nothing sold is used.
 */
export function usedGiftRefundBlock(
  vouchers: readonly ApiIssuedVoucher[] | undefined,
  options: readonly { id: string; productIds: readonly (string | null)[] }[],
): { notice: string; lineIds: string[] } | null {
  const used = (vouchers ?? []).filter((v) => v.status === 'redeemed' && !v.usedOnIssuingSale);
  if (used.length === 0) return null;
  const usedProducts = new Set(used.map((v) => v.productId).filter((id): id is string => !!id));
  const lineIds = options.filter((o) => o.productIds.some((id) => id && usedProducts.has(id))).map((o) => o.id);
  const said = used.map((v) => {
    const when = v.redeemedAt ? ` on ${formatVoucherStamp(v.redeemedAt, { time: true })}` : '';
    return `The ${v.nameEn} sold on this sale (code ending ${v.code.slice(-4)}) was already used${when}.`;
  });
  return {
    notice: `${said.join(' ')} It cannot be refunded as unused, so Whole sale and its item are off. A manager can refund an amount instead.`,
    lineIds,
  };
}

export function SaleVoucherCodes({ vouchers }: { vouchers: readonly ApiIssuedVoucher[] | undefined }) {
  if (!vouchers || vouchers.length === 0) return null;
  const anyToGive = vouchers.some((v) => !v.usedOnIssuingSale && v.status === 'issued');
  return (
    <Card className="p-6 shrink-0 bg-card/50 space-y-3" data-testid="sale-voucher-codes">
      <div className="text-base font-semibold text-muted-foreground">
        {vouchers.length === 1 ? 'Code sold on this sale' : 'Codes sold on this sale'}
      </div>
      <div className="space-y-2">
        {vouchers.map((v) => (
          <div key={v.id} className="flex items-start gap-2 text-sm">
            <Gift className="w-4 h-4 shrink-0 mt-0.5 text-emerald-500" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2">
                <span className="font-semibold">{v.nameEn}</span>
                {!v.usedOnIssuingSale && <span className="font-mono font-bold tracking-wide">{v.code}</span>}
              </div>
              <div className="text-xs text-muted-foreground" data-testid="sale-voucher-state">{voucherStateText(v)}</div>
            </div>
          </div>
        ))}
      </div>
      {anyToGive && (
        <div className="text-xs text-muted-foreground">
          The code is on the receipt: Reprint → Full receipt prints it again.
        </div>
      )}
    </Card>
  );
}

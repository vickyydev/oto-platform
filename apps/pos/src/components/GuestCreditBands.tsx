import { formatTHB } from '@oto/shared';
import type { PaymentDisplayState } from '@/lib/usePaymentStage';

export function GuestCreditBands({ rows }: { rows?: PaymentDisplayState['creditBands'] }) {
  if (!rows || rows.length < 2) return null;
  return <div className="mx-auto w-full max-w-md space-y-1 px-4" data-testid="guest-credit-bands">
    {rows.map((band, index) => <div key={index} className="flex justify-between gap-4">
      <span>{band.shortCode || `#${index + 1}`}</span><span>{formatTHB(band.amountSatang)}</span>
    </div>)}
  </div>;
}

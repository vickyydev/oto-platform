import { useEffect, useRef, useState } from 'react';
import { ApiError } from '@/api/client';
import { finaliseSale, salesApi } from '@/api/sales';
import { useOperator } from '@/auth/OperatorContext';
import { usePaymentStage } from '@/lib/usePaymentStage';
import { useCreditBands } from '@/lib/creditBands';
import { FnbPayment } from './FnbPayment';

export function GuestTabCollection({ saleId, total, onPaid, onBack }: {
  saleId: string; total: number; onPaid: () => void; onBack: () => void;
}) {
  const { locked, offlineUnlock } = useOperator();
  const current = useRef(true);
  const bands = useCreditBands(saleId, null);
  const [useCredit, setUseCredit] = useState(true);
  useEffect(() => { current.current = true; return () => { current.current = false; }; }, []);
  const stage = usePaymentStage({
    scope: saleId, isCurrentScope: () => current.current, totalSatang: total, resumeSaleId: saleId,
    paused: locked || Boolean(offlineUnlock),
    wallets: bands.wallets(useCredit),
    prepareSale: async () => ({ ok: true, written: true, saleId, sale: (await salesApi.get(saleId)).sale, replay: true }),
    finaliseSale: async (tender, actionId) => {
      try {
        if (!actionId) throw new Error('Refresh the bill before confirming payment.');
        const result = await finaliseSale(saleId, actionId, tender);
        return { ok: true, written: true, saleId, ...result };
      } catch (e) {
        return { ok: false, saleId, message: e instanceof Error ? e.message : 'Payment could not be confirmed.',
          retryable: !(e instanceof ApiError) || e.status >= 500 || e.code === 'IDEMPOTENCY_IN_FLIGHT' };
      }
    },
    onComplete: onPaid,
  });
  return <FnbPayment total={total / 100} wristband={null} pickupCode="" stage={stage} onBack={onBack}
    creditBands={bands} useCredit={useCredit} onUseCreditChange={setUseCredit} />;
}

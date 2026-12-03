import type { useRecalledFoodPayment } from '@/lib/recalledFoodPayment';
import { Button } from '@/components/ui/button';
import { MissedPrepNotice } from './MissedPrepNotice';

export function RecoveredFoodOrder({ recovery, mayReprint, onHistory, onNewOrder }: {
  recovery: ReturnType<typeof useRecalledFoodPayment>;
  mayReprint: boolean;
  onHistory: () => void;
  onNewOrder: () => void;
}) {
  const { detail, pending, error } = recovery;
  return <div className="max-w-lg mx-auto my-12 space-y-4 p-4" role="status">
    <h2 className="text-2xl font-bold">{detail?.sale.receiptNumber ? 'Order confirmed' : 'Checking the previous card payment'}</h2>
    {detail?.sale.receiptNumber
      ? <p>Receipt {detail.sale.receiptNumber} · Pick-up #{detail.pickupCode}</p>
      : <p>{error ?? (pending ? 'Waiting for the platform. Do not take another payment.' : 'Review the recorded order in History before continuing.')}</p>}
    <Button variant="outline" onClick={onHistory}>View History</Button>
    {detail?.sale.receiptNumber && <MissedPrepNotice key={detail.sale.id} saleId={detail.sale.id} jobs={detail.printJobs ?? []} mayReprint={mayReprint} />}
    {!pending && <Button onClick={onNewOrder}>New order</Button>}
  </div>;
}

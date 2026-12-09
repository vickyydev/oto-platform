import { useEffect, useRef, useState } from 'react';
import { Baby } from 'lucide-react';
import {
  createSupervisionAddition,
  newActionId,
  type SupervisionAddition,
  type SupervisionAdditionBody,
} from '@/api/history';
import { ApiError } from '@/api/client';
import { finaliseSale, type ApiSale } from '@/api/sales';
import { useOperator } from '@/auth/OperatorContext';
import { usePaymentStage } from '@/lib/usePaymentStage';
import { getEnabledPaymentMethods, paymentMethodIcon } from '@/lib/payments';
import type { SaleWriteOutcome } from '@/lib/saleWriter';
import type { StationDisplayHandoff } from '@/lib/displaySession';
import { useTenderPresentation } from '@/lib/tenderDisplay';
import type { SupervisionAdditionHandoff } from '@/lib/supervisionAddition';
import { satangText } from '@/lib/bahtText';
import { toast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { PaymentTenderPanel } from '@/components/till/PaymentTenderPanel';

/**
 * SCRUM-1204 — THE DROP-OFF FEE FOR A CHILD ALREADY INSIDE, after the family
 * finished the Drop-Off form. A separate charge linked to the admission (the
 * Add time payment's pattern): the platform prices it (the service fee, plus
 * any prepaid food on the form, never a second ticket), and the till's normal
 * payment step takes it with every tender it has. Once paid, the child's stay
 * runs on the wristband they already wear.
 */
export function SupervisionAdditionPayment({
  handoff,
  registrationId,
  checkinId,
  childName,
  stationId,
  onClose,
  displayHandoff,
}: {
  handoff: SupervisionAdditionHandoff;
  registrationId: string;
  checkinId: string;
  childName: string;
  stationId: string;
  onClose: () => void;
  /** The station's customer display: a QR or card tender shows there, as Add time's does. */
  displayHandoff?: StationDisplayHandoff | undefined;
}) {
  const { offlineUnlock, locked: operatorLocked } = useOperator();
  const bodyRef = useRef<SupervisionAdditionBody | null>(null);
  const chargeRef = useRef<ApiSale | null>(null);
  const [charge, setCharge] = useState<ApiSale | null>(null);
  const [addition, setAddition] = useState<SupervisionAddition | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [prepareError, setPrepareError] = useState<string | null>(null);
  const current = useRef(true);
  useEffect(() => {
    current.current = true;
    return () => {
      current.current = false;
    };
  }, []);
  const outcome = (sale: ApiSale): SaleWriteOutcome => ({ ok: true, written: true, sale, saleId: sale.id, replay: true });
  const prepare = async (): Promise<SaleWriteOutcome> => {
    if (chargeRef.current) return outcome(chargeRef.current);
    bodyRef.current ??= { actionId: newActionId(), stationId, bandId: handoff.bandId, registrationId, checkinId };
    const result = await createSupervisionAddition(handoff.sourceSaleId, bodyRef.current);
    chargeRef.current = result.sale;
    if (current.current) {
      setCharge(result.sale);
      setAddition(result.addition);
    }
    return outcome(result.sale);
  };
  const prepareCharge = async () => {
    if (preparing || operatorLocked || offlineUnlock) return;
    setPreparing(true);
    setPrepareError(null);
    try {
      await prepare();
    } catch (err) {
      if (!current.current) return;
      setPrepareError(err instanceof Error ? err.message : 'The Drop-Off charge could not be confirmed.');
      if (err instanceof ApiError && err.status < 500 && err.code !== 'IDEMPOTENCY_IN_FLIGHT') bodyRef.current = null;
    } finally {
      if (current.current) setPreparing(false);
    }
  };
  const totalSatang = charge?.totals.grossSatang ?? 0;
  const service = addition?.service === 'nanny' ? 'Nanny' : 'Drop-Off';
  const stage = usePaymentStage({
    scope: `${handoff.sourceSaleId}:${stationId}:${charge?.id ?? 'preparing'}`,
    isCurrentScope: () => current.current,
    paused: operatorLocked || Boolean(offlineUnlock),
    active: Boolean(charge),
    totalSatang,
    resumeSaleId: charge?.id,
    prepareSale: prepare,
    finaliseSale: async (tender, actionId) => {
      const chargeId = chargeRef.current?.id;
      if (!chargeId || !actionId) {
        return { ok: false, saleId: handoff.sourceSaleId, message: 'The Drop-Off charge has not been recorded.', retryable: true };
      }
      try {
        const answer = await finaliseSale(chargeId, actionId, tender);
        return { ok: true, written: true, saleId: chargeId, ...answer };
      } catch (err) {
        return {
          ok: false,
          saleId: chargeId,
          message: err instanceof Error ? err.message : 'The payment could not be confirmed.',
          retryable: !(err instanceof ApiError) || err.status >= 500 || err.code === 'IDEMPOTENCY_IN_FLIGHT',
          ...(err instanceof ApiError ? { code: err.code } : {}),
        };
      }
    },
    onComplete: () => {
      toast({
        title: `${service} added for ${childName}`,
        description: `${childName} keeps wristband ${handoff.bandShortCode}. The child is on the Drop-Off board now.`,
      });
      if (current.current) onClose();
    },
  });
  useTenderPresentation(displayHandoff, 'drop_off', stage.state.method, stage.display, Boolean(charge),
    charge ? [{ label: service, qty: 1, lineTotal: totalSatang / 100 }] : undefined);
  const busy = preparing || stage.busy || stage.locked;
  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy && stage.canBack) onClose(); }}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto" data-testid="supervision-addition-payment">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Baby className="w-5 h-5 text-primary" />
            Add Drop-Off
          </DialogTitle>
          <DialogDescription>
            {childName} stays when the parent leaves, on wristband {handoff.bandShortCode}
            {handoff.receiptNumber ? ` (receipt ${handoff.receiptNumber})` : ''}. Only the service fee is charged,
            as a separate payment. The tickets and wristbands already paid stay as they are.
          </DialogDescription>
        </DialogHeader>
        {charge && (
          <div className="rounded-lg bg-muted p-4 flex items-center justify-between">
            <span className="text-muted-foreground">Amount to charge</span>
            <span className="text-2xl font-black tabular-nums">฿{satangText(totalSatang)}</span>
          </div>
        )}
        {prepareError && <p role="alert" className="text-sm text-destructive">{prepareError}</p>}
        {!charge ? (
          <>
            <p className="text-xs text-muted-foreground">
              The amount, including applicable tax and service charge, is confirmed before collection.
            </p>
            <Button
              className="w-full h-14"
              disabled={preparing || operatorLocked || Boolean(offlineUnlock) || !stage.online}
              onClick={() => void prepareCharge()}
              data-testid="supervision-addition-continue"
            >
              {preparing ? 'Preparing charge…' : !stage.online ? 'Needs a connection' : 'Continue to payment'}
            </Button>
          </>
        ) : (
          <>
            <p className="text-sm font-medium text-muted-foreground">
              Payment <span className="text-destructive">*</span>
            </p>
            <div className="grid grid-cols-3 gap-2">
              {getEnabledPaymentMethods().map((method) => {
                const Icon = paymentMethodIcon(method.kind);
                return (
                  <Button
                    key={method.id}
                    variant={stage.state.method === method.id ? 'default' : 'outline'}
                    className="h-14 flex-col gap-1"
                    disabled={stage.locked || stage.busy}
                    onClick={() => stage.selectMethod(method.id)}
                  >
                    <Icon className="w-5 h-5" />
                    <span className="text-xs">{method.label}</span>
                  </Button>
                );
              })}
            </div>
            <PaymentTenderPanel stage={stage} />
          </>
        )}
        <Button variant="outline" disabled={busy || !stage.canBack} onClick={onClose}>
          {charge ? 'Close' : 'Cancel'}
        </Button>
      </DialogContent>
    </Dialog>
  );
}

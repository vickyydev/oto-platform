import { useEffect, useRef, useState } from 'react';
import { Baby } from 'lucide-react';
import {
  createSupervisionAddition,
  newActionId,
  type SupervisionAddition,
  type SupervisionAdditionBody,
} from '@/api/history';
import { ApiError } from '@/api/client';
import { finaliseSale, salesApi, type ApiSale } from '@/api/sales';
import { useOperator } from '@/auth/OperatorContext';
import { usePaymentStage } from '@/lib/usePaymentStage';
import { getEnabledPaymentMethods, paymentMethodIcon } from '@/lib/payments';
import type { SaleWriteOutcome } from '@/lib/saleWriter';
import type { StationDisplayHandoff } from '@/lib/displaySession';
import { useTenderPresentation } from '@/lib/tenderDisplay';
import type { SupervisionAdditionHandoff } from '@/lib/supervisionAddition';
import { satangText } from '@/lib/bahtText';
import { maxNannyCareHours } from '@oto/shared';
import { getDropOffPricing } from '@/mockApi';
import { NannyHoursSelect } from './NannyHoursSelect';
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
 *
 * NEVER STRANDED. The add's action id and, once rung up, its charge live in
 * the till (`progress`), not in this window: the till unmounts its screens
 * under the lock, and the window that comes back after the password replays
 * the same action and resumes the same charge's payment. A tap outside or
 * Escape never closes it; Close on a rung-up charge says the Drop-Off is not
 * added and cancels (voids) the unpaid charge, so the child can be added again.
 */
export interface AdditionChargeProgress {
  nannyHours?: number;
  actionId?: string;
  sale?: ApiSale;
  addition?: SupervisionAddition;
}

/** The void's reason, as the voids report reads it. */
export const ADDITION_CHARGE_CANCELLED = 'Drop-Off not added: the fee was not taken';

export function SupervisionAdditionPayment({
  handoff,
  registrationId,
  checkinId,
  childName,
  nannyCare,
  stationId,
  onClose,
  displayHandoff,
  progress,
  onProgress,
}: {
  handoff: SupervisionAdditionHandoff;
  registrationId: string;
  checkinId: string;
  childName: string;
  nannyCare?: boolean;
  stationId: string;
  onClose: () => void;
  /** The station's customer display: a QR or card tender shows there, as Add time's does. */
  displayHandoff?: StationDisplayHandoff | undefined;
  /** What the till kept of this add through a lock: its action id and the charge rung up. */
  progress?: AdditionChargeProgress | undefined;
  onProgress?: (patch: AdditionChargeProgress) => void;
}) {
  const { offlineUnlock, locked: operatorLocked } = useOperator();
  const fullDayHours = getDropOffPricing().fullDayHours;
  const maxHours = maxNannyCareHours(handoff.stayHours, fullDayHours);
  const [nannyHours, setNannyHours] = useState(progress?.nannyHours ?? handoff.nannyHours ?? maxHours);
  const bodyRef = useRef<SupervisionAdditionBody | null>(null);
  const actionIdRef = useRef<string | null>(progress?.actionId ?? null);
  const chargeRef = useRef<ApiSale | null>(progress?.sale ?? null);
  const [charge, setCharge] = useState<ApiSale | null>(progress?.sale ?? null);
  const [addition, setAddition] = useState<SupervisionAddition | null>(progress?.addition ?? null);
  const [closing, setClosing] = useState(false);
  const [voiding, setVoiding] = useState(false);
  const [voidRefused, setVoidRefused] = useState(false);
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
    if (!actionIdRef.current) {
      actionIdRef.current = newActionId();
      onProgress?.({ actionId: actionIdRef.current });
    }
    bodyRef.current ??= { actionId: actionIdRef.current, stationId, bandId: handoff.bandId, registrationId, checkinId,
      ...(nannyCare && maxHours > 0 ? { nannyHours } : {}) };
    const result = await createSupervisionAddition(handoff.sourceSaleId, bodyRef.current);
    chargeRef.current = result.sale;
    // Kept by the till even when this window went under the lock meanwhile.
    onProgress?.({ sale: result.sale, addition: result.addition });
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
      if (err instanceof ApiError && err.status < 500 && err.code !== 'IDEMPOTENCY_IN_FLIGHT') {
        bodyRef.current = null;
        actionIdRef.current = null;
        // The till forgets the refused id too, so a lock never brings it back.
        onProgress?.({ actionId: undefined });
      }
    } finally {
      if (current.current) setPreparing(false);
    }
  };
  const totalSatang = charge?.totals.grossSatang ?? 0;
  const service = (addition ? addition.service === 'nanny' : nannyCare) ? 'Nanny' : 'Drop-Off';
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
        description: `${childName} keeps wristband ${handoff.bandShortCode}. A manager can find the booking in Check-in.`,
      });
      if (current.current) onClose();
    },
  });
  useTenderPresentation(displayHandoff, 'drop_off', stage.state.method, stage.display, Boolean(charge),
    charge ? [{ label: service, qty: 1, lineTotal: totalSatang / 100 }] : undefined);
  const busy = preparing || voiding || stage.busy || stage.locked;
  // Close on a rung-up charge cancels it (nothing is taken while Close is
  // allowed: `canBack` is false once a tender has money or is unresolved).
  const close = () => {
    if (busy || !stage.canBack) return;
    if (chargeRef.current) setClosing(true);
    else onClose();
  };
  const cancelCharge = async () => {
    const chargeId = chargeRef.current?.id;
    if (!chargeId || busy || !stage.canBack) return;
    setVoiding(true);
    setPrepareError(null);
    try {
      await salesApi.voidSale(chargeId, ADDITION_CHARGE_CANCELLED);
      toast({ title: `${service} not added for ${childName}`, description: 'The fee was not taken and its charge is cancelled.' });
      onClose();
    } catch (err) {
      if (!current.current) return;
      setPrepareError(err instanceof Error ? err.message : 'The charge could not be cancelled.');
      setVoidRefused(true);
    } finally {
      if (current.current) setVoiding(false);
    }
  };
  return (
    <Dialog open onOpenChange={(open) => { if (!open) close(); }}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto" data-testid="supervision-addition-payment"
        onInteractOutside={(event) => event.preventDefault()} onEscapeKeyDown={(event) => event.preventDefault()}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Baby className="w-5 h-5 text-primary" />
            Add {service}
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
        {!charge && nannyCare && (
          <NannyHoursSelect ticketHours={handoff.stayHours} fullDayHours={fullDayHours}
            value={nannyHours} disabled={preparing || !!actionIdRef.current}
            onChange={hours => { setNannyHours(hours); onProgress?.({ nannyHours: hours }); }} />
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
        {closing && charge ? (
          <div role="alert" className="rounded-lg border border-destructive p-3 space-y-2" data-testid="supervision-addition-close-confirm">
            <p className="text-sm font-medium text-destructive">
              {service} NOT added for {childName}: the fee is not taken, and this charge is cancelled.
            </p>
            <div className="grid grid-cols-2 gap-2">
              <Button variant="outline" disabled={voiding} onClick={() => setClosing(false)}>Keep paying</Button>
              {voidRefused && (
                // The platform refused the cancel: the unpaid charge waits in History, where a manager voids it.
                <Button variant="outline" disabled={voiding} onClick={onClose}>Leave it unpaid</Button>
              )}
              <Button variant="destructive" disabled={busy || !stage.canBack} onClick={() => void cancelCharge()}>
                {voiding ? 'Cancelling…' : 'Cancel the charge'}
              </Button>
            </div>
          </div>
        ) : (
          <Button variant="outline" disabled={busy || !stage.canBack} onClick={close}>
            {charge ? 'Close' : 'Cancel'}
          </Button>
        )}
      </DialogContent>
    </Dialog>
  );
}

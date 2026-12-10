import type { ApiResponse } from '@oto/api-types';
import { useEffect, useRef, useState } from 'react';
import { api, ApiError, idemKey } from '@/api/client';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { NumberKeypad } from '@/components/till/NumberKeypad';
import { Hash } from 'lucide-react';
import { bahtText } from '@/lib/bahtText';

/**
 * SCRUM-1233 — A PICK-UP NUMBER MAY BE USED AGAIN AT ONCE.
 *
 * The owner's ruling of 10 December: a number whose earlier order the customer
 * has already picked up comes back to the counter and is given to the next
 * order straight away. The till no longer stops on "already in use" to ask
 * staff, and no longer asks them to check with the other counter when the
 * kitchen's pickup list cannot be reached: the number is taken as keyed
 * (`useAnyway`), and an unreachable list lets the order go on with the number
 * alone, as it did after staff confirmed. A refusal that is not about the
 * number being in use (this order's own pickup already spent) is still shown,
 * in the server's words, which say what to do.
 */
export type PickupConfirmOutcome = { go: true; claimId?: string } | { go: false; message: string };

export async function confirmPickupCode(code: string, claimId: string): Promise<PickupConfirmOutcome> {
  try {
    const answer = await api.post<ApiResponse<'/sales/food-pickups/claim', 'post'>>(
      '/sales/food-pickups/claim', { id: claimId, code, useAnyway: true }, { idempotencyKey: idemKey() });
    return answer.reserved ? { go: true, claimId } : { go: true };
  } catch (error) {
    const offline = !(error instanceof ApiError) || error.status >= 500 || error.code === 'STATION_FORCED_OFFLINE';
    return offline ? { go: true } : { go: false, message: error instanceof Error ? error.message : 'The pick-up number could not be saved. Try again.' };
  }
}

interface PickupCodeModalProps {
  open: boolean;
  total: number;
  initialCode?: string;
  initialClaimId?: string | null;
  stationId?: string | null;
  onOpenChange: (open: boolean) => void;
  onConfirm: (code: string, claimId?: string) => void;
}

export function PickupCodeModal({
  open,
  total,
  initialCode = '',
  initialClaimId,
  stationId,
  onOpenChange,
  onConfirm,
}: PickupCodeModalProps) {
  const [code, setCode] = useState(initialCode);
  const [message, setMessage] = useState('');
  const [checking, setChecking] = useState(false);
  const claim = useRef('');
  const pending = useRef<object | null>(null);

  useEffect(() => {
    if (!open) return;
    claim.current = initialClaimId || idemKey();
    setCode(initialCode);
    setMessage('');
    setChecking(false);
    return () => { pending.current = null; };
  }, [open, initialCode, initialClaimId, stationId]);

  const canConfirm = code.trim().length > 0;

  const handleConfirm = async () => {
    if (!canConfirm || checking) return;
    if (!stationId) { onConfirm(code.trim()); return; }
    const request = {};
    pending.current = request;
    setChecking(true);
    try {
      const outcome = await confirmPickupCode(code.trim(), claim.current);
      if (request !== pending.current) return;
      if (outcome.go) onConfirm(code.trim(), outcome.claimId);
      else setMessage(outcome.message);
    } finally { if (request === pending.current) setChecking(false); }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-2xl">Pick-up Code</DialogTitle>
          <DialogDescription>
            Key in the pick-up code for this order. It prints on the receipt and goes to the
            kitchen &amp; bar.
          </DialogDescription>
        </DialogHeader>

        <div className="flex items-center justify-center my-2">
          <div className="flex items-center gap-2 min-h-16 px-6 rounded-2xl border bg-background min-w-[160px] justify-center">
            <Hash className="w-6 h-6 text-muted-foreground shrink-0" />
            {code ? (
              <span className="text-4xl font-bold tabular-nums tracking-widest">{code}</span>
            ) : (
              <span className="text-2xl text-muted-foreground">enter code</span>
            )}
          </div>
        </div>

        {message && <p role="alert" className="rounded border p-3 text-sm">{message}</p>}
        <fieldset disabled={checking}>
            <NumberKeypad value={code} onChange={value => {
              pending.current = null;
              setMessage('');
              setCode(value);
            }} maxLength={6} />
        </fieldset>

        <div className="flex gap-3 mt-2 min-w-0">
          <Button
            variant="outline"
            size="lg"
            className="min-h-14 px-3 py-2 whitespace-normal leading-tight"
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            size="lg"
            className="flex-1 min-w-0 min-h-14 px-3 py-2 text-lg font-bold whitespace-normal leading-tight"
            disabled={!canConfirm || checking}
            onClick={handleConfirm}
          >
            {checking ? 'Saving the number…' : <>Continue to Payment • ฿{bahtText(total)}</>}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

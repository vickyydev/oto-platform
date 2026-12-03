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
  const [conflict, setConflict] = useState(false);
  const [unreachable, setUnreachable] = useState(false);
  const [checking, setChecking] = useState(false);
  const claim = useRef('');
  const pending = useRef<object | null>(null);

  useEffect(() => {
    if (!open) return;
    claim.current = initialClaimId || idemKey();
    setCode(initialCode);
    setMessage('');
    setConflict(false);
    setUnreachable(false);
    setChecking(false);
    return () => { pending.current = null; };
  }, [open, initialCode, initialClaimId, stationId]);

  const needsDecision = conflict || unreachable;
  const canConfirm = code.trim().length > 0;

  const handleConfirm = async () => {
    if (!canConfirm || checking) return;
    if (!stationId || unreachable) { onConfirm(code.trim()); return; }
    const request = {};
    pending.current = request;
    setChecking(true);
    try {
      const answer = await api.post<ApiResponse<'/sales/food-pickups/claim', 'post'>>(
        '/sales/food-pickups/claim', { id: claim.current, code: code.trim(), useAnyway: conflict }, { idempotencyKey: idemKey() });
      if (request !== pending.current) return;
      if (answer.reserved) { onConfirm(code.trim(), claim.current); return; }
      if (answer.other) {
        setConflict(true);
        setMessage(`Pickup ${code} is already in use at ${answer.other.station}${answer.other.receipt ? ' · ' + answer.other.receipt : ''} for this kitchen.`);
      }
    } catch (error) {
      if (request !== pending.current) return;
      const offline = !(error instanceof ApiError) || error.status >= 500 || error.code === 'STATION_FORCED_OFFLINE';
      setUnreachable(offline);
      setMessage(offline ? 'The kitchen pickup list is unavailable. Check the number with the other counter.' : error.message);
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
        {!needsDecision && (
          <fieldset disabled={checking}>
            <NumberKeypad value={code} onChange={value => {
              pending.current = null;
              setMessage('');
              setCode(value);
            }} maxLength={6} />
          </fieldset>
        )}

        <div className={needsDecision ? 'grid grid-cols-2 gap-3' : 'flex gap-3 mt-2 min-w-0'}>
          <Button
            variant="outline"
            size="lg"
            className="min-h-14 px-3 py-2 whitespace-normal leading-tight"
            onClick={() => {
              if (needsDecision) { setCode(''); setConflict(false); setUnreachable(false); setMessage(''); }
              else onOpenChange(false);
            }}
          >
            {needsDecision ? 'Choose another number' : 'Cancel'}
          </Button>
          <Button
            size="lg"
            className="flex-1 min-w-0 min-h-14 px-3 py-2 text-lg font-bold whitespace-normal leading-tight"
            disabled={!canConfirm || checking}
            onClick={handleConfirm}
          >
            {checking ? 'Checking pickup…'
              : conflict ? 'Use this number anyway'
              : unreachable ? 'Continue after checking'
              : <>Continue to Payment • ฿{bahtText(total)}</>}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

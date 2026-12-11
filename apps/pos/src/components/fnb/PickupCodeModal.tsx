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
import { Box, CupSoda, Hash } from 'lucide-react';
import type { FoodPickupOptions } from '@oto/shared';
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
  initialOptions?: FoodPickupOptions;
  hasPrepItems?: boolean;
  initialClaimId?: string | null;
  stationId?: string | null;
  onOpenChange: (open: boolean) => void;
  onConfirm: (code: string, claimId: string | undefined, options: FoodPickupOptions) => void;
}

export function PickupCodeModal({
  open,
  total,
  initialCode = '',
  initialOptions,
  hasPrepItems = false,
  initialClaimId,
  stationId,
  onOpenChange,
  onConfirm,
}: PickupCodeModalProps) {
  const initialTakeaway = initialOptions?.takeaway === true;
  const initialNoServe = initialOptions?.noServe === true;
  const [options, setOptions] = useState({ takeaway: initialTakeaway, noServe: initialNoServe });
  const [code, setCode] = useState(initialCode);
  const [message, setMessage] = useState('');
  const [checking, setChecking] = useState(false);
  const claim = useRef('');
  const pending = useRef<object | null>(null);

  useEffect(() => {
    if (!open) return;
    claim.current = initialClaimId || idemKey();
    setCode(initialCode);
    setOptions({ takeaway: initialTakeaway, noServe: initialNoServe });
    setMessage('');
    setChecking(false);
    return () => { pending.current = null; };
  }, [open, initialCode, initialClaimId, initialTakeaway, initialNoServe, stationId]);

  const canConfirm = code.trim().length > 0;

  const handleConfirm = async () => {
    if (!canConfirm || checking) return;
    if (!stationId) { onConfirm(code.trim(), undefined, options); return; }
    const request = {};
    pending.current = request;
    setChecking(true);
    try {
      const outcome = await confirmPickupCode(code.trim(), claim.current);
      if (request !== pending.current) return;
      if (outcome.go) onConfirm(code.trim(), outcome.claimId, options);
      else setMessage(outcome.message);
    } finally { if (request === pending.current) setChecking(false); }
  };

  // SCRUM-1236 — the owner's design of 11 December: a 440px window on the
  // page's tint, the number in a full-width box edged in the till's colour,
  // the keypad, and Cancel beside the wider Continue at the foot.
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[440px] max-h-[90dvh] overflow-y-auto rounded-[20px] bg-background">
        <DialogHeader>
          <DialogTitle className="text-[22px] font-extrabold">Pick-up code</DialogTitle>
          <DialogDescription>
            Prints on the receipt and goes to the kitchen &amp; bar.
          </DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-2 gap-2">
          {([{ name: 'takeaway', label: 'Takeaway', Icon: Box }, { name: 'noServe', label: 'No Serve', Icon: CupSoda }] as const)
            .map(({ name, label, Icon }) => (
              <button key={name} type="button" role="switch" aria-label={label} aria-checked={options[name]} disabled={checking}
                onClick={() => setOptions(current => ({ ...current, [name]: !current[name] }))}
                className={`flex min-w-0 items-center gap-2 rounded-xl border p-2.5 text-sm font-bold ${options[name] ? 'border-primary bg-primary/5' : 'bg-card'}`}>
                <span className="rounded-lg bg-muted p-2"><Icon className="size-4" /></span>
                <span>{label}</span>
                <span aria-hidden="true" className={`ml-auto flex h-5 w-9 shrink-0 items-center rounded-full px-0.5 ${options[name] ? 'justify-end bg-primary' : 'bg-muted-foreground/40'}`}>
                  <span className="size-4 rounded-full bg-white" />
                </span>
              </button>
            ))}
        </div>
        {options.noServe && hasPrepItems && <p role="status" className="text-sm text-muted-foreground">No kitchen or bar slip will print for this order.</p>}

        <div className="flex items-center justify-center my-1">
          <div className="relative flex w-full items-center gap-2.5 min-h-16 px-6 rounded-[14px] border-[1.5px] border-primary bg-card justify-center">
            <Hash className="w-6 h-6 text-primary shrink-0" />
            {code ? (
              <span className="text-[32px] font-extrabold tabular-nums tracking-widest">{code}</span>
            ) : (
              <span className="text-2xl text-muted-foreground">enter code</span>
            )}
            {options.takeaway && <span className="absolute right-3 rounded-full bg-primary/10 px-2 py-1 text-xs font-bold text-primary">TAKEAWAY</span>}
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

        <div className="grid grid-cols-[110px_minmax(0,1fr)] gap-2.5 mt-2 min-w-0">
          <Button
            variant="outline"
            size="lg"
            className="min-h-13 rounded-[14px] px-3 py-2 whitespace-normal leading-tight"
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            size="lg"
            className="min-w-0 min-h-13 rounded-[14px] px-3 py-2 text-[15px] font-bold whitespace-normal leading-tight"
            disabled={!canConfirm || checking}
            onClick={handleConfirm}
          >
            {checking ? 'Saving the number…' : <>Continue to payment · ฿{bahtText(total)}</>}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

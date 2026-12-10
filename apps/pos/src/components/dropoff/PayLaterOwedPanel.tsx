import { useEffect, useRef, useState } from 'react';
import { Wallet } from 'lucide-react';
import { payLaterAddedLine } from '@oto/shared';
import { readSaleExtensions, type SaleExtension, type SaleExtensionsRead } from '@/api/history';
import { useOperator } from '@/auth/OperatorContext';
import { useStation } from '@/station/StationContext';
import { Button } from '@/components/ui/button';
import { ExtensionPayment } from '@/components/history/SaleExtensions';
import { satangText } from '@/lib/bahtText';

/**
 * SCRUM-1223 — WHAT IS OWED FROM PAY LATER on one admission, where the child
 * is collected: the pick-up QR screen and the Drop-Off release window. The
 * amount, who added each and when, and Take payment, which opens each owed
 * charge's own payment window (the till's normal methods), one after the
 * other until nothing is owed. Shows nothing when nothing is owed.
 */
export function PayLaterOwedPanel({ saleId, timezone, onChanged }: {
  /** The admission the time was added to. */
  saleId: string;
  timezone: string;
  /** Called after a payment, so the caller reads the release rule again. */
  onChanged?: () => void;
}) {
  const { operator, can } = useOperator();
  const { active: station } = useStation();
  const [data, setData] = useState<SaleExtensionsRead | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const [paying, setPaying] = useState<SaleExtension | null>(null);
  const [chain, setChain] = useState(false);
  const paidRef = useRef(false);
  // Paid here, before the read catches up: never offered twice.
  const [paidIds, setPaidIds] = useState<readonly string[]>([]);

  useEffect(() => {
    let live = true;
    readSaleExtensions(saleId)
      .then((answer) => {
        if (!live) return;
        setData(answer);
        setError(null);
      })
      .catch((err: unknown) => {
        if (live) setError(err instanceof Error ? err.message : 'What is owed could not be read.');
      });
    return () => {
      live = false;
    };
  }, [saleId, revision]);

  const owed = (data?.extensions ?? []).filter((entry) => entry.owed && entry.payLater && !paidIds.includes(entry.id));
  const payable = owed.filter((entry) => !entry.needsReselection);
  // After one is paid, the next owed one opens by itself: all are paid together at pick-up.
  useEffect(() => {
    if (!chain || paying || !data) return;
    const next = payable[0];
    if (next) setPaying(next);
    else setChain(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `payable` is derived from `data` and `paidIds`, which are what move it
  }, [chain, paying, data, paidIds]);

  if (error && !data) {
    return (
      <p role="alert" className="text-sm text-destructive">
        Pay later could not be read: {error} Check the connection, then open this again.
      </p>
    );
  }
  if (!data || owed.length === 0) return null;
  const total = owed.reduce((sum, entry) => sum + entry.amountSatang, 0);
  const canTake = can('pos:sale:create') && Boolean(station);

  return (
    <div role="status" aria-label="Owed, Pay later" className="rounded-lg border border-amber-500/50 bg-amber-500/10 p-3 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold flex items-center gap-2">
          <Wallet className="w-4 h-4 text-amber-500" />
          Owed, Pay later
        </span>
        <span className="text-lg font-black tabular-nums">฿{satangText(total)}</span>
      </div>
      <ul className="space-y-1 text-sm">
        {owed.map((entry) => (
          <li key={entry.id}>
            {entry.label} · ฿{satangText(entry.amountSatang)} ·{' '}
            {payLaterAddedLine({ addedAt: entry.payLater!.at, addedByName: entry.payLater!.byName }, timezone)}
          </li>
        ))}
      </ul>
      {canTake ? (
        <Button
          className="w-full h-12"
          disabled={payable.length === 0 || Boolean(paying)}
          onClick={() => {
            paidRef.current = false;
            setChain(true);
            setPaying(payable[0] ?? null);
          }}
        >
          Take payment ฿{satangText(total)}
        </Button>
      ) : (
        <p className="text-sm text-muted-foreground">
          {station ? 'Your account cannot take payments. Ask reception to take it.' : 'Choose this counter first to take the payment.'}
        </p>
      )}
      {payable.length < owed.length && (
        <p className="text-xs text-muted-foreground">
          One Pay later needs replacement bracelets first: open the receipt in History.
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        The child is released once this is paid. A manager can release anyway with a reason.
      </p>
      {paying && station && (
        <ExtensionPayment
          key={paying.id}
          saleId={saleId}
          stationId={station.id}
          data={data}
          resume={paying}
          operatorName={operator?.name ?? 'this account'}
          onPaid={() => {
            paidRef.current = true;
            setPaidIds((ids) => [...ids, paying.id]);
          }}
          onClose={() => {
            // A window closed without paying stops the run; a paid one opens the next.
            if (!paidRef.current) setChain(false);
            paidRef.current = false;
            setPaying(null);
            setRevision((value) => value + 1);
            onChanged?.();
          }}
        />
      )}
    </div>
  );
}

import { useState } from 'react';
import { Wallet } from 'lucide-react';
import { payLaterAddedLine, type PayLaterOwed } from '@oto/shared';
import { markPayLaterNotCollected } from '@/api/endOfDay';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { satangText } from '@/lib/bahtText';
import { getBranchTimezone } from '@/lib/pricingMode';

/**
 * SCRUM-1223 — END OF DAY'S "Owed, Pay later": the day's Pay later amounts
 * still unpaid. Close Day waits while any is listed. Each is taken at pick-up,
 * or a manager marks it "not collected" here with a reason.
 */
export function PayLaterOwedCard({ payLater, branchApiId, canMark, onChanged }: {
  payLater: PayLaterOwed | undefined;
  branchApiId: string;
  /** `pos:cash:approve`: a manager. */
  canMark: boolean;
  /** Read the day again after a mark. */
  onChanged: () => void;
}) {
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!payLater || payLater.items.length === 0) return null;
  const timezone = getBranchTimezone();
  const mark = async (extensionId: string) => {
    const reason = (reasons[extensionId] ?? '').trim();
    if (!reason || busy) return;
    setBusy(extensionId);
    setError(null);
    try {
      await markPayLaterNotCollected(branchApiId, extensionId, reason);
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The amount could not be marked not collected.');
    } finally {
      setBusy(null);
    }
  };
  return (
    // SCRUM-1236 — in the End of Day's card look of the owner's design, in the amber of what still waits.
    <Card className="rounded-[14px] shadow-none px-4 pt-3 pb-3.5 bg-amber-500/10 border border-amber-500/40" aria-label="Owed, Pay later">
      <div className="flex items-center justify-between gap-2 text-sm font-bold mb-2.5">
        <span className="flex items-center gap-2 text-amber-800 dark:text-amber-300">
          <Wallet className="w-4 h-4 text-amber-500" />
          Owed, Pay later
        </span>
        <span className="font-bold tabular-nums">฿{satangText(payLater.totalSatang)}</span>
      </div>
      <ul className="space-y-1.5">
        {payLater.items.map((item) => (
          <li key={item.extensionId} className="text-sm rounded-[10px] bg-card px-3 py-2.5 space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold">
                {item.label}
                {item.receiptNumber ? ` · ${item.receiptNumber}` : ''}
              </span>
              <span className="font-semibold tabular-nums">฿{satangText(item.amountSatang)}</span>
            </div>
            <div className="text-xs text-muted-foreground">{payLaterAddedLine(item, timezone)}</div>
            {canMark && (
              <div className="flex gap-2">
                <Input
                  className="h-11"
                  aria-label="Reason not collected"
                  placeholder="Reason not collected"
                  maxLength={500}
                  value={reasons[item.extensionId] ?? ''}
                  onChange={(event) => setReasons((prev) => ({ ...prev, [item.extensionId]: event.target.value }))}
                />
                <Button
                  variant="outline"
                  className="h-11 shrink-0"
                  disabled={!(reasons[item.extensionId] ?? '').trim() || busy !== null}
                  onClick={() => void mark(item.extensionId)}
                >
                  {busy === item.extensionId ? 'Saving…' : 'Not collected'}
                </Button>
              </div>
            )}
          </li>
        ))}
      </ul>
      <p className="mt-2.5 text-xs text-muted-foreground">
        {canMark
          ? 'Take each at pick-up, or mark it not collected with a reason. The day closes once none is owed.'
          : 'Take each at pick-up. Only a manager can mark an amount not collected. The day closes once none is owed.'}
      </p>
      {error && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {error}
        </p>
      )}
    </Card>
  );
}

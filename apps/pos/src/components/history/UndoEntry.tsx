import { useRef, useState } from 'react';
import { Undo2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ApiError } from '@/api/client';
import { newActionId, undoZeroEntry } from '@/api/history';

/**
 * SCRUM-1203 — "UNDO THIS ENTRY" in History, for a closed sale whose total is
 * ฿0 (a Golden Ticket redeemed by its code or by a collected paper ticket, a
 * campaign or comp entry). A refund cannot put such an entry right: there is
 * no money to give back. The platform stops its wristbands, gives its Golden
 * Ticket back, puts free items back on the shelf and closes a stay it started,
 * in one go (`POST /sales/:id/undo-entry`). A reason is required; it needs
 * the same approval as a refund, and it is online only. A sale with money on
 * it never shows this: that is a refund.
 */

export const UNDO_ENTRY_LABEL = 'Undo this entry';

/** Whether History offers the undo: a closed sale, its total ฿0, nothing refunded. */
export function offersUndoEntry(sale: { status: string; grossSatang: number; refundedSatang: number }): boolean {
  return sale.status === 'finalised' && sale.grossSatang === 0 && sale.refundedSatang === 0;
}

export function UndoEntryPanel({
  saleId,
  mayUndo,
  offline,
  onDone,
}: {
  saleId: string;
  mayUndo: boolean;
  offline: boolean;
  onDone: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // One action id per dialog: a retry after a lost answer replays the undo it made.
  const actionId = useRef<string>(newActionId());

  const confirm = () => {
    const why = reason.trim();
    if (!why || busy) return;
    setBusy(true);
    setError(null);
    void undoZeroEntry(saleId, { reason: why, actionId: actionId.current })
      .then(() => {
        setOpen(false);
        onDone();
      })
      .catch((err: unknown) => {
        setError(err instanceof ApiError ? err.message : 'The entry could not be undone. Nothing was changed.');
      })
      .finally(() => setBusy(false));
  };

  if (!open) {
    return (
      <div className="space-y-1">
        <Button
          variant="outline"
          className="w-full h-12 gap-2"
          disabled={!mayUndo || offline}
          onClick={() => {
            actionId.current = newActionId();
            setReason('');
            setError(null);
            setOpen(true);
          }}
          data-testid="undo-entry"
        >
          <Undo2 className="w-5 h-5" />
          {offline ? `${UNDO_ENTRY_LABEL} — online only` : UNDO_ENTRY_LABEL}
        </Button>
        <p className="text-xs text-muted-foreground">
          This entry was ฿0, so there is no money to refund. Undo it if it was rung up by mistake.
        </p>
        {!mayUndo && (
          <p className="text-sm text-muted-foreground">Undoing an entry needs the till&apos;s refund permission.</p>
        )}
      </div>
    );
  }
  return (
    <div className="rounded-lg border p-3 space-y-2" data-testid="undo-entry-form">
      <div className="text-sm font-semibold">{UNDO_ENTRY_LABEL}</div>
      <p className="text-xs text-muted-foreground">
        Its wristbands stop, its Golden Ticket can be used again, free items go back on the shelf. Nothing is printed.
      </p>
      <Input
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        placeholder="Reason (required)"
        maxLength={120}
        data-testid="undo-entry-reason"
      />
      {error && (
        <p className="text-sm text-rose-400" role="alert" data-testid="undo-entry-error">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <Button variant="outline" className="flex-1 h-11" disabled={busy} onClick={() => setOpen(false)}>
          Cancel
        </Button>
        <Button
          className="flex-1 h-11 bg-rose-500 hover:bg-rose-600 text-white"
          disabled={busy || reason.trim().length === 0}
          onClick={confirm}
          data-testid="undo-entry-confirm"
        >
          {busy ? 'Undoing…' : 'Undo entry'}
        </Button>
      </div>
    </div>
  );
}

import { useEffect, useMemo, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import { TouchKeypad } from '@/components/shared/TouchKeypad';
import type { RefundMode } from '@/lib/payments';
import { toggleRefundItem, refundAmountFor, returnedUnitValue, type RefundItemOption } from '@/api/history';
import { Undo2, Wallet, RefreshCw, HandCoins, WifiOff, AlertTriangle } from 'lucide-react';
import { PARTY_REFUND_ACK_LABEL, partyGuestsArrived, partyRefundWarning, type PartyRefundNotice } from '@oto/shared';
import { BandDiscardDialog, type DiscardableBand } from '@/components/bands/BandDiscardDialog';
import { PartyTabGuestList } from '@/components/bands/PartyTabGuestList';
import { bahtText } from '@/lib/bahtText';

export interface RefundLineOption {
  parentId?: string;
  id: string;
  label: string;
  amount: number;
  units?: RefundItemOption['units'];
}

export function ReturnUnitPicker({ line, count, onChange }: {
  line: RefundLineOption; count: number; onChange: (count: number) => void;
}) {
  if (!line.units) return null;
  const remaining = line.units.sold - line.units.returned;
  return (
    <label className="mt-2 flex flex-wrap items-center gap-2 text-sm">
      Physical units returned
      <input type="number" inputMode="numeric" min={1} max={remaining} step={1} value={count}
        aria-label={`Units returned for ${line.label}`} className="w-20 rounded-md border px-2 py-1"
        onChange={event => onChange(Math.min(remaining, Math.max(1, Math.trunc(event.currentTarget.valueAsNumber) || 1)))} />
      of {remaining} remaining
    </label>
  );
}

export interface RefundResult {
  scope: 'full' | 'partial';
  amountTHB: number;
  creditRestoredTHB: number;
  reason: string;
  note?: string;
  // The line ids this refund covers, so a merch refund can return exactly those
  // units to stock. Whole-sale covers every line; a custom ฿ amount covers none.
  lineIds?: string[];
  quantities?: Record<string, number>;
  /**
   * S2-11 — which of the three the refund was, and its amount in satang, so the
   * platform is sent exactly what the dialog showed. Optional because the
   * handheld's own flow (`MobileRefundFlow`) builds results without them.
   */
  mode?: Mode;
  amountSatang?: number;
  /** SCRUM-1200 — the tick that the party's guests have arrived; set only when the window asked for it. */
  arrivalsAcknowledged?: boolean;
}

/**
 * SCRUM-1200 — THE WARNING OF A SETTLED PARTY WHOSE GUESTS ARRIVED, at the top
 * of its refund window: how many were banded and are still active, that a
 * settled party is not normally refunded after arrival, and the guests on the
 * party's tab, each with "Discard wristband" (the band discard and its own
 * confirmation: the band stops and its unpaid charge comes off the tab).
 * Nothing is discarded by itself.
 */
export function PartyArrivalsWarning({
  notice,
  mayDiscard,
  onDiscard,
}: {
  notice: PartyRefundNotice;
  mayDiscard: boolean;
  onDiscard: (band: DiscardableBand) => void;
}) {
  const warning = partyRefundWarning(notice);
  return (
    <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 space-y-2 text-sm" data-testid="refund-party-arrivals">
      <p className="flex items-center gap-2 font-semibold text-amber-700 dark:text-amber-300">
        <AlertTriangle className="w-4 h-4 shrink-0" />
        {warning.title}
      </p>
      {warning.lines.map((line) => (
        <p key={line}>{line}</p>
      ))}
      <PartyTabGuestList guests={notice.onTab} mayDiscard={mayDiscard} onDiscard={onDiscard} scrolls={false} />
    </div>
  );
}

interface RefundModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Largest amount that may still be refunded on this transaction. */
  maxRefund: number;
  retainedPartyDeposit?: number;
  allowRetainedClosure?: boolean;
  /** F&B credit still restorable to the wristband. 0 for tickets. */
  restorableCredit: number;
  lines: RefundLineOption[];
  reasons: string[];
  operatorName: string;
  /**
   * Routing HINT for how this refund is returned, derived from the original tender's
   * kind (card/QR → auto back to source; cash/other → handed back manually). Advisory
   * only — it does not change what is recorded.
   */
  refundMode?: RefundMode;
  onConfirm: (result: RefundResult) => void;
  /**
   * S2-11 — THE PLATFORM DECIDES. Set by a caller that sends the refund and
   * waits for the answer: the dialog stays open on Confirm (`closeOnConfirm`
   * false), shows `busy` while the answer is out, and shows `error` — the
   * platform's own words, e.g. a refund that needs a manager's approval — when
   * it is refused. Left unset, it behaves as the prototype's did: it confirms
   * and closes.
   */
  closeOnConfirm?: boolean;
  busy?: boolean;
  error?: string | null;
  /**
   * S2-11 — REFUNDS ARE ONLINE ONLY. With the station offline the dialog says
   * so, and its button notes the request on this till instead of refunding;
   * the caller keeps the note (`lib/refundRequests.ts`).
   */
  offline?: boolean;
  /**
   * SCRUM-877 — A PART-PAID SALE IS REFUNDED WHOLE ONLY: everything taken on
   * it goes back and the platform closes the sale. By item and Amount stay
   * in view, off, so the dialog keeps its shape and says why.
   */
  wholeOnly?: boolean;
  /**
   * SCRUM-1204 — Edit order's "Remove an item" and "Replace an item" open the
   * dialog By item on the item they chose. Left unset, it opens as before.
   */
  initialLineId?: string;
  /**
   * Walk 2, X4 — a Golden Ticket this sale sold for later is already used
   * (`usedGiftRefundBlock`): the words to show, and the rows that carry it.
   * Whole sale and those rows are off (the platform refuses them,
   * `SOLD_VOUCHER_USED`); Amount stays as it is.
   */
  usedGift?: { notice: string; lineIds: string[] } | null;
  /**
   * SCRUM-1200 — a party's settlement: its guests banded, still active and on
   * its tab (`GET /sales/:id/party-arrivals`). With any guest banded the
   * window warns, lists the guests on the tab with "Discard wristband", and
   * Confirm also needs one tick. Unset or null, the window is as before.
   */
  partyArrivals?: PartyRefundNotice | null;
  /** `pos:band:discard`: whether "Discard wristband" is offered. */
  mayDiscardBands?: boolean;
  /** A wristband discarded from the warning: the caller reads the guests again. */
  onBandDiscarded?: () => void;
}

type Mode = 'full' | 'item' | 'custom';

/** Baht as the screen shows it, to satang as the platform counts it. */
const toSatang = (baht: number): number => Math.round(baht * 100);

export function RefundModal({
  open,
  onOpenChange,
  maxRefund,
  retainedPartyDeposit = 0,
  allowRetainedClosure = false,
  restorableCredit,
  lines,
  reasons,
  operatorName,
  refundMode,
  onConfirm,
  closeOnConfirm = true,
  busy = false,
  error = null,
  offline = false,
  wholeOnly = false,
  initialLineId,
  usedGift = null,
  partyArrivals = null,
  mayDiscardBands = false,
  onBandDiscarded,
}: RefundModalProps) {
  const usedLines = usedGift?.lineIds ?? [];
  const wholeOff = usedGift !== null;
  const pickable = lines.filter((line) => !usedLines.includes(line.id));
  const startOn = !wholeOnly && initialLineId && pickable.some((line) => line.id === initialLineId) ? initialLineId : null;
  /** Where the dialog opens: the item asked for, else Whole sale — or, with a used Golden Ticket, By item (Amount when nothing else is left). */
  const openingMode = (): Mode => (startOn ? 'item' : wholeOff && !wholeOnly ? (pickable.length > 0 ? 'item' : 'custom') : 'full');
  const [mode, setMode] = useState<Mode>(openingMode);
  const [selectedLineIds, setSelectedLineIds] = useState<string[]>([]);
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [customValue, setCustomValue] = useState('');
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const arrived = partyGuestsArrived(partyArrivals);
  const [acknowledged, setAcknowledged] = useState(false);
  const [discarding, setDiscarding] = useState<DiscardableBand | null>(null);

  // Reset to a clean slate each time the modal opens.
  useEffect(() => {
    if (open) {
      setMode(openingMode());
      setSelectedLineIds(startOn ? [startOn] : []);
      setQuantities({});
      setCustomValue('');
      setReason('');
      setNote('');
      setAcknowledged(false);
      setDiscarding(null);
    }
    // Only an opening resets the dialog: the lines are rebuilt on every render
    // of the sale, and a reset then would wipe what staff have chosen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const toggleLine = (id: string) =>
    setSelectedLineIds(previous => toggleRefundItem(previous, id, lines));

  // A refund can never exceed what's left to refund on the transaction — the
  // same clamp the platform applies (`refundAmountFor`), in satang, so the
  // figure on the button is the figure sent.
  const resolved = useMemo(() => {
    const options: RefundItemOption[] = lines.map((l) => ({
      id: l.id,
      label: l.label,
      lineIds: [l.id],
      amountSatang: l.units ? returnedUnitValue(l.units, quantities[l.id] ?? 1) : toSatang(l.amount),
    }));
    return refundAmountFor({
      mode: mode === 'full' ? 'whole' : mode === 'item' ? 'items' : 'custom',
      remainingSatang: toSatang(maxRefund),
      options,
      selected: selectedLineIds,
      customSatang: toSatang(Number(customValue) || 0),
    });
  }, [mode, maxRefund, lines, selectedLineIds, quantities, customValue]);

  const amountTHB = resolved.amountSatang / 100;
  const scope: 'full' | 'partial' = resolved.amountSatang >= toSatang(maxRefund) ? 'full' : 'partial';
  // F&B credit is refunded first; only the F&B credit portion returns to the tab.
  const creditRestoredTHB = Math.min(amountTHB, restorableCredit);

  const retainOnly = allowRetainedClosure && mode === 'full' && resolved.amountSatang === 0 && retainedPartyDeposit > 0;
  const canConfirm = !!reason && (resolved.amountSatang > 0 || retainOnly) && !busy && (!arrived || acknowledged);

  const handleConfirm = () => {
    if (!canConfirm) return;
    // Whole sale covers every line; by-item covers the picked lines; a custom
    // ฿ amount can't be mapped to specific items, so it restocks nothing.
    const lineIds =
      mode === 'full'
        ? lines.map((l) => l.id)
        : mode === 'item'
          ? selectedLineIds
          : undefined;
    onConfirm({
      scope,
      amountTHB,
      creditRestoredTHB,
      reason,
      note: note.trim() || undefined,
      lineIds,
      quantities: mode === 'item' ? quantities : undefined,
      mode,
      amountSatang: resolved.amountSatang,
      ...(arrived && acknowledged ? { arrivalsAcknowledged: true } : {}),
    });
    if (closeOnConfirm) onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      {/* SCRUM-1213 — on an iPad mini the window is never taller than the screen:
          the body is its one scroll, and the foot (the arrivals tick, the
          platform's refusal and the refund button) stays in view under it. */}
      <DialogContent className="sm:max-w-lg max-h-[calc(100dvh-2rem)] flex flex-col gap-0 p-0 overflow-hidden">
        <DialogHeader className="shrink-0 px-6 pt-6 pb-2">
          <DialogTitle className="flex items-center gap-2">
            <Undo2 className="w-5 h-5 text-rose-400" />
            Refund
          </DialogTitle>
          <DialogDescription>
            By {operatorName} · up to ฿{bahtText(maxRefund)} refundable · logged for the refunds report.
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 overflow-y-auto px-6" data-testid="refund-body">
          <div className="space-y-5 py-2">
            {arrived && partyArrivals && (
              <PartyArrivalsWarning notice={partyArrivals} mayDiscard={mayDiscardBands} onDiscard={setDiscarding} />
            )}

            {/* Scope */}
            <div className="space-y-2">
              <p className="text-sm font-medium text-muted-foreground">Refund</p>
              <div className="grid grid-cols-3 gap-2">
                <Button
                  type="button"
                  variant={mode === 'full' ? 'default' : 'outline'}
                  className="h-12"
                  disabled={wholeOff}
                  onClick={() => setMode('full')}
                >
                  Whole sale
                </Button>
                <Button
                  type="button"
                  variant={mode === 'item' ? 'default' : 'outline'}
                  className="h-12"
                  disabled={wholeOnly || pickable.length === 0}
                  onClick={() => setMode('item')}
                >
                  By item
                </Button>
                <Button
                  type="button"
                  variant={mode === 'custom' ? 'default' : 'outline'}
                  className="h-12"
                  disabled={wholeOnly}
                  onClick={() => setMode('custom')}
                >
                  Amount
                </Button>
              </div>
              {usedGift && (
                <p className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm" data-testid="refund-used-gift">
                  {usedGift.notice}
                </p>
              )}
              {wholeOnly && (
                <p className="text-sm text-muted-foreground" data-testid="refund-whole-only">
                  This sale was never fully paid — everything taken goes back and the sale is closed.
                </p>
              )}
            </div>

            {/* By-item picker */}
            {mode === 'item' && (
              <div className="space-y-2">
                <p className="text-sm font-medium text-muted-foreground">Choose items to refund</p>
                {/* In the body's one scroll: no scroll of its own. */}
                <div className="space-y-2">
                  {lines.map((l) => {
                    const checked = selectedLineIds.includes(l.id);
                    const used = usedLines.includes(l.id);
                    return (
                      <div key={l.id}>
                        <button
                          type="button"
                          aria-pressed={checked}
                          disabled={used}
                          title={used ? 'Already used: cannot be refunded as unused' : undefined}
                          onClick={() => toggleLine(l.id)}
                          className={`w-full flex items-center justify-between rounded-lg border p-3 text-left transition-colors disabled:opacity-60 disabled:cursor-not-allowed ${
                            checked
                              ? 'border-primary ring-1 ring-primary bg-primary/5'
                              : 'hover:bg-muted'
                          }`}
                        >
                          <span className="flex items-center gap-3 min-w-0">
                            <span
                              className={`w-5 h-5 rounded border flex items-center justify-center shrink-0 text-xs ${
                                checked ? 'bg-primary border-primary text-primary-foreground' : 'border-muted-foreground/40'
                              }`}
                            >
                              {checked ? '✓' : ''}
                            </span>
                            <span className="truncate">{l.label}</span>
                            {used && <span className="shrink-0 text-xs font-semibold text-amber-600 dark:text-amber-400">Used</span>}
                          </span>
                          <span className="font-bold tabular-nums shrink-0">฿{bahtText(checked && l.units ? returnedUnitValue(l.units, quantities[l.id] ?? 1) / 100 : l.amount)}</span>
                        </button>
                        {checked && l.units && <ReturnUnitPicker line={l} count={quantities[l.id] ?? 1}
                          onChange={count => setQuantities(previous => ({ ...previous, [l.id]: count }))} />}
                      </div>
                    );
                  })}
                </div>
                {resolved.clamped && resolved.requestedSatang > 0 && (
                  <p className="text-sm font-semibold text-amber-400">capped at ฿{bahtText(maxRefund)}</p>
                )}
              </div>
            )}

            {/* Custom amount */}
            {mode === 'custom' && (
              <div className="space-y-2">
                <p className="text-sm font-medium text-muted-foreground">Amount to refund (฿)</p>
                <p className="text-xs text-muted-foreground">Use By item to record a physical merchandise return.</p>
                <div className="flex items-baseline justify-between rounded-lg border bg-muted/40 px-4 h-14">
                  <span className="text-3xl font-bold tabular-nums">฿{customValue || '0'}</span>
                  {resolved.clamped && resolved.requestedSatang > 0 && (
                    <span className="text-sm font-semibold text-amber-400">capped at ฿{bahtText(maxRefund)}</span>
                  )}
                </div>
                <TouchKeypad value={customValue} onChange={setCustomValue} maxLength={6} />
              </div>
            )}

            {/* Reason */}
            <div className="space-y-2">
              <p className="text-sm font-medium text-muted-foreground">
                Reason <span className="text-destructive">*</span>
              </p>
              <div className="flex flex-wrap gap-2">
                {reasons.map((r) => (
                  <Button
                    key={r}
                    type="button"
                    size="sm"
                    variant={reason === r ? 'default' : 'outline'}
                    onClick={() => setReason(r)}
                  >
                    {r}
                  </Button>
                ))}
              </div>
            </div>

            {/* Note */}
            <div className="space-y-2">
              <p className="text-sm font-medium text-muted-foreground">Note (optional)</p>
              <Textarea
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Add context for the report…"
                rows={2}
              />
            </div>

            {/* Summary */}
            <div className="rounded-lg bg-muted p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Refund amount</span>
                {retainedPartyDeposit > 0 && <p className="text-sm">Deposit stays with this party: THB {bahtText(retainedPartyDeposit)}</p>}
                <span className="text-2xl font-black text-rose-400 tabular-nums">−฿{bahtText(amountTHB)}</span>
              </div>
              {creditRestoredTHB > 0 && (
                <div className="flex items-center justify-between text-sm text-primary">
                  <span className="flex items-center gap-2">
                    <Wallet className="w-4 h-4" />
                    Back to wristband
                  </span>
                  <span className="tabular-nums font-semibold">+฿{bahtText(creditRestoredTHB)}</span>
                </div>
              )}
              {refundMode && !offline && (
                <div className="flex items-start gap-2 text-sm text-muted-foreground border-t pt-2">
                  {refundMode === 'auto' ? (
                    <RefreshCw className="w-4 h-4 mt-0.5 shrink-0 text-sky-400" />
                  ) : (
                    <HandCoins className="w-4 h-4 mt-0.5 shrink-0 text-amber-400" />
                  )}
                  <span>
                    {refundMode === 'auto'
                      ? 'Returns to the original card / QR automatically.'
                      : 'Hand the refund back to the customer manually.'}
                  </span>
                </div>
              )}
              {offline && (
                <div
                  className="flex items-start gap-2 text-sm text-amber-700 dark:text-amber-300 border-t pt-2"
                  data-testid="refund-online-only"
                >
                  <WifiOff className="w-4 h-4 mt-0.5 shrink-0" />
                  <span>
                    Online only — this station is offline, so no refund can be made now. Note the
                    request on this till and make the refund when the station is back online.
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="shrink-0 space-y-3 border-t px-6 pt-4 pb-6" data-testid="refund-footer">
          {/* SCRUM-1200 — one tick that the warning above was read, in this window. */}
          {arrived && (
            <label
              className="flex items-start gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm cursor-pointer"
              data-testid="refund-arrivals-ack"
            >
              <input
                type="checkbox"
                className="mt-0.5 h-5 w-5 shrink-0"
                checked={acknowledged}
                disabled={busy}
                onChange={(e) => setAcknowledged(e.currentTarget.checked)}
              />
              <span>{PARTY_REFUND_ACK_LABEL}</span>
            </label>
          )}

          {error && (
            <p className="text-sm text-destructive" role="alert">
              {error}
            </p>
          )}

          <Button
            className={`w-full h-14 text-lg text-white ${
              offline ? 'bg-amber-600 hover:bg-amber-700' : 'bg-rose-500 hover:bg-rose-600'
            }`}
            disabled={!canConfirm}
            onClick={handleConfirm}
          >
            {!reason
              ? 'Choose a reason to refund'
              : arrived && !acknowledged
                ? 'Tick the warning to refund'
              : busy
                ? 'Refunding…'
                : offline
                  ? `Note refund request ฿${bahtText(amountTHB)}`
                  : retainOnly ? `Close settlement; return THB 0; keep deposit` : `Refund ฿${bahtText(amountTHB)}`}
          </Button>
        </div>
        <BandDiscardDialog
          band={discarding}
          onOpenChange={(next) => !next && setDiscarding(null)}
          onDiscarded={() => onBandDiscarded?.()}
        />
      </DialogContent>
    </Dialog>
  );
}

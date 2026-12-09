import { useEffect, useMemo, useState } from 'react';
import { Check, Loader2 } from 'lucide-react';
import {
  CUSTOM_PARTY_REFUSALS,
  customPartyAdmissionOf,
  customPartyAdultRuleOf,
  customPartyCreditNoteOf,
  newId,
  type CustomPartyLinesAnswer,
  type PartyBookingPackage,
} from '@oto/shared';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ApiError } from '@/api/client';
import { satangText } from '@/lib/bahtText';
import { useCatalogStore } from '@/store/CatalogStoreContext';
import { CustomPartyBuilder } from './booking/custom/CustomPartyBuilder';
import { customPartyApi } from './booking/custom/customPartyApi';
import { partyBookingApi } from './booking/bookingApi';
import {
  customDraftProblemOf,
  customDraftSummaryOf,
  ticketShapeOf,
  withPriceListFigure,
  type CustomPartyDraft,
} from './booking/custom/customPartyDraft';

/**
 * SCRUM-1200 — "CHANGE LINES" ON A CUSTOM PARTY'S PAGE (CUSTOM_PARTY_CONTRACT
 * §5.3): the same Build screen on the party's lines. Staff add, change and
 * remove programmes, decoration, reservations, shop and typed lines, and change
 * the admission, until the party's bill is settled; then the api refuses and
 * the additional bill takes over. Food and drinks are shown, and change through
 * the kitchen plan or the party's tab. One change id per opening, so Save again
 * after a lost answer is the same change.
 */
export function CustomPartyLinesWindow({
  open,
  onOpenChange,
  eventId,
  branchId,
  date,
  onChanged,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  eventId: string;
  branchId: string | null;
  /** The party's date: the Custom Party package's decoration and reservations are read for it. */
  date: string;
  onChanged?: (answer: CustomPartyLinesAnswer) => void;
}) {
  const catalog = useCatalogStore();
  const [answer, setAnswer] = useState<CustomPartyLinesAnswer | null>(null);
  const [draft, setDraft] = useState<CustomPartyDraft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [changeId, setChangeId] = useState(() => newId());
  const [pkg, setPkg] = useState<PartyBookingPackage | null>(null);

  useEffect(() => {
    if (!open || !branchId) return;
    let live = true;
    setAnswer(null);
    setDraft(null);
    setError(null);
    setChangeId(newId());
    // The Custom Party package's add-ons (decoration, reservations); without them those categories offer typed lines only.
    partyBookingApi
      .packages(branchId, date)
      .then((a) => live && setPkg(a.packages.find((p) => p.pricingMode === 'custom') ?? null))
      .catch(() => undefined);
    customPartyApi
      .lines(eventId, branchId)
      .then((a) => {
        if (!live) return;
        setAnswer(a);
        const kidRef = customPartyAdmissionOf(a.lines).kids?.source.ref;
        const ticket = catalog.ticketTypes.find((t) => t.id === kidRef);
        const freePerKid = ticket ? customPartyAdultRuleOf(ticketShapeOf(ticket), a.guestRate, a.rateMode).freePerKid : 0;
        setDraft({
          guestRate: a.guestRate,
          lines: a.lines,
          freePerKid,
          kidsTicketHasCredit: a.creditPreview.eatAndPlaySatang > 0,
        });
      })
      .catch((err: unknown) => live && setError(err instanceof Error ? err.message : "The party's lines could not be read."));
    return () => {
      live = false;
    };
    // The catalogue is read once per opening: a later catalogue change is not this party's.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, eventId, branchId, date]);

  const summary = useMemo(() => (draft ? customDraftSummaryOf(draft) : null), [draft]);
  const problem = draft ? customDraftProblemOf({ ...draft, lines: draft.lines.filter((l) => l.category !== 'food') }, { withFood: false }) : null;

  const save = async () => {
    if (!draft || !branchId || problem || saving) return;
    setSaving(true);
    setError(null);
    try {
      const next = await customPartyApi.change(eventId, {
        branchId,
        changeId,
        guestRate: draft.guestRate,
        lines: draft.lines.filter((l) => l.category !== 'food'),
        // The lines as this window read them: a change made elsewhere since is refused, never written over.
        ...(answer?.version ? { expectedVersion: answer.version } : {}),
      });
      setChangeId(newId());
      onChanged?.(next);
      onOpenChange(false);
    } catch (err) {
      if (err instanceof ApiError && err.code === CUSTOM_PARTY_REFUSALS.priceChanged.code) {
        const d = (err.details ?? {}) as { lineId?: string; unitSatang?: number };
        if (d.lineId && typeof d.unitSatang === 'number') setDraft((cur) => (cur ? withPriceListFigure(cur, d.lineId!, d.unitSatang!) : cur));
        setChangeId(newId());
        setError(`${err.message} The new price is now on the line.`);
      } else {
        // A refusal in words changed nothing and its answer is kept under this key: the next Save is a new change.
        if (err instanceof ApiError && err.status >= 400 && err.status < 500) setChangeId(newId());
        setError(err instanceof Error ? err.message : "The party's lines were not changed.");
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !saving && onOpenChange(o)}>
      <DialogContent className="max-w-4xl w-[calc(100vw-32px)] max-h-[calc(100dvh-32px)] flex flex-col gap-3 overflow-hidden" data-testid="custom-lines-window">
        <DialogHeader className="shrink-0">
          <DialogTitle>Change the party&apos;s lines</DialogTitle>
          <DialogDescription>
            Until the bill is settled. Food and drinks change through the kitchen plan or the party&apos;s tab.
          </DialogDescription>
        </DialogHeader>
        {/* Below a desk's width the builder's panes scroll on their own; at a desk this area scrolls as before. */}
        <div className="flex-1 min-h-0 -mx-1 px-1 flex flex-col overflow-hidden xl:block xl:overflow-y-auto">
          {!answer && !error && (
            <p className="text-sm text-muted-foreground flex items-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin" /> Reading the party&apos;s lines…
            </p>
          )}
          {answer?.settled && <p className="text-sm text-amber-500 mb-2">{CUSTOM_PARTY_REFUSALS.settled.message}</p>}
          {answer && draft && !answer.settled && (
            <CustomPartyBuilder
              draft={draft}
              onChange={setDraft}
              rateMode={answer.rateMode}
              pkg={pkg}
              branchId={branchId}
              withFood={false}
              repriceOnOpen={false}
            />
          )}
        </div>
        <div className="shrink-0 border-t pt-3 space-y-1.5">
          {summary && (
            <>
              <div className="flex items-center justify-between font-bold text-lg">
                <span>Total</span>
                <span className="tabular-nums" data-testid="custom-lines-total">฿{satangText(summary.totalSatang)}</span>
              </div>
              <p className="text-[11px] text-muted-foreground">{customPartyCreditNoteOf(summary.creditPreview, satangText)}</p>
            </>
          )}
          {(error || problem) && <p className="text-sm text-destructive">{error ?? problem}</p>}
          <div className="flex justify-end gap-2">
            <Button variant="outline" className="h-12 px-6" disabled={saving} onClick={() => onOpenChange(false)}>
              Close
            </Button>
            {answer && !answer.settled && (
              <Button className="h-12 px-6 gap-2" disabled={!draft || !!problem || saving || !branchId} onClick={() => void save()} data-testid="custom-lines-save">
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                {saving ? 'Saving…' : 'Save lines'}
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/**
 * SCRUM-1200 — a Custom Party's lines on its page, read-only (CUSTOM_PARTY_CONTRACT
 * §4.2): each line with its total, the Total, and the food credit that would
 * count once the accountant confirms it — shown, never charged. Read again after
 * a change of lines (`nonce`). Says nothing when the party is not a Custom Party.
 */
export function CustomPartyLinesSummary({ eventId, branchId, nonce = 0 }: { eventId: string; branchId: string | null; nonce?: number }) {
  const [answer, setAnswer] = useState<CustomPartyLinesAnswer | null>(null);
  useEffect(() => {
    if (!branchId) return;
    let live = true;
    customPartyApi
      .lines(eventId, branchId)
      .then((a) => live && setAnswer(a))
      .catch(() => live && setAnswer(null));
    return () => {
      live = false;
    };
  }, [eventId, branchId, nonce]);
  if (!answer) return null;
  return (
    <div className="rounded-lg border p-2.5 space-y-1 text-xs" data-testid="party-custom-lines">
      {answer.lines.map((l) => (
        <div key={l.id} className="flex items-start justify-between gap-2">
          <span className="min-w-0 break-words">
            {l.name} × {l.quantity}
            {/* An agreed price back at the line's list price is the list price: no "Agreed price, set by". */}
            {l.priceBasis === 'free'
              ? ' · Free as agreed'
              : l.priceBasis === 'agreed' && l.unitSatang !== l.catalogueUnitSatang
                ? ` · Agreed price${l.priceSetByName ? `, set by ${l.priceSetByName}` : ''}`
                : ''}
          </span>
          <span className="tabular-nums shrink-0">฿{satangText(l.totalSatang)}</span>
        </div>
      ))}
      <div className="flex items-center justify-between font-bold border-t pt-1">
        <span>Total</span>
        <span className="tabular-nums">฿{satangText(answer.totalSatang)}</span>
      </div>
      <p className="text-[11px] text-muted-foreground">{customPartyCreditNoteOf(answer.creditPreview, satangText)}</p>
    </div>
  );
}

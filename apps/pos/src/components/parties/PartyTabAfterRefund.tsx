import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { partySettleBlockedByTabNote, type PartyRefundNotice, type PartySettleQuote } from '@oto/shared';
import { readSalePartyArrivals } from '@/api/history';
import type { PartyBooking } from '@/types';
import { BandDiscardDialog, type DiscardableBand } from '@/components/bands/BandDiscardDialog';
import { PartyTabGuestList } from '@/components/bands/PartyTabGuestList';

/** Show each retained guest payment or outstanding admission after a refund.
 * The same sale read drives both the refund window and this guest list. */
export function PartyTabAfterRefund({
  settlement,
  paidTabGuests,
  mayRead,
  mayDiscard,
  onChanged,
}: {
  paidTabGuests?: PartySettleQuote['paidTabGuests'];
  settlement: PartyBooking['settlement'] | null | undefined;
  /** `pos:refund:create`: the read's own permission. */
  mayRead: boolean;
  /** `pos:band:discard`. */
  mayDiscard: boolean;
  /** A wristband discarded here: the party page reads the party again. */
  onChanged: () => void;
}) {
  const saleId = settlement && settlement.state === 'refunded' && mayRead ? settlement.saleId : null;
  const [read, setRead] = useState<{ saleId: string; notice: PartyRefundNotice | null } | null>(null);
  const [discarding, setDiscarding] = useState<DiscardableBand | null>(null);

  const reload = useCallback(() => {
    if (!saleId) return;
    let live = true;
    readSalePartyArrivals(saleId)
      .then((answer) => {
        if (live) setRead({ saleId, notice: answer.party ?? null });
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [saleId]);
  // Read again each time the party is read again (a new settlement object), so a discard elsewhere shows.
  useEffect(() => reload(), [reload, settlement]);

  const notice = read && read.saleId === saleId ? read.notice : null;
  if (!saleId || !notice || notice.onTab.length === 0) return null;
  const onTabSatang = notice.onTab.reduce((n, g) => n + g.priceSatang, 0);
  return (
    <div className="mb-4 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 space-y-2 text-sm" data-testid="party-tab-after-refund">
      <p className="flex items-start gap-2 text-amber-700 dark:text-amber-300">
        <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
        <span>{paidTabGuests?.packagePaymentOnTab
          ? "The late guests are already paid. Part of the package was also paid on the tab. Use Take balance for the rest."
          : paidTabGuests
          ? "The late guests listed below are already paid on the tab. Settle party will only charge for the package and its extras."
          : notice.onTab.some(g => g.discardChargeState === 'paid')
            ? 'Check each guest below. Keep the charge for guests already paid. Settle party requires separate payment for every late guest.'
            : partySettleBlockedByTabNote(notice.onTab.length, onTabSatang)}</span>
      </p>
      <PartyTabGuestList guests={notice.onTab} mayDiscard={mayDiscard} onDiscard={setDiscarding} />
      <BandDiscardDialog
        band={discarding}
        onOpenChange={(open) => !open && setDiscarding(null)}
        onDiscarded={() => {
          reload();
          onChanged();
        }}
      />
    </div>
  );
}

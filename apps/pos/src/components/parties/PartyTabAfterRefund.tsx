import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { partySettleBlockedByTabNote, type PartyRefundNotice } from '@oto/shared';
import { readSalePartyArrivals } from '@/api/history';
import type { PartyBooking } from '@/types';
import { BandDiscardDialog, type DiscardableBand } from '@/components/bands/BandDiscardDialog';
import { PartyTabGuestList } from '@/components/bands/PartyTabGuestList';

/**
 * SCRUM-1200 — A REFUNDED SETTLEMENT THAT LEFT GUESTS ON THE PARTY'S TAB.
 * Settle party is refused while anyone is on the tab, and the page said so
 * only inside the Settle form. Once the party's settlement is refunded, the
 * page reads the guests on its tab (`GET /sales/:id/party-arrivals`, the read
 * the refund window makes) and, when there are any, says in plain words why
 * Settle party is refused, with "Discard wristband" beside each guest: the
 * band discard takes the unpaid charge off, and the party can be settled.
 * Nothing shows for any other party, or without the refund permission.
 */
export function PartyTabAfterRefund({
  settlement,
  mayRead,
  mayDiscard,
  onChanged,
}: {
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
        <span>{partySettleBlockedByTabNote(notice.onTab.length, onTabSatang)}</span>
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

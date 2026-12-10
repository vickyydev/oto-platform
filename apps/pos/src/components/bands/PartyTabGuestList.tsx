import { Ban } from 'lucide-react';
import { mayDiscardBand, partyTabGuestLine, type PartyRefundGuestOnTab } from '@oto/shared';
import { Button } from '@/components/ui/button';
import type { DiscardableBand } from '@/components/bands/BandDiscardDialog';

/**
 * SCRUM-1200 — THE GUESTS ON A PARTY'S TAB, each with the band they wear, its
 * price and whether it is still unpaid, and "Discard wristband" on a live band
 * (the band discard and its own confirmation: the band stops and its unpaid
 * charge comes off the tab). The same list in a settlement's refund window and
 * on the party page once a refund left guests on the tab. Nothing is discarded
 * by itself.
 */
export function PartyTabGuestList({
  guests,
  mayDiscard,
  onDiscard,
  scrolls = true,
}: {
  guests: readonly PartyRefundGuestOnTab[];
  /** `pos:band:discard`. */
  mayDiscard: boolean;
  onDiscard: (band: DiscardableBand) => void;
  /**
   * SCRUM-1213 — false where the list stands inside a window that scrolls as
   * one piece (the refund window): the list is drawn whole, with no scroll of
   * its own inside that scroll.
   */
  scrolls?: boolean;
}) {
  if (guests.length === 0) return null;
  return (
    <>
      <div className={scrolls ? 'max-h-36 overflow-y-auto space-y-1.5 pr-1' : 'space-y-1.5'}>
        {guests.map((g) => (
          <div
            key={g.linkId}
            className="flex items-center justify-between gap-2 rounded-md border bg-background/60 px-3 py-2"
            data-testid="party-tab-guest"
          >
            <div className="min-w-0">
              <div className="truncate font-medium">{g.guestName ?? 'Guest'}</div>
              <div className="truncate text-xs text-muted-foreground">{partyTabGuestLine(g)}</div>
            </div>
            {mayDiscard && g.bandId && g.bandKind && mayDiscardBand({ status: g.bandStatus ?? '' }) && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="gap-1 shrink-0"
                onClick={() => onDiscard({ id: g.bandId!, kind: g.bandKind!, shortCode: g.bandShortCode, name: g.guestName })}
                data-testid="party-tab-guest-discard"
              >
                <Ban className="w-3.5 h-3.5" />
                Discard wristband
              </Button>
            )}
          </div>
        ))}
      </div>
      {!mayDiscard && <p className="text-xs text-muted-foreground">Discarding a wristband needs the band discard permission.</p>}
    </>
  );
}

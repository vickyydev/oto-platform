import { useEffect, useRef, useState } from 'react';
import { newId, type PartySlipsView } from '@oto/shared';
import { Clock, GlassWater, Printer, UtensilsCrossed } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { toast } from '@/hooks/use-toast';
import { partyWriteBlocker } from '@/api/parties';
import { PARTY_SLIPS_WAITING, partySlipWords, printPartySlipsOnPlatform, readPartySlipsOnPlatform } from '@/api/partySlips';
import type { PartyBooking } from '@/types';
import { PARTY_CARD } from './partyLayout';

/**
 * SCRUM-805 — "Kitchen & bar slips" on the party page (birthday plan §5): the
 * party's slip time, what became of its kitchen slip and its bar slip on its
 * day, and "Print party slips now". Drawn as the page's other blocks are (its
 * card, its header, its rows); shown only for a party the OTO App publishes a
 * plan for.
 */

/** SCRUM-1236 — a row as the party page draws its rows: the design leaves the row's icon out. */
function SlipRow({ label, value }: { icon: typeof Printer; label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-2 min-h-6 py-0.5 text-[13px]">
      <span className="text-muted-foreground min-w-0">{label}</span>
      <span className="text-right font-semibold min-w-0">{value}</span>
    </div>
  );
}

/** The block as it draws, from the slips the platform answered. */
export function PartySlipsBlock({
  slips,
  busy,
  onPrint,
  cancelled = false,
}: {
  slips: PartySlipsView;
  busy: boolean;
  onPrint: () => void;
  /** SCRUM-1200 — a cancelled party's slips are not printed from its page. */
  cancelled?: boolean;
}) {
  // SCRUM-1200 — the slip time passed and no till is online: the slips wait for one.
  const waiting = !cancelled && slips.waitingForTill === true;
  return (
    <Card className={PARTY_CARD}>
      <div className="flex items-center gap-2 mb-2.5 text-sm font-bold">
        <Printer className="w-4 h-4 text-primary" />
        Kitchen &amp; bar slips
      </div>
      <div className="text-sm">
        <SlipRow icon={Clock} label="Slip time" value={slips.slipsTime} />
        <SlipRow
          icon={UtensilsCrossed}
          label="Kitchen slip"
          value={partySlipWords(slips.latest.kitchen, slips.station, 'kitchen', waiting)}
        />
        <SlipRow icon={GlassWater} label="Bar slip" value={partySlipWords(slips.latest.bar, slips.station, 'bar', waiting)} />
      </div>
      {/* SCRUM-1200 — the slips wait for a till to come online: say so once, under the rows. */}
      {waiting && (
        <p data-testid="party-slips-waiting" className="mt-2 rounded-lg border border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300 p-3 text-xs">
          {PARTY_SLIPS_WAITING}
        </p>
      )}
      <Button variant="outline" className="gap-2 h-11 min-h-11 w-full mt-2.5 rounded-[12px] text-[13px] font-semibold" disabled={busy || cancelled} onClick={onPrint} data-testid="party-slips-print">
        <Printer className="w-5 h-5" />
        Print party slips now
      </Button>
      {cancelled && (
        <p className="mt-2 text-xs text-muted-foreground" data-testid="party-slips-cancelled">
          Party cancelled
        </p>
      )}
    </Card>
  );
}

/** The block for one party: read on opening, printed again on a press. */
export function PartySlipsCard({
  party,
  cancelled = false,
  fromPageRead = false,
  pageSlips = null,
  stationId = null,
}: {
  party: Pick<PartyBooking, 'id' | 'branchId'>;
  cancelled?: boolean;
  /** SCRUM-1200 — the till this page is open at: "Print party slips now" sends through it. */
  stationId?: string | null;
  /**
   * SCRUM-1200 — the page's own read of the party (`GET /parties/:id`) carries the slips: the block
   * shows them and never reads the party a second time (two of the same read on every open slowed
   * the page's first bill). Without it the block reads them itself, as before.
   */
  fromPageRead?: boolean;
  pageSlips?: PartySlipsView | null;
}) {
  const [own, setOwn] = useState<PartySlipsView | null>(null);
  const [busy, setBusy] = useState(false);
  // A press nothing answered keeps its id, so pressing again is the same run.
  const pending = useRef<string | null>(null);

  useEffect(() => {
    let live = true;
    setOwn(null);
    pending.current = null;
    if (fromPageRead) return;
    void readPartySlipsOnPlatform({ id: party.id, branchId: party.branchId }).then((read) => {
      if (live) setOwn(read);
    });
    return () => {
      live = false;
    };
  }, [party.id, party.branchId, fromPageRead]);
  // The page's next read holds what a press printed: it takes over from the press's own answer.
  useEffect(() => {
    if (fromPageRead) setOwn(null);
  }, [fromPageRead, pageSlips]);
  const slips = fromPageRead ? (own ?? pageSlips) : own;
  const setSlips = setOwn;

  if (!slips) return null;

  const print = async () => {
    if (cancelled) return;
    const blocked = partyWriteBlocker({ branchSlug: party.branchId });
    if (blocked) {
      toast(blocked);
      return;
    }
    const actionId = pending.current ?? newId();
    pending.current = actionId;
    setBusy(true);
    try {
      const outcome = await printPartySlipsOnPlatform({ party, actionId, stationId });
      if (outcome.ok || !outcome.retryable) pending.current = null;
      if (!outcome.ok) {
        toast({ title: 'Party slips not printed', description: outcome.message, variant: 'destructive' });
        return;
      }
      const now = outcome.answer.slips;
      setSlips(now);
      const kitchen = outcome.answer.printed.find((r) => r.station === 'kitchen') ?? null;
      const bar = outcome.answer.printed.find((r) => r.station === 'bar') ?? null;
      toast({
        title: 'Print party slips now',
        description: `Kitchen slip: ${partySlipWords(kitchen, now.station, 'kitchen')} · Bar slip: ${partySlipWords(bar, now.station, 'bar')}`,
      });
    } finally {
      setBusy(false);
    }
  };

  return <PartySlipsBlock slips={slips} busy={busy} cancelled={cancelled} onPrint={() => void print()} />;
}

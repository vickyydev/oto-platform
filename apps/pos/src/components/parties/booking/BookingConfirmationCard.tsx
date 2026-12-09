import { useEffect, useState } from 'react';
import { MessageCircle } from 'lucide-react';
import type { PartyConfirmationRecord } from '@oto/shared';
import { Button } from '@/components/ui/button';
import { BookingConfirmationWindow } from './BookingConfirmationWindow';
import { partyConfirmationApi } from './confirmationApi';

const timeOf = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

/**
 * SCRUM-1200 — the booking confirmation's line on the party page and after a
 * booking is saved: "Confirmation sent" with its time once one went, and the
 * button that opens the check-then-send window (again, as often as needed).
 */
export function BookingConfirmationCard({ eventId, branchId }: { eventId: string; branchId: string | null }) {
  const [open, setOpen] = useState(false);
  const [last, setLast] = useState<PartyConfirmationRecord | null>(null);

  useEffect(() => {
    if (!branchId) return;
    let live = true;
    partyConfirmationApi
      .preview(eventId, branchId)
      .then((p) => live && setLast(p.lastSent))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [eventId, branchId]);

  if (!branchId) return null;
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 text-sm" data-testid="booking-confirmation">
      {last && (
        <span className={last.accepted ? 'text-emerald-500 font-medium' : 'text-amber-500 font-medium'}>
          {last.accepted ? 'Confirmation sent' : 'Confirmation not delivered yet'} · {timeOf(last.at)}
          {last.byName ? ` · ${last.byName}` : ''}
        </span>
      )}
      <Button size="sm" variant="outline" className="h-8 gap-1.5" onClick={() => setOpen(true)}>
        <MessageCircle className="w-4 h-4" />
        {last ? 'Send again' : 'Send confirmation'}
      </Button>
      <BookingConfirmationWindow open={open} onOpenChange={setOpen} eventId={eventId} branchId={branchId} onSent={setLast} />
    </div>
  );
}

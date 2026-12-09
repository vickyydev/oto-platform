import type { ReactNode } from 'react';
import { Cake } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { eventsToday } from '@/api/events';
import { birthdaySale } from './birthdaySaleStore';

/**
 * SCRUM-1200 — the "Birthday Sale" door on the till's first screen, beside
 * Redeem Booking. The till does not ask for the phone first: the booking asks
 * for it before Save.
 *
 * The booking is a flow INSIDE THE TILL (`BirthdaySaleFlow`), in the till's
 * own frame, not a window over it: the door opens it on today, or comes back
 * to the booking being made at this till (`birthdaySaleStore`), and the till
 * page draws it in place of its steps until it is Done or discarded.
 *
 * SCRUM-1203 — the reception start screen draws its own door (`trigger`).
 */
export function BirthdaySaleDoor({ trigger }: { trigger?: (open: () => void) => ReactNode } = {}) {
  const open = () => birthdaySale.open(eventsToday());
  return (
    <>
      {trigger ? trigger(open) : (
        <Button
          variant="outline"
          size="lg"
          className="h-16 px-6 flex items-center gap-2 border-primary/40 text-primary hover:bg-primary/5 hover:text-primary"
          onClick={open}
          data-testid="birthday-sale-door"
        >
          <Cake className="w-5 h-5" />
          Birthday Sale
        </Button>
      )}
    </>
  );
}

import { Suspense, lazy, useState, type ReactNode } from 'react';
import { Cake } from 'lucide-react';
import { Button } from '@/components/ui/button';

// Loaded on the first press: the first screen imports nothing of the booking.
const BirthdaySaleHost = lazy(() => import('./BirthdaySaleHost'));

/**
 * SCRUM-1200 — the "Birthday Sale" door on the till's first screen, beside
 * Redeem Booking. The till does not ask for the phone first: the booking flow
 * asks for it before Save. Its own component so the first screen keeps no
 * state of its own; the flow is loaded and mounted only once the door is
 * pressed.
 *
 * SCRUM-1203 — the reception start screen draws its own door (`trigger`);
 * closing the flow returns to the screen it was opened from.
 */
export function BirthdaySaleDoor({ trigger }: { trigger?: (open: () => void) => ReactNode } = {}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {trigger ? trigger(() => setOpen(true)) : (
        <Button
          variant="outline"
          size="lg"
          className="h-16 px-6 flex items-center gap-2 border-primary/40 text-primary hover:bg-primary/5 hover:text-primary"
          onClick={() => setOpen(true)}
          data-testid="birthday-sale-door"
        >
          <Cake className="w-5 h-5" />
          Birthday Sale
        </Button>
      )}
      {open && (
        <Suspense fallback={null}>
          <BirthdaySaleHost onClose={() => setOpen(false)} />
        </Suspense>
      )}
    </>
  );
}

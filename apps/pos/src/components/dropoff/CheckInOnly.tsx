import { useEffect, type ReactNode } from 'react';
import { useLocation } from 'wouter';
import { useOperator } from '@/auth/OperatorContext';
import { seesCheckIn } from '@/lib/checkInAccess';

/**
 * SCRUM-1213 — the Check-in board is for managers (`seesCheckIn`). An account
 * without it that opens `/drop-off` directly (a bookmark, a typed address, an
 * old link) is sent back to Tickets; nothing of the board is drawn on the way.
 * Selling a Drop-Off or Nanny stay at the till does not pass through here.
 */
export function CheckInOnly({ children }: { children: ReactNode }) {
  const { operator } = useOperator();
  const [, navigate] = useLocation();
  const allowed = seesCheckIn(operator);
  useEffect(() => {
    if (operator && !allowed) navigate('/', { replace: true });
  }, [operator, allowed, navigate]);
  return allowed ? <>{children}</> : null;
}

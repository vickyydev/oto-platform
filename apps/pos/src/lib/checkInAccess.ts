import type { Operator } from '@/types';

/**
 * SCRUM-1213 — WHO SEES THE CHECK-IN BOARD.
 *
 * The owner's answer of 10 December: the Check-in tab is hidden for
 * reception; admins and managers check children in and out on their own
 * accounts. "Manager" is the till's existing flag (`operator.role`, set in
 * `auth/OperatorContext.tsx` from the account's admin permissions), so no new
 * permission is read here and the platform's own guards are unchanged.
 *
 * Used by the tablet tabs, the phone till's navigation, every link or button
 * that leads to `/drop-off`, and the `/drop-off` page itself. Selling a
 * Drop-Off or Nanny stay at the till does not read it.
 */
export function seesCheckIn(operator: Pick<Operator, 'role'> | null | undefined): boolean {
  return operator?.role === 'manager';
}

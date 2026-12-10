import { pickupNoticeLine, type PickupNoticeStatus } from '@/api/posMessages';
import type { CheckIn } from '@/types';

/**
 * SCRUM-733 — the pickup notice on a child's card: whether the board offers
 * one, and the line that says one was sent, so a second member of staff
 * sees it was done.
 */

/** A child the board offers a pickup notice for: in Drop-Off or Nanny care now, not released. */
export function offersPickupNotice(c: Pick<CheckIn, 'status' | 'serviceType' | 'checkedOutAt'>): boolean {
  return c.status === 'in_park' && !c.checkedOutAt && (c.serviceType === 'drop_off' || c.serviceType === 'nanny');
}

const clock = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

/** "Pickup notice sent 14:05 · Please collect", in the tone of its state. */
export function PickupNoticeLine({ status }: { status: PickupNoticeStatus }) {
  const tone = status.state === 'not_sent' ? 'text-red-500' : status.state === 'no_report' ? 'text-muted-foreground' : 'text-emerald-500';
  return <span className={`text-xs font-semibold ${tone}`}>{pickupNoticeLine(status, clock)}</span>;
}

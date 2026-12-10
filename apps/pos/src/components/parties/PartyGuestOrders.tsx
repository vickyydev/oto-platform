import { Users, Watch } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { PARTY_CARD } from './partyLayout';
import { satangText } from '@/lib/bahtText';
import type { PartyBooking } from '@/types';
import type { PartyGuestOrderView } from '@oto/shared';

/**
 * SCRUM-1200 (wave 2) — THE GUESTS' OWN ORDERS, APART FROM THE PARTY BILL.
 *
 * When the host chose "each guest pays", a guest's food order is a normal sale
 * paid at the counter with their party wristband. It is recorded under the
 * party and listed here with its time, total and paid state, and their sum. It
 * is never on the party bill and never in its settlement. Below, the orders
 * that went on the party bill from a party wristband, with the band that
 * ordered each.
 */

const STATE_WORDS: Record<PartyGuestOrderView['state'], string> = {
  paid: 'Paid',
  open: 'Not paid yet',
  voided: 'Voided',
  refunded: 'Refunded',
};

const STATE_TINT: Record<PartyGuestOrderView['state'], string> = {
  paid: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  open: 'bg-amber-500/15 text-amber-800 dark:text-amber-200',
  voided: 'bg-foreground/10 text-muted-foreground',
  refunded: 'bg-foreground/10 text-muted-foreground',
};

const clock = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

export function PartyGuestOrders({ party }: { party: PartyBooking }) {
  const orders = party.guestOrders ?? [];
  const bandCharges = party.bandCharges ?? [];
  if (orders.length === 0 && bandCharges.length === 0) return null;
  const paidSum = orders.filter((o) => o.state === 'paid').reduce((sum, o) => sum + o.totalSatang, 0);
  return (
    <Card className={PARTY_CARD} data-testid="party-guest-orders">
      {orders.length > 0 && (
        <div>
          <div className="flex items-center gap-2 mb-1 text-sm font-bold">
            <Users className="w-4 h-4 text-primary" />
            Guests&apos; own orders
          </div>
          <p className="text-xs text-muted-foreground mb-3">
            Paid by the guests at the counter. Not on the party bill.
          </p>
          <div className="space-y-2 text-sm">
            {orders.map((o) => (
              <div key={o.id} className="flex items-center justify-between gap-3 rounded-[10px] bg-background px-2.5 py-2">
                <div className="min-w-0">
                  <div className="font-medium truncate">{o.bandLabel ?? 'Party wristband'}</div>
                  <div className="text-xs text-muted-foreground">
                    {clock(o.orderedAt)}
                    {o.receiptNumber ? ` · Receipt ${o.receiptNumber}` : ''}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className={`rounded px-2 py-0.5 text-xs font-medium ${STATE_TINT[o.state]}`}>{STATE_WORDS[o.state]}</span>
                  <span className="tabular-nums font-semibold">฿{satangText(o.totalSatang)}</span>
                </div>
              </div>
            ))}
          </div>
          <div className="mt-3 flex items-center justify-between rounded-lg bg-emerald-500/10 px-3 py-2 text-sm font-semibold">
            <span>Paid by guests</span>
            <span className="tabular-nums">฿{satangText(paidSum)}</span>
          </div>
        </div>
      )}
      {bandCharges.length > 0 && (
        <div className={orders.length > 0 ? 'mt-5' : ''}>
          <div className="flex items-center gap-2 mb-1 text-sm font-bold">
            <Watch className="w-4 h-4 text-primary" />
            Party bill orders by wristband
          </div>
          <p className="text-xs text-muted-foreground mb-3">On the party bill; the wristband that ordered each one.</p>
          <div className="space-y-1.5 text-sm">
            {bandCharges.map((c) => (
              <div key={c.chargeId} className="flex items-center justify-between gap-3">
                <span className="truncate">
                  <span className="text-muted-foreground">{clock(c.chargedAt)}</span> · {c.bandLabel}
                </span>
                <span className="tabular-nums shrink-0">+฿{satangText(c.totalSatang)}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </Card>
  );
}

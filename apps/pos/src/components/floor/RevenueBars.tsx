import { Card } from '@/components/ui/card';
import { FloorRevenueBucket } from '@/types';
import { groupedBahtText } from '@/lib/bahtText';
import { cn } from '@/lib/utils';

const BAR_COLOR: Record<FloorRevenueBucket['key'], string> = {
  tickets: 'bg-sky-500',
  fnb: 'bg-amber-500',
  merch: 'bg-rose-500',
  parties: 'bg-fuchsia-500',
  dropoff: 'bg-emerald-500',
};

/**
 * Revenue split as horizontal bars (Tickets / F&B / Parties / Drop-off), each
 * showing the ฿ amount and its share of net revenue. Bars are sized relative to
 * the largest bucket so the busiest category is obvious at a glance.
 */
export function RevenueBars({
  buckets,
  look,
}: {
  buckets: FloorRevenueBucket[];
  /** SCRUM-1236 — the iPad's Today as the owner's design draws it; the phone keeps its own. */
  look?: 'till';
}) {
  const total = buckets.reduce((a, b) => a + b.amountTHB, 0);
  const max = Math.max(1, ...buckets.map((b) => b.amountTHB));
  const till = look === 'till';

  return (
    <Card className={till ? 'rounded-[14px] bg-card shadow-none px-4 py-3.5' : 'p-5 bg-card/50'}>
      <div className={till ? 'text-[13px] font-bold mb-4' : 'text-sm font-medium text-muted-foreground mb-4'}>Revenue split</div>
      <div className={till ? 'space-y-3.5' : 'space-y-4'}>
        {buckets.map((b) => {
          const pct = total > 0 ? Math.round((b.amountTHB / total) * 100) : 0;
          const width = `${(b.amountTHB / max) * 100}%`;
          return (
            <div key={b.key}>
              <div className={cn('flex items-baseline justify-between', till ? 'mb-1' : 'mb-1.5')}>
                <span className={till ? 'text-[13px] font-semibold' : 'text-sm font-medium'}>{b.label}</span>
                <span className={till ? 'text-[13px] tabular-nums' : 'text-sm tabular-nums'}>
                  <span className={till ? 'font-bold' : 'font-semibold'}>฿{groupedBahtText(b.amountTHB)}</span>
                  <span className="text-muted-foreground ml-2">{pct}%</span>
                </span>
              </div>
              <div className={cn('rounded-full bg-muted overflow-hidden', till ? 'h-2' : 'h-2.5')}>
                <div
                  className={`h-full rounded-full ${BAR_COLOR[b.key]} transition-all`}
                  style={{ width }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

import { useEffect } from 'react';
import { Card } from '@/components/ui/card';
import { StatCard } from '@/components/floor/StatCard';
import { RevenueBars } from '@/components/floor/RevenueBars';
import { PerformanceFreshness } from '@/components/floor/PerformanceFreshness';
import {
  useDropOffInPark,
  usePerformance,
  type PerformanceScope,
  type PerformanceState,
} from '@/components/floor/usePerformance';
import type { FloorReport } from '@/types';
import { Banknote, Users, PartyPopper, Baby, Ticket } from 'lucide-react';
import { groupedBahtText } from '@/lib/bahtText';
import { cn } from '@/lib/utils';

/**
 * Performance tab of the "Today" section: a small, glanceable per-day snapshot for any
 * logged-in operator — revenue, guests, the revenue split, and live ops. Not an
 * analytics dashboard. (Date/branch are owned by the Today section, not this tab.)
 *
 * S2-15b round 3: the figures are the platform's rolled-up day for the section's date
 * and branch (`usePerformance`), the same on every till and phone, instead of this
 * browser's copy of the sales (`getFloorReport`). `scope` reads every branch this
 * account may add up (analytics:read there, round 6), summed on the platform;
 * `onReadable` tells the section which branches those are, so it offers "All branches"
 * only to somebody with more than one.
 */
export function PerformanceTab({
  date,
  branch,
  isToday,
  scope = 'branch',
  onReadable,
}: {
  date: string;
  branch: string;
  isToday: boolean;
  scope?: PerformanceScope;
  onReadable?: (readable: PerformanceState['readable']) => void;
}) {
  const performance = usePerformance(date, branch, scope, isToday);
  // S2-13 round 2: the drop-off children in the park now are the platform's
  // check-ins, not the mock store's — live, not date-bound, as the card says.
  const dropOffInPark = useDropOffInPark(performance.branchIds);
  const { readable } = performance;
  useEffect(() => {
    onReadable?.(readable);
  }, [onReadable, readable]);
  return <PerformanceView performance={performance} dropOffInPark={dropOffInPark} isToday={isToday} />;
}

/**
 * What the drawn tab needs of `usePerformance`. `today` and `businessDayStart`
 * (the branch's trading day in progress, from the platform) let the freshness
 * line tell an update from earlier today from one left over from an earlier
 * day; without them, the date shown is taken as today when `isToday` says so.
 */
export type PerformanceViewState = Pick<PerformanceState, 'report' | 'provisional' | 'updatedAt' | 'timezone' | 'error'> &
  Partial<Pick<PerformanceState, 'today' | 'businessDayStart'>>;

/** The tab as drawn, from figures already read. */
export function PerformanceView({
  performance,
  dropOffInPark,
  isToday,
}: {
  performance: PerformanceViewState;
  dropOffInPark: number | null;
  isToday: boolean;
}) {
  const { report, error } = performance;
  if (!report) {
    return (
      <Card className={TILL_CARD}>
        <p role="status" className={error ? 'text-sm text-amber-600' : 'text-sm text-muted-foreground'}>
          {error ? `The figures could not be read from the platform — ${error}` : 'Loading Performance…'}
        </p>
      </Card>
    );
  }
  return (
    <div className="flex flex-col gap-2.5">
      <PerformanceFreshness
        provisional={performance.provisional}
        updatedAt={performance.updatedAt}
        timezone={performance.timezone}
        today={performance.today ?? (isToday ? report.date : null)}
        dayStart={performance.businessDayStart ?? null}
        className={performance.provisional ? 'text-amber-800 dark:text-amber-300' : undefined}
      />
      <PerformanceFigures report={report} dropOffInPark={dropOffInPark} isToday={isToday} />
    </div>
  );
}

/** SCRUM-1236 — a card of the Today tab as the owner's design draws it. */
const TILL_CARD = 'rounded-[14px] bg-card shadow-none px-4 py-3.5';

function PerformanceFigures({
  report,
  dropOffInPark,
  isToday,
}: {
  report: FloorReport;
  dropOffInPark: number | null;
  isToday: boolean;
}) {
  const { guests, ticketMix } = report;
  const totalGuests = guests.kids + guests.adults;
  const hasTicketMix = ticketMix.oneHour + ticketMix.twoHour + ticketMix.fullDay > 0;

  // SCRUM-1236 — the four figures in one row, the split and the ticket mix side by side
  // under them (the owner's design); two to a row, one under another, where the
  // screen is narrower than an iPad mini held sideways.
  return (
    <div className="flex flex-col gap-2.5">
      {/* Headline: revenue + guests, then live operations */}
      <div className="grid grid-cols-2 @3xl/today:grid-cols-4 gap-2.5">
        <StatCard
          look="till"
          size="lg"
          icon={<Banknote className="w-5 h-5" />}
          label="Revenue"
          value={`฿${groupedBahtText(report.netRevenueTHB)}`}
          sub={
            <span>
              {report.txnCount} {report.txnCount === 1 ? 'transaction' : 'transactions'}
              {report.creditPaidTHB > 0 && (
                <> · excl. ฿{groupedBahtText(report.creditPaidTHB)} paid via credit</>
              )}
            </span>
          }
        />
        <StatCard
          look="till"
          icon={<Users className="w-5 h-5" />}
          label="Guests checked in"
          value={totalGuests.toLocaleString('en-US')}
          sub={`${guests.kids} kids · ${guests.adults} adults`}
        />
        <StatCard
          look="till"
          icon={<PartyPopper className="w-5 h-5" />}
          label={isToday ? 'Parties today' : 'Parties'}
          value={report.partiesToday.toLocaleString('en-US')}
          sub={report.partiesToday === 0 ? 'None booked' : 'Booked for this day'}
        />
        <StatCard
          look="till"
          icon={<Baby className="w-5 h-5" />}
          label="Drop-off kids in park"
          value={dropOffInPark === null ? '—' : dropOffInPark.toLocaleString('en-US')}
          sub="In the park right now"
        />
      </div>

      <div
        className={cn(
          'grid gap-2.5 items-start',
          hasTicketMix && '@3xl/today:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]',
        )}
      >
        {/* Revenue split */}
        <RevenueBars buckets={report.revenueSplit} look="till" />

        {/* Ticket mix (optional) */}
        {hasTicketMix && (
          <Card className={TILL_CARD}>
            <div className="flex items-center gap-2 text-[13px] font-bold mb-3">
              <Ticket className="w-4 h-4 text-primary" />
              Ticket mix
              <span className="font-medium text-muted-foreground">· guests by play length</span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {[
                { label: '1 hour', value: ticketMix.oneHour },
                { label: '2 hours', value: ticketMix.twoHour },
                { label: 'Full day', value: ticketMix.fullDay },
              ].map((m) => (
                <div key={m.label} className="rounded-[12px] bg-background px-2 py-3.5 text-center">
                  <div className="text-3xl font-extrabold tabular-nums">{m.value}</div>
                  <div className="text-xs text-muted-foreground mt-1">{m.label}</div>
                </div>
              ))}
            </div>
          </Card>
        )}
      </div>

      {report.netRevenueTHB === 0 && report.txnCount === 0 && (
        <p className="text-center text-muted-foreground mt-2">
          No sales recorded for {isToday ? 'today' : 'this day'} yet.
        </p>
      )}
    </div>
  );
}

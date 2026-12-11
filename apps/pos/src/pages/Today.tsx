import { useCallback, useEffect, useState } from 'react';
import { StationHeader } from '@/components/shared/StationHeader';
import { DateField } from '@/components/shared/DateField';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { PerformanceTab } from '@/components/floor/PerformanceTab';
import { PerformanceScopePicker } from '@/components/floor/PerformanceScopePicker';
import type { PerformanceScope, PerformanceState } from '@/components/floor/usePerformance';
import { EndOfDayTab } from '@/components/eod/EndOfDayTab';
import { useBranch } from '@/branch/BranchContext';
import { LineChart, Calculator } from 'lucide-react';
import { branchTradingDate, serverTradingDate } from '@/lib/pricingMode';

// S2-15a — the day the picker opens on is the branch's BUSINESS date (its trading day,
// `business_day_start` in its timezone), the date the End of Day is recorded under:
// the platform's answer for today when the till has one, else this device's clock
// placed on the branch's calendar. Not a UTC slice, which put 00:00-07:00 in Thailand
// on the wrong day.
const todayKey = (): string => serverTradingDate() ?? branchTradingDate();

type TodayTab = 'performance' | 'eod';

/** SCRUM-1236 — the two tabs as one pill switch, the top row's look. */
const TAB_TRIGGER =
  'h-11 gap-1.5 rounded-full px-3.5 text-[13px] font-semibold text-muted-foreground data-[state=active]:bg-card data-[state=active]:font-bold data-[state=active]:text-foreground data-[state=active]:shadow-sm';

/**
 * "Today" — one section, two tabs over the SAME selected day + branch:
 *   • Performance — the glanceable floor report (default).
 *   • End of Day  — the full reconciliation + Close Day.
 * The date picker and branch live here at the section level so both tabs always read
 * the same day; each tab reads its own view from the platform (one rolled-up day for
 * Performance, one End of Day record).
 *
 * S2-15b round 3 — UI ADDITION: beside the date, a Branch choice of this branch or
 * "All branches", offered on Performance only and only to somebody who may add up more
 * than one branch (the platform says which: analytics:read there, round 6). End of Day
 * stays one branch's.
 *
 * SCRUM-1236 — AS THE OWNER'S DESIGN DRAWS IT: the title and the branch on the
 * left of one row, the tab switch, the Branch choice and the Date on its right;
 * under it the tab fills the rest of the screen. Performance scrolls as one when
 * it does not fit; End of Day scrolls its cards and keeps Close Day in view.
 */
export default function Today({ initialTab = 'performance' }: { initialTab?: TodayTab }) {
  const { branch } = useBranch();
  const [date, setDate] = useState<string>(todayKey());
  const [tab, setTab] = useState<TodayTab>(initialTab);
  const [scope, setScope] = useState<PerformanceScope>('branch');
  const [readable, setReadable] = useState<PerformanceState['readable']>([]);
  const onReadable = useCallback((list: PerformanceState['readable']) => setReadable(list), []);
  const isToday = date === todayKey();
  const canPickAll = readable.length > 1;
  // Somebody who can no longer read more than one branch is back on their own.
  useEffect(() => {
    if (!canPickAll) setScope('branch');
  }, [canPickAll]);
  const allBranches = tab === 'performance' && scope === 'all';

  return (
    <div className="h-[100dvh] w-full flex flex-col bg-background text-foreground overflow-hidden">
      <StationHeader active="today" />

      <Tabs
        value={tab}
        onValueChange={(v) => setTab(v as TodayTab)}
        className="@container/today flex-1 min-h-0 flex flex-col gap-2.5 px-5 pt-3.5 pb-4"
      >
        {/* Section header: title + branch, then the tabs, the branch choice and the shared date */}
        <div className="shrink-0 flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0 flex flex-col gap-0.5">
            <h1 className="text-2xl font-extrabold leading-tight">Today</h1>
            <p className="text-[13px] text-muted-foreground truncate">{allBranches ? 'All branches' : branch.name}</p>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <TabsList className="h-auto gap-0.5 rounded-full bg-muted p-0.5">
              <TabsTrigger value="performance" className={TAB_TRIGGER}>
                <LineChart className="w-4 h-4" />
                Performance
              </TabsTrigger>
              <TabsTrigger value="eod" className={TAB_TRIGGER}>
                <Calculator className="w-4 h-4" />
                End of Day
              </TabsTrigger>
            </TabsList>
            {tab === 'performance' && canPickAll && (
              <PerformanceScopePicker branchName={branch.name} scope={scope} onScope={setScope} inline />
            )}
            <label className="flex items-center text-sm text-muted-foreground">
              <span className="sr-only">Date</span>
              {/* SCRUM-1219 — the till's own field, in Gregorian years on an iPad set to the Buddhist calendar. */}
              <DateField
                value={date}
                max={todayKey()}
                onChange={(next) => setDate(next || todayKey())}
                ariaLabel="Date"
                className="h-11 w-44 rounded-[12px] bg-card border border-border px-3.5 text-sm font-semibold text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
              />
            </label>
          </div>
        </div>

        <TabsContent value="performance" className="mt-0 flex-1 min-h-0 overflow-y-auto data-[state=inactive]:hidden">
          <PerformanceTab
            date={date}
            branch={branch.id}
            isToday={isToday}
            scope={canPickAll ? scope : 'branch'}
            onReadable={onReadable}
          />
        </TabsContent>
        <TabsContent value="eod" className="mt-0 flex-1 min-h-0 flex flex-col data-[state=inactive]:hidden">
          <EndOfDayTab date={date} branch={branch.id} />
        </TabsContent>
      </Tabs>
    </div>
  );
}

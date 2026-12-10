import { useMemo } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, Loader2 } from 'lucide-react';
import { addDaysToIsoDate, type EventCalendarItem } from '@oto/shared';
import { Button } from '@/components/ui/button';
import { CALENDAR_DAYS, calendarGridOf, calendarLineOf, dayHeadingOf, itemsByDate } from './partyCalendarDays';

const LABEL_TEXT = {
  pending_deposit: 'text-amber-500',
  confirmed: 'text-emerald-500',
} as const;

const MAX_LINES = 3;

export interface PartyCalendarProps {
  /** The first of the 30 days shown. */
  windowStart: string;
  onWindowStartChange: (date: string) => void;
  /** The branch's trading day. */
  today: string;
  selected: string | null;
  onSelect: (date: string) => void;
  /** Every day of the grid with its rate, as the calendar read answers it. */
  days: { date: string; rateMode: 'weekday' | 'weekend' }[];
  /** The rows to draw, already narrowed by the caller (a filter, parties only). */
  events: readonly EventCalendarItem[];
  loaded: boolean;
  error: string | null;
  /** A day that may not be chosen is drawn dimmed (a past day, for a booking). */
  isPickable?: (date: string) => boolean;
  /** "party" / "parties", or "event" / "events". */
  noun?: [string, string];
  /**
   * SCRUM-1236 — the booking's date picker as the counter iPad draws it: 42px
   * days with a dot for each party (up to three), the price legend beside the
   * 30-day buttons. The same days, choices and rows; each day's party lines
   * are read out to a screen reader, and the chosen day's parties are listed
   * in full beside it by the caller.
   */
  compact?: boolean;
}

/**
 * SCRUM-1200 — THE 30-DAY CALENDAR, the booking's first step and the Events
 * tab's opening view: week rows from Monday, today marked, each day with its
 * weekday or weekend price, how many it has and each in one short line (start
 * time, package, kids and adults, "Pending deposit" or "Confirmed"). The
 * previous and the next 30 days are a press away. Cancelled rows are never
 * drawn. Picking a day is the caller's: it shows that day in full beside it.
 */
export function PartyCalendar({
  windowStart,
  onWindowStartChange,
  today,
  selected,
  onSelect,
  days,
  events,
  loaded,
  error,
  isPickable,
  noun = ['party', 'parties'],
  compact = false,
}: PartyCalendarProps) {
  const grid = useMemo(() => calendarGridOf(windowStart), [windowStart]);
  const byDate = useMemo(() => itemsByDate(events), [events]);
  const rateOf = useMemo(() => new Map(days.map((d) => [d.date, d.rateMode])), [days]);

  if (compact) {
    const nav = 'w-9 h-9 shrink-0 rounded-[10px] border bg-card flex items-center justify-center hover:bg-muted';
    return (
      <section className="shrink-0 flex flex-col gap-1.5 compact:gap-1" aria-label="Pick a date" data-testid="party-calendar">
        <div className="flex items-center justify-between gap-2 h-9">
          {/* SCRUM-1236 — on the small screen the days' buttons keep their width and the legend folds
              to two lines beside them (with "Today" shown it ran under the buttons at 900 wide). */}
          <div className="flex items-center gap-1.5 min-w-0 compact:shrink-0">
            <button
              type="button"
              className={nav}
              onClick={() => onWindowStartChange(addDaysToIsoDate(windowStart, -CALENDAR_DAYS))}
              aria-label="Previous 30 days"
              data-testid="calendar-previous"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <h3 className="mx-1 text-[15px] font-bold tabular-nums whitespace-nowrap text-center">
              {dayHeadingOf(grid.first)} – {dayHeadingOf(grid.last)}
            </h3>
            <button
              type="button"
              className={nav}
              onClick={() => onWindowStartChange(addDaysToIsoDate(windowStart, CALENDAR_DAYS))}
              aria-label="Next 30 days"
              data-testid="calendar-next"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
            {windowStart !== today && (
              <button
                type="button"
                className="h-9 px-3 ml-1 shrink-0 rounded-[10px] border bg-card text-[13px] font-semibold hover:bg-muted"
                onClick={() => onWindowStartChange(today)}
              >
                Today
              </button>
            )}
            {!loaded && <Loader2 className="w-4 h-4 shrink-0 animate-spin text-muted-foreground" />}
          </div>
          <div className="flex items-center gap-2.5 text-xs text-muted-foreground whitespace-nowrap compact:min-w-0 compact:flex-wrap compact:justify-end compact:gap-y-0 compact:leading-4">
            <span className="flex items-center gap-1.5">
              <span aria-hidden="true" className="w-3 h-3 rounded border border-sky-500/30 bg-sky-500/10" /> Weekday price
            </span>
            <span className="flex items-center gap-1.5">
              <span aria-hidden="true" className="w-3 h-3 rounded border border-violet-500/30 bg-violet-500/10" /> Weekend price
            </span>
            <span className="flex items-center gap-1.5">
              <span aria-hidden="true" className="w-[5px] h-[5px] rounded-full bg-sky-700" /> 1 {noun[0]}
            </span>
          </div>
        </div>
        {error && <p className="text-sm text-destructive">{error}</p>}
        <div className="grid grid-cols-7 gap-1 pt-0.5 compact:pt-0 text-center text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
          {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
            <span key={d}>{d}</span>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-1">
          {grid.weeks.flat().map((date) => {
            const inWindow = date >= grid.first && date <= grid.last;
            const pickable = isPickable ? isPickable(date) : true;
            const rows = byDate.get(date) ?? [];
            const rate = rateOf.get(date);
            const isSelected = date === selected;
            const isToday = date === today;
            const tint = isSelected
              ? 'bg-primary text-primary-foreground font-bold'
              : !pickable
                ? 'bg-transparent text-muted-foreground/70'
                : rate === 'weekend'
                  ? 'bg-violet-500/10 hover:bg-violet-500/20'
                  : rate === 'weekday'
                    ? 'bg-sky-500/10 hover:bg-sky-500/20'
                    : 'bg-card hover:bg-muted';
            const dot = isSelected ? 'bg-primary-foreground' : rate === 'weekend' ? 'bg-violet-600' : 'bg-sky-700';
            return (
              <button
                key={date}
                type="button"
                disabled={!pickable}
                aria-pressed={isSelected}
                // What the dots stand for, read out: the count and each party's line, as the full cell wrote them.
                aria-label={[
                  dayHeadingOf(date),
                  isToday ? 'today' : null,
                  rows.length > 0 ? `${rows.length} ${rows.length === 1 ? noun[0] : noun[1]}: ${rows.slice(0, MAX_LINES).map(calendarLineOf).join('; ')}` : null,
                  rows.length > MAX_LINES ? `+${rows.length - MAX_LINES} more` : null,
                ]
                  .filter(Boolean)
                  .join(', ')}
                onClick={() => onSelect(date)}
                data-testid={`calendar-day-${date}`}
                className={`h-[42px] [@media(max-height:759px)]:h-9 min-w-0 rounded-[10px] px-1.5 flex items-center justify-center gap-1.5 text-sm font-semibold tabular-nums whitespace-nowrap transition-colors ${tint} ${
                  isToday ? 'ring-2 ring-primary ring-offset-2 ring-offset-background' : ''
                } ${pickable && !inWindow ? 'opacity-45' : ''}`}
              >
                <span>{Number(date.slice(8, 10)) === 1 || date === grid.from ? dayHeadingOf(date).replace(/^\w+ /, '') : Number(date.slice(8, 10))}</span>
                {rows.length > 0 && (
                  <span aria-hidden="true" className="flex gap-[3px]">
                    {rows.slice(0, MAX_LINES).map((row) => (
                      <span key={`${row.id}-${row.date}`} className={`w-[5px] h-[5px] rounded-full ${dot}`} />
                    ))}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </section>
    );
  }

  return (
    <div className="flex flex-col min-h-0" data-testid="party-calendar">
      <div className="shrink-0 mb-3 flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="icon"
            className="h-10 w-10"
            onClick={() => onWindowStartChange(addDaysToIsoDate(windowStart, -CALENDAR_DAYS))}
            aria-label="Previous 30 days"
            data-testid="calendar-previous"
          >
            <ChevronLeft className="w-5 h-5" />
          </Button>
          <div className="flex items-center gap-2 px-3 h-10 rounded-lg bg-muted justify-center min-w-[240px]">
            <CalendarDays className="w-4 h-4 text-muted-foreground" />
            <span className="font-semibold tabular-nums">
              {dayHeadingOf(grid.first)} – {dayHeadingOf(grid.last)}
            </span>
          </div>
          <Button
            variant="outline"
            size="icon"
            className="h-10 w-10"
            onClick={() => onWindowStartChange(addDaysToIsoDate(windowStart, CALENDAR_DAYS))}
            aria-label="Next 30 days"
            data-testid="calendar-next"
          >
            <ChevronRight className="w-5 h-5" />
          </Button>
          {windowStart !== today && (
            <Button variant="ghost" className="h-10" onClick={() => onWindowStartChange(today)}>
              Today
            </Button>
          )}
        </div>
        <div className="flex items-center gap-3 text-xs text-muted-foreground">
          {!loaded && <Loader2 className="w-4 h-4 animate-spin" />}
          <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-sky-500/30" /> Weekday price</span>
          <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-violet-500/30" /> Weekend price</span>
        </div>
      </div>
      {error && <p className="shrink-0 mb-2 text-sm text-destructive">{error}</p>}

      <div className="grid grid-cols-7 gap-1 text-[11px] font-bold uppercase tracking-wide text-muted-foreground mb-1 shrink-0">
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
          <div key={d} className="px-1">{d}</div>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-1 auto-rows-fr">
        {grid.weeks.flat().map((date) => {
          const inWindow = date >= grid.first && date <= grid.last;
          const pickable = isPickable ? isPickable(date) : true;
          const rows = byDate.get(date) ?? [];
          const rate = rateOf.get(date);
          const isSelected = date === selected;
          const isToday = date === today;
          return (
            <button
              key={date}
              type="button"
              disabled={!pickable}
              onClick={() => onSelect(date)}
              data-testid={`calendar-day-${date}`}
              className={`min-h-[92px] min-w-0 rounded-lg border p-1.5 text-left flex flex-col gap-0.5 transition-colors ${
                isSelected ? 'border-primary ring-2 ring-primary/40' : 'hover:border-primary/50'
              } ${rate === 'weekend' ? 'bg-violet-500/10' : rate === 'weekday' ? 'bg-sky-500/5' : 'bg-card/50'} ${
                !inWindow || !pickable ? 'opacity-45' : ''
              }`}
            >
              {/* SCRUM-1200 — under 1280 wide (an iPad mini held sideways) a day is
                  some 80px: "Today" or "9 Nov" and the rate ran into each other and
                  out of the day, so the rate goes under them when both do not fit. */}
              <div className="flex items-center justify-between gap-1 max-xl:flex-wrap">
                <span
                  className={`text-xs font-bold tabular-nums max-xl:whitespace-nowrap ${
                    isToday ? 'rounded-full bg-primary text-primary-foreground px-1.5' : ''
                  }`}
                >
                  {isToday ? 'Today' : Number(date.slice(8, 10)) === 1 || date === grid.from ? dayHeadingOf(date).replace(/^\w+ /, '') : Number(date.slice(8, 10))}
                </span>
                {rate && (
                  <span className={`text-[9px] font-bold uppercase ${rate === 'weekend' ? 'text-violet-400' : 'text-sky-400'}`}>
                    {rate === 'weekend' ? 'Weekend' : 'Weekday'}
                  </span>
                )}
              </div>
              {rows.length > 0 && (
                <span className="text-[10px] font-semibold text-muted-foreground">
                  {rows.length} {rows.length === 1 ? noun[0] : noun[1]}
                </span>
              )}
              {rows.slice(0, MAX_LINES).map((row) => (
                <span
                  key={`${row.id}-${row.date}`}
                  className={`block truncate text-[10px] leading-tight ${row.label ? LABEL_TEXT[row.label] : 'text-foreground/80'}`}
                  title={calendarLineOf(row)}
                >
                  {calendarLineOf(row)}
                </span>
              ))}
              {rows.length > MAX_LINES && (
                <span className="text-[10px] text-muted-foreground">+{rows.length - MAX_LINES} more</span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

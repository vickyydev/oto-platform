import { useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';

/**
 * SCRUM-1219 — THE TILL'S OWN DATE FIELD, ALWAYS IN GREGORIAN YEARS.
 *
 * The counter's iPads are set to the Buddhist calendar, and a native
 * `<input type="date">` is drawn by the device: the tier window's document
 * expiry read "December 2570 BE". The value it saved was the ordinary ISO date;
 * only what staff saw was wrong, and a page cannot change the calendar of a
 * native picker. So the till's staff screens use this field instead: a button
 * showing the date ("10 Dec 2026") that opens a month of days to press.
 *
 * It takes and gives the same `yyyy-mm-dd` string the native input did, with
 * `min` and `max` the same way, and it never asks the device to name a month
 * or count a year: the month names are its own and the arithmetic is UTC
 * calendar arithmetic, so every device shows the same Gregorian dates.
 *
 * Reused before written: ChildDobPicker is a child's age → month → day flow,
 * not a calendar with bounds, and components/ui/calendar has never been drawn
 * in this app. Days are 40-pixel presses; the month opens beside the field in
 * a popover, so it fits an iPad mini held sideways and is not cut off by a
 * window that scrolls.
 */

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** The look of the till's plain `Input`, for a caller that passes no look of its own. */
export const DATE_FIELD_INPUT_LOOK =
  'h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-base shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring md:text-sm';

export interface CalendarDay {
  year: number;
  /** 1 to 12. */
  month: number;
  day: number;
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** A `yyyy-mm-dd` string as its day, or null for an empty or impossible one. */
export function parseIsoDate(value: string | null | undefined): CalendarDay | null {
  const match = value ? ISO_DATE.exec(value) : null;
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) return null;
  return { year, month, day };
}

export function toIsoDate({ year, month, day }: CalendarDay): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** "10 Dec 2026": the year as the Gregorian calendar counts it, whatever the device is set to. */
export function formatDateLabel(value: string): string {
  const day = parseIsoDate(value);
  if (!day) return value;
  return `${day.day} ${MONTHS[day.month - 1]!.slice(0, 3)} ${day.year}`;
}

/** Today on this device's clock, as `yyyy-mm-dd`. `getFullYear` is Gregorian on every device. */
function todayIso(): string {
  const now = new Date();
  return toIsoDate({ year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate() });
}

type MonthView = { year: number; month: number };

const monthIndex = ({ year, month }: MonthView) => year * 12 + (month - 1);
const monthOf = (index: number): MonthView => ({ year: Math.floor(index / 12), month: (index % 12) + 1 });

/** A month to show, kept between the months of `min` and `max`. */
function clampView(view: MonthView, min?: string, max?: string): MonthView {
  const low = parseIsoDate(min);
  const high = parseIsoDate(max);
  let index = monthIndex(view);
  if (low) index = Math.max(index, monthIndex(low));
  if (high) index = Math.min(index, monthIndex(high));
  return monthOf(index);
}

/** The month a field opens on: the chosen day's, else today's, inside its bounds. */
export function openingMonth(value: string, min?: string, max?: string): MonthView {
  const from = parseIsoDate(value) ?? parseIsoDate(todayIso())!;
  return clampView({ year: from.year, month: from.month }, min, max);
}

/** The month's days in weeks from Sunday, with blanks before the first. */
export function monthCells({ year, month }: MonthView): (number | null)[] {
  const lead = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  const days = Array.from({ length: daysInMonth(year, month) }, (_, index) => index + 1);
  return [...Array.from({ length: lead }, () => null), ...days];
}

interface DateFieldProps {
  /** `yyyy-mm-dd`, or '' for none: what `<input type="date">` held. */
  value: string;
  /** `yyyy-mm-dd` when a day is pressed; '' when cleared. */
  onChange: (next: string) => void;
  min?: string;
  max?: string;
  id?: string;
  ariaLabel?: string;
  placeholder?: string;
  disabled?: boolean;
  readOnly?: boolean;
  /** Offers Clear, for a date that may be left empty. */
  clearable?: boolean;
  /** The field's own look, as the native input it replaces had it; left out, the plain `Input`'s. */
  className?: string;
  /** The calendar sign at the field's end; off where the field already draws one. */
  icon?: boolean;
  testId?: string;
}

const NAV = 'flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-foreground transition-colors hover:bg-muted disabled:opacity-30 disabled:hover:bg-transparent';
const SELECT = 'h-10 rounded-lg border border-input bg-background px-2 text-base font-semibold text-foreground focus:outline-none focus:ring-2 focus:ring-ring';

export function DateField({ value, onChange, min, max, id, ariaLabel, placeholder = 'Choose a date', disabled = false,
  readOnly = false, clearable = false, className, icon = true, testId }: DateFieldProps) {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<MonthView>(() => openingMonth(value, min, max));
  const locked = disabled || readOnly;
  const chosen = parseIsoDate(value) ? value : '';
  const today = todayIso();

  const openChange = (next: boolean) => {
    if (next && locked) return;
    if (next) setView(openingMonth(value, min, max));
    setOpen(next);
  };
  const moveTo = (next: MonthView) => setView(clampView(next, min, max));
  const choose = (iso: string) => {
    onChange(iso);
    setOpen(false);
  };

  const lowView = parseIsoDate(min);
  const highView = parseIsoDate(max);
  const atLow = lowView !== null && monthIndex(view) <= monthIndex(lowView);
  const atHigh = highView !== null && monthIndex(view) >= monthIndex(highView);
  const thisYear = parseIsoDate(today)!.year;
  const chosenYear = parseIsoDate(chosen)?.year ?? thisYear;
  const firstYear = lowView?.year ?? Math.min(view.year, thisYear, chosenYear) - 10;
  const lastYear = highView?.year ?? Math.max(view.year, thisYear, chosenYear) + 10;
  const years = Array.from({ length: lastYear - firstYear + 1 }, (_, index) => firstYear + index);

  return (
    <Popover open={open} onOpenChange={openChange}>
      <PopoverTrigger asChild>
        <button
          type="button"
          id={id}
          aria-label={ariaLabel}
          disabled={locked}
          data-testid={testId}
          data-value={chosen}
          className={cn('inline-flex items-center gap-2 text-left disabled:cursor-not-allowed disabled:opacity-50', className ?? DATE_FIELD_INPUT_LOOK)}
        >
          <span className={cn('min-w-0 flex-1 truncate tabular-nums', !chosen && 'text-muted-foreground')}>
            {chosen ? formatDateLabel(chosen) : placeholder}
          </span>
          {icon && <CalendarDays className="h-4 w-4 shrink-0 opacity-60" aria-hidden />}
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" collisionPadding={8} className="w-auto p-3" data-testid={testId ? `${testId}-calendar` : undefined}>
        <div className="mb-2 flex items-center gap-1.5">
          <button type="button" className={NAV} aria-label="Previous month" disabled={atLow}
            onClick={() => moveTo(monthOf(monthIndex(view) - 1))}>
            <ChevronLeft className="h-5 w-5" />
          </button>
          <select aria-label="Month" className={cn(SELECT, 'flex-1')} value={view.month}
            onChange={(event) => moveTo({ year: view.year, month: Number(event.target.value) })}>
            {MONTHS.map((name, index) => <option key={name} value={index + 1}>{name}</option>)}
          </select>
          <select aria-label="Year" className={SELECT} value={view.year}
            onChange={(event) => moveTo({ year: Number(event.target.value), month: view.month })}>
            {years.map((year) => <option key={year} value={year}>{year}</option>)}
          </select>
          <button type="button" className={NAV} aria-label="Next month" disabled={atHigh}
            onClick={() => moveTo(monthOf(monthIndex(view) + 1))}>
            <ChevronRight className="h-5 w-5" />
          </button>
        </div>
        <div className="grid grid-cols-7 gap-1" role="group" aria-label={`${MONTHS[view.month - 1]} ${view.year}`}>
          {WEEKDAYS.map((name) => (
            <div key={name} className="flex h-6 items-center justify-center text-xs font-medium text-muted-foreground" aria-hidden>
              {name.slice(0, 2)}
            </div>
          ))}
          {monthCells(view).map((day, index) => {
            if (day === null) return <div key={`blank-${index}`} aria-hidden />;
            const iso = toIsoDate({ year: view.year, month: view.month, day });
            const outside = (lowView !== null && iso < toIsoDate(lowView)) || (highView !== null && iso > toIsoDate(highView));
            const selected = iso === chosen;
            const weekday = WEEKDAYS[index % 7]!;
            return (
              <button
                key={iso}
                type="button"
                data-date={iso}
                disabled={outside}
                aria-pressed={selected}
                aria-label={`${weekday} ${day} ${MONTHS[view.month - 1]} ${view.year}`}
                onClick={() => choose(iso)}
                className={cn(
                  'h-10 w-10 rounded-lg text-base tabular-nums transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:bg-transparent',
                  selected && 'bg-primary font-bold text-primary-foreground hover:bg-primary',
                  !selected && iso === today && 'font-semibold ring-1 ring-inset ring-primary/60',
                )}
              >
                {day}
              </button>
            );
          })}
        </div>
        {clearable && chosen && (
          <div className="mt-2 flex justify-end">
            <button type="button" onClick={() => choose('')}
              className="h-10 rounded-lg px-3 text-sm font-semibold text-muted-foreground hover:bg-muted hover:text-foreground">
              Clear
            </button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}

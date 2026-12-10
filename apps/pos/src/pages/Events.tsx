import { useMemo, useState } from 'react';
import { useLocation, useSearch } from 'wouter';
import { StationHeader } from '@/components/shared/StationHeader';
import { EventType, PartyBooking } from '@/types';
import { PARTY_BOOKING_LABEL_WORDS, addDaysToIsoDate } from '@oto/shared';
import { eventsToday, useEventCalendar, useEventsForDate } from '@/api/events';
import { useBranch } from '@/branch/BranchContext';
import { PARTY_STATUS_LABELS } from '@/lib/party';
import { partyListFigure, usePartyPlannedQuote } from '@/lib/partySettlementBill';
import { useStation } from '@/station/StationContext';
import { FNB_STATION_NO_TICKETS, isFnbStation } from '@/lib/fnbStation';
import { toast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ScrollArea } from '@/components/ui/scroll-area';
import { PartyDetail } from '@/components/parties/PartyDetail';
import { EventAttendeeList } from '@/components/parties/EventAttendeeList';
import { birthdaySale } from '@/components/parties/booking/birthdaySaleStore';
import { PartyCalendar } from '@/components/parties/calendar/PartyCalendar';
import { calendarGridOf } from '@/components/parties/calendar/partyCalendarDays';
import {
  Plus,
  PartyPopper,
  ChevronRight,
  ChevronLeft,
  CalendarDays,
  MapPin,
  Users,
  Tent,
  Sparkles,
} from 'lucide-react';
import { bahtText } from '@/lib/bahtText';

type TypeFilter = 'all' | EventType;

const TYPE_BADGE_STYLE: Record<EventType, string> = {
  party: 'bg-violet-500/15 text-violet-400',
  camp: 'bg-emerald-500/15 text-emerald-400',
  event: 'bg-sky-500/15 text-sky-400',
};
const TYPE_LABEL: Record<EventType, string> = {
  party: 'Party',
  camp: 'Camp',
  event: 'Event',
};

const STATUS_STYLE: Record<PartyBooking['status'], string> = {
  upcoming: 'bg-sky-500/15 text-sky-400',
  in_progress: 'bg-emerald-500/15 text-emerald-400',
  completed: 'bg-muted text-muted-foreground',
  cancelled: 'bg-destructive/15 text-destructive',
};

/** SCRUM-1200 — the derived booking label: amber while no deposit is paid. */
export const BOOKING_LABEL_STYLE: Record<NonNullable<PartyBooking['bookingLabel']>, string> = {
  pending_deposit: 'bg-amber-500/15 text-amber-500',
  confirmed: 'bg-emerald-500/15 text-emerald-500',
};

// S2-20 E1 — the branch's trading day, not the UTC date (plan §4): between
// midnight and 07:00 in Bangkok the UTC date is still yesterday.
const todayISO = () => eventsToday();

// Calendar arithmetic with no timezone in it. The prototype's local-midnight
// round trip through `toISOString` lands on the previous day east of UTC, so
// "next day" never moved in Bangkok.
const shiftDate = (iso: string, days: number) => addDaysToIsoDate(iso, days);

const fmtDate = (iso: string) =>
  new Date(iso + 'T00:00:00').toLocaleDateString('en-GB', {
    weekday: 'long',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });

const TYPE_FILTERS: { value: TypeFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'party', label: 'Parties' },
  { value: 'camp', label: 'Camps' },
  { value: 'event', label: 'Events' },
];

/**
 * SCRUM-936 — A PARTY ROW'S FIGURE: the bill its page shows, priced as its
 * page prices it (`usePartyPlannedQuote`, the platform's Settle party
 * preview), so the row never reads Paid while the page reads Outstanding. No
 * figure while that price is being read.
 */
export function PartyRowFigure({ party }: { party: PartyBooking }) {
  const { station } = useStation();
  const figure = partyListFigure(party, usePartyPlannedQuote(party, station?.stationId ?? null));
  if (!figure) return null;
  return figure.kind === 'owed' ? (
    <span className="text-right">
      <span className="block text-[10px] uppercase tracking-wide text-muted-foreground">
        Outstanding
      </span>
      <span className="block text-lg font-bold tabular-nums text-amber-400">
        ฿{bahtText(figure.amount)}
      </span>
    </span>
  ) : (
    <span className="text-xs font-semibold text-emerald-400">Paid</span>
  );
}

export default function Events() {
  const search = useSearch();
  const surface: 'till' | 'fnb' = search.includes('surface=fnb') ? 'fnb' : 'till';
  const { branch } = useBranch();
  const { station } = useStation();

  // SCRUM-1200 — a booking made on the till's first screen opens here on its own date.
  const [date, setDate] = useState(() => {
    const asked = new URLSearchParams(search).get('date');
    return asked && /^\d{4}-\d{2}-\d{2}$/.test(asked) ? asked : todayISO();
  });
  // SCRUM-889 — the till's "Party settlement open" card opens the party it settles.
  const [selectedId, setSelectedId] = useState<string | null>(() => new URLSearchParams(search).get('party'));
  // SCRUM-1200 — "Take deposit now" after a booking: the party's deposit window opens with its page.
  const [depositFor, setDepositFor] = useState<string | null>(() => {
    const params = new URLSearchParams(search);
    return params.get('deposit') === '1' ? params.get('party') : null;
  });
  const [, navigate] = useLocation();
  // SCRUM-1200 — the tab opens on the 30-day calendar; a day picked (or a link to a day or a party) shows that day's list.
  const [view, setView] = useState<'calendar' | 'day'>(() => {
    const params = new URLSearchParams(search);
    return params.get('date') || params.get('party') ? 'day' : 'calendar';
  });
  const [windowStart, setWindowStart] = useState(() => todayISO());
  /**
   * SCRUM-1200 — "New booking": the birthday booking opens INSIDE THE TILL
   * (`BirthdaySaleFlow`), on the day chosen here (today for a day gone by).
   */
  const newBooking = () => {
    // SCRUM-1239 — the booking opens in the Tickets screen, which an F&B station does not have.
    if (isFnbStation(station)) {
      toast({ title: 'New booking', description: FNB_STATION_NO_TICKETS, variant: 'destructive' });
      return;
    }
    const today = todayISO();
    birthdaySale.open(view === 'day' && date >= today ? date : today);
    navigate('/');
  };
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
  const [version, setVersion] = useState(0);

  // `GET /events` for the day (S2-20 E1); `version` is bumped by onChanged to read it again after a change.
  const { events: allEvents, loaded, error } = useEventsForDate(branch.id, date, version);
  const events = useMemo(
    () => (typeFilter === 'all' ? allEvents : allEvents.filter((e) => e.type === typeFilter)),
    [allEvents, typeFilter],
  );
  const selected = selectedId ? allEvents.find((e) => e.id === selectedId) ?? null : null;
  const isToday = date === todayISO();
  const grid = useMemo(() => calendarGridOf(windowStart), [windowStart]);
  const calendar = useEventCalendar(branch.id, grid.from, grid.to, version);
  const calendarRows = useMemo(
    () => (typeFilter === 'all' ? calendar.events : calendar.events.filter((e) => e.type === typeFilter)),
    [calendar.events, typeFilter],
  );

  // The Party / Camp / Event filter, the same on the calendar and on a day's list.
  const typeFilterBar = (
    <div className="shrink-0 mb-4 flex items-center gap-2">
      {TYPE_FILTERS.map((f) => (
        <Button
          key={f.value}
          variant={typeFilter === f.value ? 'default' : 'outline'}
          size="sm"
          className="h-8"
          onClick={() => setTypeFilter(f.value)}
        >
          {f.label}
        </Button>
      ))}
    </div>
  );

  return (
    <div className="h-[100dvh] w-full flex flex-col bg-background text-foreground overflow-hidden">
      <StationHeader active="parties" />

      {/* SCRUM-1236 — a party's page and its Edit form sit in the design page's frame: 14px above, 20px round. */}
      <div className={`flex-1 min-h-0 ${selected?.type === 'party' ? 'px-5 pt-3.5 pb-5' : 'p-6'}`}>
        <div className="mx-auto h-full max-w-5xl flex flex-col min-h-0">
          {selected ? (
            selected.type === 'party' ? (
              <PartyDetail
                party={selected as unknown as PartyBooking}
                surface={surface}
                onBack={() => setSelectedId(null)}
                onChanged={() => setVersion((v) => v + 1)}
                startWithDeposit={depositFor === selected.id}
                onDepositStarted={() => setDepositFor(null)}
              />
            ) : (
              <EventAttendeeList
                event={selected}
                onBack={() => setSelectedId(null)}
              />
            )
          ) : view === 'calendar' ? (
            <>
              <div className="shrink-0 mb-4 flex items-center justify-between gap-3 flex-wrap">
                {typeFilterBar}
                <Button className="h-10 gap-2" onClick={newBooking} data-testid="events-new-booking">
                  <Plus className="w-4 h-4" />
                  New booking
                </Button>
              </div>
              <ScrollArea className="flex-1 -mx-1 px-1">
                <PartyCalendar
                  windowStart={windowStart}
                  onWindowStartChange={setWindowStart}
                  today={todayISO()}
                  selected={null}
                  onSelect={(day) => {
                    setDate(day);
                    setView('day');
                  }}
                  days={calendar.days}
                  events={calendarRows}
                  loaded={calendar.loaded}
                  error={calendar.error}
                  noun={typeFilter === 'party' ? ['party', 'parties'] : ['event', 'events']}
                />
              </ScrollArea>
            </>
          ) : (
            <>
              {/* Date navigator */}
              <div className="shrink-0 mb-4 flex items-center justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="icon"
                    className="h-10 w-10"
                    onClick={() => setDate((d) => shiftDate(d, -1))}
                    aria-label="Previous day"
                  >
                    <ChevronLeft className="w-5 h-5" />
                  </Button>
                  <div className="flex items-center gap-2 px-3 h-10 rounded-lg bg-muted min-w-[260px] justify-center">
                    <CalendarDays className="w-4 h-4 text-muted-foreground" />
                    <span className="font-semibold">{fmtDate(date)}</span>
                  </div>
                  <Button
                    variant="outline"
                    size="icon"
                    className="h-10 w-10"
                    onClick={() => setDate((d) => shiftDate(d, 1))}
                    aria-label="Next day"
                  >
                    <ChevronRight className="w-5 h-5" />
                  </Button>
                  {!isToday && (
                    <Button variant="ghost" className="h-10" onClick={() => setDate(todayISO())}>
                      Today
                    </Button>
                  )}
                  <Button variant="outline" className="h-10 gap-2" onClick={() => setView('calendar')} data-testid="events-calendar-view">
                    <CalendarDays className="w-4 h-4" />
                    30 days
                  </Button>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-sm text-muted-foreground">
                    {allEvents.length} {allEvents.length === 1 ? 'event' : 'events'}
                  </span>
                  {/* SCRUM-1200 — book a birthday party from the Events tab. */}
                  <Button className="h-10 gap-2" onClick={newBooking} data-testid="events-new-booking">
                    <Plus className="w-4 h-4" />
                    New booking
                  </Button>
                </div>
              </div>

              {typeFilterBar}

              {events.length === 0 ? (
                // Nothing until the first answer for the day is in, so an
                // empty day is never claimed before it is known; a refused
                // read says why in the same place.
                loaded ? (
                  <div className="flex-1 flex flex-col items-center justify-center text-center text-muted-foreground">
                    <PartyPopper className="w-12 h-12 mb-3 opacity-40" />
                    <p>{error ?? 'No events booked for this day.'}</p>
                  </div>
                ) : (
                  <div className="flex-1" />
                )
              ) : (
                <ScrollArea className="flex-1 -mx-1 px-1">
                  <div className="space-y-2">
                    {events.map((ev) => {
                      const isParty = ev.type === 'party';
                      const attendeeCount = ev.attendees?.length ?? 0;

                      return (
                        <button
                          key={ev.id}
                          type="button"
                          onClick={() => setSelectedId(ev.id)}
                          className="w-full text-left"
                        >
                          <Card className="p-4 flex items-center gap-4 bg-card/50 hover:bg-card transition-colors">
                            {/* Time */}
                            <div className="flex flex-col items-center justify-center w-16 shrink-0">
                              <span className="text-lg font-black tabular-nums leading-none">
                                {ev.startTime}
                              </span>
                              <span className="text-xs text-muted-foreground mt-0.5">{ev.endTime}</span>
                            </div>

                            {/* Info */}
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2 font-bold flex-wrap">
                                <span className="truncate">{ev.title}</span>
                                <span
                                  className={`text-[10px] font-bold uppercase tracking-wide rounded-full px-2 py-0.5 ${TYPE_BADGE_STYLE[ev.type]}`}
                                >
                                  {TYPE_LABEL[ev.type]}
                                </span>
                                <span
                                  className={`text-[10px] font-bold uppercase tracking-wide rounded-full px-2 py-0.5 ${STATUS_STYLE[ev.status]}`}
                                >
                                  {PARTY_STATUS_LABELS[ev.status]}
                                </span>
                                {isParty && (ev as unknown as PartyBooking).bookingLabel && (
                                  <span
                                    className={`text-[10px] font-bold uppercase tracking-wide rounded-full px-2 py-0.5 ${BOOKING_LABEL_STYLE[(ev as unknown as PartyBooking).bookingLabel!]}`}
                                    data-testid="party-booking-label"
                                  >
                                    {PARTY_BOOKING_LABEL_WORDS[(ev as unknown as PartyBooking).bookingLabel!]}
                                  </span>
                                )}
                                {isParty && (ev as unknown as PartyBooking).bookingNumber && (
                                  <span className="text-[10px] font-semibold text-muted-foreground tabular-nums">
                                    {(ev as unknown as PartyBooking).bookingNumber}
                                  </span>
                                )}
                              </div>
                              <div className="text-xs text-muted-foreground flex items-center gap-3 flex-wrap mt-0.5">
                                {isParty && ev.childName && (
                                  <span>
                                    {ev.childName}
                                    {ev.kidAge ? ` · ${ev.kidAge} yrs` : ''}
                                  </span>
                                )}
                                {!isParty && ev.dateRange && (
                                  <span className="flex items-center gap-1">
                                    <CalendarDays className="w-3 h-3" />
                                    {ev.dateRange.start} – {ev.dateRange.end}
                                  </span>
                                )}
                                <span className="flex items-center gap-1">
                                  <MapPin className="w-3 h-3" />
                                  {ev.location}
                                </span>
                                <span className="flex items-center gap-1">
                                  <Users className="w-3 h-3" />
                                  {isParty
                                    ? `${ev.expectedKids} kids · ${ev.expectedAdults} adults`
                                    : `${attendeeCount} registered`}
                                </span>
                              </div>
                            </div>

                            {/* Right side */}
                            <div className="flex items-center gap-3 shrink-0">
                              {/* SCRUM-936 — the bill the party page shows: never Paid while it is owed. */}
                              {isParty ? (
                                <PartyRowFigure party={ev as unknown as PartyBooking} />
                              ) : (
                                <span className="text-xs text-muted-foreground">
                                  {ev.type === 'camp' ? (
                                    <Tent className="w-4 h-4" />
                                  ) : (
                                    <Sparkles className="w-4 h-4" />
                                  )}
                                </span>
                              )}
                              <ChevronRight className="w-5 h-5 text-muted-foreground" />
                            </div>
                          </Card>
                        </button>
                      );
                    })}
                  </div>
                </ScrollArea>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

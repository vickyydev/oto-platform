import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ArrowLeft, ArrowRight, Cake, Check, Loader2, PartyPopper, PiggyBank, ShieldAlert, X } from 'lucide-react';
import {
  PARTY_BOOKING_LABEL_WORDS,
  PARTY_BOOKING_REFUSALS,
  PartySlotOverlapSchema,
  partyBookingLabelOf,
  type PartySlotOverlap,
} from '@oto/shared';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { ApiError, NetworkError } from '@/api/client';
import { ApprovalRequestDialog } from '@/components/approvals/ApprovalRequestDialog';
import { apiBranchIdForSlug } from '@/api/catalogBridge';
import { eventsToday, useEventCalendar } from '@/api/events';
import { useBranch } from '@/branch/BranchContext';
import { useOperator } from '@/auth/OperatorContext';
import { useStation } from '@/station/StationContext';
import { satangText } from '@/lib/bahtText';
import { QuantityStepper } from '@/components/shared/QuantityStepper';
import { getEnabledPaymentMethods } from '@/lib/payments';
import { partyDepositMethodWords } from '@/api/parties';
import { PartyCalendar } from '../calendar/PartyCalendar';
import { calendarGridOf, dayHeadingOf, guestsLineOf, itemsByDate } from '../calendar/partyCalendarDays';
import { partyBookingApi } from './bookingApi';
import { BookingConfirmationCard } from './BookingConfirmationCard';
import { BirthdayDepositStep, depositProblemOf } from './BirthdayDepositStep';
import { BirthdayOrderPanel } from './BirthdayOrderPanel';
import {
  bookingBodyOf,
  bookingDraftProblems,
  bookingEndTimeOf,
  bookingSummaryOf,
  BOOKING_NOTE_HINT,
  countShown,
  needsManagerApproval,
  overlappingPartiesOf,
  whenProblems,
  type BookingDraft,
  type BookingField,
} from './bookingDraft';
import {
  birthdaySale,
  birthdaySaleHasEntries,
  newDepositState,
  type BirthdaySaleState,
  type BirthdaySaleStep,
  type PartySlotApprovalAsk,
} from './birthdaySaleStore';
import { chosenPackageOf, rateModeOfSale } from './useBirthdayDisplay';
import { CustomPartyBuilder } from './custom/CustomPartyBuilder';
import { useCustomPartyProgrammes } from './custom/useCustomPartyProgrammes';
import {
  customBuildOf,
  customDraftProblemOf,
  customDraftSummaryOf,
  customOfSale,
  customSummaryLinesOf,
  programmeLimitsOf,
  programmeWordsOf,
  withPriceListFigure,
  withProgrammeExtras,
  type CustomPartyDraft,
} from './custom/customPartyDraft';

const STEPS: { key: Exclude<BirthdaySaleStep, 'booked'>; label: string }[] = [
  { key: 'when', label: 'Date and time' },
  { key: 'package', label: 'Package' },
  { key: 'host', label: 'Host and guests' },
  { key: 'summary', label: 'Summary' },
];

/** SCRUM-1200 — a Custom Party's steps: "Build the party" between Package and Host and guests. */
const CUSTOM_STEPS: typeof STEPS = [STEPS[0]!, STEPS[1]!, { key: 'build', label: 'Build the party' }, STEPS[2]!, STEPS[3]!];

const LABEL_STYLE = {
  pending_deposit: 'bg-amber-500/15 text-amber-500',
  confirmed: 'bg-emerald-500/15 text-emerald-500',
} as const;

const SLOT_WARNING = 'Three parties are already booked at this time. A manager must approve a fourth.';

/** The start times offered as buttons: every half hour from 09:00 to 19:30. Any other time is typed. */
const START_TIMES = Array.from({ length: 22 }, (_, i) => `${String(9 + Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`);

const fmtDate = (iso: string) => dayHeadingOf(iso, true);

/**
 * SCRUM-1200 — "BIRTHDAY SALE" INSIDE THE TILL: a birthday party booked in
 * the till's own frame, step by step as tickets are sold, with the booking so
 * far and its price always beside the steps (`BirthdayOrderPanel`). Nothing
 * of the booking's logic changed from the window it replaces: the same two
 * calls (`partyBookingApi`), the same checks before each step and before Save
 * (`bookingDraft.ts`), the same fourth-party approval, the same deposit
 * rules. The booking itself is kept outside the screen (`birthdaySaleStore`),
 * so a lock and an unlock come back to it as it was; leaving with something
 * entered asks "Discard this booking?".
 *
 * 1 Date and time — the 30-day calendar of parties; a day picked shows its
 *   parties in full and the start times, a time where three parties already
 *   overlap marked. 2 Package — at the date's price. 3 Host and guests.
 *   4 Summary — Total, Paid, Balance; Save. 5 Booked — the booking number and
 *   label, the deposit taken right here, the confirmation, Done.
 */
export function BirthdaySaleFlow({ sale, onClosed }: { sale: BirthdaySaleState; onClosed?: () => void }) {
  const { branch } = useBranch();
  const { can } = useOperator();
  // SCRUM-1200 — the till it is booked at: the party's kitchen and bar slips go through it.
  const { station } = useStation();
  const mayBook = can('pos:party:book');
  const branchId = apiBranchIdForSlug(branch.id);
  const today = eventsToday();
  const { draft, step } = sale;
  const update = (change: (s: BirthdaySaleState) => BirthdaySaleState) => birthdaySale.update(change);
  const [touched, setTouched] = useState(false);
  const [packagesError, setPackagesError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  // The approval dialog shown over the flow; closing it keeps the request waiting.
  const [approvalOpen, setApprovalOpen] = useState(false);
  const [discardAsk, setDiscardAsk] = useState(false);

  const set = <K extends keyof BookingDraft>(key: K, value: BookingDraft[K]) => {
    update((s) => ({
      ...s,
      draft: { ...s.draft, [key]: value },
      // Another date, time or package is another slot: an approval asked for the old one no longer applies.
      ...(key === 'date' || key === 'startTime' || key === 'packageTemplateId'
        ? { approvalAsk: null, approvedRequestId: null, approvalRefusal: null }
        : {}),
    }));
    if (key === 'date' || key === 'startTime' || key === 'packageTemplateId') setApprovalOpen(false);
  };

  // The calendar: the grid around the 30 days, read in one call; the parties only.
  const grid = useMemo(() => calendarGridOf(sale.windowStart), [sale.windowStart]);
  const calendar = useEventCalendar(branch.id, grid.from, grid.to);
  const calendarParties = useMemo(() => calendar.events.filter((e) => e.type === 'party' && e.status !== 'cancelled'), [calendar.events]);
  // The chosen day stays chosen when the calendar moves to other days: its parties are then read on their own.
  const dayInGrid = draft.date >= grid.from && draft.date <= grid.to;
  const chosenDay = useEventCalendar(branch.id, draft.date, draft.date, 0, !dayInGrid && /^\d{4}-\d{2}-\d{2}$/.test(draft.date));
  const dayRead = dayInGrid ? calendar : chosenDay;
  const dayParties = useMemo(
    () => itemsByDate(dayRead.events.filter((e) => e.type === 'party')).get(draft.date) ?? [],
    [dayRead.events, draft.date],
  );

  // The packages, priced for the chosen date, kept with the booking.
  useEffect(() => {
    if (!branchId || !/^\d{4}-\d{2}-\d{2}$/.test(draft.date) || sale.packagesFor === draft.date) return;
    let live = true;
    setPackagesError(null);
    partyBookingApi
      .packages(branchId, draft.date)
      .then((answer) => {
        if (live) update((s) => (s.draft.date === draft.date ? { ...s, packages: answer, packagesFor: draft.date } : s));
      })
      .catch((err: unknown) => {
        if (!live) return;
        setPackagesError(err instanceof ApiError || err instanceof NetworkError ? err.message : 'The packages could not be read.');
      });
    return () => {
      live = false;
    };
  }, [branchId, draft.date, sale.packagesFor]);

  const packages = sale.packagesFor === draft.date ? sale.packages : null;
  const pkg = chosenPackageOf(sale);
  const rateMode = rateModeOfSale(sale) ?? dayRead.days.find((d) => d.date === draft.date)?.rateMode ?? null;
  const endTime = bookingEndTimeOf(draft.startTime, pkg?.hours ?? null);
  const overlapping = overlappingPartiesOf(dayParties, draft.startTime, endTime);
  const slotFull = needsManagerApproval(overlapping.length);
  const problems = bookingDraftProblems(draft, today);
  const problemOf = (field: BookingField) => (touched ? problems.find((p) => p.field === field)?.message : undefined);
  // SCRUM-1200 — the Custom Party: its own step, its lines as the summary, its counts from the admission lines.
  const isCustom = pkg?.pricingMode === 'custom';
  const custom = customOfSale(sale, pkg);
  const customSummary = custom ? customDraftSummaryOf(custom) : null;
  // SCRUM-1218 — the party's guests: its admission lines' quantities, or (a party with no kids' ticket) the booking's own counts.
  const guestsFromAdmission = !!customSummary?.hasAdmission;
  // SCRUM-1218 — the programmes, read here: the order review changes the kids, and each programme's extra children follow them.
  const programmesRead = useCustomPartyProgrammes(branchId, isCustom);
  const limitOf = useMemo(() => (programmesRead.programmes ? programmeLimitsOf(programmesRead.programmes) : null), [programmesRead.programmes]);
  const setCustom = (next: CustomPartyDraft) => update((s) => ({ ...s, custom: limitOf ? withProgrammeExtras(next, limitOf) : next }));
  const steps = isCustom ? CUSTOM_STEPS : STEPS;
  const summary = bookingSummaryOf(pkg, Math.round(sale.deposit.recordedBaht * 100), custom ? customSummaryLinesOf(custom) : null);
  const { approvalAsk, approvedRequestId, approvalRefusal } = sale;

  const stepProblems = (s: BirthdaySaleStep) => {
    if (s === 'when') return whenProblems(draft, today);
    if (s === 'package') return problems.filter((p) => p.field === 'package');
    if (s === 'build') {
      const problem = customDraftProblemOf(sale.custom);
      return problem ? [{ field: 'package' as const, message: problem }] : [];
    }
    if (s === 'host') return problems.filter((p) => ['kids', 'adults', 'phone'].includes(p.field));
    return problems;
  };
  const goTo = (to: BirthdaySaleStep) => update((s) => ({ ...s, step: to }));
  const next = (to: BirthdaySaleStep) => {
    setTouched(true);
    if (stepProblems(step).length > 0) return;
    setTouched(false);
    goTo(to);
  };

  /**
   * A fourth party at the same time needs a manager's approval (CONTRACT §3.7
   * and §4.4): `ApprovalRequestDialog` opens from `approvalAsk`. Approved, the
   * booking is saved again under the same id with the approval; refused, staff
   * read the manager's note and choose another time.
   */
  const askManagerApproval = (overlap: PartySlotOverlap | null) => {
    const count = overlap?.overlapCount ?? overlapping.length;
    const ask: PartySlotApprovalAsk = {
      subjectLabel: `${fmtDate(draft.date)}, ${draft.startTime}${endTime ? ` to ${endTime}` : ''}${pkg ? `, ${pkg.name}` : ''}`,
      explanation: `${count} parties are already booked at this time. A manager must approve a fourth. Say why it is needed.`,
      payload: {
        eventDate: draft.date,
        startTime: draft.startTime,
        endTime,
        packageTemplateId: draft.packageTemplateId,
        overlapCount: count,
      },
    };
    update((s) => ({ ...s, approvedRequestId: null, approvalRefusal: null, approvalAsk: ask }));
    setApprovalOpen(true);
  };

  const saveBooking = async (approvalRequestId?: string) => {
    setTouched(true);
    if (!branchId || !mayBook || problems.length > 0 || saving) return;
    setSaving(true);
    setSaveError(null);
    try {
      if (isCustom && customDraftProblemOf(sale.custom)) {
        setSaveError(customDraftProblemOf(sale.custom));
        return;
      }
      const answer = await partyBookingApi.book(
        bookingBodyOf(draft, branchId, approvalRequestId, isCustom && sale.custom ? customBuildOf(sale.custom) : null),
        station?.stationId,
      );
      update((s) => ({
        ...s,
        saved: { eventId: answer.eventId, bookingNumber: answer.bookingNumber },
        approvalAsk: null,
        approvedRequestId: null,
        step: 'booked',
      }));
      setApprovalOpen(false);
    } catch (err) {
      if (err instanceof ApiError && err.code === PARTY_BOOKING_REFUSALS.slotNeedsApproval.code) {
        const parsed = PartySlotOverlapSchema.safeParse(err.details);
        askManagerApproval(parsed.success ? parsed.data : null);
      } else if (err instanceof ApiError && err.code === 'CUSTOM_PARTY_PRICE_CHANGED') {
        // The price list moved on: its figure goes on the line, and Save again books at it.
        const d = (err.details ?? {}) as { lineId?: string; unitSatang?: number };
        if (d.lineId && typeof d.unitSatang === 'number') {
          update((s) => (s.custom ? { ...s, custom: withPriceListFigure(s.custom, d.lineId!, d.unitSatang!) } : s));
        }
        setSaveError(`${err.message} The new price is now on the line.`);
      } else if (err instanceof NetworkError) {
        setSaveError(PARTY_BOOKING_REFUSALS.unavailable.message);
      } else {
        setSaveError(err instanceof Error ? err.message : 'The party was not booked.');
      }
    } finally {
      setSaving(false);
    }
  };

  const approvalGiven = (requestId: string) => {
    setApprovalOpen(false);
    update((s) => ({ ...s, approvedRequestId: requestId }));
    void saveBooking(requestId);
  };

  const approvalRefused = (note: string | null) => {
    setApprovalOpen(false);
    update((s) => ({ ...s, approvalAsk: null, approvedRequestId: null, approvalRefusal: { note }, step: 'when' }));
  };

  const close = () => {
    birthdaySale.close();
    onClosed?.();
  };
  /** Leaving: after Save it is Done; with something entered it asks first. */
  const leave = () => {
    if (saving) return;
    if (!sale.saved && birthdaySaleHasEntries(sale)) setDiscardAsk(true);
    else close();
  };

  const stepIndex = steps.findIndex((s) => s.key === step);
  const paidSatang = Math.round(sale.deposit.recordedBaht * 100);
  const bookedLabel = partyBookingLabelOf({ appEventType: 'birthday', appStatus: 'upcoming', depositSatang: paidSatang }) ?? 'pending_deposit';
  // How the deposit window at this till takes a deposit, read from its own methods.
  const depositWords = sale.saved ? partyDepositMethodWords(getEnabledPaymentMethods()) : '';

  return (
    <div className="flex h-full w-full bg-background text-foreground overflow-hidden" data-testid="birthday-sale-flow">
      <div className="flex-1 flex flex-col border-r bg-card/30 min-w-0">
        <div className="flex-1 min-h-0 flex flex-col p-6">
          {/* The flow's heading and step bar, in the till's frame. */}
          <div className="shrink-0 mb-4 flex items-start justify-between gap-4">
            <div className="min-w-0">
              <h2 className="text-3xl font-bold tracking-tight flex items-center gap-3">
                <Cake className="w-7 h-7 text-primary" />
                Birthday Sale
              </h2>
              {step !== 'booked' ? (
                <ol className="mt-3 flex flex-wrap gap-2 text-xs" data-testid="birthday-steps">
                  {steps.map((s, i) => (
                    <li
                      key={s.key}
                      className={`rounded-full px-3 py-1 font-semibold ${
                        i === stepIndex ? 'bg-primary text-primary-foreground' : i < stepIndex ? 'bg-primary/15 text-primary' : 'bg-muted text-muted-foreground'
                      }`}
                    >
                      {i + 1}. {s.label}
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="text-muted-foreground mt-2 text-lg">The party is booked.</p>
              )}
            </div>
            {step !== 'booked' && (
              <Button variant="ghost" className="gap-2 shrink-0" onClick={leave} disabled={saving} data-testid="birthday-leave">
                <X className="w-4 h-4" />
                Cancel booking
              </Button>
            )}
          </div>

          {!branchId && (
            <p className="shrink-0 mb-2 text-sm text-destructive">This till is not linked to a park on the platform, so a party cannot be booked here.</p>
          )}
          {!mayBook && <p className="shrink-0 mb-2 text-sm text-destructive">Booking a party needs the till&apos;s selling access. Ask a manager.</p>}

          {/* The build step's panes scroll on their own (the builder fills this area at every width). */}
          <div className={`flex-1 min-h-0 -mx-2 px-2 ${step === 'build' ? 'overflow-hidden' : 'overflow-y-auto'}`}>
            {step === 'when' && (
              // SCRUM-1218 — from the counter iPad's width (held sideways, 1133) the day's parties and the
              // start times stand beside the calendar, reached without scrolling past it. Narrower (1024)
              // the calendar's day cells need the whole width, and the day panel stays under it.
              <div className="grid gap-4 min-[1100px]:grid-cols-[minmax(0,1fr)_280px] xl:grid-cols-[minmax(0,1fr)_300px]">
                <PartyCalendar
                  windowStart={sale.windowStart}
                  onWindowStartChange={(date) => update((s) => ({ ...s, windowStart: date }))}
                  today={today}
                  selected={draft.date}
                  onSelect={(date) => set('date', date)}
                  days={calendar.days}
                  events={calendarParties}
                  loaded={calendar.loaded}
                  error={calendar.error}
                  isPickable={(date) => date >= today}
                />
                {/* The start times come first, so a day with several parties never pushes them under the fold. */}
                <div className="flex flex-col gap-4" data-testid="birthday-day-panel">
                  <div className="rounded-xl border p-3">
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <span className="font-bold">{fmtDate(draft.date)}</span>
                      {rateMode && (
                        <span className={`text-[10px] font-bold uppercase rounded-full px-2 py-0.5 ${rateMode === 'weekend' ? 'bg-violet-500/15 text-violet-400' : 'bg-sky-500/15 text-sky-400'}`}>
                          {rateMode === 'weekend' ? 'Weekend price' : 'Weekday price'}
                        </span>
                      )}
                    </div>
                    {problemOf('date') && <p className="text-xs text-destructive mb-2">{problemOf('date')}</p>}
                    {!dayRead.loaded ? (
                      <p className="text-sm text-muted-foreground">Reading the day…</p>
                    ) : dayParties.length === 0 ? (
                      <p className="text-sm text-muted-foreground">No parties booked yet.</p>
                    ) : (
                      <ul className="space-y-1.5">
                        {dayParties.map((p) => (
                          <li
                            key={p.id}
                            className={`rounded-lg px-2 py-1.5 text-sm ${overlapping.some((o) => o.id === p.id) ? 'bg-amber-500/10' : 'bg-muted/40'}`}
                            data-testid="birthday-day-party"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="tabular-nums font-semibold">
                                {p.startTime}
                                {p.endTime ? `–${p.endTime}` : ''}
                              </span>
                              {p.label && (
                                <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${LABEL_STYLE[p.label]}`}>
                                  {PARTY_BOOKING_LABEL_WORDS[p.label]}
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-muted-foreground flex flex-wrap gap-x-2">
                              <span className="text-foreground/90">{p.packageName ?? p.title}</span>
                              {guestsLineOf(p) && <span>{guestsLineOf(p)}</span>}
                              {p.bookingNumber && <span className="tabular-nums">{p.bookingNumber}</span>}
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                  <div className="order-first rounded-xl border p-3 space-y-2">
                    <Label htmlFor="booking-time">Start time</Label>
                    <div className="grid grid-cols-4 gap-1.5">
                      {START_TIMES.map((t) => {
                        const full = needsManagerApproval(overlappingPartiesOf(dayParties, t, bookingEndTimeOf(t, pkg?.hours ?? null)).length);
                        return (
                          <Button
                            key={t}
                            type="button"
                            size="sm"
                            variant={draft.startTime === t ? 'default' : 'outline'}
                            className={`h-9 tabular-nums ${full && draft.startTime !== t ? 'border-amber-500/60 text-amber-500' : ''}`}
                            title={full ? SLOT_WARNING : undefined}
                            onClick={() => set('startTime', t)}
                            data-testid={`birthday-time-${t}`}
                          >
                            {t}
                            {full && <AlertTriangle className="w-3 h-3 ml-0.5" />}
                          </Button>
                        );
                      })}
                    </div>
                    <Input
                      id="booking-time"
                      type="time"
                      step={900}
                      value={draft.startTime}
                      onChange={(e) => set('startTime', e.target.value.slice(0, 5))}
                      className="h-11"
                    />
                    {problemOf('startTime') && <p className="text-xs text-destructive">{problemOf('startTime')}</p>}
                  </div>
                  {approvalRefusal && <ApprovalRefusedNote note={approvalRefusal.note} />}
                  {slotFull && <SlotWarning />}
                </div>
              </div>
            )}

            {step === 'package' && (
              <div className="space-y-3 max-w-3xl">
                <p className="text-sm text-muted-foreground">
                  {fmtDate(draft.date)}:{' '}
                  <span className="font-semibold text-foreground">{packages?.rateMode === 'weekend' ? 'Weekend price' : 'Weekday price'}</span>
                </p>
                {packagesError ? (
                  <p className="text-sm text-destructive">{packagesError}</p>
                ) : !packages ? (
                  <p className="text-sm text-muted-foreground flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Reading the packages…</p>
                ) : packages.packages.length === 0 ? (
                  <p className="text-sm text-muted-foreground">The OTO App has no birthday packages for this branch.</p>
                ) : (
                  <div className="grid gap-2 sm:grid-cols-2">
                    {packages.packages.map((p) => (
                      <button
                        key={p.templateId}
                        type="button"
                        onClick={() => set('packageTemplateId', p.templateId)}
                        className={`w-full text-left rounded-xl border p-4 transition-colors ${
                          draft.packageTemplateId === p.templateId ? 'border-primary bg-primary/10' : 'hover:bg-muted/50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-3">
                          <span className="font-bold">{p.name}</span>
                          {/* SCRUM-1200 — a Custom Party has no fixed price or guests: it is priced by the lines built for it. */}
                          <span className="text-lg font-black tabular-nums">{p.pricingMode === 'custom' ? 'Priced per party' : `฿${satangText(p.priceSatang)}`}</span>
                        </div>
                        <div className="text-xs text-muted-foreground mt-1">
                          {[
                            p.kidsIncluded !== null && p.pricingMode !== 'custom' ? `${p.kidsIncluded} kids` : null,
                            p.adultsIncluded !== null && p.pricingMode !== 'custom' ? `${p.adultsIncluded} adults` : null,
                            p.hours ? `${p.hours} hours` : null,
                            p.includedSummary,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </div>
                      </button>
                    ))}
                  </div>
                )}
                {problemOf('package') && <p className="text-xs text-destructive">{problemOf('package')}</p>}
                {slotFull && <SlotWarning />}
              </div>
            )}

            {step === 'build' && (
              // SCRUM-1218 — the party's lines change in the order review on the right; the catalogue takes the width.
              <div className="h-full min-h-0 flex flex-col" data-testid="birthday-build">
                <CustomPartyBuilder
                  draft={sale.custom ?? null}
                  onChange={setCustom}
                  rateMode={rateMode ?? 'weekday'}
                  pkg={pkg}
                  branchId={branchId}
                  showLines={false}
                  programmesRead={programmesRead}
                />
                {touched && customDraftProblemOf(sale.custom) && <p className="shrink-0 text-xs text-destructive mt-2">{customDraftProblemOf(sale.custom)}</p>}
              </div>
            )}

            {step === 'host' && (
              <div className="space-y-4 max-w-3xl">
                <p className="text-sm text-muted-foreground">The family can fill in the host&apos;s details on the customer screen. What they enter shows here.</p>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="booking-host">Host name</Label>
                    <Input id="booking-host" value={draft.hostName} maxLength={200} onChange={(e) => set('hostName', e.target.value)} className="h-12" />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="booking-child">Birthday child</Label>
                    <Input id="booking-child" value={draft.childName} maxLength={200} onChange={(e) => set('childName', e.target.value)} className="h-12" />
                  </div>
                  {/* SCRUM-1218 — a Custom Party's guests change on the order review's Guests row, on the right. */}
                  {!isCustom && (
                  <>
                  <div className="space-y-1.5">
                    {/* SCRUM-1200 — counts are counted, with the ticket step's steppers, never typed as words. */}
                    <Label htmlFor="booking-kids">Kids</Label>
                    <div id="booking-kids">
                      <QuantityStepper value={countShown(draft.kidsText)} onChange={(n) => set('kidsText', n > 0 ? String(n) : '')} max={500} ariaLabel="kid" />
                    </div>
                    {problemOf('kids') && <p className="text-xs text-destructive">{problemOf('kids')}</p>}
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="booking-adults">Adults</Label>
                    <div id="booking-adults">
                      <QuantityStepper value={countShown(draft.adultsText)} onChange={(n) => set('adultsText', n > 0 ? String(n) : '')} max={500} ariaLabel="adult" />
                    </div>
                    {problemOf('adults') && <p className="text-xs text-destructive">{problemOf('adults')}</p>}
                  </div>
                  </>
                  )}
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="booking-phone">Host phone (required)</Label>
                  <Input
                    id="booking-phone"
                    type="tel"
                    inputMode="tel"
                    placeholder="081 234 5678"
                    value={draft.phone}
                    onChange={(e) => set('phone', e.target.value)}
                    className="h-12 text-lg"
                  />
                  {problemOf('phone') && <p className="text-xs text-destructive">{problemOf('phone')}</p>}
                </div>
                {/* SCRUM-1218 — who pays for what guests order is not asked: every booking is stored as the host paying. */}
                <div className="space-y-1.5">
                  <Label htmlFor="booking-note">Note (optional)</Label>
                  <Textarea
                    id="booking-note"
                    rows={2}
                    maxLength={2000}
                    placeholder={BOOKING_NOTE_HINT}
                    value={draft.note}
                    onChange={(e) => set('note', e.target.value)}
                  />
                </div>
              </div>
            )}

            {step === 'summary' && (
              <div className="space-y-4 max-w-3xl">
                <div className="rounded-xl border p-4 space-y-1.5 text-sm">
                  <SummaryRow label="Date" value={`${fmtDate(draft.date)}, ${draft.startTime}${endTime ? ` to ${endTime}` : ''}`} />
                  {draft.childName.trim() && <SummaryRow label="Birthday child" value={draft.childName.trim()} />}
                  {draft.hostName.trim() && <SummaryRow label="Host" value={draft.hostName.trim()} />}
                  <SummaryRow label="Phone" value={draft.phone.trim()} />
                  {customSummary && guestsFromAdmission ? (
                    <SummaryRow label="Guests" value={`${customSummary.kids} kids · ${customSummary.adults} adults`} />
                  ) : (draft.kidsText.trim() || draft.adultsText.trim()) && (
                    <SummaryRow label="Guests" value={`${draft.kidsText.trim() || '0'} kids · ${draft.adultsText.trim() || '0'} adults`} />
                  )}
                </div>
                <div className="rounded-xl border p-4 space-y-1.5">
                  {summary.lines.map((l, i) => (
                    <div key={`${i}:${l.label}`} className="flex items-center justify-between gap-3">
                      <span>{l.label}</span>
                      <span className="tabular-nums">฿{satangText(l.amountSatang)}</span>
                    </div>
                  ))}
                  <div className="flex items-center justify-between font-bold border-t pt-2 mt-2">
                    <span>Total</span>
                    <span className="tabular-nums">฿{satangText(summary.totalSatang)}</span>
                  </div>
                  <div className="flex items-center justify-between text-muted-foreground">
                    <span>Paid</span>
                    <span className="tabular-nums">฿{satangText(summary.paidSatang)}</span>
                  </div>
                  <div className="flex items-center justify-between font-bold text-amber-500">
                    <span>Balance</span>
                    <span className="tabular-nums">฿{satangText(summary.balanceSatang)}</span>
                  </div>
                </div>
                <p className="text-xs text-muted-foreground">
                  Saved without a deposit, the booking reads{' '}
                  <span className={`rounded-full px-2 py-0.5 font-bold ${LABEL_STYLE.pending_deposit}`}>{PARTY_BOOKING_LABEL_WORDS.pending_deposit}</span>{' '}
                  until a deposit is paid.
                </p>
                {approvalRefusal && <ApprovalRefusedNote note={approvalRefusal.note} />}
                {slotFull && !approvalAsk && !approvedRequestId && !approvalRefusal && <SlotWarning />}
                {approvedRequestId && (
                  <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4 text-sm" data-testid="booking-approved">
                    <p className="font-semibold flex items-center gap-2"><Check className="w-4 h-4 text-emerald-500" /> A manager approved this booking</p>
                  </div>
                )}
                {approvalAsk && !approvedRequestId && (
                  <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm space-y-1" data-testid="booking-needs-approval">
                    <p className="font-semibold flex items-center gap-2"><ShieldAlert className="w-4 h-4 text-amber-500" /> A manager must approve this booking</p>
                    <p className="text-muted-foreground">{approvalAsk.explanation}</p>
                    <p className="text-muted-foreground">{approvalAsk.subjectLabel}</p>
                  </div>
                )}
                {saveError && <p className="text-sm text-destructive">{saveError}</p>}
              </div>
            )}

            {step === 'booked' && sale.saved && (
              <div className="flex flex-col items-center text-center py-4 max-w-xl mx-auto gap-1">
                <div className="w-14 h-14 rounded-full bg-emerald-500/15 text-emerald-500 flex items-center justify-center mb-2">
                  <PartyPopper className="w-7 h-7" />
                </div>
                <p className="font-semibold">Party booked</p>
                <p className="text-sm text-muted-foreground mt-1">Booking number</p>
                <p className="text-4xl font-black tabular-nums" data-testid="booking-number">{sale.saved.bookingNumber ?? '—'}</p>
                <p className="text-sm mt-2">
                  <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${LABEL_STYLE[bookedLabel]}`} data-testid="booking-label">
                    {PARTY_BOOKING_LABEL_WORDS[bookedLabel]}
                  </span>
                  {bookedLabel === 'pending_deposit' && <> until a deposit is paid.{depositWords ? ` This till takes a deposit by ${depositWords}.` : ''}</>}
                </p>
                <BookingConfirmationCard eventId={sale.saved.eventId} branchId={branchId} />
                <div className="w-full mt-4">
                  {sale.depositOpen ? (
                    <BirthdayDepositStep
                      eventId={sale.saved.eventId}
                      branchSlug={branch.id}
                      partyTitle={draft.childName.trim() || draft.hostName.trim() || 'Birthday party'}
                      stillToPay={Math.max(0, (summary.totalSatang - paidSatang) / 100)}
                      deposit={sale.deposit}
                      onChange={(next) => update((s) => ({ ...s, deposit: next }))}
                      onUpdate={(change) => update((s) => ({ ...s, deposit: change(s.deposit) }))}
                      onClose={() => update((s) => ({ ...s, depositOpen: false, deposit: { ...newDepositState(), recordedBaht: s.deposit.recordedBaht, lastBaht: s.deposit.lastBaht } }))}
                    />
                  ) : null}
                </div>
              </div>
            )}
          </div>

          {/* The step's own buttons, where the ticket steps keep theirs. */}
          <div className="shrink-0 pt-4 flex items-center justify-end gap-2 flex-wrap">
            {step === 'when' && (
              <Button size="lg" className="h-14 px-8 gap-2" onClick={() => next('package')} data-testid="birthday-next">
                Next <ArrowRight className="w-4 h-4" />
              </Button>
            )}
            {step === 'package' && (
              <>
                <Button size="lg" variant="outline" className="h-14 px-6 gap-2" onClick={() => goTo('when')}><ArrowLeft className="w-4 h-4" /> Back</Button>
                <Button size="lg" className="h-14 px-8 gap-2" disabled={!packages} onClick={() => next(isCustom ? 'build' : 'host')} data-testid="birthday-next">Next <ArrowRight className="w-4 h-4" /></Button>
              </>
            )}
            {step === 'build' && (
              <>
                <Button size="lg" variant="outline" className="h-14 px-6 gap-2" onClick={() => goTo('package')}><ArrowLeft className="w-4 h-4" /> Back</Button>
                <Button size="lg" className="h-14 px-8 gap-2" onClick={() => next('host')} data-testid="birthday-next">Next <ArrowRight className="w-4 h-4" /></Button>
              </>
            )}
            {step === 'host' && (
              <>
                <Button size="lg" variant="outline" className="h-14 px-6 gap-2" onClick={() => goTo(isCustom ? 'build' : 'package')}><ArrowLeft className="w-4 h-4" /> Back</Button>
                <Button size="lg" className="h-14 px-8 gap-2" onClick={() => next('summary')} data-testid="birthday-next">Next <ArrowRight className="w-4 h-4" /></Button>
              </>
            )}
            {step === 'summary' && (
              <>
                <Button size="lg" variant="outline" className="h-14 px-6 gap-2" disabled={saving} onClick={() => goTo('host')}><ArrowLeft className="w-4 h-4" /> Back</Button>
                {approvedRequestId ? (
                  <Button size="lg" className="h-14 px-8 gap-2" disabled={saving || !branchId || !mayBook} onClick={() => void saveBooking(approvedRequestId)}>
                    {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                    {saving ? 'Saving…' : 'Save booking'}
                  </Button>
                ) : approvalAsk ? (
                  <Button size="lg" className="h-14 px-8 gap-2" onClick={() => setApprovalOpen(true)} data-testid="booking-approval-open">
                    <ShieldAlert className="w-4 h-4" /> Manager approval
                  </Button>
                ) : slotFull ? (
                  <Button size="lg" className="h-14 px-8 gap-2" onClick={() => askManagerApproval(null)}>
                    <ShieldAlert className="w-4 h-4" /> Ask a manager to approve
                  </Button>
                ) : (
                  <Button size="lg" className="h-14 px-8 gap-2" disabled={saving || !branchId || !mayBook} onClick={() => void saveBooking()} data-testid="birthday-save">
                    {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                    {saving ? 'Saving…' : 'Save booking'}
                  </Button>
                )}
              </>
            )}
            {step === 'booked' && (
              <>
                {!sale.depositOpen && summary.balanceSatang > 0 && (
                  <Button size="lg" variant="outline" className="h-14 px-6 gap-2" onClick={() => update((s) => ({ ...s, depositOpen: true }))} data-testid="birthday-take-deposit">
                    <PiggyBank className="w-4 h-4" /> Take deposit now
                  </Button>
                )}
                {sale.deposit.stage === 'collect' && sale.deposit.qrIds && (
                  // A QR that cannot be finished (the connection went) never holds the till:
                  // the booking waits with the QR's ids, and Birthday Sale brings it back.
                  <Button size="lg" variant="outline" className="h-14 px-6" onClick={() => birthdaySale.setAside()} data-testid="birthday-leave-qr">
                    Leave the QR for now
                  </Button>
                )}
                {/* Nor while a deposit is typed and its way to pay chosen but not
                    taken: "Take ฿… by …" is the press meant there, and Done
                    would leave the party without it ("Not now" closes it first). */}
                <Button size="lg" className="h-14 px-8" onClick={close} data-testid="birthday-done"
                  disabled={sale.deposit.stage === 'collect' || (sale.depositOpen && sale.deposit.stage === 'form'
                    && depositProblemOf(sale.deposit, Math.max(0, (summary.totalSatang - paidSatang) / 100)) === null)}>Done</Button>
              </>
            )}
          </div>
        </div>
      </div>

      <div className="w-[360px] min-w-0 bg-sidebar flex flex-col p-6 overflow-y-auto">
        <BirthdayOrderPanel
          sale={sale}
          pkg={pkg}
          rateMode={rateMode}
          // SCRUM-1218 — on Build the party each line opens its controls here; on Build and on Host and
          // guests the Guests row opens the kids and adults. Every other step reads it only.
          edit={
            isCustom && (step === 'build' || step === 'host')
              ? {
                  lines: step === 'build',
                  onCustom: setCustom,
                  onCounts: (kidsText, adultsText) => update((s) => ({ ...s, draft: { ...s.draft, kidsText, adultsText } })),
                  wordsOf: (l) => programmeWordsOf(l, limitOf),
                }
              : null
          }
        />
      </div>

      {approvalAsk && branchId && (
        <ApprovalRequestDialog
          open={approvalOpen}
          branchId={branchId}
          requestType="party_fourth_at_time"
          subject={{ type: 'party_slot', id: null, label: approvalAsk.subjectLabel }}
          payload={approvalAsk.payload as unknown as Record<string, unknown>}
          explanation={approvalAsk.explanation}
          onApproved={approvalGiven}
          onRefused={approvalRefused}
          onClose={() => setApprovalOpen(false)}
        />
      )}

      <AlertDialog open={discardAsk} onOpenChange={setDiscardAsk}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Discard this booking?</AlertDialogTitle>
            <AlertDialogDescription>Nothing has been saved yet. What was entered for this party is lost.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep booking</AlertDialogCancel>
            <AlertDialogAction onClick={close} data-testid="birthday-discard">Discard</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function ApprovalRefusedNote({ note }: { note: string | null }) {
  return (
    <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-4 text-sm space-y-1" data-testid="booking-approval-refused">
      <p className="font-semibold flex items-center gap-2"><ShieldAlert className="w-4 h-4 text-red-500" /> A manager refused a fourth party at this time</p>
      {note && <p className="whitespace-pre-wrap break-words">{note}</p>}
      <p className="text-muted-foreground">Choose another time.</p>
    </div>
  );
}

function SummaryRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <span className="text-muted-foreground">{label}</span>
      <span className="text-right font-medium">{value}</span>
    </div>
  );
}

function SlotWarning() {
  return (
    <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm flex items-start gap-2" data-testid="booking-slot-warning">
      <AlertTriangle className="w-4 h-4 text-amber-500 mt-0.5 shrink-0" />
      <span>{SLOT_WARNING}</span>
    </div>
  );
}

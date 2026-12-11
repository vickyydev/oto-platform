import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { AlertTriangle, ArrowLeft, ArrowRight, Cake, Check, Loader2, PartyPopper, Pencil, PiggyBank, ShieldAlert, X } from 'lucide-react';
import {
  PARTY_BOOKING_LABEL_WORDS,
  PARTY_BOOKING_REFUSALS,
  PartySlotOverlapSchema,
  partyBookingLabelOf,
  type EventCalendarItem,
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
  { key: 'when', label: 'Date & time' },
  { key: 'package', label: 'Package' },
  { key: 'host', label: 'Host & guests' },
  { key: 'summary', label: 'Summary' },
];

/** SCRUM-1200 — a Custom Party's steps: "Build the party" between Package and Host and guests. */
const CUSTOM_STEPS: typeof STEPS = [STEPS[0]!, STEPS[1]!, { key: 'build', label: 'Build the party' }, STEPS[2]!, STEPS[3]!];

const LABEL_STYLE = {
  pending_deposit: 'bg-amber-500/15 text-amber-600',
  confirmed: 'bg-emerald-500/15 text-emerald-600',
} as const;

const SLOT_WARNING = 'Three parties are already booked at this time. A manager must approve a fourth.';

/** The start times offered as buttons: every half hour from 09:00 to 19:30. Any other time is typed. */
const START_TIMES = Array.from({ length: 22 }, (_, i) => `${String(9 + Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`);

/** SCRUM-1236 — the same times as Hour and Minute: the buttons' hours, and the quarter hours the typed time steps by. */
const START_HOURS = [...new Set(START_TIMES.map((t) => t.slice(0, 2)))];
const START_MINUTES = ['00', '15', '30', '45'] as const;
const TIME_OF_DAY = /^([01]\d|2[0-3]):[0-5]\d$/;
const TIME_CAPTION = 'text-[11px] font-bold uppercase tracking-wide text-muted-foreground';
const TIME_BUTTON = 'h-10 compact:h-9 min-w-0 rounded-[10px] border-[1.5px] flex items-center justify-center gap-0.5 text-sm tabular-nums transition-colors';
const TIME_ON = 'border-primary bg-primary text-primary-foreground font-bold';
const TIME_OFF = 'border-border bg-card font-semibold hover:bg-muted';
const TIME_FULL = 'border-amber-500/60 bg-card text-amber-600 font-semibold hover:bg-muted';

/**
 * SCRUM-1236 — the booking pane's two buttons: Back (or the lesser choice) and the step's main press.
 * Their height is the till's `--btn` token (56px; 48px on the small screen). On the small screen
 * (`compact:`) the words stand on one line: smaller text and tighter padding, and Back takes its
 * own width, at least 96px (`FOOT_GRID`), the main press the rest.
 */
const BACK_BUTTON =
  'h-(--btn) px-3 rounded-[14px] gap-2 text-[15px] font-semibold whitespace-normal leading-tight compact:min-w-24 compact:gap-1.5 compact:text-sm compact:whitespace-nowrap';
const MAIN_BUTTON =
  'h-(--btn) px-3 rounded-[14px] gap-2 text-base font-bold whitespace-normal leading-tight compact:px-2.5 compact:gap-1.5 compact:text-sm compact:whitespace-nowrap';
const FOOT_GRID = 'grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-2.5 compact:grid-cols-[auto_minmax(0,1fr)] compact:gap-2';
/** SCRUM-1236 — the Host and guests fields as the counter iPad draws them. */
const FIELD = 'h-14 rounded-[12px] bg-card text-base';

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

  // SCRUM-1236 — the start time as Hour and Minute: the hours its buttons offered (09–19) and the
  // quarter hours its typed time steps by; the typed time stays for any other. The party's length is
  // the package's, as before (two hours until one is chosen).
  const timeChosen = TIME_OF_DAY.test(draft.startTime);
  const timeHour = timeChosen ? draft.startTime.slice(0, 2) : null;
  const timeMinute = timeChosen ? draft.startTime.slice(3, 5) : null;
  const fullAt = (t: string) => needsManagerApproval(overlappingPartiesOf(dayParties, t, bookingEndTimeOf(t, pkg?.hours ?? null)).length);
  // SCRUM-1236 — what step 1 warns about, in the rail at the foot of its pane.
  const whenAlerts: { key: string; node: ReactNode }[] = [];
  if (problemOf('date')) whenAlerts.push({ key: 'date', node: <ProblemCard text={problemOf('date')!} /> });
  if (problemOf('startTime')) whenAlerts.push({ key: 'time', node: <ProblemCard text={problemOf('startTime')!} /> });
  if (approvalRefusal) whenAlerts.push({ key: 'refused', node: <ApprovalRefusedNote note={approvalRefusal.note} /> });
  if (slotFull) whenAlerts.push({ key: 'slot', node: <SlotWarning /> });
  // The button reads "Next" alone (the owner, 11 Dec); where it leads stays in its accessible name.
  const nextWords = (to: BirthdaySaleStep) => `Next · ${steps.find((s) => s.key === to)?.label ?? ''}`;
  const stillToPayBaht = Math.max(0, (summary.totalSatang - paidSatang) / 100);
  const takeDepositShown = !sale.depositOpen && summary.balanceSatang > 0;
  const leaveQrShown = sale.deposit.stage === 'collect' && !!sale.deposit.qrIds;
  // Nor while a deposit is typed and its way to pay chosen but not taken: "Take ฿… by …" is the
  // press meant there, and Done would leave the party without it ("Not now" closes it first).
  const doneHeld = sale.deposit.stage === 'collect' || (sale.depositOpen && sale.deposit.stage === 'form' && depositProblemOf(sale.deposit, stillToPayBaht) === null);

  return (
    <div className="flex h-full w-full bg-background text-foreground overflow-hidden" data-testid="birthday-sale-flow">
      <main className="flex-1 min-w-0 flex flex-col gap-2.5 px-5 pt-3.5 pb-4 compact:gap-2 compact:px-(--pad) compact:pt-2.5 compact:pb-3">
        {/* The flow's heading and step bar, in the till's frame. */}
        <div className="shrink-0 h-7 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Cake className="w-[22px] h-[22px] text-primary shrink-0" />
            <h2 className="text-[22px] font-bold leading-tight whitespace-nowrap">Birthday Sale</h2>
            {step === 'booked' && <span className="text-sm text-muted-foreground truncate">The party is booked.</span>}
          </div>
          {step !== 'booked' && (
            <Button variant="outline" className="h-8 px-2.5 gap-1.5 rounded-[10px] text-[13px] font-semibold shrink-0" onClick={leave} disabled={saving} data-testid="birthday-leave">
              <X className="w-3.5 h-3.5" />
              Cancel booking
            </Button>
          )}
        </div>
        {step !== 'booked' && (
          <ol
            aria-label="Booking steps"
            className={`shrink-0 flex items-center min-w-0 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${steps.length > 4 ? 'gap-1' : 'gap-1.5'}`}
            data-testid="birthday-steps"
          >
            {steps.map((s, i) => {
              const state = i === stepIndex ? 'current' : i < stepIndex ? 'done' : 'next';
              // SCRUM-1236 — under 1000px wide (the owner's responsive note) a done step folds to its
              // tick and, in the five-step Custom Party, a step after the next one to its number; the
              // current step and the next always keep their words. A folded step's words stay its
              // accessible name and its title.
              const folds = state === 'done' || (steps.length > 4 && i > stepIndex + 1);
              return (
                <li key={s.key} className="shrink-0 flex items-center gap-1.5" aria-current={state === 'current' ? 'step' : undefined}>
                  {i > 0 && steps.length <= 4 && <span aria-hidden="true" className="w-4 narrow:w-2 h-px bg-border" />}
                  <span
                    title={folds ? s.label : undefined}
                    className={`h-9 rounded-full flex items-center gap-2 pl-1.5 whitespace-nowrap ${steps.length > 4 ? 'pr-2.5 text-xs' : 'pr-3.5 text-[13px] narrow:text-xs'} ${
                      folds ? 'narrow:w-9 narrow:pl-0 narrow:pr-0 narrow:justify-center' : steps.length > 4 ? '' : 'narrow:pr-2.5'
                    } ${
                      state === 'current' ? 'bg-primary text-primary-foreground font-bold' : state === 'done' ? 'bg-primary/15 text-primary font-semibold' : 'bg-muted text-muted-foreground font-semibold'
                    }`}
                  >
                    <span
                      className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold ${
                        state === 'current' ? 'bg-white/25' : state === 'done' ? 'bg-primary text-primary-foreground' : 'bg-card text-muted-foreground'
                      }`}
                    >
                      {state === 'done' ? <Check className="w-3 h-3" strokeWidth={3} /> : i + 1}
                    </span>
                    <span className={folds ? 'narrow:sr-only' : undefined}>{s.label}</span>
                  </span>
                </li>
              );
            })}
          </ol>
        )}

        {!branchId && (
          <p className="shrink-0 text-sm text-destructive">This till is not linked to a park on the platform, so a party cannot be booked here.</p>
        )}
        {!mayBook && <p className="shrink-0 text-sm text-destructive">Booking a party needs the till&apos;s selling access. Ask a manager.</p>}

        {/* The build step's panes scroll on their own (the builder fills this area at every width). */}
        <div className={`flex-1 min-h-0 flex flex-col ${step === 'build' ? 'overflow-hidden' : 'overflow-y-auto'}`}>
            {step === 'when' && (
              // SCRUM-1236 — the calendar across the pane, the start time under it and the step's alerts
              // pinned to its foot; the chosen day's parties stand in the booking pane on the right.
              <div className="min-h-full flex flex-col gap-2.5 compact:gap-2" data-testid="birthday-when">
                <PartyCalendar
                  compact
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
                <section aria-label="Pick a start time" className="shrink-0 rounded-2xl border bg-card px-3.5 pt-2.5 pb-3 flex flex-col gap-2 compact:pt-2 compact:pb-2.5 compact:gap-1.5">
                  <div className="h-6 flex items-center justify-between gap-2">
                    <Label htmlFor="booking-time" className="text-[15px] font-bold">Start time</Label>
                    <span className="flex items-center gap-2 min-w-0">
                      {timeChosen && (
                        <span className="text-[15px] font-bold text-primary tabular-nums whitespace-nowrap">
                          {draft.startTime}
                          {endTime ? ` – ${endTime}` : ''}
                        </span>
                      )}
                      {rateMode && (
                        <span className={`h-[22px] px-2 rounded-full flex items-center text-[10px] font-bold uppercase tracking-wide whitespace-nowrap ${rateMode === 'weekend' ? 'bg-violet-500/15 text-violet-600' : 'bg-sky-500/15 text-sky-700'}`}>
                          {rateMode === 'weekend' ? 'Weekend price' : 'Weekday price'}
                        </span>
                      )}
                    </span>
                  </div>
                  <div className="flex flex-col gap-1 compact:gap-0.5">
                    <span className={TIME_CAPTION}>Hour</span>
                    <div className="grid grid-cols-11 gap-1.5">
                      {START_HOURS.map((hour) => {
                        const t = `${hour}:${timeMinute ?? '00'}`;
                        const full = fullAt(t);
                        const on = timeHour === hour;
                        return (
                          <button
                            key={hour}
                            type="button"
                            aria-pressed={on}
                            className={`${TIME_BUTTON} ${on ? TIME_ON : full ? TIME_FULL : TIME_OFF}`}
                            title={full ? SLOT_WARNING : undefined}
                            onClick={() => set('startTime', t)}
                            data-testid={`birthday-time-${t}`}
                          >
                            {hour}
                            {full && <AlertTriangle className="w-3 h-3" />}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <div className="flex flex-col gap-1 compact:gap-0.5">
                      <span className={TIME_CAPTION}>
                        Minute
                        {!timeHour && <span className="normal-case tracking-normal font-medium"> · choose the hour first</span>}
                      </span>
                      <div className="grid grid-cols-4 gap-1.5">
                        {START_MINUTES.map((minute) => {
                          const t = timeHour ? `${timeHour}:${minute}` : null;
                          const full = t ? fullAt(t) : false;
                          const on = timeMinute === minute;
                          return (
                            <button
                              key={minute}
                              type="button"
                              aria-pressed={on}
                              disabled={!t}
                              className={`${TIME_BUTTON} ${on ? TIME_ON : full ? TIME_FULL : TIME_OFF} disabled:opacity-45`}
                              title={full ? SLOT_WARNING : undefined}
                              onClick={() => t && set('startTime', t)}
                              data-testid={`birthday-minute-${minute}`}
                            >
                              :{minute}
                              {full && <AlertTriangle className="w-3 h-3" />}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                    <div className="flex flex-col gap-1 compact:gap-0.5">
                      <span className={TIME_CAPTION}>Other time</span>
                      <Input
                        id="booking-time"
                        type="time"
                        step={900}
                        value={draft.startTime}
                        onChange={(e) => set('startTime', e.target.value.slice(0, 5))}
                        className="h-10 compact:h-9 rounded-[10px] bg-card tabular-nums"
                      />
                    </div>
                  </div>
                </section>
                <AlertsRail items={whenAlerts} />
              </div>
            )}

            {step === 'package' && (
              <div className="flex flex-col gap-3">
                <div className="flex items-center justify-between gap-3">
                  <h3 className="text-[15px] font-bold">Choose a package</h3>
                  <span className="text-[13px] text-muted-foreground text-right">
                    {fmtDate(draft.date)}
                    {timeChosen ? ` · ${draft.startTime}${endTime ? ` – ${endTime}` : ''}` : ''} ·{' '}
                    <span className={`font-bold ${packages?.rateMode === 'weekend' ? 'text-violet-600' : 'text-sky-700'}`}>
                      {packages?.rateMode === 'weekend' ? 'Weekend price' : 'Weekday price'}
                    </span>
                  </span>
                </div>
                {packagesError ? (
                  <p className="text-sm text-destructive">{packagesError}</p>
                ) : !packages ? (
                  <p className="text-sm text-muted-foreground flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Reading the packages…</p>
                ) : packages.packages.length === 0 ? (
                  <p className="text-sm text-muted-foreground">The OTO App has no birthday packages for this branch.</p>
                ) : (
                  <div className="grid grid-cols-2 gap-3">
                    {packages.packages.map((p) => {
                      const on = draft.packageTemplateId === p.templateId;
                      // SCRUM-1200 — a Custom Party has no fixed price or guests: it is priced by the lines built for it.
                      const chips = [
                        p.kidsIncluded !== null && p.pricingMode !== 'custom' ? `${p.kidsIncluded} kids` : null,
                        p.adultsIncluded !== null && p.pricingMode !== 'custom' ? `${p.adultsIncluded} adults` : null,
                        p.hours ? `${p.hours} hours` : null,
                      ].filter((c): c is string => c !== null);
                      return (
                        <button
                          key={p.templateId}
                          type="button"
                          aria-pressed={on}
                          onClick={() => set('packageTemplateId', p.templateId)}
                          className={`relative min-h-[150px] text-left rounded-2xl px-[18px] py-4 flex flex-col justify-between gap-2 transition-colors ${
                            on ? 'border-2 border-primary bg-primary/5' : 'border bg-card hover:bg-muted/50'
                          }`}
                        >
                          <span className="text-base font-bold leading-snug pr-9 break-words">{p.name}</span>
                          {(chips.length > 0 || p.includedSummary) && (
                            <span className="flex flex-wrap gap-1.5">
                              {chips.map((c) => (
                                <span key={c} className="h-6 px-[9px] rounded-full bg-muted text-muted-foreground text-xs font-semibold flex items-center whitespace-nowrap">
                                  {c}
                                </span>
                              ))}
                              {p.includedSummary && <span className="text-xs text-muted-foreground self-center break-words">{p.includedSummary}</span>}
                            </span>
                          )}
                          <span className="flex items-baseline justify-between gap-2">
                            {p.pricingMode === 'custom' ? (
                              <span className="text-[15px] font-bold text-muted-foreground">Priced per party</span>
                            ) : (
                              <span className="text-[22px] font-extrabold tabular-nums">฿{satangText(p.priceSatang)}</span>
                            )}
                            <span className="text-xs text-muted-foreground whitespace-nowrap">{packages.rateMode === 'weekend' ? 'Weekend price' : 'Weekday price'}</span>
                          </span>
                          {on && (
                            <span aria-hidden="true" className="absolute top-3 right-3 w-6 h-6 rounded-full bg-primary text-primary-foreground flex items-center justify-center">
                              <Check className="w-3.5 h-3.5" strokeWidth={3} />
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
                {problemOf('package') && <p className="text-sm text-destructive">{problemOf('package')}</p>}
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
              <div className="flex flex-col gap-3">
                <div className="flex flex-col gap-0.5">
                  <h3 className="text-[15px] font-bold">Host and guests</h3>
                  <p className="text-[13px] text-muted-foreground">The family can fill in the host&apos;s details on the customer screen. What they enter shows here.</p>
                </div>
                <div className="grid grid-cols-2 gap-x-4 gap-y-3">
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="booking-host" className="text-sm font-semibold">Host name</Label>
                    <Input id="booking-host" value={draft.hostName} maxLength={200} onChange={(e) => set('hostName', e.target.value)} className={FIELD} />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="booking-child" className="text-sm font-semibold">Birthday child</Label>
                    <Input id="booking-child" value={draft.childName} maxLength={200} onChange={(e) => set('childName', e.target.value)} className={FIELD} />
                  </div>
                  {/* SCRUM-1218 — a Custom Party's guests change on the order review's Guests row, on the right. */}
                  {!isCustom && (
                  <>
                  <div className="flex flex-col gap-1.5">
                    {/* SCRUM-1200 — counts are counted, with the ticket step's steppers, never typed as words. */}
                    <Label htmlFor="booking-kids" className="text-sm font-semibold">
                      Kids
                      {pkg?.kidsIncluded != null && <span className="font-normal text-muted-foreground"> · package includes {pkg.kidsIncluded}</span>}
                    </Label>
                    <div id="booking-kids">
                      <QuantityStepper value={countShown(draft.kidsText)} onChange={(n) => set('kidsText', n > 0 ? String(n) : '')} max={500} ariaLabel="kid" />
                    </div>
                    {problemOf('kids') && <p className="text-xs text-destructive">{problemOf('kids')}</p>}
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="booking-adults" className="text-sm font-semibold">
                      Adults
                      {pkg?.adultsIncluded != null && <span className="font-normal text-muted-foreground"> · package includes {pkg.adultsIncluded}</span>}
                    </Label>
                    <div id="booking-adults">
                      <QuantityStepper value={countShown(draft.adultsText)} onChange={(n) => set('adultsText', n > 0 ? String(n) : '')} max={500} ariaLabel="adult" />
                    </div>
                    {problemOf('adults') && <p className="text-xs text-destructive">{problemOf('adults')}</p>}
                  </div>
                  </>
                  )}
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="booking-phone" className="text-sm font-semibold">Host phone (required)</Label>
                    <Input
                      id="booking-phone"
                      type="tel"
                      inputMode="tel"
                      placeholder="081 234 5678"
                      value={draft.phone}
                      onChange={(e) => set('phone', e.target.value)}
                      aria-invalid={problemOf('phone') ? true : undefined}
                      className={`${FIELD} text-lg ${problemOf('phone') ? 'border-[1.5px] border-destructive' : ''}`}
                    />
                    {problemOf('phone') && (
                      <p className="text-xs text-destructive flex items-center gap-1.5">
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                        {problemOf('phone')}
                      </p>
                    )}
                  </div>
                  {/* SCRUM-1218 — who pays for what guests order is not asked: every booking is stored as the host paying. */}
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="booking-note" className="text-sm font-semibold">Note (optional)</Label>
                    <Textarea
                      id="booking-note"
                      rows={2}
                      maxLength={2000}
                      placeholder={BOOKING_NOTE_HINT}
                      value={draft.note}
                      onChange={(e) => set('note', e.target.value)}
                      className="min-h-14 rounded-[12px] bg-card text-base"
                    />
                  </div>
                </div>
              </div>
            )}

            {step === 'summary' && (
              <div className="flex flex-col gap-3">
                <SummaryCard title="Date, time and package" editWords="Edit · Steps 1–2" onEdit={() => goTo('when')} editDisabled={saving}>
                  <SummaryCell label="Date" value={fmtDate(draft.date)} />
                  <SummaryCell label="Time" value={`${draft.startTime}${endTime ? ` to ${endTime}` : ''}`} />
                  <SummaryCell label="Price band" value={rateMode ? (rateMode === 'weekend' ? 'Weekend price' : 'Weekday price') : null} />
                  <SummaryCell label="Package" value={pkg?.name ?? null} />
                  {summary.lines.map((l, i) => (
                    <SummaryCell key={`${i}:${l.label}`} label={isCustom ? l.label : 'Package price'} value={`฿${satangText(l.amountSatang)}`} />
                  ))}
                </SummaryCard>
                <SummaryCard
                  title="Host and guests"
                  editWords={`Edit · Step ${steps.findIndex((s) => s.key === 'host') + 1}`}
                  onEdit={() => goTo('host')}
                  editDisabled={saving}
                >
                  <SummaryCell label="Host" value={draft.hostName.trim() || null} />
                  <SummaryCell label="Birthday child" value={draft.childName.trim() || null} />
                  <SummaryCell label="Phone" value={draft.phone.trim() || null} />
                  <SummaryCell
                    label="Guests"
                    value={
                      customSummary && guestsFromAdmission
                        ? `${customSummary.kids} kids · ${customSummary.adults} adults`
                        : draft.kidsText.trim() || draft.adultsText.trim()
                          ? `${draft.kidsText.trim() || '0'} kids · ${draft.adultsText.trim() || '0'} adults`
                          : null
                    }
                  />
                  <SummaryCell label="Note" value={draft.note.trim() || null} />
                </SummaryCard>
                <div className="rounded-[12px] border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-[13px] flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-amber-600 mt-0.5 shrink-0" />
                  <span>
                    Saved without a deposit, the booking reads{' '}
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide whitespace-nowrap ${LABEL_STYLE.pending_deposit}`}>{PARTY_BOOKING_LABEL_WORDS.pending_deposit}</span>{' '}
                    until a deposit is paid.
                  </span>
                </div>
                {approvalRefusal && <ApprovalRefusedNote note={approvalRefusal.note} />}
                {slotFull && !approvalAsk && !approvedRequestId && !approvalRefusal && <SlotWarning />}
                {approvedRequestId && (
                  <div className="rounded-[12px] border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2.5 text-sm" data-testid="booking-approved">
                    <p className="font-semibold flex items-center gap-2"><Check className="w-4 h-4 text-emerald-600" /> A manager approved this booking</p>
                  </div>
                )}
                {approvalAsk && !approvedRequestId && (
                  <div className="rounded-[12px] border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-sm space-y-1" data-testid="booking-needs-approval">
                    <p className="font-semibold flex items-center gap-2"><ShieldAlert className="w-4 h-4 text-amber-600" /> A manager must approve this booking</p>
                    <p className="text-muted-foreground">{approvalAsk.explanation}</p>
                    <p className="text-muted-foreground">{approvalAsk.subjectLabel}</p>
                  </div>
                )}
                {saveError && <p className="text-sm text-destructive">{saveError}</p>}
              </div>
            )}

            {step === 'booked' && sale.saved && (
              <div className="flex flex-col gap-3">
                {/* SCRUM-1236 — the booking as one banner: number, label, the confirmation's press. */}
                <section aria-label="Booking saved" className="rounded-2xl border bg-card px-4 py-3 flex items-center gap-3 flex-wrap">
                  <div className="w-11 h-11 rounded-full bg-emerald-500/15 text-emerald-600 flex items-center justify-center shrink-0">
                    <PartyPopper className="w-6 h-6" />
                  </div>
                  <div className="flex flex-col min-w-0">
                    <span className="flex items-center gap-2 flex-wrap">
                      <span className="font-semibold">Party booked</span>
                      <span className={`h-5 px-2 rounded-full flex items-center text-[11px] font-bold uppercase tracking-wide whitespace-nowrap ${LABEL_STYLE[bookedLabel]}`} data-testid="booking-label">
                        {PARTY_BOOKING_LABEL_WORDS[bookedLabel]}
                      </span>
                    </span>
                    <span className="sr-only">Booking number</span>
                    <span className="text-2xl font-black tabular-nums whitespace-nowrap" data-testid="booking-number">{sale.saved.bookingNumber ?? '—'}</span>
                  </div>
                  <div className="ml-auto">
                    <BookingConfirmationCard eventId={sale.saved.eventId} branchId={branchId} />
                  </div>
                </section>
                {bookedLabel === 'pending_deposit' && !sale.depositOpen && (
                  <section className="rounded-2xl border bg-card px-4 py-3.5 flex flex-col gap-1">
                    <h3 className="text-[15px] font-bold">No deposit yet</h3>
                    <p className="text-sm text-muted-foreground">
                      The booking reads{' '}
                      <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide whitespace-nowrap ${LABEL_STYLE.pending_deposit}`}>{PARTY_BOOKING_LABEL_WORDS.pending_deposit}</span>{' '}
                      until a deposit is paid.{depositWords ? ` This till takes a deposit by ${depositWords}.` : ''}
                    </p>
                  </section>
                )}
                {sale.depositOpen ? (
                  <BirthdayDepositStep
                    eventId={sale.saved.eventId}
                    branchSlug={branch.id}
                    partyTitle={draft.childName.trim() || draft.hostName.trim() || 'Birthday party'}
                    stillToPay={stillToPayBaht}
                    deposit={sale.deposit}
                    onChange={(next) => update((s) => ({ ...s, deposit: next }))}
                    onUpdate={(change) => update((s) => ({ ...s, deposit: change(s.deposit) }))}
                    onClose={() => update((s) => ({ ...s, depositOpen: false, deposit: { ...newDepositState(), recordedBaht: s.deposit.recordedBaht, lastBaht: s.deposit.lastBaht } }))}
                  />
                ) : null}
              </div>
            )}
        </div>
      </main>

      {/* SCRUM-1236 — the booking so far, and the step's own buttons at its foot, where Pay stands on Tickets. */}
      <aside aria-label="Booking summary" className="w-[344px] shrink-0 min-h-0 bg-card border-l flex flex-col gap-2 px-5 pt-4 pb-5 compact:px-(--pad) compact:pt-3 compact:pb-(--pad)">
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
          beforeTotals={
            step === 'when' ? <DayParties date={draft.date} loaded={dayRead.loaded} parties={dayParties} overlapping={overlapping} /> : null
          }
        />
        {step === 'booked' && doneHeld && (
          <p className="shrink-0 text-xs text-muted-foreground" data-testid="birthday-done-held">
            Done waits while a deposit is being taken.
          </p>
        )}
        <div className={`shrink-0 grid ${FOOT_GRID}`}>
          {step === 'when' && (
            <Button className={`${MAIN_BUTTON} col-span-2`} onClick={() => next('package')} data-testid="birthday-next" aria-label={nextWords('package')}>
              Next <ArrowRight className="w-[18px] h-[18px]" />
            </Button>
          )}
          {step === 'package' && (
            <>
              <Button variant="outline" className={BACK_BUTTON} onClick={() => goTo('when')}><ArrowLeft className="w-[18px] h-[18px]" /> Back</Button>
              <Button className={MAIN_BUTTON} disabled={!packages} onClick={() => next(isCustom ? 'build' : 'host')} data-testid="birthday-next" aria-label={nextWords(isCustom ? 'build' : 'host')}>
                Next <ArrowRight className="w-[18px] h-[18px]" />
              </Button>
            </>
          )}
          {step === 'build' && (
            <>
              <Button variant="outline" className={BACK_BUTTON} onClick={() => goTo('package')}><ArrowLeft className="w-[18px] h-[18px]" /> Back</Button>
              <Button className={MAIN_BUTTON} onClick={() => next('host')} data-testid="birthday-next" aria-label={nextWords('host')}>
                Next <ArrowRight className="w-[18px] h-[18px]" />
              </Button>
            </>
          )}
          {step === 'host' && (
            <>
              <Button variant="outline" className={BACK_BUTTON} onClick={() => goTo(isCustom ? 'build' : 'package')}><ArrowLeft className="w-[18px] h-[18px]" /> Back</Button>
              <Button className={MAIN_BUTTON} onClick={() => next('summary')} data-testid="birthday-next" aria-label={nextWords('summary')}>
                Next <ArrowRight className="w-[18px] h-[18px]" />
              </Button>
            </>
          )}
          {step === 'summary' && (
            <>
              <Button variant="outline" className={BACK_BUTTON} disabled={saving} onClick={() => goTo('host')}><ArrowLeft className="w-[18px] h-[18px]" /> Back</Button>
              {approvedRequestId ? (
                <Button className={MAIN_BUTTON} disabled={saving || !branchId || !mayBook} onClick={() => void saveBooking(approvedRequestId)}>
                  {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                  {saving ? 'Saving…' : 'Save booking'}
                </Button>
              ) : approvalAsk ? (
                <Button className={MAIN_BUTTON} onClick={() => setApprovalOpen(true)} data-testid="booking-approval-open">
                  <ShieldAlert className="w-4 h-4" /> Manager approval
                </Button>
              ) : slotFull ? (
                <Button className={MAIN_BUTTON} onClick={() => askManagerApproval(null)}>
                  <ShieldAlert className="w-4 h-4" /> Ask a manager to approve
                </Button>
              ) : (
                <Button className={MAIN_BUTTON} disabled={saving || !branchId || !mayBook} onClick={() => void saveBooking()} data-testid="birthday-save">
                  {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                  {saving ? 'Saving…' : 'Save booking'}
                </Button>
              )}
            </>
          )}
          {step === 'booked' && (
            <>
              <Button
                variant={takeDepositShown || leaveQrShown ? 'outline' : 'default'}
                className={takeDepositShown || leaveQrShown ? BACK_BUTTON : `${MAIN_BUTTON} col-span-2`}
                onClick={close}
                data-testid="birthday-done"
                disabled={doneHeld}
              >
                Done
              </Button>
              {leaveQrShown && (
                // A QR that cannot be finished (the connection went) never holds the till:
                // the booking waits with the QR's ids, and Birthday Sale brings it back.
                <Button variant="outline" className={BACK_BUTTON} onClick={() => birthdaySale.setAside()} data-testid="birthday-leave-qr">
                  Leave the QR for now
                </Button>
              )}
              {takeDepositShown && (
                <Button className={MAIN_BUTTON} onClick={() => update((s) => ({ ...s, depositOpen: true }))} data-testid="birthday-take-deposit">
                  <PiggyBank className="w-[18px] h-[18px]" /> Take deposit now
                </Button>
              )}
            </>
          )}
        </div>
      </aside>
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

/** SCRUM-1236 — one card of the Summary step: its heading, a press back to its step, its details in three columns. */
function SummaryCard({
  title,
  editWords,
  onEdit,
  editDisabled,
  children,
}: {
  title: string;
  editWords: string;
  onEdit: () => void;
  editDisabled: boolean;
  children: ReactNode;
}) {
  return (
    <section className="rounded-2xl border bg-card px-4 pt-3 pb-4 flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-[15px] font-bold">{title}</h3>
        <button
          type="button"
          onClick={onEdit}
          disabled={editDisabled}
          className="h-[30px] px-2.5 rounded-lg border bg-background text-primary text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap hover:bg-muted disabled:opacity-45"
        >
          <Pencil className="w-3.5 h-3.5" />
          {editWords}
        </button>
      </div>
      <div className="grid grid-cols-3 gap-x-4 gap-y-3">{children}</div>
    </section>
  );
}

function SummaryCell({ label, value }: { label: string; value: string | null }) {
  return (
    <div className="flex flex-col gap-0.5 min-w-0">
      <span className="text-[13px] text-muted-foreground">{label}</span>
      <span className={`break-words ${value ? 'text-base font-semibold' : 'text-base text-muted-foreground/60'}`}>{value ?? '—'}</span>
    </div>
  );
}

function ApprovalRefusedNote({ note }: { note: string | null }) {
  return (
    <div className="h-full rounded-[12px] border border-red-500/40 bg-red-500/10 px-3 py-2.5 text-[13px] leading-snug flex gap-2.5" data-testid="booking-approval-refused">
      <ShieldAlert className="w-[18px] h-[18px] text-red-600 shrink-0 mt-px" />
      <div className="min-w-0 space-y-0.5">
        <p className="font-bold text-red-700 dark:text-red-400">A manager refused a fourth party at this time</p>
        {note && <p className="whitespace-pre-wrap break-words">{note}</p>}
        <p className="text-muted-foreground">Choose another time.</p>
      </div>
    </div>
  );
}

function SlotWarning() {
  return (
    <div className="h-full rounded-[12px] border border-amber-500/40 bg-amber-500/10 px-3 py-2.5 text-[13px] leading-snug flex items-start gap-2.5" data-testid="booking-slot-warning">
      <AlertTriangle className="w-[18px] h-[18px] text-amber-600 mt-px shrink-0" />
      <span>{SLOT_WARNING}</span>
    </div>
  );
}

/** SCRUM-1236 — a step's check that stops Next, as a card in the alerts rail. */
function ProblemCard({ text }: { text: string }) {
  return (
    <div className="h-full rounded-[12px] border border-destructive/40 bg-destructive/10 px-3 py-2.5 text-[13px] leading-snug flex items-start gap-2.5">
      <AlertTriangle className="w-[18px] h-[18px] text-destructive mt-px shrink-0" />
      <span>{text}</span>
    </div>
  );
}

/**
 * SCRUM-1236 — the step's alerts in one row at the foot of the pane: cards of
 * a fixed width, the row scrolling sideways when more come, the count beside
 * the heading. Nothing above it moves.
 */
function AlertsRail({ items }: { items: { key: string; node: ReactNode }[] }) {
  if (items.length === 0) return null;
  return (
    <section aria-label="Alerts for this slot" className="mt-auto shrink-0 flex flex-col gap-1.5" data-testid="birthday-alerts">
      <div className="h-4 flex items-center gap-2">
        <h3 className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">Alerts</h3>
        <span className="min-w-[18px] h-[18px] px-1.5 rounded-full bg-amber-500/15 text-amber-700 text-[11px] font-bold flex items-center justify-center">{items.length}</span>
        {items.length > 2 && <span className="ml-auto text-xs text-muted-foreground">Swipe for more →</span>}
      </div>
      <ul className="flex gap-2 overflow-x-auto pb-1 snap-x snap-mandatory [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {items.map((item) => (
          <li key={item.key} className="w-[300px] shrink-0 snap-start list-none">
            {item.node}
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * SCRUM-1236 — the chosen day's parties, in the booking pane just above the
 * totals: five rows show, the list scrolls past them. A party the chosen time
 * would overlap is tinted.
 */
function DayParties({
  date,
  loaded,
  parties,
  overlapping,
}: {
  date: string;
  loaded: boolean;
  parties: readonly EventCalendarItem[];
  overlapping: readonly { id: string }[];
}) {
  const pending = parties.filter((p) => p.label === 'pending_deposit').length;
  return (
    <section aria-label={`Parties already booked on ${fmtDate(date)}`} className="shrink-0 flex flex-col gap-1.5 pb-1" data-testid="birthday-day-panel">
      <div className="h-5 flex items-center justify-between gap-2">
        <h4 className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground whitespace-nowrap">Booked · {dayHeadingOf(date)}</h4>
        {loaded && parties.length > 0 && (
          <span className="text-xs font-semibold text-muted-foreground whitespace-nowrap">
            {parties.length} {parties.length === 1 ? 'party' : 'parties'}
            {pending > 0 ? ` · ${pending} pending` : ''}
          </span>
        )}
      </div>
      {!loaded ? (
        <p className="text-sm text-muted-foreground">Reading the day…</p>
      ) : parties.length === 0 ? (
        <p className="text-sm text-muted-foreground">No parties booked yet.</p>
      ) : (
        <ul className="max-h-[186px] overflow-y-auto flex flex-col gap-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {parties.map((p) => {
            const words = [p.packageName ?? p.title, p.bookingNumber, guestsLineOf(p)].filter(Boolean).join(' · ');
            return (
              <li
                key={p.id}
                className={`shrink-0 h-[34px] px-2.5 rounded-[9px] list-none flex items-center justify-between gap-2 ${overlapping.some((o) => o.id === p.id) ? 'bg-amber-500/15' : 'bg-muted/60'}`}
                data-testid="birthday-day-party"
              >
                <span className="flex items-baseline gap-2 min-w-0">
                  <span className="text-xs font-bold tabular-nums whitespace-nowrap">
                    {p.startTime}
                    {p.endTime ? ` – ${p.endTime}` : ''}
                  </span>
                  <span className="text-xs text-muted-foreground truncate" title={words}>{words}</span>
                </span>
                {p.label && (
                  <span className={`shrink-0 h-[18px] px-[7px] rounded-full flex items-center text-[10px] font-bold uppercase tracking-wide whitespace-nowrap ${LABEL_STYLE[p.label]}`}>
                    {PARTY_BOOKING_LABEL_WORDS[p.label]}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

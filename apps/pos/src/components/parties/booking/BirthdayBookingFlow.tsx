import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ArrowLeft, ArrowRight, CalendarDays, Cake, Check, Loader2, PartyPopper, PiggyBank, ShieldAlert } from 'lucide-react';
import {
  PARTY_BOOKING_LABEL_WORDS,
  PARTY_BOOKING_REFUSALS,
  PARTY_DEPOSIT_RULES,
  PARTY_DEPOSIT_RULE_QUESTION,
  PARTY_DEPOSIT_RULE_WORDS,
  PartySlotOverlapSchema,
  newId,
  type PartyBookingPackage,
  type PartyBookingPackagesAnswer,
  type PartySlotOverlap,
} from '@oto/shared';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { QuantityStepper } from '@/components/shared/QuantityStepper';
import { ApiError, NetworkError } from '@/api/client';
import { ApprovalRequestDialog } from '@/components/approvals/ApprovalRequestDialog';
import { apiBranchIdForSlug } from '@/api/catalogBridge';
import { eventsToday, useEventsForDate } from '@/api/events';
import { useBranch } from '@/branch/BranchContext';
import { useOperator } from '@/auth/OperatorContext';
import { satangText } from '@/lib/bahtText';
import { getEnabledPaymentMethods } from '@/lib/payments';
import { partyDepositMethodWords } from '@/api/parties';
import type { PartyBooking } from '@/types';
import { partyBookingApi } from './bookingApi';
import { BookingConfirmationCard } from './BookingConfirmationCard';
import {
  bookingBodyOf,
  bookingDraftProblems,
  bookingEndTimeOf,
  bookingSummaryOf,
  needsManagerApproval,
  newBookingDraft,
  overlappingPartiesOf,
  whenProblems,
  type BookingDraft,
  type BookingField,
} from './bookingDraft';

/** SCRUM-1200 — what the Note is for: anything the counts cannot say. */
export const BOOKING_NOTE_HINT = 'For example: more kids may come on the day, an allergy, a request for the room';

/** SCRUM-1200 — a count as its stepper shows it: the number held, else 0 (nothing given yet). */
export function countShown(text: string): number {
  const n = Number(text.trim());
  return Number.isInteger(n) && n > 0 ? n : 0;
}

/** What the host is told once the party is saved. */
export interface BirthdayBookingResult {
  eventId: string;
  bookingNumber: string | null;
  eventDate: string;
  /** True when staff pressed "Take deposit now": the host opens the party's deposit window. */
  takeDeposit: boolean;
}

interface BirthdayBookingFlowProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** After Save: "Take deposit now" or "Done". */
  onFinished: (result: BirthdayBookingResult) => void;
}

/**
 * The approval a fourth party at the same time needs (CONTRACT §3.7, §4.4),
 * in the words `ApprovalRequestDialog` takes.
 */
export interface PartySlotApprovalAsk {
  subjectLabel: string;
  explanation: string;
  payload: {
    eventDate: string;
    startTime: string;
    endTime: string | null;
    packageTemplateId: string | null;
    overlapCount: number;
  };
}

type Step = 'when' | 'package' | 'details' | 'summary' | 'saved';
const STEPS: { key: Exclude<Step, 'saved'>; label: string }[] = [
  { key: 'when', label: 'Date and time' },
  { key: 'package', label: 'Package' },
  { key: 'details', label: 'Host and phone' },
  { key: 'summary', label: 'Summary' },
];

const LABEL_STYLE = {
  pending_deposit: 'bg-amber-500/15 text-amber-500',
  confirmed: 'bg-emerald-500/15 text-emerald-500',
} as const;

const fmtDate = (iso: string) =>
  new Date(iso + 'T00:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });

const SLOT_WARNING = 'Three parties are already booked at this time. A manager must approve a fourth.';

/**
 * SCRUM-1200 — "BIRTHDAY SALE": a birthday party booked at the till (plan
 * docs/progress/plans/birthday-pos-booking, CONTRACT §3.7). Opened from the
 * till's first screen and from the Events tab's "New booking".
 *
 * Date and start time (with the parties already booked that day), one of the
 * OTO App's packages at that date's price, the host's details, ONE phone
 * number (required before Save) and the host's answer to "Who pays for what
 * guests order during the party?" (no default). The summary shows the
 * package and its price, then Total, Paid and Balance. Save makes the party in
 * the OTO App, where it appears at once on the Events calendar and as a BEO,
 * reading "Pending deposit" until a deposit is paid. Then "Take deposit now"
 * opens the party's own deposit window, or "Done".
 *
 * The party's id is minted when the flow opens and kept for every Save, so a
 * Save whose answer was lost is pressed again safely.
 */
export function BirthdayBookingFlow({ open, onOpenChange, onFinished }: BirthdayBookingFlowProps) {
  const { branch } = useBranch();
  const { can } = useOperator();
  const mayBook = can('pos:party:book');
  const branchId = apiBranchIdForSlug(branch.id);
  const today = eventsToday();
  const [draft, setDraft] = useState<BookingDraft>(() => newBookingDraft(newId(), today));
  const [step, setStep] = useState<Step>('when');
  const [touched, setTouched] = useState(false);
  const [packages, setPackages] = useState<PartyBookingPackagesAnswer | null>(null);
  const [packagesError, setPackagesError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saved, setSaved] = useState<{ eventId: string; bookingNumber: string | null } | null>(null);
  // How the deposit window at this till takes a deposit, read from its own methods.
  const depositWords = useMemo(() => (saved ? partyDepositMethodWords(getEnabledPaymentMethods()) : ''), [saved]);
  const [approvalAsk, setApprovalAsk] = useState<PartySlotApprovalAsk | null>(null);
  // The approval dialog shown over the flow; closing it keeps the request waiting.
  const [approvalOpen, setApprovalOpen] = useState(false);
  // A manager's approval for this slot, kept so a Save that fails for another reason is pressed again with it.
  const [approvedRequestId, setApprovedRequestId] = useState<string | null>(null);
  // A manager refused this slot: the note, shown until another time is chosen.
  const [approvalRefusal, setApprovalRefusal] = useState<{ note: string | null } | null>(null);

  // A fresh booking, with a fresh id, every time the flow opens.
  useEffect(() => {
    if (!open) return;
    setDraft(newBookingDraft(newId(), eventsToday()));
    setStep('when');
    setTouched(false);
    setPackages(null);
    setPackagesError(null);
    setSaving(false);
    setSaveError(null);
    setSaved(null);
    setApprovalAsk(null);
    setApprovalOpen(false);
    setApprovedRequestId(null);
    setApprovalRefusal(null);
  }, [open]);

  const set = <K extends keyof BookingDraft>(key: K, value: BookingDraft[K]) => {
    setDraft((d) => ({ ...d, [key]: value }));
    // Another date, time or package is another slot: an approval asked for the old one no longer applies.
    if (key === 'date' || key === 'startTime' || key === 'packageTemplateId') {
      setApprovalAsk(null);
      setApprovalOpen(false);
      setApprovedRequestId(null);
      setApprovalRefusal(null);
    }
  };

  // The parties already booked that day, as the Events tab reads them.
  const { events: dayEvents, loaded: dayLoaded } = useEventsForDate(branch.id, draft.date);
  const dayParties = useMemo(
    () =>
      dayEvents
        .filter((e) => e.type === 'party')
        .map((e) => e as unknown as PartyBooking)
        .sort((a, b) => a.startTime.localeCompare(b.startTime)),
    [dayEvents],
  );

  // The packages, priced for the chosen date.
  useEffect(() => {
    if (!open || !branchId || !/^\d{4}-\d{2}-\d{2}$/.test(draft.date)) return;
    let live = true;
    setPackages(null);
    setPackagesError(null);
    partyBookingApi
      .packages(branchId, draft.date)
      .then((answer) => live && setPackages(answer))
      .catch((err: unknown) => {
        if (!live) return;
        setPackagesError(err instanceof ApiError || err instanceof NetworkError ? err.message : 'The packages could not be read.');
      });
    return () => {
      live = false;
    };
  }, [open, branchId, draft.date]);

  const pkg: PartyBookingPackage | null = packages?.packages.find((p) => p.templateId === draft.packageTemplateId) ?? null;
  const endTime = bookingEndTimeOf(draft.startTime, pkg?.hours ?? null);
  const overlapping = overlappingPartiesOf(dayParties, draft.startTime, endTime);
  const slotFull = needsManagerApproval(overlapping.length);
  const problems = bookingDraftProblems(draft, today);
  const problemOf = (field: BookingField) => (touched ? problems.find((p) => p.field === field)?.message : undefined);
  const summary = bookingSummaryOf(pkg);

  const stepProblems = (s: Step) => {
    if (s === 'when') return whenProblems(draft, today);
    if (s === 'package') return problems.filter((p) => p.field === 'package');
    if (s === 'details') return problems.filter((p) => ['kids', 'adults', 'phone', 'guestOrdersPaidBy'].includes(p.field));
    return problems;
  };
  const next = (to: Step) => {
    setTouched(true);
    if (stepProblems(step).length > 0) return;
    setTouched(false);
    setStep(to);
  };

  /**
   * SCRUM-1200 (CONTRACT §3.7 and §4.4): a fourth party at the same time needs a
   * manager's approval. `ApprovalRequestDialog` opens from `approvalAsk`
   * (requestType `party_fourth_at_time`, subject `{ type: 'party_slot', label:
   * approvalAsk.subjectLabel }`, payload `approvalAsk.payload`). Approved, the
   * booking is saved again under the same id with the approval; refused, staff
   * read the manager's note and choose another time.
   */
  const askManagerApproval = (overlap: PartySlotOverlap | null) => {
    const count = overlap?.overlapCount ?? overlapping.length;
    setApprovedRequestId(null);
    setApprovalRefusal(null);
    setApprovalOpen(true);
    setApprovalAsk({
      subjectLabel: `${fmtDate(draft.date)}, ${draft.startTime}${endTime ? ` to ${endTime}` : ''}${pkg ? `, ${pkg.name}` : ''}`,
      explanation: `${count} parties are already booked at this time. A manager must approve a fourth. Say why it is needed.`,
      payload: {
        eventDate: draft.date,
        startTime: draft.startTime,
        endTime,
        packageTemplateId: draft.packageTemplateId,
        overlapCount: count,
      },
    });
  };

  const saveBooking = async (approvalRequestId?: string) => {
    setTouched(true);
    if (!branchId || !mayBook || problems.length > 0 || saving) return;
    setSaving(true);
    setSaveError(null);
    try {
      const answer = await partyBookingApi.book(bookingBodyOf(draft, branchId, approvalRequestId));
      setSaved({ eventId: answer.eventId, bookingNumber: answer.bookingNumber });
      setApprovalAsk(null);
      setApprovalOpen(false);
      setApprovedRequestId(null);
      setStep('saved');
    } catch (err) {
      if (err instanceof ApiError && err.code === PARTY_BOOKING_REFUSALS.slotNeedsApproval.code) {
        const parsed = PartySlotOverlapSchema.safeParse(err.details);
        askManagerApproval(parsed.success ? parsed.data : null);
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
    setApprovedRequestId(requestId);
    void saveBooking(requestId);
  };

  const approvalRefused = (note: string | null) => {
    setApprovalOpen(false);
    setApprovalAsk(null);
    setApprovedRequestId(null);
    setApprovalRefusal({ note });
    setStep('when');
  };

  const finish = (takeDeposit: boolean) => {
    if (!saved) return;
    onFinished({ eventId: saved.eventId, bookingNumber: saved.bookingNumber, eventDate: draft.date, takeDeposit });
    onOpenChange(false);
  };

  const stepIndex = STEPS.findIndex((s) => s.key === step);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (saving) return;
        // Closed after Save: the same as Done, so the host still reads the new party.
        if (!next && saved) finish(false);
        else onOpenChange(next);
      }}
    >
      <DialogContent className="max-w-2xl max-h-[92dvh] overflow-y-auto" data-testid="birthday-booking-flow">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Cake className="w-5 h-5 text-primary" />
            Birthday Sale
          </DialogTitle>
          <DialogDescription>
            Book a birthday party. It appears at once in the OTO App, on the Events calendar and as a BEO.
          </DialogDescription>
        </DialogHeader>

        {step !== 'saved' && (
          <ol className="flex flex-wrap gap-2 text-xs">
            {STEPS.map((s, i) => (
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
        )}

        {!branchId && (
          <p className="text-sm text-destructive">This till is not linked to a park on the platform, so a party cannot be booked here.</p>
        )}
        {!mayBook && (
          <p className="text-sm text-destructive">Booking a party needs the till&apos;s selling access. Ask a manager.</p>
        )}

        {step === 'when' && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="booking-date">Party date</Label>
                <Input
                  id="booking-date"
                  type="date"
                  min={today}
                  value={draft.date}
                  onChange={(e) => set('date', e.target.value)}
                  className="h-12"
                />
                {problemOf('date') && <p className="text-xs text-destructive">{problemOf('date')}</p>}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="booking-time">Start time</Label>
                <Input
                  id="booking-time"
                  type="time"
                  step={900}
                  value={draft.startTime}
                  onChange={(e) => set('startTime', e.target.value.slice(0, 5))}
                  className="h-12"
                />
                {problemOf('startTime') && <p className="text-xs text-destructive">{problemOf('startTime')}</p>}
              </div>
            </div>
            {approvalRefusal && <ApprovalRefusedNote note={approvalRefusal.note} />}
            <DayParties parties={dayParties} loaded={dayLoaded} date={draft.date} overlappingIds={new Set(overlapping.map((p) => p.id))} />
            {slotFull && <SlotWarning />}
          </div>
        )}

        {step === 'package' && (
          <div className="space-y-3">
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
              <div className="grid gap-2">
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
                      <span className="text-lg font-black tabular-nums">฿{satangText(p.priceSatang)}</span>
                    </div>
                    <div className="text-xs text-muted-foreground mt-1">
                      {[
                        p.kidsIncluded !== null ? `${p.kidsIncluded} kids` : null,
                        p.adultsIncluded !== null ? `${p.adultsIncluded} adults` : null,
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

        {step === 'details' && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="booking-host">Host name</Label>
                <Input id="booking-host" value={draft.hostName} maxLength={200} onChange={(e) => set('hostName', e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="booking-child">Birthday child</Label>
                <Input id="booking-child" value={draft.childName} maxLength={200} onChange={(e) => set('childName', e.target.value)} />
              </div>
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
            <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 space-y-3">
              <p className="font-semibold">{PARTY_DEPOSIT_RULE_QUESTION}</p>
              <div className="grid grid-cols-2 gap-2">
                {PARTY_DEPOSIT_RULES.map((rule) => (
                  <Button
                    key={rule}
                    type="button"
                    variant={draft.guestOrdersPaidBy === rule ? 'default' : 'outline'}
                    className="h-12"
                    onClick={() => set('guestOrdersPaidBy', rule)}
                  >
                    {PARTY_DEPOSIT_RULE_WORDS[rule]}
                  </Button>
                ))}
              </div>
              {problemOf('guestOrdersPaidBy') && <p className="text-xs text-destructive">{problemOf('guestOrdersPaidBy')}</p>}
            </div>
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
          <div className="space-y-4">
            <div className="rounded-xl border p-4 space-y-1.5 text-sm">
              <SummaryRow label="Date" value={`${fmtDate(draft.date)}, ${draft.startTime}${endTime ? ` to ${endTime}` : ''}`} />
              {draft.childName.trim() && <SummaryRow label="Birthday child" value={draft.childName.trim()} />}
              {draft.hostName.trim() && <SummaryRow label="Host" value={draft.hostName.trim()} />}
              <SummaryRow label="Phone" value={draft.phone.trim()} />
              {(draft.kidsText.trim() || draft.adultsText.trim()) && (
                <SummaryRow label="Guests" value={`${draft.kidsText.trim() || '0'} kids · ${draft.adultsText.trim() || '0'} adults`} />
              )}
              <SummaryRow
                label="Who pays for what guests order during the party"
                value={draft.guestOrdersPaidBy ? PARTY_DEPOSIT_RULE_WORDS[draft.guestOrdersPaidBy] : '—'}
              />
            </div>
            <div className="rounded-xl border p-4 space-y-1.5">
              {summary.lines.map((l) => (
                <div key={l.label} className="flex items-center justify-between">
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

        {step === 'saved' && saved && (
          <div className="flex flex-col items-center text-center py-4">
            <div className="w-14 h-14 rounded-full bg-emerald-500/15 text-emerald-500 flex items-center justify-center mb-3">
              <PartyPopper className="w-7 h-7" />
            </div>
            <p className="font-semibold">Party booked</p>
            <p className="text-sm text-muted-foreground mt-1">Booking number</p>
            <p className="text-3xl font-black tabular-nums" data-testid="booking-number">{saved.bookingNumber ?? '—'}</p>
            <p className="text-sm mt-3">
              <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${LABEL_STYLE.pending_deposit}`}>{PARTY_BOOKING_LABEL_WORDS.pending_deposit}</span>{' '}
              until a deposit is paid.{depositWords ? ` This till takes a deposit by ${depositWords}.` : ''}
            </p>
            <BookingConfirmationCard eventId={saved.eventId} branchId={branchId} />
          </div>
        )}

        <DialogFooter className="gap-2">
          {step === 'when' && (
            <>
              <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
              <Button className="gap-2" onClick={() => next('package')}>Next <ArrowRight className="w-4 h-4" /></Button>
            </>
          )}
          {step === 'package' && (
            <>
              <Button variant="outline" className="gap-2" onClick={() => setStep('when')}><ArrowLeft className="w-4 h-4" /> Back</Button>
              <Button className="gap-2" disabled={!packages} onClick={() => next('details')}>Next <ArrowRight className="w-4 h-4" /></Button>
            </>
          )}
          {step === 'details' && (
            <>
              <Button variant="outline" className="gap-2" onClick={() => setStep('package')}><ArrowLeft className="w-4 h-4" /> Back</Button>
              <Button className="gap-2" onClick={() => next('summary')}>Next <ArrowRight className="w-4 h-4" /></Button>
            </>
          )}
          {step === 'summary' && (
            <>
              <Button variant="outline" className="gap-2" disabled={saving} onClick={() => setStep('details')}><ArrowLeft className="w-4 h-4" /> Back</Button>
              {approvedRequestId ? (
                <Button className="gap-2" disabled={saving || !branchId || !mayBook} onClick={() => void saveBooking(approvedRequestId)}>
                  {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                  {saving ? 'Saving…' : 'Save booking'}
                </Button>
              ) : approvalAsk ? (
                <Button className="gap-2" onClick={() => setApprovalOpen(true)} data-testid="booking-approval-open">
                  <ShieldAlert className="w-4 h-4" /> Manager approval
                </Button>
              ) : slotFull ? (
                <Button className="gap-2" onClick={() => askManagerApproval(null)}>
                  <ShieldAlert className="w-4 h-4" /> Ask a manager to approve
                </Button>
              ) : (
                <Button className="gap-2" disabled={saving || !branchId || !mayBook} onClick={() => void saveBooking()}>
                  {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                  {saving ? 'Saving…' : 'Save booking'}
                </Button>
              )}
            </>
          )}
          {step === 'saved' && (
            <>
              <Button variant="outline" onClick={() => finish(false)}>Done</Button>
              <Button className="gap-2" onClick={() => finish(true)}><PiggyBank className="w-4 h-4" /> Take deposit now</Button>
            </>
          )}
        </DialogFooter>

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
      </DialogContent>
    </Dialog>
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

function DayParties({
  parties,
  loaded,
  date,
  overlappingIds,
}: {
  parties: PartyBooking[];
  loaded: boolean;
  date: string;
  overlappingIds: Set<string>;
}) {
  return (
    <div className="rounded-xl border p-3">
      <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-muted-foreground mb-2">
        <CalendarDays className="w-4 h-4" />
        Parties booked on {fmtDate(date)}
      </div>
      {!loaded ? (
        <p className="text-sm text-muted-foreground">Reading the day…</p>
      ) : parties.length === 0 ? (
        <p className="text-sm text-muted-foreground">No parties booked yet.</p>
      ) : (
        <ul className="space-y-1.5">
          {parties.map((p) => (
            <li
              key={p.id}
              className={`flex items-center justify-between gap-3 rounded-lg px-2 py-1.5 text-sm ${overlappingIds.has(p.id) ? 'bg-amber-500/10' : ''}`}
            >
              <span className="tabular-nums font-semibold w-28 shrink-0">
                {p.startTime}
                {p.endTime ? `–${p.endTime}` : ''}
              </span>
              <span className="flex-1 truncate">{p.title}</span>
              {p.status === 'cancelled' ? (
                <span className="rounded-full px-2 py-0.5 text-[10px] font-bold uppercase bg-destructive/15 text-destructive">Cancelled</span>
              ) : p.bookingLabel ? (
                <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${LABEL_STYLE[p.bookingLabel]}`}>
                  {PARTY_BOOKING_LABEL_WORDS[p.bookingLabel]}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

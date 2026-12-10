import { useState, type ReactNode } from 'react';
import { Cake, ChevronDown, ChevronRight } from 'lucide-react';
import { PARTY_BOOKING_LABEL_WORDS, customPartyAdmissionOf, customPartyCreditNoteOf, partyBookingLabelOf, type CustomPartyLine, type PartyBookingPackage } from '@oto/shared';
import { QuantityStepper } from '@/components/shared/QuantityStepper';
import { satangText } from '@/lib/bahtText';
import { dayHeadingOf } from '../calendar/partyCalendarDays';
import { bookingEndTimeOf, bookingSummaryOf, countShown } from './bookingDraft';
import type { BirthdaySaleState } from './birthdaySaleStore';
import { CustomPartyLineRow } from './custom/CustomPartyLineRow';
import {
  CUSTOM_PARTY_ADMISSION_REQUIRED,
  customDraftSummaryOf,
  customLineLabelOf,
  customOfSale,
  customSummaryLinesOf,
  withPrice,
  withQuantity,
  withoutLine,
  type CustomPartyDraft,
} from './custom/customPartyDraft';

const LABEL_STYLE = {
  pending_deposit: 'bg-amber-500/15 text-amber-600',
  confirmed: 'bg-emerald-500/15 text-emerald-600',
} as const;

function Row({ label, value, testId }: { label: string; value: string | null; testId?: string }) {
  return (
    <div className="min-h-7 py-1 flex items-start justify-between gap-3 text-sm" data-testid={testId}>
      <span className="text-muted-foreground shrink-0">{label}</span>
      <span className={`text-right break-words min-w-0 ${value ? 'font-semibold' : 'text-muted-foreground/60'}`}>{value ?? '—'}</span>
    </div>
  );
}

/** SCRUM-1218 — what the order review may change on a Custom Party, on the steps that allow it. */
export interface BirthdayOrderPanelEdit {
  /** Build the party: each line opens its quantity, its price and Remove on a press. */
  lines: boolean;
  /** A change to the party's lines (its kids' and adults' admission among them). */
  onCustom: (next: CustomPartyDraft) => void;
  /** A party with no kids' ticket: its guests are the booking's own Kids and Adults (as typed: empty is not said). */
  onCounts: (kidsText: string, adultsText: string) => void;
  /** The words under a line (a programme's limit, how its extra children are counted). */
  wordsOf?: (line: CustomPartyLine) => string | null;
}

/**
 * SCRUM-1200 — THE BOOKING SO FAR, always beside the steps, as the order
 * panel is beside the ticket steps: the date and its price day, the time, the
 * package at that date's price, the host's details and the guests, then Total,
 * Paid and Balance and the label the booking reads.
 *
 * SCRUM-1218 — on a Custom Party it is also where the party changes: on Build
 * the party each line opens its own controls on a press (as "Change lines"
 * draws them), and on Build and on Host and guests the Guests row opens the
 * kids and adults. With admission lines those are the lines' quantities; with
 * none, the booking's own counts. Every other step reads it only.
 */
export function BirthdayOrderPanel({
  sale,
  pkg,
  rateMode,
  edit = null,
  beforeTotals = null,
}: {
  sale: BirthdaySaleState;
  pkg: PartyBookingPackage | null;
  rateMode: 'weekday' | 'weekend' | null;
  edit?: BirthdayOrderPanelEdit | null;
  /** SCRUM-1236 — what stands just above the totals (on Date and time, the chosen day's parties). */
  beforeTotals?: ReactNode;
}) {
  const [openLine, setOpenLine] = useState<string | null>(null);
  const [guestsOpen, setGuestsOpen] = useState(false);
  const d = sale.draft;
  const endTime = bookingEndTimeOf(d.startTime, pkg?.hours ?? null);
  const paidSatang = Math.round(sale.deposit.recordedBaht * 100);
  // SCRUM-1200 — a Custom Party: its lines, their total, and the food credit shown but not applied.
  const custom = customOfSale(sale, pkg);
  const customSummary = custom ? customDraftSummaryOf(custom) : null;
  const summary = bookingSummaryOf(pkg, paidSatang, custom ? customSummaryLinesOf(custom) : null);
  const label = partyBookingLabelOf({ appEventType: 'birthday', appStatus: 'upcoming', depositSatang: paidSatang });
  // SCRUM-1218 — a Custom Party with no kids' ticket counts its guests as a fixed package does.
  const fromAdmission = !!customSummary?.hasAdmission;
  const kidsText = fromAdmission ? String(customSummary!.kids) : d.kidsText.trim();
  const adultsText = fromAdmission ? String(customSummary!.adults) : d.adultsText.trim();
  const guests = [kidsText ? `${kidsText} kids` : null, adultsText ? `${adultsText} adults` : null]
    .filter(Boolean)
    .join(' · ');
  // The Guests row changes the counts once there is something to count: the kids' ticket, or (admission
  // not required) the booking's own counts. Before the ticket it reads as before.
  const guestsEditable = !!edit && (fromAdmission || !CUSTOM_PARTY_ADMISSION_REQUIRED);
  const linesEditable = !!edit?.lines && !!custom;
  const changeCustom = (next: CustomPartyDraft) => edit?.onCustom(next);
  return (
    <div className="flex-1 min-h-0 flex flex-col gap-2" data-testid="birthday-order-panel">
      <div className="shrink-0 h-7 flex items-center gap-2.5">
        <Cake className="w-5 h-5 text-primary" />
        <h3 className="text-xl font-bold">Birthday party</h3>
      </div>
      {/* SCRUM-1236 — the rows, then the totals at the foot; past the pane's height it scrolls on its own. */}
      <div className="flex-1 min-h-0 overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden flex flex-col">
      <div className="flex flex-col">
        <Row
          label="Date"
          value={/^\d{4}-\d{2}-\d{2}$/.test(d.date) ? `${dayHeadingOf(d.date, true)}${rateMode ? ` · ${rateMode === 'weekend' ? 'Weekend' : 'Weekday'} price` : ''}` : null}
          testId="birthday-panel-date"
        />
        <Row label="Time" value={d.startTime ? `${d.startTime}${endTime ? ` to ${endTime}` : ''}` : null} />
        <Row label="Package" value={pkg ? pkg.name : null} />
        <Row label="Host" value={d.hostName.trim() || null} />
        <Row label="Birthday child" value={d.childName.trim() || null} />
        <Row label="Phone" value={d.phone.trim() || null} />
        {guestsEditable ? (
          <GuestsRow
            value={guests || null}
            open={guestsOpen}
            onToggle={() => setGuestsOpen((o) => !o)}
            kids={fromAdmission ? customSummary!.kids : countShown(d.kidsText)}
            adults={fromAdmission ? customSummary!.adults : countShown(d.adultsText)}
            minKids={fromAdmission ? 1 : 0}
            onKids={(n) => {
              const kidsLine = custom ? customPartyAdmissionOf(custom.lines).kids : null;
              if (fromAdmission && custom && kidsLine) changeCustom(withQuantity(custom, kidsLine.id, n));
              else edit!.onCounts(n > 0 ? String(n) : '', d.adultsText);
            }}
            onAdults={(n) => {
              const adultsLine = custom ? customPartyAdmissionOf(custom.lines).adults : null;
              if (fromAdmission && custom && adultsLine) changeCustom(withQuantity(custom, adultsLine.id, n));
              else edit!.onCounts(d.kidsText, n > 0 ? String(n) : '');
            }}
          />
        ) : (
          <Row label="Guests" value={guests || null} />
        )}
        {sale.saved && <Row label="Booking no." value={sale.saved.bookingNumber} />}
      </div>
      <div className="flex-1 min-h-2" />
      {beforeTotals}
      <div className="shrink-0 border-t pt-1.5 flex flex-col">
        {linesEditable && customSummary && custom
          ? customSummary.lines.map((total) => {
              const line = custom.lines.find((l) => l.id === total.id) ?? total;
              if (openLine === line.id) {
                return (
                  <CustomPartyLineRow
                    key={line.id}
                    line={line}
                    total={total.totalSatang}
                    freeAdults={customSummary.adultsIncluded}
                    onQuantity={(n) => changeCustom(withQuantity(custom, line.id, n))}
                    onPrice={(basis, agreed) => changeCustom(withPrice(custom, line.id, basis, agreed))}
                    onRemove={() => {
                      setOpenLine(null);
                      changeCustom(withoutLine(custom, line.id));
                    }}
                    words={edit?.wordsOf?.(line) ?? null}
                    onCollapse={() => setOpenLine(null)}
                  />
                );
              }
              return (
                <button
                  key={line.id}
                  type="button"
                  onClick={() => setOpenLine(line.id)}
                  aria-expanded="false"
                  className="w-full flex items-center justify-between gap-2 text-sm rounded-lg -mx-1.5 px-1.5 py-1 text-left hover:bg-muted/50"
                  data-testid="birthday-panel-line"
                >
                  <span className="flex items-center gap-1 min-w-0">
                    <ChevronRight className="w-3.5 h-3.5 shrink-0 text-muted-foreground" />
                    <span className="truncate">{customLineLabelOf(total, customSummary.adultsIncluded)}</span>
                  </span>
                  <span className="tabular-nums">฿{satangText(total.totalSatang)}</span>
                </button>
              );
            })
          : summary.lines.map((l, i) => (
              <div key={`${i}:${l.label}`} className="min-h-7 py-1 flex items-start justify-between gap-2 text-sm" data-testid="birthday-panel-line">
                <span className="min-w-0 break-words">{l.label}</span>
                <span className="tabular-nums">฿{satangText(l.amountSatang)}</span>
              </div>
            ))}
        {linesEditable && custom && custom.lines.length > 0 && (
          <p className="text-[11px] text-muted-foreground" data-testid="birthday-panel-lines-hint">
            Press a line to change its quantity or price, or to remove it.
          </p>
        )}
        <div className="h-[34px] flex items-center justify-between">
          <span className="text-xl font-bold">Total</span>
          <span className="text-[22px] font-extrabold tabular-nums" data-testid="birthday-panel-total">฿{satangText(summary.totalSatang)}</span>
        </div>
        <div className="h-[26px] flex items-center justify-between text-sm text-muted-foreground">
          <span>Paid</span>
          <span className="font-semibold tabular-nums">฿{satangText(summary.paidSatang)}</span>
        </div>
        <div className="min-h-[26px] flex items-center justify-between gap-2 text-sm font-bold text-amber-600">
          <span>Balance</span>
          <span className="flex items-center gap-2">
            {label && (
              <span className={`h-5 px-2 rounded-full flex items-center text-[10px] font-bold uppercase tracking-wide whitespace-nowrap ${LABEL_STYLE[label]}`}>
                {PARTY_BOOKING_LABEL_WORDS[label]}
              </span>
            )}
            <span className="tabular-nums">฿{satangText(summary.balanceSatang)}</span>
          </span>
        </div>
        {customSummary && (
          <p className="text-[11px] text-muted-foreground" data-testid="custom-credit-note">
            {customPartyCreditNoteOf(customSummary.creditPreview, satangText)}
          </p>
        )}
      </div>
      </div>
    </div>
  );
}

/** SCRUM-1218 — the Guests row as a press: it opens the kids and adults steppers right under it. */
function GuestsRow({
  value,
  open,
  onToggle,
  kids,
  adults,
  minKids,
  onKids,
  onAdults,
}: {
  value: string | null;
  open: boolean;
  onToggle: () => void;
  kids: number;
  adults: number;
  minKids: number;
  onKids: (n: number) => void;
  onAdults: (n: number) => void;
}) {
  return (
    <div className={open ? 'rounded-xl border p-2.5 -mx-2.5 space-y-2' : ''} data-testid="birthday-panel-guests">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="w-full flex items-start justify-between gap-3 text-sm text-left rounded-lg hover:bg-muted/50"
        data-testid="birthday-panel-guests-toggle"
      >
        <span className="text-muted-foreground shrink-0 flex items-center gap-1">
          {open ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
          Guests
        </span>
        <span className="text-right min-w-0">
          <span className={`font-medium break-words ${value ? '' : 'text-muted-foreground/60'}`}>{value ?? '—'}</span>
          {!open && <span className="block text-[11px] font-semibold text-primary">Change</span>}
        </span>
      </button>
      {open && (
        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1">
            <span className="text-xs text-muted-foreground">Kids</span>
            <QuantityStepper size="sm" value={kids} min={minKids} max={500} onChange={onKids} ariaLabel="kid" />
          </div>
          <div className="space-y-1">
            <span className="text-xs text-muted-foreground">Adults</span>
            <QuantityStepper size="sm" value={adults} min={0} max={500} onChange={onAdults} ariaLabel="adult" />
          </div>
        </div>
      )}
    </div>
  );
}

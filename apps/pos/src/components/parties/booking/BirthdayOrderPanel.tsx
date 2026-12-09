import { Cake } from 'lucide-react';
import { PARTY_BOOKING_LABEL_WORDS, PARTY_DEPOSIT_RULE_WORDS, customPartyCreditNoteOf, partyBookingLabelOf, type PartyBookingPackage } from '@oto/shared';
import { satangText } from '@/lib/bahtText';
import { dayHeadingOf } from '../calendar/partyCalendarDays';
import { bookingEndTimeOf, bookingSummaryOf } from './bookingDraft';
import type { BirthdaySaleState } from './birthdaySaleStore';
import { customDraftSummaryOf, customOfSale, customSummaryLinesOf } from './custom/customPartyDraft';

const LABEL_STYLE = {
  pending_deposit: 'bg-amber-500/15 text-amber-500',
  confirmed: 'bg-emerald-500/15 text-emerald-500',
} as const;

function Row({ label, value, testId }: { label: string; value: string | null; testId?: string }) {
  return (
    <div className="flex items-start justify-between gap-3 text-sm" data-testid={testId}>
      <span className="text-muted-foreground shrink-0">{label}</span>
      <span className={`text-right font-medium break-words min-w-0 ${value ? '' : 'text-muted-foreground/60'}`}>{value ?? '—'}</span>
    </div>
  );
}

/**
 * SCRUM-1200 — THE BOOKING SO FAR, always beside the steps, as the order
 * panel is beside the ticket steps: the date and its price day, the time, the
 * package at that date's price, the host's details and the guests, then Total,
 * Paid and Balance and the label the booking reads.
 */
export function BirthdayOrderPanel({
  sale,
  pkg,
  rateMode,
}: {
  sale: BirthdaySaleState;
  pkg: PartyBookingPackage | null;
  rateMode: 'weekday' | 'weekend' | null;
}) {
  const d = sale.draft;
  const endTime = bookingEndTimeOf(d.startTime, pkg?.hours ?? null);
  const paidSatang = Math.round(sale.deposit.recordedBaht * 100);
  // SCRUM-1200 — a Custom Party: its lines, their total, and the food credit shown but not applied.
  const custom = customOfSale(sale, pkg);
  const customSummary = custom ? customDraftSummaryOf(custom) : null;
  const summary = bookingSummaryOf(pkg, paidSatang, custom ? customSummaryLinesOf(custom) : null);
  const label = partyBookingLabelOf({ appEventType: 'birthday', appStatus: 'upcoming', depositSatang: paidSatang });
  const kidsText = customSummary ? String(customSummary.kids) : d.kidsText.trim();
  const adultsText = customSummary ? String(customSummary.adults) : d.adultsText.trim();
  const guests = [kidsText ? `${kidsText} kids` : null, adultsText ? `${adultsText} adults` : null]
    .filter(Boolean)
    .join(' · ');
  return (
    <div className="flex flex-col h-full min-h-0" data-testid="birthday-order-panel">
      <div className="flex items-center gap-2 mb-4">
        <Cake className="w-5 h-5 text-primary" />
        <h3 className="text-xl font-bold">Birthday party</h3>
      </div>
      <div className="space-y-2">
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
        <Row label="Guests" value={guests || null} />
        <Row label="Guests' orders" value={d.guestOrdersPaidBy ? PARTY_DEPOSIT_RULE_WORDS[d.guestOrdersPaidBy] : null} />
        {sale.saved && <Row label="Booking number" value={sale.saved.bookingNumber} />}
      </div>
      <div className="mt-auto pt-4 border-t space-y-1.5">
        {summary.lines.map((l, i) => (
          <div key={`${i}:${l.label}`} className="flex items-center justify-between gap-2 text-sm" data-testid="birthday-panel-line">
            <span className="truncate">{l.label}</span>
            <span className="tabular-nums">฿{satangText(l.amountSatang)}</span>
          </div>
        ))}
        <div className="flex items-center justify-between font-bold text-lg">
          <span>Total</span>
          <span className="tabular-nums" data-testid="birthday-panel-total">฿{satangText(summary.totalSatang)}</span>
        </div>
        <div className="flex items-center justify-between text-muted-foreground">
          <span>Paid</span>
          <span className="tabular-nums">฿{satangText(summary.paidSatang)}</span>
        </div>
        <div className="flex items-center justify-between font-bold text-amber-500">
          <span>Balance</span>
          <span className="tabular-nums">฿{satangText(summary.balanceSatang)}</span>
        </div>
        {customSummary && (
          <p className="text-[11px] text-muted-foreground" data-testid="custom-credit-note">
            {customPartyCreditNoteOf(customSummary.creditPreview, satangText)}
          </p>
        )}
        {label && (
          <div className="pt-1">
            <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${LABEL_STYLE[label]}`}>{PARTY_BOOKING_LABEL_WORDS[label]}</span>
          </div>
        )}
      </div>
    </div>
  );
}

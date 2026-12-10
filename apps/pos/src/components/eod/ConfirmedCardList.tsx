import type { EodConfirmedCard, EodLine } from '@oto/shared';
import { groupedSatangText } from '@/lib/bahtText';
import { getBranchTimezone } from '@/lib/pricingMode';
import { NO_TERMINAL_CHANNEL } from '@/lib/endOfDay';

const timeOf = (iso: string | null) =>
  iso ? new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: getBranchTimezone() }) : '—';

/**
 * SCRUM-1238 — each card payment staff confirmed by hand on this day, with the
 * reference number from the card machine's payment receipt that was asked
 * before Confirm, so the receipts can be matched one by one: the "Card ·
 * confirmed by staff" line's own, then those counted on Party prepayments.
 * Shown under the reconciliation only when there are any.
 */
export function ConfirmedCardList({ lines }: { lines: readonly EodLine[] }) {
  const own = lines.find((line) => line.channel === NO_TERMINAL_CHANNEL)?.confirmedCards ?? [];
  const party = lines.find((line) => line.channel === 'party_prepay')?.confirmedCards ?? [];
  if (own.length === 0 && party.length === 0) return null;
  const row = (card: EodConfirmedCard, key: string, partyMoney: boolean) => (
    <li key={key} className="flex items-baseline justify-between gap-3">
      <span className="min-w-0">
        {timeOf(card.at)} · Reference <span className="font-medium text-foreground">{card.reference ?? 'not given'}</span>
        {partyMoney ? ' · Party prepayments' : ''}
      </span>
      <span className="shrink-0 tabular-nums">฿{groupedSatangText(card.amountSatang)}</span>
    </li>
  );
  return (
    <div className="mt-3 text-sm text-muted-foreground" data-testid="eod-confirmed-cards">
      <p className="font-medium">Card · confirmed by staff, by receipt reference</p>
      <ul>
        {own.map((card, i) => row(card, `own-${i}`, false))}
        {party.map((card, i) => row(card, `party-${i}`, true))}
      </ul>
    </div>
  );
}

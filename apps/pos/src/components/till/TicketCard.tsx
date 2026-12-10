import { TicketType, CustomerTier } from '@/types';
import { tierPriceTHB, unpricedReason } from '@/lib/pricing';
import { Card } from '@/components/ui/card';
import { Clock, AlertTriangle } from 'lucide-react';
import type { SupportedLang } from '@/i18n/types';
import { ticketCardCopy } from '@/lib/ticketCardCopy';
import { bahtText } from '@/lib/bahtText';

interface TicketCardProps {
  ticket: TicketType;
  tier: CustomerTier;
  onClick: () => void;
  selected?: boolean;
  /**
   * The customer's language, on a customer-facing surface only (the /book
   * picker). Left out on the staff till, which shows the original name and
   * English captions whatever the customer display panel beside it is set to:
   * the till and that panel share one LanguageProvider, so reading the context
   * here turned the staff cards Russian with the display (SCRUM-698).
   */
  lang?: SupportedLang;
  /**
   * SCRUM-1236 — the counter till's ticket grid, as the owner's design draws
   * it: a 112px tile, the name and length at the top, the price at the foot,
   * and how many people this ticket already has on the order in a badge in
   * its corner. Left out on the /book picker and the drop-off form, which
   * keep the card as it was.
   */
  tile?: boolean;
  /** Tile only — the people (kids and adults) on the order on this ticket. */
  count?: number;
}

/** SCRUM-1236 — the tile's frame: the design's 16px corners, no shadow, 112px tall at least. */
const TILE = 'relative min-h-[112px] rounded-2xl shadow-none px-3.5 pt-3.5 pb-3 flex flex-col justify-between gap-2';

/**
 * Shared ticket card (staff till + customer /book picker). The words come
 * from `ticketCardCopy`: translated for a customer surface that names its
 * language, the original name and English for staff.
 *
 * THE REFUSAL IS HERE — SCRUM-228. A tier nobody has priced on this ticket used
 * to draw ฿0 on a card that added itself to the cart like any other, and the
 * sale then travelled the whole way to "Please pay ฿0" on the visitor's screen,
 * where the only thing standing between it and a free day out was the
 * platform's generic price-mismatch check at the write. The choice is refused at
 * the moment it is made instead: the card carries no figure, says which price is
 * missing and where it is set, and does not answer a press.
 */
export function TicketCard({ ticket, tier, onClick, selected, lang, tile = false, count = 0 }: TicketCardProps) {
  const copy = ticketCardCopy(ticket, lang);
  const price = tierPriceTHB(ticket, tier);

  if (tile) {
    const head = (
      <span className={`flex flex-col gap-1 ${count > 0 ? 'pr-7' : ''}`}>
        <span className="text-[15px] font-bold leading-tight">{copy.name}</span>
        <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Clock className="h-3.5 w-3.5 shrink-0" />
          <span>{ticket.durationLabel}</span>
        </span>
      </span>
    );
    if (price === null) {
      return (
        <Card aria-disabled="true" className={`${TILE} border-dashed bg-muted/60 cursor-not-allowed opacity-75`}>
          {head}
          <span className="flex flex-col gap-1">
            <span className="flex items-baseline gap-1">
              <span className="text-xl font-extrabold text-muted-foreground">—</span>
              <span className="text-[11px] text-muted-foreground">Not priced</span>
            </span>
            <span className="flex items-start gap-1.5 text-xs font-medium text-amber-700">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-px" />
              <span>{unpricedReason(ticket.name, tier)}</span>
            </span>
          </span>
        </Card>
      );
    }
    const chosen = selected || count > 0;
    return (
      <Card
        className={`${TILE} cursor-pointer transition-all active:scale-[0.98] ${
          chosen ? 'border-[1.5px] border-primary bg-primary/[0.07]' : 'bg-card hover:border-primary/50'
        }`}
        onClick={onClick}
      >
        {head}
        <span className="flex items-baseline gap-1">
          <span className="text-xl font-extrabold">฿{bahtText(price)}</span>
          <span className="text-[11px] text-muted-foreground">{copy.perPerson}</span>
        </span>
        {count > 0 && (
          <span
            className="absolute top-2.5 right-2.5 min-w-6 h-6 px-[7px] rounded-full bg-primary text-primary-foreground text-xs font-bold flex items-center justify-center tabular-nums"
            data-testid="ticket-tile-count"
          >
            {count}
          </span>
        )}
      </Card>
    );
  }

  if (price === null) {
    return (
      <Card aria-disabled="true" className="p-6 border-dashed cursor-not-allowed opacity-70">
        <div className="flex justify-between items-start mb-4">
          <div>
            <h3 className="font-bold text-xl">{copy.name}</h3>
            <div className="flex items-center text-muted-foreground text-sm mt-1 gap-1">
              <Clock className="h-4 w-4" />
              <span>{ticket.durationLabel}</span>
            </div>
          </div>
          <div className="text-right">
            <div className="font-bold text-xl text-muted-foreground">—</div>
            <div className="text-xs text-muted-foreground">Not priced</div>
          </div>
        </div>
        <div className="flex items-start gap-2 text-xs font-medium text-amber-300">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{unpricedReason(ticket.name, tier)}</span>
        </div>
      </Card>
    );
  }

  return (
    <Card
      className={`p-6 cursor-pointer transition-all active:scale-[0.98] ${selected ? 'border-primary bg-primary/10 shadow-md ring-1 ring-primary' : 'hover:border-primary/50'}`}
      onClick={onClick}
    >
      <div className="flex justify-between items-start mb-4">
        <div>
          <h3 className="font-bold text-xl">{copy.name}</h3>
          <div className="flex items-center text-muted-foreground text-sm mt-1 gap-1">
            <Clock className="h-4 w-4" />
            <span>{ticket.durationLabel}</span>
          </div>
        </div>
        <div className="text-right">
          <div className="font-bold text-xl text-primary">฿{price}</div>
          <div className="text-xs text-muted-foreground">{copy.perPerson}</div>
        </div>
      </div>
    </Card>
  );
}

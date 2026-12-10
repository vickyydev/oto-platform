import { useMemo, useState } from 'react';
import { TicketType, CustomerTier, CartLine, AddOnVariantQty } from '@/types';
import { getTicketTypes, getAddOns } from '@/mockApi';
import { Button } from '@/components/ui/button';
import { TicketCard } from './TicketCard';
import { CollectedTick } from './campaigns/CampaignsDoor';
import { canAddCampaignTicket, lineTierFor, ticketsForStep, voucherTickNeeded, type CampaignGroup } from '@/lib/campaigns';
import { QuantityStepper } from '@/components/shared/QuantityStepper';
import { AddOnsGrid } from './AddOnsGrid';
import { setAddOnQty, setAddOnVariants } from '@/lib/pricing';
import { ArrowLeft, ArrowRight, Baby, User, HandHeart, Ticket, type LucideIcon } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { PricingModePill } from '@/components/shared/PricingModeIndicator';

function ParticipantStepper({
  icon: Icon,
  label,
  description,
  price,
  value,
  max,
  onChange,
}: {
  icon: LucideIcon;
  label: string;
  description?: string;
  price?: number;
  value: number;
  max?: number;
  onChange: (next: number) => void;
}) {
  const active = value > 0;
  // SCRUM-1236 — one row as the owner's design draws an order line's people:
  // the icon in a round well, the name and its caption, the stepper at the end.
  return (
    <Card
      className={`rounded-2xl shadow-none px-3.5 py-3 flex items-center gap-3 md:@max-xl/step:flex-col md:@max-xl/step:items-start ${
        active ? 'border-[1.5px] border-primary bg-primary/[0.07]' : 'bg-card'
      }`}
    >
      <div className="flex items-center gap-3 min-w-0 flex-1 md:@max-xl/step:w-full">
        <div
          className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${
            active ? 'bg-primary/15 text-primary' : 'bg-muted text-muted-foreground'
          }`}
        >
          <Icon className="w-5 h-5" />
        </div>
        <div className="min-w-0 flex-1 md:@max-xl/step:w-full">
          <div className="text-[15px] font-bold leading-tight">{label}</div>
          {description && <div className="text-xs text-muted-foreground leading-snug md:@max-xl/step:whitespace-normal">{description}</div>}
          {typeof price === 'number' && (
            <div className="text-xs text-primary font-medium mt-0.5">฿{price} each</div>
          )}
          {typeof max === 'number' && max === 0 && (
            <div className="text-xs text-destructive font-medium mt-0.5">Out of stock</div>
          )}
        </div>
      </div>
      <div className="flex justify-center shrink-0 md:@max-xl/step:w-full">
        <QuantityStepper value={value} max={max} onChange={onChange} ariaLabel={label} size="sm" />
      </div>
    </Card>
  );
}

/** SCRUM-1236 — a section's heading, as the owner's design writes them: small capitals, muted. */
const SECTION = 'text-[13px] font-bold uppercase tracking-[0.5px] text-muted-foreground';
/** SCRUM-1236 — the title row's buttons: 36px, the design's 10px corners, 13px words. */
const HEAD_BUTTON = 'h-9 gap-1.5 rounded-[10px] px-3 text-[13px] font-semibold';

interface StepAddTicketProps {
  tier: CustomerTier;
  activeLine: CartLine | null;
  hasLines: boolean;
  onSelectTicket: (ticket: TicketType, options?: { voucherCollected?: boolean }) => void;
  /**
   * SCRUM-1203 — the campaign this sale came in by: its tickets first (and only
   * them until a line is on), then the regular ones. Left out (Park Admission,
   * a party tab): the regular tickets, as before.
   */
  campaign?: CampaignGroup | null;
  onUpdateLine: (id: string, updates: Partial<Pick<CartLine, 'kids' | 'adults' | 'socks' | 'addOns'>>) => void;
  onAddDropOff: () => void;
  onBackToGrid: () => void;
  onDone: () => void;
  /**
   * SCRUM-1236 — the order's lines, read only for the badge on each ticket
   * tile (how many people the order has on that ticket). Left out, no badge.
   */
  lines?: readonly CartLine[];
  // Hide the "Add drop-off child" action. Used when ticketing into a party tab,
  // where drop-off (a supervised-care registration) isn't part of the charge.
  hideDropOff?: boolean;
}

export function StepAddTicket({
  tier,
  activeLine,
  hasLines,
  onSelectTicket,
  onUpdateLine,
  onAddDropOff,
  onBackToGrid,
  onDone,
  hideDropOff = false,
  campaign = null,
  lines = [],
}: StepAddTicketProps) {
  const allTickets = useMemo(() => getTicketTypes(), []);
  const offered = ticketsForStep(allTickets, campaign, hasLines);
  const allAddOns = useMemo(() => getAddOns(), []);
  // SCRUM-1203 — a ticket that needs a physical voucher waits here for the tick.
  const [voucherFor, setVoucherFor] = useState<TicketType | null>(null);
  const [voucherTicked, setVoucherTicked] = useState(false);
  const pick = (t: TicketType) => {
    if (voucherTickNeeded(t)) {
      setVoucherFor(t);
      setVoucherTicked(false);
      return;
    }
    onSelectTicket(t);
  };
  // SCRUM-1236 — the people already on the order on a ticket, for its tile's badge.
  const peopleOn = (t: TicketType) =>
    lines
      .filter((l) => l.ticketType.id === t.id && !l.dropOff && !l.extraCredit && !l.promoItem)
      .reduce((n, l) => n + l.kids + l.adults, 0);
  // SCRUM-1236 — three tiles a row where the column is 36rem or wider (the
  // iPad mini's), two under it, one in the narrow split view.
  const cards = (list: TicketType[]) => (
    <div className="grid grid-cols-2 gap-2.5 @xl/step:grid-cols-3 md:@max-sm/step:grid-cols-1">
      {list.map((t) => (
        <TicketCard key={t.id} tile ticket={t} tier={lineTierFor(t, tier)} selected={voucherFor?.id === t.id} count={peopleOn(t)} onClick={() => pick(t)} />
      ))}
    </div>
  );

  if (!activeLine) {
    return (
      <div className="@container/step flex flex-col gap-3 h-full animate-in fade-in slide-in-from-right-4 duration-300">
        {/* SCRUM-1236 — the owner's design: the title, then the step's own
            buttons and today's pricing at the right of the same row. */}
        <div className="flex justify-between items-center gap-3 min-h-9 md:@max-xl/step:flex-wrap">
          <h2 className="text-[22px] font-bold leading-tight">Add to Sale</h2>
          <div className="flex items-center gap-2 md:@max-xl/step:flex-wrap">
            {!hideDropOff && (
              <Button variant="outline" className={`${HEAD_BUTTON} bg-card`} onClick={onAddDropOff}>
                <HandHeart className="w-4 h-4" />
                Add drop-off child
              </Button>
            )}
            {hasLines && (
              <Button variant="secondary" className={HEAD_BUTTON} onClick={onDone}>
                Done Adding
              </Button>
            )}
            <PricingModePill />
          </div>
        </div>

        <div className="flex items-center justify-between gap-x-3 gap-y-1 flex-wrap min-h-6">
          <h3 className={`${SECTION} flex items-center gap-1.5`}>
            <Ticket className="w-4 h-4" />
            Play tickets
          </h3>
          <span className="text-xs text-muted-foreground">Add ticket — select a play ticket for kids and adults</span>
        </div>
        {/* The step's host clips at its own height, so a ticket list taller
            than the screen scrolls here rather than being cut off. */}
        <div className="flex-1 min-h-0 overflow-y-auto pr-1">
          {campaign ? (
            <div className="flex flex-col gap-5">
              {offered.campaign.length > 0 && (
                <div>
                  <h3 className={`${SECTION} mb-2.5`} data-testid="campaign-tickets-heading">{campaign.name}</h3>
                  {cards(offered.campaign)}
                </div>
              )}
              {voucherFor && (
                <div className="flex flex-col gap-3" data-testid="voucher-tick-panel">
                  <CollectedTick label="Voucher collected (one per child)" checked={voucherTicked} onChange={setVoucherTicked} />
                  <div className="flex gap-3">
                    <Button variant="outline" onClick={() => setVoucherFor(null)}>Cancel</Button>
                    <Button disabled={!canAddCampaignTicket(voucherFor, voucherTicked)} data-testid="voucher-tick-add"
                      onClick={() => {
                        if (!canAddCampaignTicket(voucherFor, voucherTicked)) return;
                        const t = voucherFor;
                        setVoucherFor(null);
                        onSelectTicket(t, { voucherCollected: true });
                      }}>
                      Add {voucherFor.name}
                    </Button>
                  </div>
                </div>
              )}
              {offered.regular.length > 0 && (
                <div>
                  <h3 className={`${SECTION} mb-2.5`}>Other tickets</h3>
                  {cards(offered.regular)}
                </div>
              )}
            </div>
          ) : cards(offered.regular)}
        </div>
      </div>
    );
  }

  const setAddOnQuantity = (addOnId: string, quantity: number, variantId?: string) => {
    onUpdateLine(activeLine.id, {
      addOns: setAddOnQty(activeLine.addOns, allAddOns, addOnId, quantity, variantId),
    });
  };

  const setAddOnVariantsForLine = (addOnId: string, breakdown: AddOnVariantQty[]) => {
    onUpdateLine(activeLine.id, {
      addOns: setAddOnVariants(activeLine.addOns, allAddOns, addOnId, breakdown),
    });
  };

  return (
    <div className="@container/step flex flex-col h-full animate-in slide-in-from-bottom-4 duration-300">
      {/* SCRUM-1236 — the title row as on the ticket grid: the title and
          today's pricing, "Back to tickets" at the right. */}
      <div className="mb-3 flex items-center justify-between gap-3 min-h-9">
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          <h2 className="text-[22px] font-bold leading-tight">Configure: {activeLine.ticketType.name}</h2>
          <PricingModePill />
        </div>
        <Button variant="outline" className={`${HEAD_BUTTON} bg-card shrink-0`} onClick={onBackToGrid}>
          <ArrowLeft className="w-4 h-4" />
          Back to tickets
        </Button>
      </div>

      {/* The scroll area. Without it the add-on grid overflowed this box and was
          drawn under the footer on a tablet in portrait, hiding the last row's
          steppers; the footer below is pinned and the list scrolls past it. */}
      <div className="flex-1 min-h-0 overflow-y-auto flex flex-col gap-4 pr-1 pb-1">
        <div>
          <h3 className={`${SECTION} mb-2.5`}>Participants</h3>
          <div className="grid grid-cols-2 gap-2.5">
            <ParticipantStepper
              label="Kids"
              description="Requires adult supervision"
              icon={Baby}
              value={activeLine.kids}
              onChange={(v) => onUpdateLine(activeLine.id, { kids: v })}
            />
            <ParticipantStepper
              label="Adults"
              description="Receives F&B credit"
              icon={User}
              value={activeLine.adults}
              onChange={(v) => onUpdateLine(activeLine.id, { adults: v })}
            />
          </div>
        </div>

        <div>
          <h3 className={`${SECTION} mb-2.5`}>Extras &amp; Add-ons</h3>
          <AddOnsGrid
            selected={activeLine.addOns}
            onSetQuantity={setAddOnQuantity}
            onSetVariants={setAddOnVariantsForLine}
          />
        </div>
      </div>

      {/* SCRUM-1236 — the footer in the shape of the order column's Cancel and
          Pay: 56px, the design's 14px corners, the way on twice as wide. Two
          equal halves in the narrow split view, where a word may wrap. */}
      <div className="shrink-0 mt-3 pt-3 border-t grid grid-cols-[1fr_2fr] gap-2.5 md:@max-xl/step:grid-cols-2">
        <Button variant="outline" className="h-14 rounded-[14px] bg-card text-[15px] font-semibold md:@max-xl/step:h-auto md:@max-xl/step:min-h-14 md:@max-xl/step:px-3 md:@max-xl/step:py-2 md:@max-xl/step:whitespace-normal" onClick={onBackToGrid}>
          Add Another Ticket
        </Button>
        <Button className="h-14 rounded-[14px] gap-2 text-base font-bold md:@max-xl/step:h-auto md:@max-xl/step:min-h-14 md:@max-xl/step:px-3 md:@max-xl/step:py-2 md:@max-xl/step:whitespace-normal" onClick={onDone}>
          Continue
          <ArrowRight className="w-[18px] h-[18px]" />
        </Button>
      </div>
    </div>
  );
}

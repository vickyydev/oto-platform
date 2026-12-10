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
import { ArrowLeft, Baby, User, HandHeart, Ticket, type LucideIcon } from 'lucide-react';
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
  return (
    <Card
      className={`p-4 flex flex-col gap-3 ${
        active ? 'border-primary bg-primary/10 ring-1 ring-primary' : ''
      }`}
    >
      <div className="flex items-center gap-3 md:@max-xl/step:flex-col md:@max-xl/step:items-start">
        <div
          className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
            active ? 'bg-primary/20 text-primary' : 'bg-muted text-muted-foreground'
          }`}
        >
          <Icon className="w-6 h-6" />
        </div>
        <div className="min-w-0 flex-1 md:@max-xl/step:w-full">
          <div className="font-bold text-lg leading-tight">{label}</div>
          {description && <div className="text-xs text-muted-foreground truncate md:@max-xl/step:whitespace-normal">{description}</div>}
          {typeof price === 'number' && (
            <div className="text-xs text-primary font-medium mt-0.5">฿{price} each</div>
          )}
          {typeof max === 'number' && max === 0 && (
            <div className="text-xs text-destructive font-medium mt-0.5">Out of stock</div>
          )}
        </div>
      </div>
      <div className="flex justify-center">
        <QuantityStepper value={value} max={max} onChange={onChange} ariaLabel={label} />
      </div>
    </Card>
  );
}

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
  const cards = (list: TicketType[]) => (
    <div className="grid grid-cols-2 gap-4 md:@max-sm/step:grid-cols-1">
      {list.map((t) => (
        <TicketCard key={t.id} ticket={t} tier={lineTierFor(t, tier)} selected={voucherFor?.id === t.id} onClick={() => pick(t)} />
      ))}
    </div>
  );

  if (!activeLine) {
    return (
      <div className="@container/step flex flex-col h-full animate-in fade-in slide-in-from-right-4 duration-300">
        <div className="flex justify-between items-center mb-6 md:@max-xl/step:flex-wrap md:@max-xl/step:gap-3">
          <h2 className="text-3xl font-bold tracking-tight">Add to Sale</h2>
          <div className="flex items-center gap-3 md:@max-xl/step:flex-wrap">
            {!hideDropOff && (
              <Button variant="outline" size="lg" className="gap-2" onClick={onAddDropOff}>
                <HandHeart className="w-5 h-5" />
                Add drop-off child
              </Button>
            )}
            {hasLines && (
              <Button variant="secondary" size="lg" onClick={onDone}>
                Done Adding
              </Button>
            )}
          </div>
        </div>

        <div className="mb-3 flex items-center gap-2 text-sm text-muted-foreground">
          <Ticket className="w-4 h-4" />
          <span>Add ticket — select a play ticket for kids and adults</span>
          {/* SCRUM-1213 — today's pricing where the ticket is chosen (the top row no
              longer carries it). On this line, not beside the title, so the title's
              row does not wrap at 1024px; its negative margin keeps the line's height. */}
          <div className="ml-auto -my-1 shrink-0">
            <PricingModePill />
          </div>
        </div>
        {/* The step's host clips at its own height, so a ticket list taller
            than the screen scrolls here rather than being cut off. */}
        <div className="flex-1 min-h-0 overflow-y-auto pr-1">
          {campaign ? (
            <div className="flex flex-col gap-5">
              {offered.campaign.length > 0 && (
                <div>
                  <h3 className="text-lg font-semibold mb-3" data-testid="campaign-tickets-heading">{campaign.name}</h3>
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
                  <h3 className="text-lg font-semibold mb-3">Other tickets</h3>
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
      <div className="mb-6 flex items-center justify-between">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-3xl font-bold tracking-tight">Configure: {activeLine.ticketType.name}</h2>
          <PricingModePill />
        </div>
        <Button variant="ghost" className="gap-2" onClick={onBackToGrid}>
          <ArrowLeft className="w-4 h-4" />
          Back to tickets
        </Button>
      </div>

      {/* The scroll area. Without it the add-on grid overflowed this box and was
          drawn under the footer on a tablet in portrait, hiding the last row's
          steppers; the footer below is pinned and the list scrolls past it. */}
      <div className="flex-1 min-h-0 overflow-y-auto flex flex-col gap-6 pr-1 pb-1">
        <div>
          <h3 className="text-xl font-semibold mb-3">Participants</h3>
          <div className="grid grid-cols-2 gap-4">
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
          <h3 className="text-xl font-semibold mb-3">Extras &amp; Add-ons</h3>
          <AddOnsGrid
            selected={activeLine.addOns}
            onSetQuantity={setAddOnQuantity}
            onSetVariants={setAddOnVariantsForLine}
          />
        </div>
      </div>

      <div className="shrink-0 mt-6 pt-6 border-t grid grid-cols-2 gap-4">
        <Button variant="outline" size="lg" className="h-16 text-lg md:@max-xl/step:h-auto md:@max-xl/step:min-h-16 md:@max-xl/step:px-3 md:@max-xl/step:py-2 md:@max-xl/step:whitespace-normal" onClick={onBackToGrid}>
          Add Another Ticket
        </Button>
        <Button size="lg" className="h-16 text-xl font-bold md:@max-xl/step:h-auto md:@max-xl/step:min-h-16 md:@max-xl/step:px-3 md:@max-xl/step:py-2 md:@max-xl/step:whitespace-normal" onClick={onDone}>
          Continue
        </Button>
      </div>
    </div>
  );
}

import { useState } from 'react';
import { ArrowLeft, CalendarDays, Gift, Megaphone, Users, Baby, User, HandHeart } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ScrollArea } from '@/components/ui/scroll-area';
import { QuantityStepper } from '@/components/shared/QuantityStepper';
import { NumberKeypad } from '@/components/till/NumberKeypad';
import { TicketCard } from '@/components/till/TicketCard';
import type { TicketType } from '@/types';
import { tierPriceTHB } from '@/lib/pricing';
import {
  GROUP_SALE_TIER,
  campaignRoute,
  canAddCampaignTicket,
  goldenDropOffRefusal,
  goldenOptions,
  lineTierFor,
  voucherTickNeeded,
  type CampaignGroup,
} from '@/lib/campaigns';

/**
 * The most children one group sale takes on the keypad: the platform's limit
 * for one cart line (`kids`, max 50, in `apps/api/src/routes/sales.ts`). A
 * larger group is rung up as a second sale.
 */
const GROUP_MAX_KIDS = 50;
/** The most accompanying adults on one group line: the platform's `adults` limit, max 50. */
const GROUP_MAX_ADULTS = 50;

/** "31 Dec 2026" from a calendar date. */
const dayLabel = (date: string): string =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

interface CampaignsDoorProps {
  campaigns: CampaignGroup[];
  onBack: () => void;
  /** A standard campaign: the rate step (unless the tickets carry a fixed rate), then its tickets. */
  onStandard: (group: CampaignGroup) => void;
  /** A group campaign, confirmed: straight to payment. */
  onGroupSale: (group: CampaignGroup, ticket: TicketType, kids: number, voucherCollected: boolean, adults: number) => void;
  /** Golden Ticket Entry, the option chosen and the ticket collected. */
  onGolden: (group: CampaignGroup, ticket: TicketType, childAgeYears: number | null) => void;
  /** The supervision policy's answer for a child's age: 'none' | 'drop_off' | 'nanny'. */
  requirementForAge: (age: number) => string;
}

/** A tick staff press for the physical voucher or ticket they took from the guest. */
export function CollectedTick({ label, checked, onChange }: { label: string; checked: boolean; onChange: (next: boolean) => void }) {
  return (
    <label className={`flex items-center gap-3 rounded-xl border p-4 text-lg font-medium cursor-pointer ${
      checked ? 'border-primary bg-primary/10' : 'border-amber-500/50 bg-amber-500/10'}`}>
      <input type="checkbox" className="h-5 w-5" checked={checked} onChange={(e) => onChange(e.target.checked)}
        aria-label={label} data-testid="voucher-collected-tick" />
      <span>{label}</span>
      {!checked && <span className="ml-auto text-sm text-amber-500">Required</span>}
    </label>
  );
}

const ScreenHeader = ({ title, text, onBack, backLabel }: { title: string; text: string; onBack: () => void; backLabel: string }) => (
  <div className="mb-6 shrink-0 flex items-start justify-between gap-4">
    <div className="min-w-0">
      <h2 className="text-3xl font-bold tracking-tight">{title}</h2>
      <p className="text-muted-foreground mt-2 text-lg">{text}</p>
    </div>
    <Button variant="ghost" className="gap-2 shrink-0" onClick={onBack} data-testid="campaign-back">
      <ArrowLeft className="w-4 h-4" />
      {backLabel}
    </Button>
  </div>
);

/** The campaigns on sale today, one card each. */
function CampaignList({ campaigns, onBack, onPick }: { campaigns: CampaignGroup[]; onBack: () => void; onPick: (group: CampaignGroup) => void }) {
  return (
    <div className="@container/step flex flex-col h-full animate-in fade-in slide-in-from-right-4 duration-300" data-testid="campaign-list">
      <ScreenHeader title="Campaigns" text="Campaign tickets are sold without a phone number." onBack={onBack} backLabel="Back to Park Admission" />
      <ScrollArea className="flex-1 min-h-0 -mx-2 px-2">
        {campaigns.length === 0 ? (
          <Card className="p-6 text-center text-muted-foreground bg-card/30 border-dashed">
            <p className="text-sm font-medium">No campaign is on sale today</p>
            <p className="text-xs mt-1 text-muted-foreground/70">Campaigns are switched on, and given their dates, in Admin → Tickets.</p>
          </Card>
        ) : (
          <div className="grid grid-cols-2 gap-4 md:@max-sm/step:grid-cols-1">
            {campaigns.map((group) => (
              <Card key={group.name} role="button" tabIndex={0} onClick={() => onPick(group)}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(group); } }}
                className="p-6 cursor-pointer transition-all active:scale-[0.98] hover:border-primary/50" data-testid="campaign-card">
                <div className="flex items-start gap-3">
                  <div className="w-11 h-11 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                    {group.golden ? <Gift className="w-6 h-6" /> : group.mode === 'group' ? <Users className="w-6 h-6" /> : <Megaphone className="w-6 h-6" />}
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-bold text-xl leading-tight">{group.name}</h3>
                    <div className="text-sm text-muted-foreground mt-1">
                      {group.tickets.map((t) => t.durationLabel || t.name).join(' · ')}
                    </div>
                    <div className="text-xs text-muted-foreground mt-1 flex flex-wrap gap-x-3">
                      {group.mode === 'group' && <span>Group sale: number of children and accompanying adults</span>}
                      {group.voucherRequired && <span>Collect the physical voucher</span>}
                      {group.validUntil && (
                        <span className="inline-flex items-center gap-1"><CalendarDays className="w-3 h-3" />Until {dayLabel(group.validUntil)}</span>
                      )}
                    </div>
                  </div>
                </div>
              </Card>
            ))}
          </div>
        )}
      </ScrollArea>
    </div>
  );
}

/**
 * A GROUP SALE (School, International): the ticket, the number of children,
 * the accompanying adults (included at ฿0), the price to confirm. No phone, no
 * child form; one wristband per child and per adult.
 */
export function GroupSale({ group, onBack, onConfirm }: {
  group: CampaignGroup;
  onBack: () => void;
  onConfirm: (ticket: TicketType, kids: number, voucherCollected: boolean, adults: number) => void;
}) {
  const [ticketId, setTicketId] = useState<string | null>(group.tickets.length === 1 ? group.tickets[0].id : null);
  const [kidsText, setKidsText] = useState('');
  const [adults, setAdults] = useState(0);
  const [ticked, setTicked] = useState(false);
  const ticket = group.tickets.find((t) => t.id === ticketId) ?? null;
  const kids = Math.min(GROUP_MAX_KIDS, Number(kidsText) || 0);
  const tier = ticket ? lineTierFor(ticket, GROUP_SALE_TIER) : GROUP_SALE_TIER;
  const unit = ticket ? tierPriceTHB(ticket, tier) : null;
  const ready = ticket !== null && kids > 0 && unit !== null && canAddCampaignTicket(ticket, ticked);
  return (
    <div className="@container/step flex flex-col h-full animate-in fade-in slide-in-from-right-4 duration-300" data-testid="campaign-group-sale">
      <ScreenHeader title={group.name} text="Group admission: the number of children and the adults who bring them. No phone number, no child forms. Everyone gets a wristband."
        onBack={onBack} backLabel="Back to campaigns" />
      <div className="flex-1 min-h-0 overflow-y-auto flex flex-col gap-6 pr-1 pb-1">
        {group.tickets.length > 1 && (
          <div>
            <h3 className="text-xl font-semibold mb-3">Ticket</h3>
            <div className="grid grid-cols-2 gap-4 md:@max-sm/step:grid-cols-1">
              {group.tickets.map((t) => (
                <TicketCard key={t.id} ticket={t} tier={lineTierFor(t, GROUP_SALE_TIER)} selected={t.id === ticketId} onClick={() => setTicketId(t.id)} />
              ))}
            </div>
          </div>
        )}
        <div>
          <h3 className="text-xl font-semibold mb-3">Number of children</h3>
          <div className="flex flex-col items-center gap-4">
            <QuantityStepper value={kids} max={GROUP_MAX_KIDS}
              onChange={(next) => setKidsText(next > 0 ? String(next) : '')} ariaLabel="Number of children" />
            <NumberKeypad value={kidsText} onChange={(next) => setKidsText(next.replace(/^0+/, ''))} maxLength={3} />
          </div>
        </div>
        <div data-testid="group-adults">
          <h3 className="text-xl font-semibold mb-1">Accompanying adults</h3>
          <p className="text-sm text-muted-foreground mb-3">The teachers or staff who bring the group. Included, no charge.</p>
          <div className="flex flex-col items-center">
            <QuantityStepper value={adults} max={GROUP_MAX_ADULTS} onChange={setAdults} ariaLabel="Accompanying adults" />
          </div>
        </div>
        {ticket && voucherTickNeeded(ticket) && <CollectedTick label="Voucher collected" checked={ticked} onChange={setTicked} />}
        {ticket && (
          <Card className="p-5" data-testid="group-price-confirmation">
            <h3 className="text-lg font-semibold mb-2">Confirm the price</h3>
            {unit === null ? (
              <p className="text-sm text-amber-500">{ticket.name} has no price at this rate. Set it in Admin → Tickets.</p>
            ) : (
              <div className="space-y-1 text-lg">
                <div className="flex justify-between"><span>{ticket.name}</span><span>{kids} {kids === 1 ? 'child' : 'children'}</span></div>
                <div className="flex justify-between text-muted-foreground"><span>Price per child</span><span>฿{unit}</span></div>
                {adults > 0 && (
                  <div className="flex justify-between text-muted-foreground" data-testid="group-adults-included">
                    <span>{adults} accompanying {adults === 1 ? 'adult' : 'adults'}</span><span>Included</span>
                  </div>
                )}
                <div className="flex justify-between font-bold text-2xl border-t pt-2 mt-2"><span>Total</span><span data-testid="group-total">฿{unit * kids}</span></div>
              </div>
            )}
          </Card>
        )}
      </div>
      <div className="shrink-0 mt-6 pt-6 border-t">
        <Button size="lg" className="h-16 w-full text-xl font-bold" disabled={!ready}
          onClick={() => { if (ticket && ready) onConfirm(ticket, kids, ticked, adults); }} data-testid="group-sale-confirm">
          Confirm and take payment
        </Button>
      </div>
    </div>
  );
}

/** The ages the picker offers: a child's ticket, under 1 to 17. */
const AGES = Array.from({ length: 18 }, (_, age) => age);

/**
 * GOLDEN TICKET ENTRY: "Child + Adult" or "Child + Drop-Off", the ticket
 * collected. The drop-off never includes a Nanny: a child whose age needs one
 * is refused here, and Child + Adult offered instead.
 */
export function GoldenEntry({ group, onBack, onConfirm, requirementForAge }: {
  group: CampaignGroup;
  onBack: () => void;
  onConfirm: (ticket: TicketType, childAgeYears: number | null) => void;
  requirementForAge: (age: number) => string;
}) {
  const { childAdult, childDropOff } = goldenOptions(group);
  const [choice, setChoice] = useState<'child_adult' | 'child_dropoff' | null>(
    childAdult && !childDropOff ? 'child_adult' : !childAdult && childDropOff ? 'child_dropoff' : null);
  const [age, setAge] = useState<number | null>(null);
  const [ticked, setTicked] = useState(false);
  const ticket = choice === 'child_adult' ? childAdult : choice === 'child_dropoff' ? childDropOff : null;
  const refusal = choice === 'child_dropoff' && age !== null ? goldenDropOffRefusal(requirementForAge(age)) : null;
  const ready = ticket !== null && ticked && refusal === null && (choice !== 'child_dropoff' || age !== null);
  const option = (value: 'child_adult' | 'child_dropoff', t: TicketType | null, icon: typeof User, title: string, text: string) => {
    if (!t) return null;
    const Icon = icon;
    const active = choice === value;
    return (
      <Card role="button" tabIndex={0} onClick={() => setChoice(value)}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setChoice(value); } }}
        className={`p-5 cursor-pointer flex items-center gap-4 ${active ? 'border-primary bg-primary/10 ring-1 ring-primary' : 'hover:border-primary/50'}`}
        data-testid={`golden-option-${value}`}>
        <div className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${active ? 'bg-primary/20 text-primary' : 'bg-muted text-muted-foreground'}`}>
          <Icon className="w-6 h-6" />
        </div>
        <div className="min-w-0">
          <div className="font-bold text-lg leading-tight">{title}</div>
          <div className="text-xs text-muted-foreground">{text}</div>
        </div>
      </Card>
    );
  };
  return (
    <div className="flex flex-col h-full animate-in fade-in slide-in-from-right-4 duration-300" data-testid="campaign-golden">
      <ScreenHeader title={group.name} text="Full Day for one child with a physical Golden Ticket, at ฿0." onBack={onBack} backLabel="Back to campaigns" />
      <div className="flex-1 min-h-0 overflow-y-auto flex flex-col gap-5 pr-1 pb-1">
        <div className="grid grid-cols-2 gap-4">
          {option('child_adult', childAdult, User, 'Child + Adult', 'One child with one adult, both free')}
          {option('child_dropoff', childDropOff, HandHeart, 'Child + Drop-Off', 'One child, no adult: the drop-off form, free')}
        </div>
        <ul className="text-sm text-muted-foreground space-y-1" data-testid="golden-includes">
          <li className="flex items-center gap-2"><Baby className="w-4 h-4" />Free child socks included</li>
          <li>No Nanny service. More children need their own tickets.</li>
        </ul>
        {choice === 'child_dropoff' && (
          <label className="flex items-center justify-between gap-2 text-lg">
            <span>Child&apos;s age</span>
            <select value={age === null ? '' : String(age)} onChange={(e) => setAge(e.target.value === '' ? null : Number(e.target.value))}
              aria-label="Child's age" className="h-11 min-w-0 rounded-xl border bg-background px-3 text-base">
              <option value="">Ask the age…</option>
              {AGES.map((a) => <option key={a} value={a}>{a === 0 ? 'Under 1' : `${a} ${a === 1 ? 'year' : 'years'}`}</option>)}
            </select>
          </label>
        )}
        {refusal && (
          <div className="rounded-xl border border-amber-500/50 bg-amber-500/10 p-4 text-amber-600 dark:text-amber-400" role="alert" data-testid="golden-no-nanny">
            <p>{refusal}</p>
            {childAdult && (
              <Button variant="outline" className="mt-3" onClick={() => setChoice('child_adult')}>Sell Child + Adult instead</Button>
            )}
          </div>
        )}
        <CollectedTick label="Golden Ticket collected" checked={ticked} onChange={setTicked} />
      </div>
      <div className="shrink-0 mt-6 pt-6 border-t">
        <Button size="lg" className="h-16 w-full text-xl font-bold" disabled={!ready}
          onClick={() => { if (ticket && ready) onConfirm(ticket, choice === 'child_dropoff' ? age : null); }} data-testid="golden-confirm">
          {choice === 'child_dropoff' ? 'Ring up and open the Drop-Off form' : 'Ring up the Golden Ticket'}
        </Button>
      </div>
    </div>
  );
}

/**
 * SCRUM-1203 — THE CAMPAIGNS DOOR: the campaigns on sale today, grouped by
 * name; a group campaign and Golden Ticket Entry open their own screen here,
 * a standard campaign goes on to the till's own rate and ticket steps.
 */
export function CampaignsDoor({ campaigns, onBack, onStandard, onGroupSale, onGolden, requirementForAge }: CampaignsDoorProps) {
  const [open, setOpen] = useState<CampaignGroup | null>(null);
  const route = open ? campaignRoute(open) : null;
  if (open && route === 'group') {
    return <GroupSale group={open} onBack={() => setOpen(null)}
      onConfirm={(ticket, kids, collected, adults) => onGroupSale(open, ticket, kids, collected, adults)} />;
  }
  if (open && route === 'golden') {
    return <GoldenEntry group={open} onBack={() => setOpen(null)} requirementForAge={requirementForAge}
      onConfirm={(ticket, age) => onGolden(open, ticket, age)} />;
  }
  return (
    <CampaignList campaigns={campaigns} onBack={onBack} onPick={(group) => {
      const next = campaignRoute(group);
      if (next === 'group' || next === 'golden') setOpen(group);
      else onStandard(group);
    }} />
  );
}

import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, ArrowLeft, CalendarDays, Gift, Megaphone, Users, Baby, User, HandHeart, Ticket } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ScrollArea } from '@/components/ui/scroll-area';
import { QuantityStepper } from '@/components/shared/QuantityStepper';
import { NumberKeypad } from '@/components/till/NumberKeypad';
import { TicketCard } from '@/components/till/TicketCard';
import { GoldenTicketKindPicker, type GoldenTicketKind } from '@/components/till/campaigns/GoldenTicketKind';
import type { MerchItem, TicketType } from '@/types';
import { groupAdultUnitTHB, tierPriceTHB } from '@/lib/pricing';
import {
  GOLDEN_GIFT_MAX,
  GROUP_SALE_TIER,
  campaignRoute,
  canAddCampaignTicket,
  goldenNannyNotice,
  goldenPaidLine,
  goldenOptions,
  groupAdultsPayBlocked,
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
  /** A group campaign, confirmed: straight to payment. `adultsPay` is "Adults pay" (free is the starting choice). */
  onGroupSale: (group: CampaignGroup, ticket: TicketType, kids: number, voucherCollected: boolean, adults: number, adultsPay: boolean) => void;
  /** SCRUM-1203 — the till has no internet: a group's "Adults pay" is not offered (a box prices its adults free). */
  offline?: boolean;
  /**
   * Golden Ticket Entry, the option chosen: a ticket collected (redeem), or
   * the Golden Ticket itself sold on this sale (`soldNow`, sell and enter now).
   */
  onGolden: (group: CampaignGroup, ticket: TicketType, childAgeYears: number | null, soldNow?: GoldenGift | null, code?: string | null) => void;
  /** The supervision policy's answer for a child's age: 'none' | 'drop_off' | 'nanny'. */
  requirementForAge: (age: number) => string;
  /**
   * The Golden Ticket gift sale: the shop item whose sale mints the Golden
   * Ticket voucher, and its price today (the Shop's own figure). Null when
   * the branch sells none: the Golden Ticket then offers the entry only.
   */
  goldenGift?: GoldenGift | null;
  /** "Sell a Golden Ticket", how many chosen: the Shop's sale of that item. */
  onGoldenGiftSale?: (item: MerchItem, quantity: number) => void;
}

export interface GoldenGift {
  item: MerchItem;
  /** One ticket's price, in baht, as the Shop prices it today. */
  unitTHB: number;
}

const bahtLabel = (amount: number): string => `฿${amount.toLocaleString('en-US')}`;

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

/**
 * `compact` (SCRUM-1213): the group sale's header, a size down, so its number
 * pad and its adults choice share an iPad mini's height with Confirm.
 */
const ScreenHeader = ({ title, text, onBack, backLabel, compact = false }: { title: string; text?: string; onBack: () => void; backLabel: string; compact?: boolean }) => (
  // SCRUM-1236 — the redesign's step header: a 22px title, one small line under it where a screen
  // has one, and the way back as an outlined button on the right.
  <div className={`${compact ? 'mb-3' : 'mb-4'} shrink-0 flex items-start justify-between gap-3`}>
    <div className="min-w-0">
      <h2 className="text-[22px] font-extrabold leading-tight">{title}</h2>
      {text && <p className="text-muted-foreground mt-0.5 text-[13px]">{text}</p>}
    </div>
    <Button variant="outline" className="h-10 shrink-0 gap-2 rounded-[10px] bg-card px-3 text-[13px] font-semibold" onClick={onBack} data-testid="campaign-back">
      <ArrowLeft className="w-4 h-4" />
      {backLabel}
    </Button>
  </div>
);

/** SCRUM-1236 — the group sale's section label and card, as the redesign's Configure step draws them. */
const GROUP_LABEL = 'text-xs font-bold uppercase tracking-wide text-muted-foreground';
const GROUP_CARD = 'rounded-[14px] border bg-card p-3.5';

/** The campaigns on sale today, one card each. */
function CampaignList({ campaigns, onBack, onPick, goldenGift, onPickGift }: {
  campaigns: CampaignGroup[];
  onBack: () => void;
  onPick: (group: CampaignGroup) => void;
  goldenGift: GoldenGift | null;
  onPickGift: () => void;
}) {
  // A branch selling the gift with no Golden Ticket Entry on sale today still
  // sells the gift here: the item may be kept off the Shop for this door.
  const giftOnly = goldenGift !== null && !campaigns.some((group) => group.golden);
  return (
    <div className="@container/step flex flex-col h-full animate-in fade-in slide-in-from-right-4 duration-300" data-testid="campaign-list">
      <ScreenHeader title="Campaigns" text="Campaign tickets are sold without a phone number." onBack={onBack} backLabel="Back to Park Admission" />
      <ScrollArea className="flex-1 min-h-0 -mx-2 px-2">
        {campaigns.length === 0 && !giftOnly ? (
          <Card className="p-6 text-center text-muted-foreground bg-card/30 border-dashed">
            <p className="text-sm font-medium">No campaign is on sale today</p>
            <p className="text-xs mt-1 text-muted-foreground/70">Campaigns are switched on, and given their dates, in Admin → Tickets.</p>
          </Card>
        ) : (
          <div className="grid grid-cols-2 gap-4 md:@max-sm/step:grid-cols-1">
            {campaigns.map((group) => (
              <Card key={group.name} role="button" tabIndex={0} onClick={() => onPick(group)}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(group); } }}
                className="p-4 rounded-[14px] shadow-none cursor-pointer transition-all active:scale-[0.98] hover:border-primary/50" data-testid="campaign-card">
                <div className="flex items-start gap-3">
                  <div className="w-11 h-11 rounded-[12px] bg-primary/10 text-primary flex items-center justify-center shrink-0">
                    {group.golden ? <Gift className="w-6 h-6" /> : group.mode === 'group' ? <Users className="w-6 h-6" /> : <Megaphone className="w-6 h-6" />}
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-bold text-[16px] leading-tight">{group.name}</h3>
                    <div className="text-sm text-muted-foreground mt-1">
                      {group.tickets.map((t) => t.durationLabel || t.name).join(' · ')}
                    </div>
                    <div className="text-xs text-muted-foreground mt-1 flex flex-wrap gap-x-3">
                      {group.mode === 'group' && <span>Group sale: number of children and accompanying adults</span>}
                      {group.voucherRequired && <span>Collect the physical voucher</span>}
                      {group.golden && goldenGift && <span data-testid="campaign-golden-gift-note">Sell or redeem · {bahtLabel(goldenGift.unitTHB)}</span>}
                      {group.validUntil && (
                        <span className="inline-flex items-center gap-1"><CalendarDays className="w-3 h-3" />Until {dayLabel(group.validUntil)}</span>
                      )}
                    </div>
                  </div>
                </div>
              </Card>
            ))}
            {giftOnly && goldenGift && (
              <Card role="button" tabIndex={0} onClick={onPickGift}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPickGift(); } }}
                className="p-4 rounded-[14px] shadow-none cursor-pointer transition-all active:scale-[0.98] hover:border-primary/50" data-testid="campaign-card">
                <div className="flex items-start gap-3">
                  <div className="w-11 h-11 rounded-[12px] bg-primary/10 text-primary flex items-center justify-center shrink-0">
                    <Gift className="w-6 h-6" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-bold text-[16px] leading-tight">{goldenGift.item.name}</h3>
                    <div className="text-sm text-muted-foreground mt-1">Sell a Golden Ticket {bahtLabel(goldenGift.unitTHB)}</div>
                  </div>
                </div>
              </Card>
            )}
          </div>
        )}
      </ScrollArea>
    </div>
  );
}

/**
 * A GROUP SALE (School, International): the ticket, the number of children,
 * the accompanying adults (free, the starting choice, or "Adults pay" at the
 * adult price set on the ticket in the Console), the price to confirm. No
 * phone, no child form; one wristband per child and per adult.
 */
export function GroupSale({ group, onBack, onConfirm, offline = false }: {
  group: CampaignGroup;
  onBack: () => void;
  onConfirm: (ticket: TicketType, kids: number, voucherCollected: boolean, adults: number, adultsPay: boolean) => void;
  offline?: boolean;
}) {
  const [ticketId, setTicketId] = useState<string | null>(group.tickets.length === 1 ? group.tickets[0].id : null);
  const [kidsText, setKidsText] = useState('');
  const [adults, setAdults] = useState(0);
  const [adultsPayChosen, setAdultsPayChosen] = useState(false);
  const [ticked, setTicked] = useState(false);
  const ticket = group.tickets.find((t) => t.id === ticketId) ?? null;
  const kids = Math.min(GROUP_MAX_KIDS, Number(kidsText) || 0);
  const tier = ticket ? lineTierFor(ticket, GROUP_SALE_TIER) : GROUP_SALE_TIER;
  const unit = ticket ? tierPriceTHB(ticket, tier) : null;
  // SCRUM-1203 — "Adults pay": the ticket's adult price for today; greyed with no price, or offline.
  const adultUnit = ticket ? groupAdultUnitTHB(ticket, tier) : 0;
  const payBlocked = ticket ? groupAdultsPayBlocked(adultUnit, offline, ticket.name) : null;
  const adultsPay = adultsPayChosen && ticket !== null && payBlocked === null;
  const adultsTotal = adultsPay ? adults * adultUnit : 0;
  const ready = ticket !== null && kids > 0 && unit !== null && canAddCampaignTicket(ticket, ticked);
  return (
    <div className="@container/step flex flex-col h-full animate-in fade-in slide-in-from-right-4 duration-300" data-testid="campaign-group-sale">
      {/* The owner, 11 Dec: no description under the group sale's title. */}
      <ScreenHeader title={group.name} onBack={onBack} backLabel="Back to campaigns" compact />
      {/* SCRUM-1213 — one scroll for the step, and from 576px of step two columns:
          the number of children with its pad on the left, the adults, the voucher
          tick and the price to confirm on the right, so on an iPad mini the pad
          and the adults choice are both in view with Confirm below them.
          SCRUM-1236 — each part is a white card under a small label, as on the Configure step. */}
      <div className="flex-1 min-h-0 overflow-y-auto flex flex-col gap-3 pr-1 pb-1" data-testid="group-sale-body">
        {group.tickets.length > 1 && (
          <div>
            <h3 className={`${GROUP_LABEL} mb-2`}>Ticket</h3>
            <div className="grid grid-cols-2 gap-3 md:@max-sm/step:grid-cols-1">
              {group.tickets.map((t) => (
                <TicketCard key={t.id} ticket={t} tier={lineTierFor(t, GROUP_SALE_TIER)} selected={t.id === ticketId} onClick={() => setTicketId(t.id)} />
              ))}
            </div>
          </div>
        )}
        <div className="grid grid-cols-1 items-start gap-3 @xl/step:grid-cols-2">
          <div data-testid="group-children" className={GROUP_CARD}>
            <h3 className={`${GROUP_LABEL} mb-2.5`}>Number of children</h3>
            <div className="flex flex-col items-center gap-3">
              <QuantityStepper value={kids} max={GROUP_MAX_KIDS}
                onChange={(next) => setKidsText(next > 0 ? String(next) : '')} ariaLabel="Number of children" />
              <NumberKeypad value={kidsText} onChange={(next) => setKidsText(next.replace(/^0+/, ''))} maxLength={3} size="md" tone="card" />
            </div>
          </div>
          <div className="flex min-w-0 flex-col gap-3">
            <div data-testid="group-adults" className={GROUP_CARD}>
              <h3 className={`${GROUP_LABEL} mb-1`}>Accompanying adults</h3>
              <p className="text-[13px] text-muted-foreground mb-3">
                {adultsPay ? `The teachers or staff who bring the group. Each pays ฿${adultUnit}, the adult price on this ticket.` : 'The teachers or staff who bring the group. Included, no charge.'}
              </p>
              <div className="flex flex-col items-center gap-3">
                <QuantityStepper value={adults} max={GROUP_MAX_ADULTS} onChange={setAdults} ariaLabel="Accompanying adults" />
                <div className="grid w-full grid-cols-2 gap-2" role="radiogroup" aria-label="Accompanying adults pay or not" data-testid="group-adults-choice">
                  {([
                    { pay: false, label: 'Adults free', testId: 'group-adults-free' },
                    { pay: true, label: ticket && adultUnit > 0 ? `Adults pay · ฿${adultUnit} each` : 'Adults pay', testId: 'group-adults-pay' },
                  ] as const).map((o) => {
                    const disabled = o.pay && payBlocked !== null;
                    const checked = adultsPay === o.pay;
                    return (
                      <button key={o.testId} type="button" role="radio" aria-checked={checked} disabled={disabled}
                        onClick={() => setAdultsPayChosen(o.pay)} data-testid={o.testId}
                        className={`min-h-11 rounded-[12px] px-3 py-2 text-[14px] transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                          checked ? 'border-[1.5px] border-primary bg-primary/10 font-bold text-foreground' : 'border bg-card font-semibold hover:bg-foreground/5'}`}>
                        {o.label}
                      </button>
                    );
                  })}
                </div>
              </div>
              {/* SCRUM-1203 — a locked "Adults pay" says what to do, as a warning, not a faint note. */}
              {payBlocked && (
                <div role="status" data-testid="group-adults-pay-warning"
                  className="mt-3 flex items-start gap-2 rounded-[12px] border border-amber-500/40 bg-amber-500/10 px-3 py-2.5 text-[14px] text-amber-900 dark:text-amber-200">
                  <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
                  <p data-testid="group-adults-pay-blocked">{payBlocked}</p>
                </div>
              )}
            </div>
            {ticket && voucherTickNeeded(ticket) && <CollectedTick label="Voucher collected" checked={ticked} onChange={setTicked} />}
            {ticket && (
              <div className={GROUP_CARD} data-testid="group-price-confirmation">
                <h3 className={`${GROUP_LABEL} mb-2`}>Confirm the price</h3>
                {unit === null ? (
                  <p className="text-sm text-amber-500">{ticket.name} has no price at this rate. Set it in Admin → Tickets.</p>
                ) : (
                  <div className="space-y-1 text-[14px]">
                    <div className="flex justify-between"><span>{ticket.name}</span><span>{kids} {kids === 1 ? 'child' : 'children'}</span></div>
                    <div className="flex justify-between text-muted-foreground"><span>Price per child</span><span>฿{unit}</span></div>
                    {adults > 0 && !adultsPay && (
                      <div className="flex justify-between text-muted-foreground" data-testid="group-adults-included">
                        <span>{adults} accompanying {adults === 1 ? 'adult' : 'adults'}</span><span>Included</span>
                      </div>
                    )}
                    {adults > 0 && adultsPay && (
                      <div className="flex justify-between text-muted-foreground" data-testid="group-adults-paid">
                        <span>{adults} accompanying {adults === 1 ? 'adult' : 'adults'} × ฿{adultUnit}</span><span>฿{adultsTotal}</span>
                      </div>
                    )}
                    <div className="flex items-baseline justify-between border-t pt-2 mt-2"><span className="text-[15px] font-bold">Total</span><span className="text-[22px] font-extrabold text-primary" data-testid="group-total">฿{unit * kids + adultsTotal}</span></div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
      <div className="shrink-0 mt-3 pt-3 border-t">
        <Button size="lg" className="h-14 w-full rounded-[14px] text-[16px] font-bold" disabled={!ready}
          onClick={() => { if (ticket && ready) onConfirm(ticket, kids, ticked, adults, adultsPay); }} data-testid="group-sale-confirm">
          Confirm and take payment
        </Button>
      </div>
    </div>
  );
}

/** The ages the picker offers: a child's ticket, under 1 to 17. */
const AGES = Array.from({ length: 18 }, (_, age) => age);

/**
 * GOLDEN TICKET ENTRY: "Child + Adult" or "Child left with us", the ticket
 * collected. The Golden Ticket was paid for when it was bought, so nothing is
 * paid for it now. A child left with us has the supervision included: Drop-Off,
 * or the Nanny Service when the child's age needs one or the family chooses it,
 * picked in the Drop-Off form that follows.
 */
export function GoldenEntry({ group, onBack, onConfirm, requirementForAge, giftPriceTHB = null, soldNow = null }: {
  group: CampaignGroup;
  onBack: () => void;
  /** `code`: the Golden Ticket's code, checked, when the ticket has one (redeem only). */
  onConfirm: (ticket: TicketType, childAgeYears: number | null, code?: string | null) => void;
  requirementForAge: (age: number) => string;
  /** The Golden Ticket gift item's price, in baht; null when the branch sells none. */
  giftPriceTHB?: number | null;
  /**
   * SELL AND ENTER NOW: the Golden Ticket is sold on this sale at its price,
   * so there is no ticket to collect. Null when redeeming one bought earlier.
   */
  soldNow?: GoldenGift | null;
}) {
  const { childAdult, childDropOff } = goldenOptions(group);
  const [choice, setChoice] = useState<'child_adult' | 'child_dropoff' | null>(
    childAdult && !childDropOff ? 'child_adult' : !childAdult && childDropOff ? 'child_dropoff' : null);
  const [age, setAge] = useState<number | null>(null);
  const [ticked, setTicked] = useState(false);
  // SCRUM-1203 — redeem: which ticket this is, and its code once the platform has checked it.
  const [kind, setKind] = useState<GoldenTicketKind | null>(null);
  const [checkedCode, setCheckedCode] = useState<string | null>(null);
  const ticket = choice === 'child_adult' ? childAdult : choice === 'child_dropoff' ? childDropOff : null;
  const nannyNotice = choice === 'child_dropoff' && age !== null ? goldenNannyNotice(requirementForAge(age)) : null;
  const held = soldNow !== null || (kind === 'paper' && ticked) || (kind === 'code' && checkedCode !== null);
  const ready = ticket !== null && held && (choice !== 'child_dropoff' || age !== null);
  // On an iPad held sideways the part above Ring up is a short strip: once
  // the code is checked (or the paper ticket chosen) the two choices, with the
  // answer over them, are brought into view (`nearest`: only where they are not).
  const choicesRef = useRef<HTMLDivElement>(null);
  const answered = checkedCode !== null || kind === 'paper';
  useEffect(() => { if (answered) choicesRef.current?.scrollIntoView?.({ block: 'nearest' }); }, [answered]);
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
      <ScreenHeader title={soldNow ? 'Sell and enter now' : group.name}
        text={soldNow ? `The Golden Ticket is paid now, ${bahtLabel(soldNow.unitTHB)}, and the child goes in today. The entry itself is ฿0.` : goldenPaidLine(giftPriceTHB)}
        onBack={onBack} backLabel="Back to campaigns" />
      <div className="flex-1 min-h-0 overflow-y-auto flex flex-col gap-5 pr-1 pb-1">
        {soldNow === null && (
          <GoldenTicketKindPicker kind={kind} checkedCode={checkedCode}
            onKind={(next) => { setKind(next); setCheckedCode(null); setTicked(false); }}
            onChecked={setCheckedCode} />
        )}
        <div ref={choicesRef} className="grid grid-cols-2 gap-4">
          {option('child_adult', childAdult, User, 'Child + Adult', 'One child with one adult, both included')}
          {option('child_dropoff', childDropOff, HandHeart, 'Child left with us', 'Drop-Off or Nanny included: the form is filled next')}
        </div>
        <ul className="text-sm text-muted-foreground space-y-1" data-testid="golden-includes">
          <li>Full Day</li>
          <li>One child with one adult, or one child left with us (Drop-Off or Nanny included, chosen in the form)</li>
          <li className="flex items-center gap-2"><Baby className="w-4 h-4" />Free child socks</li>
          <li>More children need their own tickets</li>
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
        {nannyNotice && (
          <div className="rounded-xl border border-primary/40 bg-primary/10 p-4 text-primary" role="status" data-testid="golden-nanny-notice">
            <p>{nannyNotice}</p>
          </div>
        )}
        {soldNow === null && kind === 'paper' && <CollectedTick label="Golden Ticket collected" checked={ticked} onChange={setTicked} />}
      </div>
      <div className="shrink-0 mt-6 pt-6 border-t">
        <Button size="lg" className="h-16 w-full text-xl font-bold" disabled={!ready}
          onClick={() => { if (ticket && ready) onConfirm(ticket, choice === 'child_dropoff' ? age : null, kind === 'code' ? checkedCode : null); }} data-testid="golden-confirm">
          {choice === 'child_dropoff' ? 'Ring up and open the Drop-Off form' : soldNow ? `Ring up the Golden Ticket ${bahtLabel(soldNow.unitTHB)}` : 'Ring up the Golden Ticket'}
        </Button>
      </div>
    </div>
  );
}

/**
 * THE GOLDEN TICKET'S TWO CHOICES, when the branch sells the gift: sell a
 * Golden Ticket (the gift voucher, at the Shop's price) or let in a child who
 * brings one (Golden Ticket Entry, ฿0).
 */
export function GoldenChoice({ title, gift, entry, onBack, onSell, onEntry, onSellNow }: {
  title: string;
  gift: GoldenGift;
  /** False when no Golden Ticket Entry is on sale today. */
  entry: boolean;
  onBack: () => void;
  /** Sell for later: the gift sale. */
  onSell: () => void;
  /** Redeem a Golden Ticket bought earlier. */
  onEntry: () => void;
  /** Sell and enter now: the Golden Ticket paid and used on one sale. */
  onSellNow?: () => void;
}) {
  const choice = (testId: string, Icon: typeof Gift, heading: string, text: string, price: string, onPick: () => void) => (
    <Card role="button" tabIndex={0} onClick={onPick}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(); } }}
      className="p-6 [@media(max-height:760px)]:p-4 cursor-pointer transition-all active:scale-[0.98] hover:border-primary/50" data-testid={testId}>
      <div className="flex items-start gap-3">
        <div className="w-11 h-11 rounded-[12px] bg-primary/10 text-primary flex items-center justify-center shrink-0">
          <Icon className="w-6 h-6" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-3">
            <h3 className="font-bold text-[16px] leading-tight">{heading}</h3>
            <span className="font-bold text-xl shrink-0">{price}</span>
          </div>
          <div className="text-sm text-muted-foreground mt-1">{text}</div>
        </div>
      </div>
    </Card>
  );
  return (
    <div className="@container/step flex flex-col h-full animate-in fade-in slide-in-from-right-4 duration-300" data-testid="campaign-golden-choice">
      <ScreenHeader title={title} text="Sell one to use today, sell one for another day or another person, or let in a child who brings one." onBack={onBack} backLabel="Back to campaigns" />
      {/* On an iPad mini held sideways (the screen under 48rem) two cards a row
          squeezed "Redeem a Golden Ticket" beside "Nothing to pay" past its card,
          and the third card ran under the window's edge: one card a row there,
          scrolling in this column when the window is short. */}
      <div className="grid grid-cols-2 gap-4 md:@max-sm/step:grid-cols-1 md:@max-3xl/step:grid-cols-1 md:@max-3xl/step:min-h-0 md:@max-3xl/step:overflow-y-auto md:@max-3xl/step:pb-1">
        {entry && onSellNow && choice('golden-choice-sell-now', Ticket, 'Sell and enter now', 'Paid now and used today: Child + Adult or a child left with us, the free socks and the wristbands.',
          bahtLabel(gift.unitTHB), onSellNow)}
        {choice('golden-choice-sell', Gift, 'Sell for later', 'Paid now, used another day or by someone else. Its code prints on the receipt. No phone number, no wristbands.',
          bahtLabel(gift.unitTHB), onSell)}
        {entry && choice('golden-choice-entry', Ticket, 'Redeem a Golden Ticket', 'A child brings a Golden Ticket bought earlier: Child + Adult or a child left with us.',
          'Nothing to pay', onEntry)}
      </div>
    </div>
  );
}

/**
 * SELL A GOLDEN TICKET: how many, then the Shop's own sale of the gift item —
 * the same item, price, voucher and receipt as from the Shop's grid. No phone
 * number, no visit, no wristbands.
 */
export function GoldenGiftSale({ gift, onBack, onConfirm }: {
  gift: GoldenGift;
  onBack: () => void;
  onConfirm: (quantity: number) => void;
}) {
  const [quantity, setQuantity] = useState(1);
  return (
    <div className="@container/step flex flex-col h-full animate-in fade-in slide-in-from-right-4 duration-300" data-testid="campaign-golden-gift">
      <ScreenHeader title="Sell for later" text="Paid now, used another day or by someone else. No phone number, no wristbands: each ticket’s code prints on the receipt."
        onBack={onBack} backLabel="Back" />
      <div className="flex-1 min-h-0 overflow-y-auto flex flex-col gap-6 pr-1 pb-1">
        <div>
          <h3 className="text-xl font-semibold mb-3">How many Golden Tickets</h3>
          <div className="flex justify-center">
            <QuantityStepper value={quantity} min={1} max={GOLDEN_GIFT_MAX} onChange={(next) => setQuantity(Math.max(1, next))}
              ariaLabel="Number of Golden Tickets" />
          </div>
        </div>
        <Card className="p-5" data-testid="golden-gift-price">
          <div className="space-y-1 text-lg">
            <div className="flex justify-between"><span>{gift.item.name}</span><span>{quantity} × {bahtLabel(gift.unitTHB)}</span></div>
            <div className="flex justify-between font-bold text-2xl border-t pt-2 mt-2"><span>Total</span><span data-testid="golden-gift-total">{bahtLabel(gift.unitTHB * quantity)}</span></div>
          </div>
        </Card>
      </div>
      <div className="shrink-0 mt-6 pt-6 border-t">
        <Button size="lg" className="h-16 w-full text-xl font-bold" onClick={() => onConfirm(quantity)} data-testid="golden-gift-confirm">
          Continue to payment
        </Button>
      </div>
    </div>
  );
}

type DoorScreen =
  | { kind: 'list' }
  | { kind: 'campaign'; group: CampaignGroup }
  | { kind: 'golden-choice'; group: CampaignGroup | null }
  | { kind: 'golden-gift'; group: CampaignGroup | null }
  | { kind: 'golden-sell-now'; group: CampaignGroup };

/**
 * SCRUM-1203 — THE CAMPAIGNS DOOR: the campaigns on sale today, grouped by
 * name; a group campaign and Golden Ticket Entry open their own screen here,
 * a standard campaign goes on to the till's own rate and ticket steps. When
 * the branch sells the Golden Ticket gift, the Golden Ticket offers both: sell
 * one (the Shop's sale of that item) or the entry.
 */
export function CampaignsDoor({ campaigns, onBack, onStandard, onGroupSale, onGolden, requirementForAge, goldenGift = null, onGoldenGiftSale, offline = false }: CampaignsDoorProps) {
  const [screen, setScreen] = useState<DoorScreen>({ kind: 'list' });
  const gift = goldenGift && onGoldenGiftSale ? goldenGift : null;
  const toList = () => setScreen({ kind: 'list' });
  if (screen.kind === 'golden-gift' && gift) {
    return <GoldenGiftSale gift={gift}
      onBack={() => setScreen(screen.group ? { kind: 'golden-choice', group: screen.group } : { kind: 'list' })}
      onConfirm={(quantity) => onGoldenGiftSale?.(gift.item, quantity)} />;
  }
  if (screen.kind === 'golden-sell-now' && gift) {
    const group = screen.group;
    return <GoldenEntry group={group} requirementForAge={requirementForAge} soldNow={gift}
      onBack={() => setScreen({ kind: 'golden-choice', group })}
      onConfirm={(ticket, age) => onGolden(group, ticket, age, gift)} />;
  }
  if (screen.kind === 'golden-choice' && gift && screen.group) {
    const group = screen.group;
    return <GoldenChoice title={group.name} gift={gift} entry onBack={toList}
      onSell={() => setScreen({ kind: 'golden-gift', group })}
      onEntry={() => setScreen({ kind: 'campaign', group })}
      onSellNow={() => setScreen({ kind: 'golden-sell-now', group })} />;
  }
  if (screen.kind === 'campaign') {
    const open = screen.group;
    const route = campaignRoute(open);
    if (route === 'group') {
      return <GroupSale group={open} onBack={toList} offline={offline}
        onConfirm={(ticket, kids, collected, adults, adultsPay) => onGroupSale(open, ticket, kids, collected, adults, adultsPay)} />;
    }
    if (route === 'golden') {
      return <GoldenEntry group={open} requirementForAge={requirementForAge}
        giftPriceTHB={goldenGift?.unitTHB ?? null}
        onBack={() => setScreen(gift ? { kind: 'golden-choice', group: open } : { kind: 'list' })}
        onConfirm={(ticket, age, code) => (code ? onGolden(open, ticket, age, null, code) : onGolden(open, ticket, age))} />;
    }
  }
  return (
    <CampaignList campaigns={campaigns} onBack={onBack} goldenGift={gift}
      onPickGift={() => setScreen({ kind: 'golden-gift', group: null })}
      onPick={(group) => {
        const next = campaignRoute(group);
        if (next === 'golden' && gift) setScreen({ kind: 'golden-choice', group });
        else if (next === 'group' || next === 'golden') setScreen({ kind: 'campaign', group });
        else onStandard(group);
      }} />
  );
}

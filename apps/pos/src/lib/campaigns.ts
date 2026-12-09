import type { TicketCampaign } from '@oto/shared';
import type { CartLine, CustomerTier, TicketType } from '@/types';
import { computeLineTotal } from '@/lib/pricing';

export { readTicketCampaign } from '@/lib/campaignShape';

/**
 * SCRUM-1203 — CAMPAIGNS AT THE TICKET TILL.
 *
 * A campaign is a named group of admission tickets with rules of its own,
 * sold from the Campaigns door on the reception start screen WITHOUT asking a
 * phone number. Every ticket package the till reads may carry `campaign`
 * (null for a regular ticket); packages with the same campaign name form one
 * campaign, and each package is one option of it.
 *
 * What the till decides here is only what to ring up and which screens to show.
 * What a line costs, whether a ticket is on sale today and whether a voucher
 * line may be sold are the platform's (`apps/api/src/services/sale.ts`), which
 * refuses with TICKET_NOT_ON_SALE and VOUCHER_NOT_COLLECTED.
 */

export function ticketCampaign(ticket: TicketType | null | undefined): TicketCampaign | null {
  return ticket?.campaign ?? null;
}

export function isCampaignTicket(ticket: TicketType): boolean {
  return ticketCampaign(ticket) !== null;
}

/** The tickets Park Admission sells: everything that is not a campaign's option. */
export function regularTickets(tickets: readonly TicketType[]): TicketType[] {
  return tickets.filter((ticket) => !isCampaignTicket(ticket));
}

/** A campaign ticket is on sale on `today` (YYYY-MM-DD, the branch's day) inside its own dates. */
export function campaignOnSale(campaign: TicketCampaign, today: string): boolean {
  if (campaign.validFrom && today < campaign.validFrom) return false;
  if (campaign.validUntil && today > campaign.validUntil) return false;
  return true;
}

export interface CampaignGroup {
  name: string;
  /** "group" when every option is a group ticket (School, International). */
  mode: 'standard' | 'group';
  /** A Golden Ticket Entry campaign: its options carry a golden option. */
  golden: boolean;
  /** The rate every option is priced at when they all share one, else null. */
  fixedTier: CustomerTier | null;
  /** Some option needs a physical voucher collected. */
  voucherRequired: boolean;
  /** The last day any option is on sale, when every option has one. */
  validUntil: string | null;
  tickets: TicketType[];
}

/**
 * The catalogue grouped into campaigns, in the order the catalogue lists them,
 * leaving out regular tickets and campaign tickets outside their dates today.
 */
export function groupCampaigns(tickets: readonly TicketType[], today: string): CampaignGroup[] {
  const byName = new Map<string, TicketType[]>();
  for (const ticket of tickets) {
    const campaign = ticketCampaign(ticket);
    if (!campaign || !campaignOnSale(campaign, today)) continue;
    const key = campaign.name.trim();
    if (!key) continue;
    byName.set(key, [...(byName.get(key) ?? []), ticket]);
  }
  return [...byName.entries()].map(([name, options]) => {
    const campaigns = options.map((ticket) => ticketCampaign(ticket)!);
    const tiers = new Set(campaigns.map((c) => c.fixedTier));
    const until = campaigns.map((c) => c.validUntil);
    return {
      name,
      mode: campaigns.every((c) => c.mode === 'group') ? 'group' : 'standard',
      golden: campaigns.some((c) => c.goldenOption !== null),
      fixedTier: tiers.size === 1 ? (campaigns[0].fixedTier ?? null) : null,
      voucherRequired: campaigns.some((c) => c.voucherRequired),
      validUntil: until.every((d) => d !== null) ? [...until].sort().at(-1)! : null,
      tickets: options,
    };
  });
}

/**
 * Where a campaign picked from the list goes: Golden Ticket Entry and a group
 * campaign open their own screen; a standard one the rate step, or straight
 * to its tickets when they carry a fixed rate.
 */
export function campaignRoute(group: CampaignGroup): 'golden' | 'group' | 'rate' | 'tickets' {
  if (group.golden) return 'golden';
  if (group.mode === 'group') return 'group';
  return group.fixedTier ? 'tickets' : 'rate';
}

/** The rate a ticket's line is priced at: its campaign's fixed rate, else the order's. */
export function lineTierFor(ticket: TicketType, orderTier: CustomerTier): CustomerTier {
  return ticketCampaign(ticket)?.fixedTier ?? orderTier;
}

/**
 * A group admission line: children counted, its accompanying adults at ฿0, no
 * child form; one band per child and per accompanying adult.
 */
export function isGroupLine(line: Pick<CartLine, 'ticketType'>): boolean {
  return ticketCampaign(line.ticketType)?.mode === 'group';
}

/** A Golden Ticket Entry line: one child (and one adult), fixed. */
export function isGoldenLine(line: Pick<CartLine, 'ticketType'>): boolean {
  return (ticketCampaign(line.ticketType)?.goldenOption ?? null) !== null;
}

/** The ticket needs a physical voucher collected before its line can be added. */
export function voucherTickNeeded(ticket: TicketType): boolean {
  return ticketCampaign(ticket)?.voucherRequired === true;
}

/** THE VOUCHER TICK: a ticket that needs a voucher is added only once staff ticked it collected. */
export function canAddCampaignTicket(ticket: TicketType, voucherTicked: boolean): boolean {
  return !voucherTickNeeded(ticket) || voucherTicked;
}

/** The rate a group sale is sent with: the ticket's fixed rate, else tourist. */
export const GROUP_SALE_TIER: CustomerTier = 'tourist';

/**
 * A GROUP SALE'S LINE (School, International): the number of children on the
 * ticket, at the ticket's fixed rate or tourist, and the accompanying adults
 * who bring them, included at ฿0 (`resolveAdultLine`).
 */
export function buildGroupLine(
  ticket: TicketType,
  kids: number,
  id: string,
  voucherCollected = false,
  accompanyingAdults = 0,
): CartLine {
  const base = {
    ticketType: ticket,
    tier: lineTierFor(ticket, GROUP_SALE_TIER),
    kids: Math.max(1, Math.floor(kids)),
    adults: Math.max(0, Math.floor(accompanyingAdults)),
    socks: 0,
    addOns: [],
  };
  return {
    id,
    ...base,
    lineTotal: computeLineTotal(base),
    ...(voucherTickNeeded(ticket) && voucherCollected ? { voucherCollected: true } : {}),
  };
}

/** A campaign ticket's ordinary line, at its fixed rate when it has one, voucher tick carried. */
export function buildCampaignLine(
  ticket: TicketType,
  orderTier: CustomerTier,
  counts: { kids: number; adults: number },
  id: string,
  voucherCollected = false,
): CartLine {
  const base = {
    ticketType: ticket,
    tier: lineTierFor(ticket, orderTier),
    kids: counts.kids,
    // A group ticket's adults are set on its own screen only (`buildGroupLine`).
    adults: ticketCampaign(ticket)?.mode === 'group' ? 0 : counts.adults,
    socks: 0,
    addOns: [],
  };
  return {
    id,
    ...base,
    lineTotal: computeLineTotal(base),
    ...(voucherTickNeeded(ticket) && voucherCollected ? { voucherCollected: true } : {}),
  };
}

/**
 * GOLDEN TICKET ENTRY'S LINE: "Child + Adult" is one child with one adult;
 * "Child + Drop-Off" is one child and no adult, which is what sends it through
 * the Drop-Off form. The free socks are the package's own freebie; the
 * platform prices it all at zero from the campaign.
 */
export function buildGoldenLine(ticket: TicketType, orderTier: CustomerTier, id: string): CartLine {
  const option = ticketCampaign(ticket)?.goldenOption ?? 'child_adult';
  return buildCampaignLine(ticket, orderTier, { kids: 1, adults: option === 'child_adult' ? 1 : 0 }, id, true);
}

/** The Golden Ticket's two options as the campaign lists them. */
export function goldenOptions(group: CampaignGroup): { childAdult: TicketType | null; childDropOff: TicketType | null } {
  const find = (option: 'child_adult' | 'child_dropoff') =>
    group.tickets.find((ticket) => ticketCampaign(ticket)?.goldenOption === option) ?? null;
  return { childAdult: find('child_adult'), childDropOff: find('child_dropoff') };
}

export const GOLDEN_NO_NANNY =
  'The Golden Ticket does not include Nanny. A child this age needs a Nanny, so sell Child + Adult: the parent stays with the child.';

/** Child + Drop-Off is refused when the child's age needs a Nanny (the policy's answer for that age). */
export function goldenDropOffRefusal(requirement: 'none' | 'drop_off' | 'nanny' | string): string | null {
  return requirement === 'nanny' ? GOLDEN_NO_NANNY : null;
}

/**
 * Children on the order with no adult and no drop-off registration yet: the
 * existing rule, with a group admission's children left out (they need no
 * adult, no registration and no form).
 */
export function unaccompaniedKids(lines: readonly CartLine[]): boolean {
  const counted = lines.filter((line) => !line.dropOff && !isGroupLine(line));
  return counted.reduce((sum, line) => sum + line.adults, 0) === 0 && counted.reduce((sum, line) => sum + line.kids, 0) > 0;
}

/** Which tickets the ticket step offers: Park Admission the regular ones; a campaign its own, then regular ones once a line is on. */
export function ticketsForStep(
  tickets: readonly TicketType[],
  campaign: CampaignGroup | null,
  hasLines: boolean,
): { campaign: TicketType[]; regular: TicketType[] } {
  const regular = regularTickets(tickets);
  if (!campaign) return { campaign: [], regular };
  // Golden Ticket Entry is rung up on its own screen; its ticket step offers further children regular tickets.
  const ids = new Set(campaign.golden ? [] : campaign.tickets.map((ticket) => ticket.id));
  return {
    campaign: tickets.filter((ticket) => ids.has(ticket.id)),
    regular: hasLines || campaign.golden ? regular : [],
  };
}

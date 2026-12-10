import { GOLDEN_TICKET_DEFINITION_CODE, type TicketCampaign } from '@oto/shared';
import type { CartLine, CustomerTier, MerchItem, TicketType } from '@/types';
import { computeLineTotal, ticketFreebiesOnLine } from '@/lib/pricing';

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
 * SCRUM-1203 — "ADULTS PAY" ON A GROUP SALE: why the choice is greyed, or null
 * when staff may take it. It needs an adult price set on the ticket in the
 * Console for today (`groupAdultUnitTHB` above 0), and the internet: a counter
 * box prices a group's adults free, so the choice is not offered offline.
 * The words say what to do to unlock it (the owner's rule, 10 Dec: a locked
 * control on the till always says how to fix it).
 */
export function groupAdultsNoPrice(ticketName: string): string {
  return `Adults pay is locked: this ticket has no adult price. Set it in the Console: Tickets → ${ticketName} → Adult price. Until then adults are free on this sale.`;
}
export const GROUP_ADULTS_PAY_OFFLINE = 'Adults pay needs the internet: this counter is offline. Adults free still sells.';

export function groupAdultsPayBlocked(adultUnitTHB: number, offline: boolean, ticketName: string): string | null {
  if (!(adultUnitTHB > 0)) return groupAdultsNoPrice(ticketName);
  if (offline) return GROUP_ADULTS_PAY_OFFLINE;
  return null;
}

/**
 * A GROUP SALE'S LINE (School, International): the number of children on the
 * ticket, at the ticket's fixed rate or tourist, and the accompanying adults
 * who bring them, included at ฿0 (`resolveAdultLine`); or, with "Adults pay"
 * (`adultsPay`), each at the adult price set on the ticket in the Console.
 */
export function buildGroupLine(
  ticket: TicketType,
  kids: number,
  id: string,
  voucherCollected = false,
  accompanyingAdults = 0,
  adultsPay = false,
): CartLine {
  const base = {
    ticketType: ticket,
    tier: lineTierFor(ticket, GROUP_SALE_TIER),
    kids: Math.max(1, Math.floor(kids)),
    adults: Math.max(0, Math.floor(accompanyingAdults)),
    socks: 0,
    addOns: [],
    ...(adultsPay ? { groupAdultsPay: true } : {}),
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
 * SCRUM-1203 — REDEEMED ON THE TICKET'S CODE: the same Golden Ticket Entry
 * line, with no "collected" tick; the line is the gift's (`voucherGift`) and
 * the cart carries the code, held for it, which the sale uses up when it closes.
 */
export function withGoldenCode(line: CartLine): CartLine {
  const rest = { ...line };
  delete rest.voucherCollected;
  return { ...rest, voucherGift: true };
}

/**
 * GOLDEN TICKET ENTRY'S LINE: "Child + Adult" is one child with one adult;
 * "Child + Drop-Off" is one child and no adult, which is what sends it through
 * the Drop-Off form. The free child socks are the ticket's own free items
 * (Admin's "Free items in the rate"): the line carries the pairs they make
 * free, so they are on the sale, the receipt and the stock at ฿0. A ticket
 * with no free socks set carries none, as before.
 */
export function buildGoldenLine(
  ticket: TicketType,
  orderTier: CustomerTier,
  id: string,
  /**
   * SELL AND ENTER NOW: the Golden Ticket gift item and its price today, in
   * baht. The ticket itself is rung up as an add-on of this line at its own
   * price, and the line says so (`goldenSoldNow`): no ticket to collect, and
   * the platform uses up the code it mints on this same sale.
   */
  soldNow: { item: MerchItem; unitTHB: number } | null = null,
  /**
   * Pairs of socks on the shelf (`socksInStock`): the free socks go on the line
   * only as far as the shelf holds them, so an empty shelf never blocks the
   * entry. The panel then says none are given (`freeSocksNoneInStock`).
   */
  socksOnShelf = Infinity,
): CartLine {
  const option = ticketCampaign(ticket)?.goldenOption ?? 'child_adult';
  const built = buildCampaignLine(ticket, orderTier, { kids: 1, adults: option === 'child_adult' ? 1 : 0 }, id, soldNow === null);
  const line: CartLine = soldNow === null ? built : {
    ...built,
    goldenSoldNow: true,
    addOns: [{
      id: soldNow.item.id,
      name: soldNow.item.name,
      price: soldNow.unitTHB,
      quantity: 1,
      ...(soldNow.item.taxCategoryOverride ? { taxCategoryOverride: soldNow.item.taxCategoryOverride } : {}),
    }],
  };
  const freeSocks = Math.min(ticketFreeSocks(ticket, line.tier, 1), Math.max(0, socksOnShelf));
  const withSocks = freeSocks > 0 ? { ...line, socks: freeSocks } : line;
  return { ...withSocks, lineTotal: computeLineTotal(withSocks) };
}

/** As many pairs as the ticket could make free; the free items cap it. */
const GOLDEN_SOCKS_ASKED = 50;

/** The pairs of socks a ticket makes free for this many children (Admin's "Free items in the rate"). */
export function ticketFreeSocks(ticket: TicketType, tier: CustomerTier, kids: number): number {
  return ticketFreebiesOnLine(ticket, tier, { kids, socks: GOLDEN_SOCKS_ASKED, addOns: [] }, 0).freeSocks;
}

/** What a line whose ticket gives free socks says when the shelf has none. */
export const FREE_SOCKS_NONE_IN_STOCK = 'No socks in stock, so none are given.';

/**
 * True when the line's ticket gives free socks, the line carries none and the
 * shelf is empty: the entry is sold without them, and the panel says so.
 */
export function freeSocksNoneInStock(
  line: Pick<CartLine, 'ticketType' | 'tier' | 'kids' | 'socks'>,
  socksOnShelf: number,
): boolean {
  return line.socks === 0 && socksOnShelf <= 0 && ticketFreeSocks(line.ticketType, line.tier, Math.max(1, line.kids)) > 0;
}

/**
 * THE SUPERVISION ON A GOLDEN TICKET. A child left with us ("Child + Drop-Off")
 * has the supervision included: Drop-Off, or the Nanny Service when the child's
 * age needs one (the supervision policy's answer) or the family chooses it in
 * the Drop-Off form. Both are ฿0 on the ticket; the screen says which first.
 */
export const GOLDEN_NANNY_INCLUDED = 'A child this age is looked after by a Nanny: included.';

/** The ticket's supervision (Drop-Off or the Nanny Service) is included: a Golden Ticket's child left with us. */
export function supervisionIncluded(ticket: TicketType | null | undefined): boolean {
  return ticketCampaign(ticket)?.goldenOption === 'child_dropoff';
}

/**
 * Walk 2, X10 — THE GOLDEN TICKET'S CARD ON A CAMPAIGN REDEEM. The platform's
 * line for a gift ticket ("… parent free, or drop-off from age 5 …") is the
 * code typed into Redeem voucher, where a younger child's parent stays. On the
 * Campaigns door's redeem a child under 5 left with us has a Nanny, included,
 * so the card beside it says that instead of contradicting it.
 */
export function goldenCampaignSummary(packageName: string): string {
  return `${packageName} for one child — with an adult, or left with us (Drop-Off or a Nanny, included); free socks on request; no food credit`;
}

/**
 * Walk 2, W15 — the order line of a Golden Ticket child left with us reads
 * the supervision the form chose: "… + Nanny" for a child with a Nanny, where
 * the ticket's own name says Drop-Off. Every other line keeps its name.
 */
export function goldenTicketLineName(line: Pick<CartLine, 'ticketType' | 'dropOff'>): string {
  const name = line.ticketType.name;
  if (!supervisionIncluded(line.ticketType) || line.dropOff?.service !== 'nanny') return name;
  return /drop-?off/i.test(name) ? name.replace(/drop-?off/i, 'Nanny') : name;
}

export function goldenNannyNotice(requirement: 'none' | 'drop_off' | 'nanny' | string): string | null {
  return requirement === 'nanny' ? GOLDEN_NANNY_INCLUDED : null;
}

/** What the Golden Ticket is and why nothing is paid, with the gift item's price when the branch has one. */
export function goldenPaidLine(giftPriceTHB: number | null): string {
  return giftPriceTHB !== null
    ? `Golden Ticket (฿${giftPriceTHB.toLocaleString('en-US')}): already paid when it was bought. Nothing to pay now.`
    : 'Golden Ticket: already paid when it was bought. Nothing to pay now.';
}

/** The Golden Ticket's two options as the campaign lists them. */
export function goldenOptions(group: CampaignGroup): { childAdult: TicketType | null; childDropOff: TicketType | null } {
  const find = (option: 'child_adult' | 'child_dropoff') =>
    group.tickets.find((ticket) => ticketCampaign(ticket)?.goldenOption === option) ?? null;
  return { childAdult: find('child_adult'), childDropOff: find('child_dropoff') };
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

/**
 * THE GOLDEN TICKET GIFT SALE: the shop item whose sale mints the Golden
 * Ticket voucher (`promo.voucher_sale_item` to the `golden-ticket` type, which
 * the menu read names as `soldVoucherCode`). Found by that link, never by the
 * item's name; the first live one in catalogue order. Null when the branch
 * sells none, and the Golden Ticket campaign then offers the entry only.
 */
export function goldenGiftItem(items: readonly MerchItem[]): MerchItem | null {
  return items.find((item) => item.active && item.soldVoucherCode === GOLDEN_TICKET_DEFINITION_CODE) ?? null;
}

/** What the Shop's grid lists: everything except the items sold from Campaigns. */
export function shopListedItems<T extends Pick<MerchItem, 'campaignOnly'>>(items: readonly T[]): T[] {
  return items.filter((item) => !item.campaignOnly);
}

/** The most Golden Tickets one gift sale takes: as many as a shop line, one by one. */
export const GOLDEN_GIFT_MAX = 50;

/**
 * THE HAND-OVER FROM THE CAMPAIGNS DOOR TO THE SHOP: the gift item and how
 * many, taken once by the Shop on mount, which puts them on a guest sale and
 * sells them exactly as it sells them from its own grid. Module memory only,
 * as History's "Add to this order" hand-over (`lib/correctedOrder.ts`).
 */
export interface CampaignShopSale {
  branchId?: string;
  item: MerchItem;
  quantity: number;
}

let pendingShopSale: CampaignShopSale | null = null;

export const setCampaignShopSale = (sale: CampaignShopSale): void => {
  pendingShopSale = { ...sale, quantity: Math.max(1, Math.min(GOLDEN_GIFT_MAX, Math.floor(sale.quantity))) };
};

export const takeCampaignShopSale = (): CampaignShopSale | null => {
  const current = pendingShopSale;
  pendingShopSale = null;
  return current;
};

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

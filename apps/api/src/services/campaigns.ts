import { TicketCampaignSchema, type TicketCampaign } from '@oto/shared';
import { errors } from '../lib/errors';

/**
 * SCRUM-1203 — CAMPAIGN TICKETS.
 *
 * A campaign is a named group of ticket packages: each package carries the
 * same `campaign.name` and is one option of it (`TicketCampaign`,
 * `@oto/shared` catalog-shapes). A package with no campaign is a regular
 * ticket and nothing here touches it.
 *
 * The rules a campaign adds, at the one place every sale is priced
 * (`priceCart`):
 *
 *   - its dates: sold only from `validFrom` to `validUntil` inclusive, on the
 *     branch's trading day (`TICKET_NOT_ON_SALE` outside them);
 *   - its voucher: a package that needs a physical voucher is sold only when
 *     the till says reception collected it (`VOUCHER_NOT_COLLECTED`);
 *   - its rate: `fixedTier` prices the line at that rate whatever the order's;
 *   - a group sale (`mode: 'group'`): sold by the number of children, with its
 *     accompanying adults included at ฿0 (or, when staff choose "Adults pay",
 *     at the ticket's own adult price: `assertGroupAdultsPay`), no phone and no drop-off
 *     registration; one kids wristband per child and one adult wristband per
 *     accompanying adult, with the gate access of the branch's regular ticket
 *     of the same length (`packageGateAccess`); the children still count as
 *     guests and the money is still admission;
 *   - a Golden Ticket option: one child with one adult, or one child left with
 *     us, the supervision included at ฿0: Drop-Off, or the Nanny Service the
 *     child's age needs or the family chooses.
 */

/** The refusal codes the till names. */
export const TICKET_NOT_ON_SALE = 'TICKET_NOT_ON_SALE';
export const VOUCHER_NOT_COLLECTED = 'VOUCHER_NOT_COLLECTED';

/** A stored campaign as the rules read it; null for a regular ticket (or one no shape can read). */
export function readCampaign(raw: unknown): TicketCampaign | null {
  if (raw === null || raw === undefined) return null;
  const parsed = TicketCampaignSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/** Inside its dates on this trading day (`YYYY-MM-DD`). A regular ticket always is. */
export function campaignInDates(campaign: TicketCampaign | null, businessDate: string): boolean {
  if (!campaign) return true;
  if (campaign.validFrom && businessDate < campaign.validFrom) return false;
  if (campaign.validUntil && businessDate > campaign.validUntil) return false;
  return true;
}

/** What the till's catalogue offers today: switched on, not archived, and in its dates. */
export function ticketOnSale(
  pkg: { active: boolean; archivedAt: Date | null; campaign: unknown },
  businessDate: string,
): boolean {
  return pkg.active && pkg.archivedAt === null && campaignInDates(readCampaign(pkg.campaign), businessDate);
}

/** A group sale's line (read off the sale line's payload). */
export function isGroupCampaignLine(payload: unknown): boolean {
  if (!payload || typeof payload !== 'object') return false;
  const campaign = (payload as { campaign?: { mode?: unknown } }).campaign;
  return !!campaign && campaign.mode === 'group';
}

/** The parts of a cart line the campaign rules read. */
export interface CampaignLineInput {
  id: string;
  kids: number;
  adults: number;
  voucherCollected?: boolean;
  /** A Golden Ticket Entry on a Golden Ticket bought on this same sale (`golden-sold-now.ts`). */
  goldenSoldNow?: boolean;
  /**
   * SCRUM-1203 — a Golden Ticket Entry redeemed on the ticket's code: the till
   * marks the line `voucherGift` and the cart carries the held Golden Ticket
   * voucher (`priceCart` refuses the sale when it does not).
   */
  voucherGift?: boolean;
  doorChoice?: { service: 'drop_off' | 'nanny' | 'none' } | null;
  /** SCRUM-1203 — "Adults pay" on a group sale (`assertGroupAdultsPay`). */
  groupAdultsPay?: boolean;
}

/** The refusal when a group ticket's adults are to pay and the ticket sets no adult price. */
export const GROUP_ADULT_PRICE_NOT_SET = 'GROUP_ADULT_PRICE_NOT_SET';

/**
 * SCRUM-1203 — "ADULTS PAY" ON A GROUP SALE. The till sends the choice, never
 * a price: each accompanying adult is charged `unitSatang`, the adult price set
 * on the ticket in the Console for the group's rate on this trading day
 * (`groupAdultUnit`). Only a group ticket's line may carry the choice, and only
 * when that price is above ฿0.
 */
export function assertGroupAdultsPay(
  campaign: TicketCampaign | null,
  pkg: { id: string; name: string },
  line: CampaignLineInput,
  unitSatang: number,
): void {
  if (line.groupAdultsPay !== true) return;
  if (campaign?.mode !== 'group') {
    throw errors.badRequest(`"${pkg.name}" is not a group ticket: its adults are priced by the ticket`, {
      packageId: pkg.id,
      cartLineId: line.id,
    });
  }
  if (unitSatang <= 0) {
    throw errors.conflict(
      GROUP_ADULT_PRICE_NOT_SET,
      `No adult price is set on "${pkg.name}" in the Console, so its accompanying adults cannot be charged. Nothing was saved.`,
      { packageId: pkg.id, cartLineId: line.id },
    );
  }
}

/** A Golden Ticket Entry line rung up on a Golden Ticket's code. */
export function isGoldenByCode(campaign: TicketCampaign, line: CampaignLineInput): boolean {
  return !!campaign.goldenOption && line.voucherGift === true && line.goldenSoldNow !== true;
}

/**
 * Refuse a campaign line the campaign does not allow. Called once per cart line
 * whose package carries a campaign, before the line is priced; a regular
 * ticket's line never reaches it.
 */
export function assertCampaignLine(
  campaign: TicketCampaign,
  pkg: { id: string; name: string },
  line: CampaignLineInput,
  businessDate: string,
  /** The voucher is asked for when the sale is rung up; a quote prices without it. */
  stage: 'quote' | 'commit' = 'commit',
): void {
  if (!campaignInDates(campaign, businessDate)) {
    throw errors.conflict(
      TICKET_NOT_ON_SALE,
      `"${pkg.name}" is not on sale today. Nothing was saved.`,
      { packageId: pkg.id, cartLineId: line.id, validFrom: campaign.validFrom, validUntil: campaign.validUntil },
    );
  }
  if (line.goldenSoldNow === true && !campaign.goldenOption) {
    throw errors.badRequest('Only a Golden Ticket Entry can be sold and entered now', { packageId: pkg.id, cartLineId: line.id });
  }
  // A Golden Ticket sold and entered on at once is on this sale: nothing to
  // collect. One redeemed on its code is used up by this sale instead.
  if (
    stage === 'commit' &&
    campaign.voucherRequired &&
    line.voucherCollected !== true &&
    line.goldenSoldNow !== true &&
    !isGoldenByCode(campaign, line)
  ) {
    throw errors.conflict(
      VOUCHER_NOT_COLLECTED,
      `"${pkg.name}" needs the guest's physical voucher. Collect it first. Nothing was saved.`,
      { packageId: pkg.id, cartLineId: line.id },
    );
  }
  if (campaign.mode === 'group') {
    // Its adults are the group's accompanying adults, included at ฿0 (`groupAdultRules`).
    if (line.adults < 0 || line.kids < 1) {
      throw errors.badRequest(`"${pkg.name}" is a group ticket: enter the number of children`, {
        packageId: pkg.id,
        cartLineId: line.id,
      });
    }
    if (line.doorChoice && line.doorChoice.service !== 'none') {
      throw errors.badRequest(`"${pkg.name}" is a group ticket and has no drop-off or nanny`, {
        packageId: pkg.id,
        cartLineId: line.id,
      });
    }
  }
  if (campaign.goldenOption === 'child_adult' && (line.kids !== 1 || line.adults !== 1)) {
    throw errors.badRequest(`"${pkg.name}" admits one child with one adult. Extra children need their own tickets.`, {
      packageId: pkg.id,
      cartLineId: line.id,
    });
  }
  if (campaign.goldenOption === 'child_dropoff') {
    if (line.kids !== 1 || line.adults !== 0) {
      throw errors.badRequest(`"${pkg.name}" admits one child on drop-off. Extra children need their own tickets.`, {
        packageId: pkg.id,
        cartLineId: line.id,
      });
    }
    // A child left with us may have Drop-Off or the Nanny Service: both are
    // included at ฿0 (`priceCart`); the park's own nanny rules still apply.
  }
}

/** What a sale line records about the campaign it was sold under (`sale_line.payload.campaign`). */
export interface SaleLineCampaign {
  name: string;
  mode: TicketCampaign['mode'];
  voucherRequired: boolean;
  voucherCollected: boolean;
  fixedTier: TicketCampaign['fixedTier'];
  goldenOption: TicketCampaign['goldenOption'];
  /**
   * A Golden Ticket entry only: what the same people would have paid on the
   * branch's regular ticket of the same length (`priceCart`), and that ticket.
   */
  forgoneSatang?: number;
  forgoneBasisPackageId?: string;
  /** SCRUM-1203 — the entry is on a Golden Ticket bought on this same sale. */
  goldenSoldNow?: true;
  /** SCRUM-1203 — the entry was redeemed on a Golden Ticket's code, used up by this sale. */
  goldenByCode?: true;
  /** SCRUM-1203 — a group sale whose accompanying adults paid ("Adults pay"); absent is "Adults free". */
  adultsPay?: true;
}

/**
 * SCRUM-1203 — what the sale's audit record says about each group line's
 * accompanying adults: how many, and whether staff chose "Adults free" or
 * "Adults pay" (the record's actor is who chose). Empty for a sale with no
 * group line.
 */
export function groupAdultsChoices(
  lines: readonly { cartLineId?: string | null; kind: string; quantity: number; payload?: unknown }[],
): { cartLineId: string; adults: number; choice: 'free' | 'pay' }[] {
  const byLine = new Map<string, { cartLineId: string; adults: number; choice: 'free' | 'pay' }>();
  for (const line of lines) {
    if (!line.cartLineId || !isGroupCampaignLine(line.payload)) continue;
    const campaign = (line.payload as { campaign: { adultsPay?: unknown } }).campaign;
    const entry = byLine.get(line.cartLineId) ?? {
      cartLineId: line.cartLineId,
      adults: 0,
      choice: campaign.adultsPay === true ? ('pay' as const) : ('free' as const),
    };
    if (line.kind === 'adults_paid' || line.kind === 'adults_free') entry.adults += line.quantity;
    byLine.set(line.cartLineId, entry);
  }
  return [...byLine.values()];
}

export function saleLineCampaignOf(campaign: TicketCampaign, line: CampaignLineInput): SaleLineCampaign {
  return {
    name: campaign.name,
    mode: campaign.mode,
    voucherRequired: campaign.voucherRequired,
    voucherCollected: line.voucherCollected === true,
    fixedTier: campaign.fixedTier,
    goldenOption: campaign.goldenOption,
    ...(line.goldenSoldNow === true && campaign.goldenOption ? { goldenSoldNow: true as const } : {}),
    ...(isGoldenByCode(campaign, line) ? { goldenByCode: true as const } : {}),
    ...(campaign.mode === 'group' && line.groupAdultsPay === true ? { adultsPay: true as const } : {}),
  };
}

import { SUPERVISION_ADDITION_REFUSALS } from '@oto/shared';
import type { ApiSaleDetail, SupervisionAddition, SupervisionAdditionBand, SupervisionAdditionsRead } from '@/api/history';
import type { ApiSale as ChargeSale } from '@/api/sales';

/**
 * SCRUM-1204 — ADD DROP-OFF TO A CHILD ALREADY INSIDE.
 *
 * History's sale detail and a wristband scanned at the till open the same
 * chooser; the chosen child's wristband is handed to the till (module memory,
 * cleared after one read, as `correctedOrder` and `dropoffHandoff` are), which
 * opens the fresh flow's own supervision form for that one child and then
 * takes the service fee on a separate charge linked to the admission.
 */

export interface SupervisionAdditionHandoff {
  sourceSaleId: string;
  receiptNumber: string | null;
  /** The platform branch the admission was sold at. */
  branchId: string;
  bandId: string;
  bandShortCode: string;
  childName: string | null;
  stayHours: number | null;
  /** Chosen in Edit order when staff ask specifically for nanny care. */
  nannyHours?: number;
  confirmedAge?: number;
  /** The admission's rate (`sale.customerTier`), so the form reads the family's prices. */
  tier: string;
  memberId: string | null;
  customerPhone: string | null;
}

let pending: SupervisionAdditionHandoff | null = null;

export const setSupervisionAdditionHandoff = (handoff: SupervisionAdditionHandoff): void => {
  pending = handoff;
};

/** The pending hand-off, cleared so it is used once. */
export const takeSupervisionAdditionHandoff = (): SupervisionAdditionHandoff | null => {
  const current = pending;
  pending = null;
  return current;
};

/** Why the Add Drop-Off action cannot be pressed now, or null when it can. */
export function addDropOffBlocked(input: {
  online: boolean;
  mayCharge: boolean;
  hasStation: boolean;
  read: SupervisionAdditionsRead | null;
}): string | null {
  if (!input.online) return SUPERVISION_ADDITION_REFUSALS.offline;
  if (!input.mayCharge) return 'Adding a Drop-Off needs the till’s sale permission.';
  if (!input.hasStation) return 'Choose this counter before taking a Drop-Off payment.';
  if (!input.read) return 'Reading this sale’s wristbands…';
  if (!input.read.open) return input.read.refusal?.message ?? SUPERVISION_ADDITION_REFUSALS.notTicketSale;
  if (input.read.bands.length === 0) return SUPERVISION_ADDITION_REFUSALS.noKidBand;
  if (input.read.additions.some((row) => row.status === 'pending')) {
    // SCRUM-1204 — after a reload the charge is found in History (or the till's unpaid sales) and voided there.
    return 'A Drop-Off payment on this sale is unfinished. Finish it, or void its unpaid charge in History, then add again.';
  }
  return null;
}

/**
 * The band the chooser starts on: the scanned one when it is one of the
 * admission's child wristbands, otherwise the only eligible one, otherwise none.
 */
export function initialAdditionBand(bands: readonly SupervisionAdditionBand[], preselectBandId?: string | null): string | null {
  if (preselectBandId && bands.some((band) => band.id === preselectBandId)) return preselectBandId;
  const eligible = bands.filter((band) => band.eligible);
  return eligible.length === 1 ? eligible[0]!.id : null;
}

/**
 * The heading of the Drop-Off form opened from Add Drop-Off: a parent is
 * leaving and this child stays, on the wristband they already wear. (The
 * fresh sale's form is headed "Children playing alone".)
 */
export function additionFormHeading(handoff: Pick<SupervisionAdditionHandoff, 'childName' | 'bandShortCode' | 'nannyHours'>): { title: string; subtitle: string } {
  const who = handoff.childName?.trim() || 'This child';
  if (handoff.nannyHours !== undefined) {
    return { title: 'Add nanny care', subtitle: `${who} keeps wristband ${handoff.bandShortCode}. Confirm the child’s age and the guardian’s care details for ${handoff.nannyHours}h of nanny care.` };
  }
  return {
    title: 'A parent is leaving, this child stays',
    subtitle: `${who} stays in the park and keeps wristband ${handoff.bandShortCode}. Confirm their age so we know whether they need Drop-Off or a Nanny.`,
  };
}

/**
 * SCRUM-1204 — why the wristband lookup's Add Drop-Off cannot be pressed for
 * the scanned band, in the chooser's own words, or null. A child wristband
 * that cannot take a Drop-Off (already under a Drop-Off or Nanny stay, time
 * ended, no longer active) says why; any other band of the sale is refused
 * only when no child wristband of the sale can take one, as History's button
 * is. Unread yet, nothing is refused: the chooser reads it again.
 *
 * SCRUM-1229 — an adult's wristband refused that way gives its own reason,
 * not a child's: staff scan the child's wristband, which says why itself.
 */
export const ADULT_BAND_DROP_OFF_REFUSAL = 'Drop-Off is for a child’s wristband. Scan the child’s wristband.';

export function lookupAddDropOffRefusal(read: SupervisionAdditionsRead | null, scannedBandId: string | null, adultBand = false): string | null {
  if (!read) return null;
  if (!read.open) return read.refusal?.message ?? SUPERVISION_ADDITION_REFUSALS.notTicketSale;
  const scanned = scannedBandId ? read.bands.find((band) => band.id === scannedBandId) : undefined;
  if (scanned) return scanned.eligible ? null : (scanned.refusal?.message ?? SUPERVISION_ADDITION_REFUSALS.bandInactive);
  if (read.bands.some((band) => band.eligible)) return null;
  if (adultBand && read.bands.length > 0) return ADULT_BAND_DROP_OFF_REFUSAL;
  return read.bands[0]?.refusal?.message ?? SUPERVISION_ADDITION_REFUSALS.noKidBand;
}

/**
 * SCRUM-1204 — RESUME A FOUND ADD DROP-OFF CHARGE. A reload in the middle of
 * the Drop-Off leaves its charge unpaid at this till; the till finds it again
 * (`lib/leftBehindSale.ts`) and offers Resume and Cancel to every staff
 * member at that till who may add a Drop-Off, not only the one who rang it
 * up. Resume reads the charge (its sale detail names its addition) and goes
 * on from where it stopped, on the SAME charge with its own ids: never a
 * second sale, never a second charge.
 *
 * - Its form saved whole: straight to the add's own payment window. The
 *   window's payment step reads what is already recorded on the charge and
 *   asks only for the rest; the platform's close of the charge starts the
 *   stay once.
 * - Its photo did not save (`missing: ['photo']`): the same form is opened
 *   again for that child and visit, showing what it saved (who collects, the
 *   number, never ticked here) and asking the photo; it is saved on the same
 *   form, and only then does the payment window open. The child's safety
 *   step is never skipped.
 *
 * Refused in plain words, leaving Cancel: a charge whose child has left,
 * whose visit has closed, whose form is no longer waiting or has no consent,
 * whose play time has ended, or a platform that does not name the addition.
 */
export interface FoundChargeOnTill {
  handoff: SupervisionAdditionHandoff;
  registrationId: string;
  checkinId: string;
  childName: string;
  progress: { sale: ChargeSale; addition: SupervisionAddition };
}

/** SCRUM-1204 — the part of the form a found charge still needs, and what it saved. */
export interface FoundChargeForm {
  missing: 'photo'[];
  guardianName: string | null;
  guardianPhone: string | null;
  contactChannel: string | null;
}

export const FOUND_CHARGE_UNREADABLE = 'This charge cannot be resumed from here. Cancel it and start Add Drop-Off again.';

export function foundDropOffPayment(
  detail: Pick<ApiSaleDetail, 'sale' | 'supervisionAddition'>,
  at: { branchId: string | null; stationId: string | null },
): { ok: true; charge: FoundChargeOnTill; form: FoundChargeForm | null } | { ok: false; message: string } {
  const found = detail.supervisionAddition;
  const sale = detail.sale;
  if (sale.status !== 'tendering' && sale.status !== 'paid') {
    return { ok: false, message: sale.status === 'voided' ? 'This charge is already cancelled.' : 'This charge is already paid.' };
  }
  // An older platform names no addition: nothing to resume it with, so Cancel.
  if (!found) return { ok: false, message: FOUND_CHARGE_UNREADABLE };
  if (at.branchId && sale.branchId !== at.branchId) return { ok: false, message: 'Switch to the park where this charge was rung up, then resume it.' };
  if (at.stationId && sale.stationId !== at.stationId) return { ok: false, message: 'This charge was rung up at another till. Resume or cancel it there.' };
  if (found.refusal) return { ok: false, message: found.refusal.message };
  // Only the photo is ever asked again here; anything else not payable is refused.
  const missing = found.payable ? [] : (found.missing ?? []).filter((part) => part === 'photo');
  if (!found.payable && (found.resumable !== true || missing.length === 0)) return { ok: false, message: FOUND_CHARGE_UNREADABLE };
  const form: FoundChargeForm | null = missing.length > 0
    ? { missing, guardianName: found.guardianName ?? null, guardianPhone: found.guardianPhone ?? null, contactChannel: found.contactChannel ?? null }
    : null;
  const childName = found.childName?.trim() || 'This child';
  const charge: ChargeSale = {
    ...sale,
    status: sale.status,
    pricingMode: sale.pricingMode as ChargeSale['pricingMode'],
    engineVersion: sale.engineVersion ?? '',
  };
  return {
    ok: true,
    form,
    charge: {
      handoff: {
        sourceSaleId: found.sourceSaleId, receiptNumber: found.sourceReceiptNumber, branchId: sale.branchId,
        bandId: found.bandId, bandShortCode: found.bandShortCode ?? '', childName: found.childName,
        stayHours: found.stayHours, tier: found.sourceCustomerTier ?? sale.customerTier,
        memberId: found.sourceMemberId, customerPhone: null,
      },
      registrationId: found.registrationId,
      checkinId: found.checkinId,
      childName,
      progress: {
        sale: charge,
        addition: {
          id: found.id, chargeSaleId: sale.id, bandId: found.bandId, checkinId: found.checkinId,
          registrationId: found.registrationId, service: found.service, hours: found.hours, feeSatang: found.feeSatang,
          foodSatang: found.foodSatang, amountSatang: found.amountSatang, status: found.status, createdAt: found.createdAt,
          createdByName: found.createdByName, appliedAt: null, voidedAt: null, childName: found.childName,
          stayStatus: found.stayStatus, paymentMethods: [],
        },
      },
    },
  };
}

/** What the chooser says for one band: who it is and, when it cannot take a Drop-Off, why. */
export function additionBandLine(band: SupervisionAdditionBand): { title: string; note: string | null } {
  const title = band.childName ? `${band.childName} · ${band.shortCode}` : band.shortCode;
  return { title, note: band.eligible ? null : (band.refusal?.message ?? SUPERVISION_ADDITION_REFUSALS.bandInactive) };
}

import { SUPERVISION_ADDITION_REFUSALS } from '@oto/shared';
import type { SupervisionAdditionBand, SupervisionAdditionsRead } from '@/api/history';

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
export function additionFormHeading(handoff: Pick<SupervisionAdditionHandoff, 'childName' | 'bandShortCode'>): { title: string; subtitle: string } {
  const who = handoff.childName?.trim() || 'This child';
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
 */
export function lookupAddDropOffRefusal(read: SupervisionAdditionsRead | null, scannedBandId: string | null): string | null {
  if (!read) return null;
  if (!read.open) return read.refusal?.message ?? SUPERVISION_ADDITION_REFUSALS.notTicketSale;
  const scanned = scannedBandId ? read.bands.find((band) => band.id === scannedBandId) : undefined;
  if (scanned) return scanned.eligible ? null : (scanned.refusal?.message ?? SUPERVISION_ADDITION_REFUSALS.bandInactive);
  if (read.bands.some((band) => band.eligible)) return null;
  return read.bands[0]?.refusal?.message ?? SUPERVISION_ADDITION_REFUSALS.noKidBand;
}

/** What the chooser says for one band: who it is and, when it cannot take a Drop-Off, why. */
export function additionBandLine(band: SupervisionAdditionBand): { title: string; note: string | null } {
  const title = band.childName ? `${band.childName} · ${band.shortCode}` : band.shortCode;
  return { title, note: band.eligible ? null : (band.refusal?.message ?? SUPERVISION_ADDITION_REFUSALS.bandInactive) };
}

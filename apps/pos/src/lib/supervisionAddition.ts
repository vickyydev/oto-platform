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
    return 'A Drop-Off payment on this sale is unfinished. Finish or void it first.';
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

/** What the chooser says for one band: who it is and, when it cannot take a Drop-Off, why. */
export function additionBandLine(band: SupervisionAdditionBand): { title: string; note: string | null } {
  const title = band.childName ? `${band.childName} · ${band.shortCode}` : band.shortCode;
  return { title, note: band.eligible ? null : (band.refusal?.message ?? SUPERVISION_ADDITION_REFUSALS.bandInactive) };
}

import { and, desc, eq } from 'drizzle-orm';
import { band, branch, checkin, nanny, sale, saleLine } from '@oto/db';
import { errors } from '../lib/errors';
import { readBandHolder } from './bands';
import type { Exec } from './tx';

/**
 * SCRUM-1221 — A WRISTBAND SCANNED IN THE OTO APP'S CHECK-INS, read only.
 *
 * Floor staff and nannies carry the app, not a till. The app's server asks
 * with its provisioning key (`GET /otoapp/bands/scan`); the operator is the
 * key's and the branch must be one of its. What is answered is what the till
 * shows for the same band: its wristband window (`readBandHolder`, the till's
 * own read: child or adult, status, name, play started and ends) and its
 * pick-up window (the band's drop-off or nanny stay: service, nanny, age,
 * status, entry, booked minutes), with the ticket the band was sold on.
 *
 * Nothing is written and nothing is offered: no sale, refund, extra time,
 * check-out, release or discard. The drop-off photo and the guardian are not
 * answered here (docs/progress/plans/app-band-scan/PLAN.md).
 */

export interface OtoAppBandScanStay {
  service: string;
  status: string;
  childAge: number;
  nannyName: string | null;
  bookedMinutes: number | null;
  scheduledFor: string | null;
  checkedInAt: string | null;
  checkedOutAt: string | null;
}

export interface OtoAppBandScanTicket {
  receiptNumber: string | null;
  saleStatus: string | null;
  label: string | null;
  stayHours: number | null;
  stayDurationLabel: string | null;
}

export type OtoAppBandScanAnswer =
  | { found: false; ambiguous: boolean }
  | {
      found: true;
      kind: 'kid' | 'adult';
      status: string;
      name: string | null;
      shortCode: string | null;
      discarded: boolean;
      timed: boolean;
      entryAt: string | null;
      validUntil: string | null;
      exitGraceUntil: string | null;
      stay: OtoAppBandScanStay | null;
      ticket: OtoAppBandScanTicket | null;
    };

export async function bandScanForOtoApp(
  db: Exec,
  q: { operatorId: string; branchId: string; band: string },
): Promise<OtoAppBandScanAnswer> {
  const [park] = await db
    .select({ id: branch.id })
    .from(branch)
    .where(and(eq(branch.id, q.branchId), eq(branch.operatorId, q.operatorId)))
    .limit(1);
  if (!park) throw errors.notFound('Park not found');
  // The till's own read of a scanned band; the app's parties are its own, so their names are read.
  const holder = await readBandHolder(db, q.operatorId, park.id, q.band, true);
  if (!holder.found) return { found: false, ambiguous: holder.ambiguous };

  const [sold] = await db
    .select({
      receiptNumber: sale.receiptNumber,
      saleStatus: sale.status,
      label: saleLine.label,
      stayHours: saleLine.stayHours,
      stayDurationLabel: saleLine.stayDurationLabel,
    })
    .from(band)
    .leftJoin(sale, eq(sale.id, band.saleId))
    .leftJoin(saleLine, eq(saleLine.id, band.saleLineId))
    .where(eq(band.id, holder.bandId))
    .limit(1);

  // The child's stay on this band, as the till's pick-up window shows it: the latest one.
  const [stay] =
    holder.kind === 'kid'
      ? await db
          .select({
            service: checkin.service,
            status: checkin.status,
            childAge: checkin.childAgeYears,
            nannyName: nanny.name,
            bookedMinutes: checkin.bookedMinutes,
            scheduledFor: checkin.scheduledFor,
            checkedInAt: checkin.checkedInAt,
            checkedOutAt: checkin.checkedOutAt,
          })
          .from(checkin)
          .leftJoin(nanny, and(eq(nanny.id, checkin.nannyId), eq(nanny.branchId, park.id), eq(nanny.operatorId, q.operatorId)))
          .where(and(eq(checkin.bandId, holder.bandId), eq(checkin.operatorId, q.operatorId), eq(checkin.branchId, park.id)))
          .orderBy(desc(checkin.createdAt))
          .limit(1)
      : [];

  return {
    found: true,
    kind: holder.kind,
    status: holder.status,
    name: holder.name,
    shortCode: holder.shortCode,
    discarded: holder.discarded !== null,
    timed: holder.timed,
    entryAt: holder.entryAt,
    validUntil: holder.validUntil,
    exitGraceUntil: holder.exitGraceUntil,
    stay: stay
      ? {
          service: stay.service,
          status: stay.status,
          childAge: stay.childAge,
          nannyName: stay.nannyName ?? null,
          bookedMinutes: stay.bookedMinutes,
          scheduledFor: stay.scheduledFor?.toISOString() ?? null,
          checkedInAt: stay.checkedInAt?.toISOString() ?? null,
          checkedOutAt: stay.checkedOutAt?.toISOString() ?? null,
        }
      : null,
    ticket: sold
      ? {
          receiptNumber: sold.receiptNumber ?? null,
          saleStatus: sold.saleStatus ?? null,
          label: sold.label ?? null,
          stayHours: sold.stayHours ?? null,
          stayDurationLabel: sold.stayDurationLabel ?? null,
        }
      : null,
  };
}

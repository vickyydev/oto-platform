import { z } from 'zod';
import type { App } from '../app';
import { otoAppProvisionerOf } from '../plugins/credential';
import { bandScanForOtoApp } from '../services/otoapp-band-scan';

const BandScanQuerySchema = z.object({
  branchId: z.string().uuid(),
  band: z.string().trim().min(1).max(128),
});

const BandScanAnswerSchema = z.discriminatedUnion('found', [
  z.object({ found: z.literal(false), ambiguous: z.boolean() }),
  z.object({
    found: z.literal(true),
    kind: z.enum(['kid', 'adult']),
    status: z.string(),
    name: z.string().nullable(),
    shortCode: z.string().nullable(),
    discarded: z.boolean(),
    timed: z.boolean(),
    entryAt: z.string().nullable(),
    validUntil: z.string().nullable(),
    exitGraceUntil: z.string().nullable(),
    stay: z
      .object({
        service: z.string(),
        status: z.string(),
        childAge: z.number().int(),
        nannyName: z.string().nullable(),
        bookedMinutes: z.number().int().nullable(),
        scheduledFor: z.string().nullable(),
        checkedInAt: z.string().nullable(),
        checkedOutAt: z.string().nullable(),
      })
      .nullable(),
    ticket: z
      .object({
        receiptNumber: z.string().nullable(),
        saleStatus: z.string().nullable(),
        label: z.string().nullable(),
        stayHours: z.number().int().nullable(),
        stayDurationLabel: z.string().nullable(),
      })
      .nullable(),
  }),
]);

/**
 * SCRUM-1221 — the OTO App's check-ins read a scanned wristband, as the till
 * shows it. Its caller is the app's SERVER, with its provisioning key; the
 * app guards the person (its check-ins permission and the park they may
 * open). Read only: `services/otoapp-band-scan.ts` says what is answered.
 */
export async function otoAppBandScanRoutes(app: App): Promise<void> {
  app.get(
    '/bands/scan',
    {
      config: { credential: 'otoapp-provision' },
      schema: {
        description:
          "OTO App server only (provisioning key), SCRUM-1221: a wristband scanned in the app's check-ins, as the till " +
          "shows it — the till's wristband window (child or adult, status, name, play started and ends) and its pick-up " +
          "window (the child's drop-off or nanny stay: service, nanny, age, status, entry, booked minutes), with the " +
          "ticket the band was sold on. `band` is the QR's code or the short code printed under it. The branch must be " +
          "the key's operator's (else 404). Read only: no action is offered.",
        querystring: BandScanQuerySchema,
        response: { 200: BandScanAnswerSchema },
      },
    },
    async (req) => {
      const { operatorId } = otoAppProvisionerOf(req);
      return bandScanForOtoApp(app.db, { operatorId, branchId: req.query.branchId, band: req.query.band });
    },
  );
}

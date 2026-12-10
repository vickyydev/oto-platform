import { z } from "zod";

/**
 * SCRUM-1221 — A WRISTBAND SCANNED IN CHECK-INS, AS THE TILL SHOWS IT.
 *
 * The platform answers a scanned band (`GET /otoapp/bands/scan`, the app's
 * provisioning key): the till's wristband window and its pick-up window, with
 * the ticket the band was sold on. This app reads it through its own route
 * (`GET /api/core/band-scan`) and shows it; it works nothing out and offers
 * no action. Plan: docs/progress/plans/app-band-scan/PLAN.md.
 */

export const BandScanAnswerSchema = z.discriminatedUnion("found", [
  z.object({ found: z.literal(false), ambiguous: z.boolean() }),
  z.object({
    found: z.literal(true),
    kind: z.enum(["kid", "adult"]),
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
        childAge: z.number(),
        nannyName: z.string().nullable(),
        bookedMinutes: z.number().nullable(),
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
        stayHours: z.number().nullable(),
        stayDurationLabel: z.string().nullable(),
      })
      .nullable(),
  }),
]);
export type BandScanAnswer = z.infer<typeof BandScanAnswerSchema>;

/** What this app's route answers: the platform's answer, or why there is none. */
export type BandScanReading =
  | { status: "ok"; answer: BandScanAnswer }
  | { status: "not_linked" | "unconfigured" | "not_reachable"; message: string };

export const BAND_SCAN_PARK_NOT_LINKED =
  "This park is not linked to the till yet, so a wristband cannot be looked up here. Ask a manager to link the park.";
export const BAND_SCAN_UNCONFIGURED =
  "This app cannot ask the till yet: PLATFORM_API_URL and OTOAPP_PROVISION_KEY are not both set. Ask a manager.";
export const BAND_SCAN_NOT_FOUND = "No wristband with this code at this park. Check the code printed under the QR, or scan again.";
export const BAND_SCAN_AMBIGUOUS = "More than one wristband matches. Scan the QR on the band instead of typing the code.";

export interface BandScanRow {
  label: string;
  value: string;
  warn?: boolean;
}

export interface BandScanView {
  title: string;
  subtitle: string;
  sections: { id: "band" | "stay" | "ticket"; heading: string; rows: BandScanRow[] }[];
  notes: string[];
}

const STAY_STATUS: Record<string, string> = { in_park: "In park", registered: "Booked", out: "Checked out", cancelled: "Cancelled" };
const SERVICE: Record<string, string> = { drop_off: "Drop-off", nanny: "Nanny", none: "Play only" };

/**
 * The window's words, as the till says them (`WristbandLookup`, `ChildPickupLookup`
 * in apps/pos): the band, the child's drop-off or nanny stay with its times, and the
 * ticket. `timeZone` is the park's; `now` the moment the window is drawn.
 */
export function bandScanView(answer: BandScanAnswer, timeZone: string, now: number): BandScanView | { message: string } {
  if (!answer.found) return { message: answer.ambiguous ? BAND_SCAN_AMBIGUOUS : BAND_SCAN_NOT_FOUND };
  const clock = (iso: string) =>
    new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
  const notes: string[] = [];
  const band: BandScanRow[] = [
    { label: "Wristband", value: answer.kind === "kid" ? "Child wristband" : "Adult wristband" },
    ...(answer.shortCode ? [{ label: "Code", value: answer.shortCode }] : []),
    { label: "Status", value: answer.discarded ? "Discarded" : answer.status === "active" ? "Active" : answer.status, warn: answer.status !== "active" },
  ];
  if (answer.timed) {
    band.push(
      answer.entryAt
        ? { label: "Play started", value: clock(answer.entryAt) }
        : { label: "Play started", value: "Not yet: awaiting the Entrance gate", warn: true },
    );
  }
  if (answer.validUntil) {
    const ended = now > Date.parse(answer.validUntil);
    band.push({ label: ended ? "Play time ended" : "Play time ends", value: clock(answer.validUntil), warn: ended });
  }
  const sections: BandScanView["sections"] = [{ id: "band", heading: "Wristband", rows: band }];

  const stay = answer.stay;
  if (stay) {
    const entry = stay.checkedInAt ? Date.parse(stay.checkedInAt) : null;
    const end = stay.checkedOutAt ? Date.parse(stay.checkedOutAt) : stay.status === "in_park" ? now : null;
    const minutes = stay.bookedMinutes ?? (answer.ticket?.stayHours ? answer.ticket.stayHours * 60 : null);
    const elapsed = entry !== null && end !== null ? Math.max(0, Math.floor((end - entry) / 60_000)) : null;
    const left = elapsed !== null && minutes !== null ? minutes - elapsed : null;
    const remaining =
      stay.status === "out" ? "Visit finished"
        : stay.status === "cancelled" ? "Cancelled"
          : stay.status === "registered" && entry === null ? "Starts at entry"
            : left === null ? "Unavailable"
              : left < 0 ? `${-left} min overdue` : `${left} min`;
    const rows: BandScanRow[] = [
      { label: "Service", value: SERVICE[stay.service] ?? stay.service },
      ...(stay.service === "nanny" ? [{ label: "Nanny", value: stay.nannyName ?? "Not assigned yet", warn: !stay.nannyName }] : []),
      { label: "Age", value: `${stay.childAge}` },
      { label: "Status", value: STAY_STATUS[stay.status] ?? stay.status },
      { label: "Entry time", value: entry !== null ? clock(stay.checkedInAt!) : stay.status === "registered" ? "Awaiting entrance scan" : "No entry recorded" },
      { label: "Booked time", value: minutes !== null ? `${minutes} min` : "Not recorded" },
      { label: "Time in park", value: elapsed !== null ? `${elapsed} min` : stay.status === "registered" ? "Not started" : "Unavailable" },
      { label: "Remaining time", value: remaining, warn: left !== null && left < 0 && stay.status === "in_park" },
    ];
    if (entry !== null && minutes !== null) rows.push({ label: "Pickup due", value: clock(new Date(entry + minutes * 60_000).toISOString()) });
    sections.push({ id: "stay", heading: stay.service === "nanny" ? "Nanny" : stay.service === "drop_off" ? "Drop-off" : "Stay", rows });
    notes.push("Verify the collecting guardian through the usual pickup procedure at reception.");
  } else if (answer.kind === "kid") {
    notes.push("This child is not on drop-off or nanny care with this wristband.");
  }

  const ticket = answer.ticket;
  if (ticket) {
    const rows: BandScanRow[] = [
      { label: "Receipt", value: ticket.receiptNumber ?? "Not numbered yet" },
      ...(ticket.label ? [{ label: "Ticket", value: ticket.label }] : []),
      ...(ticket.stayDurationLabel ? [{ label: "Duration", value: ticket.stayDurationLabel }]
        : ticket.stayHours ? [{ label: "Duration", value: `${ticket.stayHours} h` }] : []),
      ...(ticket.saleStatus === "refunded" ? [{ label: "Refund", value: "This admission was refunded", warn: true }] : []),
    ];
    sections.push({ id: "ticket", heading: "Ticket", rows });
  }
  return {
    title: answer.name || "Name not recorded",
    subtitle: answer.kind === "kid" ? "Child wristband" : "Adult wristband",
    sections,
    notes,
  };
}

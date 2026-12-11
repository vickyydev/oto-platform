/**
 * The gate's journal, as it crosses from a gate box to the platform (S2-12
 * round 2).
 *
 * Declared ONCE here because the box produces it (`@oto/box-agent`
 * `gate/decision.ts`) and the api applies it (`band.gate_event` in
 * `services/sync.ts`): two copies would be two descriptions of one wire, the
 * reason `station-bridge.ts` gives for the member and visit payloads.
 *
 * One fact per outcome the gate reaches about a band:
 *
 *   entry    a passage IN, credited to the band whose open preceded it;
 *   exit     a passage OUT, likewise — `exitWithoutEntry` when the box did not
 *            think the band was inside (OD-A4: a guest is always let out);
 *   denied   the reader was told not to open, with the reason;
 *   timeout  the lane opened and nobody passed, or the board went quiet;
 *   alarm    reverse or tailgating after an open — recorded against the band
 *            whose open it followed, and crediting nobody.
 *
 * `eventId` is minted on the box and becomes `pos.band_event.id`, which is
 * what makes a replay of the same fact write nothing the second time. The
 * band's CODE never travels: it is a credential (`scanning.ts`).
 */

import { z } from 'zod';
import type { GuestLanguage } from './guest-language';

export const GATE_EVENT_TYPE = 'band.gate_event';

export const GATE_EVENT_KINDS = ['entry', 'exit', 'denied', 'timeout', 'alarm'] as const;
export type GateEventKind = (typeof GATE_EVENT_KINDS)[number];

/** Why the reader was told not to open. */
export const GATE_DENY_REASONS = [
  /** Not a band code at all — a booking QR, a voucher, a card. */
  'NOT_A_BAND',
  /** The box has no usable band key, so it can check nothing. */
  'BOX_NOT_READY',
  /** Shaped like a band and its signature does not match: altered or invented. */
  'BAND_INVALID',
  /** Revoked or replaced. */
  'BAND_REVOKED',
  /** A band this box has never heard of and the platform did not know either. */
  'BAND_NOT_FOUND',
  /** A band this box has never heard of, with no platform to ask (OD-A5). */
  'BAND_UNKNOWN_OFFLINE',
  /** Kids' bands never operate the gate (C8, OD-A6). */
  'KID_BAND',
  /**
   * An adult band whose ticket has Gate access off (SCRUM-494): the gate
   * checks that flag only (BL §7.1, R-83), and such a band follows its group.
   */
  'NO_GATE_ACCESS',
  /** Entry while the band is already inside. */
  'ANTI_PASSBACK',
  /** An open is already pending on that side of the lane. */
  'GATE_BUSY',
  /** The lane cannot be opened: the opener refused, or the gate is held open. */
  'GATE_NOT_READY',
] as const;
export type GateDenyReason = (typeof GATE_DENY_REASONS)[number];

export const GATE_ALARMS = ['reverse', 'tailgating'] as const;
export type GateAlarm = (typeof GATE_ALARMS)[number];

export const GateEventPayloadSchema = z.object({
  /** Box-minted UUIDv7; becomes `pos.band_event.id`. */
  eventId: z.string().uuid(),
  bandId: z.string().uuid(),
  kind: z.enum(GATE_EVENT_KINDS),
  direction: z.enum(['entry', 'exit']),
  side: z.enum(['left', 'right']),
  reason: z.enum(GATE_DENY_REASONS).nullish(),
  alarm: z.enum(GATE_ALARMS).nullish(),
  /** An exit by a band the box did not think was inside (OD-A4). */
  exitWithoutEntry: z.boolean().optional(),
  /** Let out on a band the deny list names (a refunded guest leaving). */
  revoked: z.boolean().optional(),
  /** A timeout the box inferred because the board never reported one. */
  inferred: z.boolean().optional(),
  /** `timeout_in_lane`: the board timed out with somebody still in the lane. */
  personInLane: z.boolean().optional(),
  /** The box had no link to the platform when it decided. */
  offline: z.boolean().optional(),
  /** When the box decided, or when the board reported. */
  occurredAt: z.string().datetime(),
});
export type GateEventPayload = z.infer<typeof GateEventPayloadSchema>;

/**
 * SCRUM-68 — what the platform adds to each row of the `bands` scope for the
 * gate's screen and its play-time rule. Optional on the wire: a box reads a
 * copy from an older platform without them, and then shows less and refuses
 * nothing on time.
 */
export interface BandGateDetails {
  /** A paid child admission may operate Entrance only. Absent on older band copies. */
  childEntryAllowed?: boolean;
  /** Purchased timed play including paid extensions. The clock starts at first entry. */
  playMinutes?: number;
  /** First credited Entrance, when known to the platform. Offline band reprints use the same start. */
  entryStartedAt?: string;
  /** The ticket line's label ("2 Hours Play"); null for a band with no line. */
  ticketLabel?: string | null;
  /** The stay as the band prints it ("2 Hours"); null when the line sells none. */
  stayLabel?: string | null;
  /**
   * When the band's play ends, ISO: the band print's own rule
   * (`bandValidUntil`), added time included. Null when the line sells no
   * stay hours.
   */
  validUntil?: string | null;
  /**
   * SCRUM-1077 — the language the guest chose at the till for the band's
   * sale (`pos.sale.guest_language`); null when nobody chose. Wording only:
   * the gate's decision never reads it.
   */
  guestLanguage?: GuestLanguage | null;
  /**
   * SCRUM-1205 — a staff "Allow exit" pass on this band, ISO: when it was
   * given and until when it lets the band out whatever its time. Absent or
   * null when the band holds no pass that is still valid. One exit only: the
   * platform stops sending a pass once an exit is recorded after it, and a box
   * remembers the pass it has let a band out on. The pass never opens the
   * entrance. An older box ignores both fields.
   */
  exitPassFrom?: string | null;
  exitPassUntil?: string | null;
}

/**
 * SCRUM-1205 — minutes after a band's play time ends during which its guest
 * may still leave by the exit. Entry is refused from the end itself, as
 * before. One number, read by the gate box (`decideGate`) and the platform.
 */
export const GATE_EXIT_GRACE_MINUTES = 15;

/** SCRUM-1205 — how long a staff "Allow exit" pass lets a band out, from when it is given. */
export const GATE_EXIT_PASS_MINUTES = 10;

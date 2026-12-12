import type { ApiResponse } from '@oto/api-types';
import { BRIDGE_CHECKIN_INTENTS, OFFLINE_PHOTO_POLICY, PHOTO_REUSE_REFUSED, newId as newRecordId, satangFromBaht, type DropOffPricingConfig, type SupervisionPolicy, type SupervisionRequirement } from '@oto/shared';
import type { CheckIn, ChildFoodProvision, ContactChannel, DropOffServiceType } from '@/types';
import { viaLane } from '@/lib/lane';
import { ApiError, api, idemKey } from './client';
import { bridgeApi, bridgeStaffName } from './bridge';
import { apiBranchIdForSlug } from './catalogBridge';

/**
 * S2-13 round 1 — the supervision gate's calls (plan
 * docs/progress/plans/checkin/PLAN.md §2.2).
 *
 * Where the prototype's till called its in-memory mutators —
 * `registerWalkInChildren`, `recordSupervisionWaiver`,
 * `checkInFamilyWithPayment` + `linkCheckInSaleId` + `braceletPrintJobs`,
 * `markCheckInsBooked` — it calls these.
 *
 * ROUND 4 — THE BOX LANE (plan §2.5). Each call runs on whichever lane the
 * arbiter says (`lib/lane.ts`): through the platform while the link is up,
 * through the counter's BOX when it is down — the same ids either way (OD-12),
 * so a press begun on one lane and finished on the other meets itself. The
 * box answers in the platform's own shapes (`checkin-desk.ts` in
 * `@oto/box-agent`), so the screens do not know which lane answered. A photo
 * taken on the box lane is kept on the box and sent when the link is back.
 * Never a record that exists only in this browser.
 */

/** One intent to this till's box, answered in the platform's shape. */
async function onBox<R>(stationId: string, type: string, payload: Record<string, unknown>): Promise<R> {
  const answer = await bridgeApi.intent<R>(stationId, type, payload, { actionId: newRecordId() });
  return answer.result as R;
}

/** The refusal for what the box lane does not do, in the counter's words. */
function needsInternet(what: string): Error {
  return new Error(`${what} needs the internet — this counter is offline. Do it when the connection is back.`);
}

/**
 * A photo as the box lane sends it: shrunk to `OFFLINE_PHOTO_POLICY.shrinkToPx`
 * on its longest edge at JPEG 0.7, so it travels to the box in one small
 * request and the box's bounded store holds a fortnight of them. Unchanged
 * where the browser cannot draw it (the box refuses what is too large).
 */
export async function shrinkForBox(dataUrl: string): Promise<string> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') return dataUrl;
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('unreadable'));
      i.src = dataUrl;
    });
    const longest = Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height);
    if (!longest) return dataUrl;
    const scale = Math.min(1, OFFLINE_PHOTO_POLICY.shrinkToPx / longest);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round((img.naturalWidth || img.width) * scale);
    canvas.height = Math.round((img.naturalHeight || img.height) * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return dataUrl;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.7);
  } catch {
    return dataUrl;
  }
}

/** Keep a photo on the box (`photo.capture`); answers its id, which the platform files it under later. */
export async function capturePhotoOnBox(
  stationId: string,
  registrationId: string,
  dataUrl: string,
  purpose: 'consent' | 'collector' | 'pickup',
): Promise<{ photoId: string; registration?: ApiRegistration }> {
  const photoId = newRecordId();
  return onBox(stationId, BRIDGE_CHECKIN_INTENTS.photo, {
    photoId,
    registrationId,
    purpose,
    dataUrl: await shrinkForBox(dataUrl),
  });
}

/**
 * THE PARK, IN THE PLATFORM'S ID (round-1 fix, finding R1).
 *
 * The till's `useBranch().branch.id` is the CATALOGUE SLUG (`hkt-central`);
 * every `/checkin` route names the platform's branch row by its uuid, exactly
 * as the cart identity does through `apiBranchIdForSlug`. The first build
 * sent the slug, so every supervised walk-in was refused at Continue, the
 * roster was always empty and the waiting-bookings picker always errored.
 *
 * So the slug is mapped here, in one place, and a till with no platform
 * branch — a device still on the prototype's own setup — is refused in the
 * counter's words before anything is sent. `config` and `awaiting` refuse a
 * value that is not a uuid for the same reason: a slug can never again leave
 * this till as a branch id.
 */
export const TILL_NOT_LINKED =
  "This till isn't linked to a park on the platform, so nobody can be registered or checked in from it. Sign out and back in, or ask an administrator.";

const PLATFORM_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The platform's branch id for the park on screen, or the plain refusal. */
export function requirePlatformBranchId(branchSlug: string): string {
  const id = apiBranchIdForSlug(branchSlug);
  if (!id) throw new Error(TILL_NOT_LINKED);
  return id;
}

function assertPlatformBranchId(branchId: string): string {
  if (!PLATFORM_ID.test(branchId)) throw new Error(TILL_NOT_LINKED);
  return branchId;
}

export interface ApiNanny {
  id: string;
  name: string;
  onShift: boolean;
  load: number;
  coveredNames: string[];
}

export interface ApiSupervisionConfig {
  policy: SupervisionPolicy;
  pricing: DropOffPricingConfig;
  photoRetentionDays: number;
  nannies: ApiNanny[];
  /** The box's answer only: false while `CHILD_PHOTOS_ENABLED` is off on that box. Absent from the platform's. */
  photosEnabled?: boolean;
}

export interface ApiFoodProvision {
  mode: 'none' | 'prepaid_credit' | 'prepaid_items';
  paidSatang: number;
  creditSatang?: number;
  items?: { menuItemId: string; menuItemName: string; unitSatang: number; qty: number; redeemedQty: number }[];
}

export interface ApiCheckin {
  id: string;
  registrationId: string;
  childId: string | null;
  childName: string;
  childAgeYears: number;
  dateOfBirth: string | null;
  allergies: string | null;
  foodRestrictions: string | null;
  mayOrderFood: boolean;
  foodProvision: ApiFoodProvision | null;
  service: SupervisionRequirement;
  /** SCRUM-862 — `cancelled` comes back only on a registration read; the board and the waiting list leave it out. */
  status: 'registered' | 'in_park' | 'out' | 'cancelled';
  scheduledFor: string | null;
  bookedMinutes: number | null;
  nannyId: string | null;
  checkedInAt: string | null;
  saleId: string | null;
  bandId: string | null;
  visitId: string | null;
  photoFileId: string | null;
  /** SCRUM-730 — the online booking that paid for this child, on the board and the waiting list. */
  paidOnline?: { bookingId: string; reference: string } | null;
  /** SCRUM-740 — the till sale that already paid for this waiting child, on the board and the waiting list. */
  paidAtTill?: { saleId: string; receiptNumber: string | null } | null;
  /** SCRUM-1204 — on the board: a Drop-Off added to the wristband the child already wears (no band at check-in). */
  keepsBand?: true;
}

export interface ApiRegistration {
  guestContact?: { changedBy: 'guest'; changedAt: string; visitOnly: boolean };
  id: string;
  branchId: string;
  memberId: string | null;
  guardianName: string;
  guardianPhone: string | null;
  guardianLineId?: string | null;
  contactChannel: string;
  /** SCRUM-857 — when the family confirmed the number for the channel, and who gave the tick. Absent from an older platform. */
  contactConfirmedAt?: string | null;
  contactConfirmedBy?: 'family' | 'staff' | null;
  consentRecordedAt: string | null;
  acknowledgedConfirmations: { itemId: string; text: string; acknowledgedAt: string }[];
  source: string;
  photoFileId: string | null;
  createdAt: string;
  children: ApiCheckin[];
}

export interface RegistrationChildBody {
  checkinId: string;
  childId?: string | null;
  name: string;
  ageYears: number;
  dateOfBirth?: string | null;
  service: SupervisionRequirement;
  allergies?: string | null;
  foodRestrictions?: string | null;
  foodProvision?: ApiFoodProvision | null;
  /**
   * SCRUM-1054 — the parent's tick: the child may order food with the
   * ticket's included credit. Sent on the platform's path only: the counter
   * box's registration does not know the field, so on that lane it is left
   * off and the child is "no food" there, as before.
   */
  orderWithIncludedCredit?: boolean;
}

export interface CreateRegistrationBody {
  guestEdited?: ('name' | 'phone')[];
  id: string;
  branchId: string;
  stationId?: string | null;
  memberId?: string | null;
  visitId?: string | null;
  guardianName: string;
  guardianPhone?: string | null;
  guardianLineId?: string | null;
  contactChannel: 'whatsapp' | 'telegram' | 'line';
  consentAcknowledged: boolean;
  acknowledgedConfirmationIds: string[];
  /**
   * SCRUM-857 — the family's confirmation that the number is the one for the
   * channel: when, and whether they ticked it on their own screen or staff did
   * on the till with them. Sent on the platform's path only: the counter box's
   * own registration (`viaLane`'s box side) does not know the field yet.
   */
  contactConfirmation?: { confirmedAt: string; by: 'family' | 'staff' } | null;
  children: RegistrationChildBody[];
  /**
   * SCRUM-1018 — each returning child whose last photo staff said still
   * matches, applied in this same write: refused (`PHOTO_REUSE_REFUSED`), the
   * registration is not written and a new photo is taken. Platform only: the
   * counter box cannot check a stored photo, so the box lane refuses it the
   * same way and the counter takes a new photo.
   */
  photoReuse?: { checkinId: string; fromCheckinId: string }[];
}

/**
 * SCRUM-1018 — a reuse of a stored photo the counter cannot make: refused by
 * the platform, or asked while the till is on the counter box. The till lets
 * the old photo go for these children and has a new one taken.
 */
export function photoReuseRefused(err: unknown): err is ApiError {
  return err instanceof ApiError && err.code === PHOTO_REUSE_REFUSED;
}

/** The prototype's provision (baht) on the wire (satang). */
export function foodProvisionToWire(fp: ChildFoodProvision | undefined | null): ApiFoodProvision | null {
  if (!fp) return null;
  return {
    mode: fp.mode,
    paidSatang: satangFromBaht(fp.paidTHB ?? 0),
    ...(fp.creditAmountTHB !== undefined ? { creditSatang: satangFromBaht(fp.creditAmountTHB) } : {}),
    ...(fp.items
      ? {
          items: fp.items.map((i) => ({
            menuItemId: i.menuItemId,
            menuItemName: i.menuItemName,
            unitSatang: satangFromBaht(i.unitPriceTHB),
            qty: i.qty,
            redeemedQty: i.redeemedQty ?? 0,
          })),
        }
      : {}),
  };
}

/** The platform's provision (satang) as the prototype's screens read it (baht). */
export function foodProvisionFromWire(fp: ApiFoodProvision | null | undefined): ChildFoodProvision | undefined {
  if (!fp) return undefined;
  return {
    mode: fp.mode,
    paidTHB: fp.paidSatang / 100,
    ...(fp.creditSatang !== undefined ? { creditAmountTHB: fp.creditSatang / 100 } : {}),
    ...(fp.items
      ? {
          items: fp.items.map((i) => ({
            menuItemId: i.menuItemId,
            menuItemName: i.menuItemName,
            unitPriceTHB: i.unitSatang / 100,
            qty: i.qty,
            redeemedQty: i.redeemedQty,
          })),
        }
      : {}),
  };
}

/**
 * SCRUM-740 — the till sale that already paid for a waiting child, or null.
 *
 * The platform names it (`paidAtTill`), including a sale whose choice after
 * payment was never made, and answers null for a sale since voided or
 * refunded. A copy without the field — a box that has not pulled since — still
 * says it for a child "Leave as booked" filed on a sale, which every copy
 * carries as `saleId`. A child paid for online is SCRUM-730's.
 */
export function paidAtTillOf(c: Pick<ApiCheckin, 'status' | 'saleId' | 'paidOnline' | 'paidAtTill'>): { saleId: string; receiptNumber: string | null } | null {
  if (c.status !== 'registered' || c.paidOnline) return null;
  if (c.paidAtTill !== undefined) return c.paidAtTill;
  return c.saleId ? { saleId: c.saleId, receiptNumber: null } : null;
}

/**
 * A platform stay in the prototype's `CheckIn` shape, which the till's
 * drop-off line builder (`makeDropOffLine`) and its pickers read. The id is
 * the platform's: the drop-off cart line takes it as its own id, which is how
 * the sale line comes to carry `cart_line_id = checkin.id`.
 */
export function apiCheckinToCheckIn(c: ApiCheckin, reg: Pick<ApiRegistration, 'guardianName' | 'guardianPhone' | 'contactChannel' | 'createdAt' | 'branchId'>, extra: { childPhotoUrl?: string } = {}): CheckIn {
  return {
    id: c.id,
    branchId: reg.branchId,
    registrationId: c.registrationId,
    childName: c.childName,
    childAge: c.childAgeYears,
    ...(c.dateOfBirth ? { dateOfBirth: c.dateOfBirth } : {}),
    ...(extra.childPhotoUrl ? { childPhotoUrl: extra.childPhotoUrl } : {}),
    parentName: reg.guardianName,
    contactMethod: (reg.contactChannel as ContactChannel) ?? 'whatsapp',
    phone: reg.guardianPhone ?? '',
    ...(c.allergies ? { allergiesMedical: c.allergies } : {}),
    mayOrderFood: c.mayOrderFood,
    ...(c.foodRestrictions ? { foodRestrictions: c.foodRestrictions } : {}),
    ...(c.foodProvision ? { foodProvision: foodProvisionFromWire(c.foodProvision) } : {}),
    confirmationsAccepted: true,
    serviceType: c.service,
    // SCRUM-873 — a nanny assigned on the board before payment travels
    // with the stay wherever it is loaded (the Add drop-off picker too).
    ...(c.nannyId ? { assignedNannyId: c.nannyId } : {}),
    status: c.status,
    ...(c.scheduledFor ? { scheduledFor: c.scheduledFor } : {}),
    ...(c.paidOnline ? { paidOnline: { ...c.paidOnline, redeemed: !!c.saleId } } : {}),
    ...(paidAtTillOf(c) ? { paidAtTill: paidAtTillOf(c)! } : {}),
    ...(c.keepsBand && c.status === 'registered' ? { keepsBand: true } : {}),
    registeredAt: reg.createdAt,
  } as CheckIn;
}

/** A data URL as the bytes and type an upload sends. */
function blobOfDataUrl(dataUrl: string): Blob {
  const [head, body = ''] = dataUrl.split(',');
  const type = /data:([^;]+)/.exec(head ?? '')?.[1] ?? 'image/jpeg';
  const bytes = atob(body);
  const out = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) out[i] = bytes.charCodeAt(i);
  return new Blob([out], { type });
}

export const checkinApi = {
  /** A fresh client-minted id (OD-12) for a registration, a stay or a waiver. */
  newId: (): string => newRecordId(),

  /** The park's policy, pricing and nanny roster. `branchId` is the PLATFORM's id (`requirePlatformBranchId`). */
  config: async (branchId: string) =>
    viaLane(
      () =>
        api.get<ApiResponse<'/checkin/config', 'get'>>(`/checkin/config?branchId=${encodeURIComponent(assertPlatformBranchId(branchId))}`, undefined),
      (stationId) => onBox<ApiSupervisionConfig>(stationId, BRIDGE_CHECKIN_INTENTS.config, {}),
    ),

  /**
   * Registrations waiting to be checked in, on the branch's trading day.
   * `branchId` is the PLATFORM's id (`requirePlatformBranchId`). SCRUM-862 —
   * `registrationId` asks for that one registration whatever day its stay is
   * for: the board's Check in hand-over of a family still waiting from an
   * earlier day.
   */
  awaiting: async (branchId: string, registrationId?: string) =>
    viaLane(
      () =>
        api.get<{ registrations: ApiRegistration[] }>(
          `/checkin/registrations?branchId=${encodeURIComponent(assertPlatformBranchId(branchId))}` +
            (registrationId ? `&registrationId=${encodeURIComponent(registrationId)}` : ''),
        ),
      (stationId) =>
        onBox<{ registrations: ApiRegistration[] }>(
          stationId,
          BRIDGE_CHECKIN_INTENTS.awaiting,
          registrationId ? { registrationId } : {},
        ),
    ),

  /** The same id again answers with the registration that exists — consent and payment never make two. */
  createRegistration: (body: CreateRegistrationBody) =>
    viaLane(
      () => api.post<ApiRegistration>('/checkin/registrations', body, { idempotencyKey: idemKey() }),
      async (stationId) => {
        // SCRUM-1018 — the box cannot check a stored photo: no reuse on its
        // lane. Refused before anything is written, so the counter takes a
        // new photo and the registration then goes to the box as before.
        if (body.guardianLineId?.trim()) throw needsInternet('Saving the LINE ID with this registration');
        if (body.guestEdited?.length) throw needsInternet('Saving changes the guest made to their contact details');
        if (body.photoReuse && body.photoReuse.length > 0) {
          throw new ApiError(
            0,
            PHOTO_REUSE_REFUSED,
            "The last visit's photo can only be reused with the internet — take a new photo of the child with the guardian.",
          );
        }
        return (
          await onBox<{ registration: ApiRegistration }>(stationId, BRIDGE_CHECKIN_INTENTS.create, {
            registrationId: body.id,
            memberId: body.memberId ?? null,
            visitId: body.visitId ?? null,
            guardianName: body.guardianName,
            guardianPhone: body.guardianPhone ?? null,
            contactChannel: body.contactChannel,
            consentAcknowledged: body.consentAcknowledged,
            acknowledgedConfirmationIds: body.acknowledgedConfirmationIds,
            // SCRUM-1054 — the box's strict reading of a child has no tick (see `RegistrationChildBody`).
            children: body.children.map(({ orderWithIncludedCredit: _platformOnly, ...child }) => child),
          })
        ).registration;
      },
    ),

  addChildren: (registrationId: string, children: RegistrationChildBody[]) =>
    viaLane(
      () =>
        api.post<ApiRegistration>(`/checkin/registrations/${registrationId}/children`, { children }, { idempotencyKey: idemKey() }),
      async () => {
        throw needsInternet('Adding a child to a registration that is already paid for');
      },
    ),

  /**
   * SCRUM-862 — cancel a booking still waiting to be checked in: every waiting,
   * unpaid child moves to cancelled with the reason given; the signed form
   * stays on record. Platform only: the box's copy cannot tell whether another
   * sale has paid for the child meanwhile, so offline it is refused in plain
   * words rather than guessed.
   *
   * SCRUM-912 — no response type is named: the route declares no response
   * schema, so `ApiResponse` would be `unknown` (which the seam walker
   * refuses), and the till reads nothing from the answer. A hand-written
   * `ApiRegistration` here was the one hand-typed call over this file's
   * allowance.
   *
   * SCRUM-909 — `checkinIds` cancels only those waiting children, on their
   * own: a sibling paid for or checked in stays. Without it, the whole
   * booking, as before.
   */
  cancelRegistration: (registrationId: string, reason: string, checkinIds?: readonly string[]): Promise<unknown> =>
    viaLane(
      () =>
        api.post(
          `/checkin/registrations/${registrationId}/cancel`,
          { reason, ...(checkinIds ? { checkinIds: [...checkinIds] } : {}) },
          { idempotencyKey: idemKey() },
        ),
      async () => {
        throw needsInternet('Cancelling a waiting booking');
      },
    ),

  recordWaiver: (body: {
    id: string;
    branchId: string;
    stationId?: string | null;
    registrationId?: string | null;
    child: { name: string; ageYears: number; childId?: string | null };
    sibling: { name: string; ageYears: number; childId?: string | null };
    waivedRequirement: 'drop_off' | 'nanny';
  }) =>
    viaLane(
      () => api.post<{ id: string; siblingName: string }>('/checkin/waivers', body, { idempotencyKey: idemKey() }),
      (stationId) =>
        onBox<{ id: string; siblingName: string }>(stationId, BRIDGE_CHECKIN_INTENTS.waiver, {
          waiverId: body.id,
          registrationId: body.registrationId ?? null,
          child: body.child,
          sibling: body.sibling,
          waivedRequirement: body.waivedRequirement,
        }),
    ),

  /**
   * The combined child-and-guardian photo (OD-C2): registered under the
   * registration, PUT straight to storage on the presigned URL, then attached.
   */
  uploadPhoto: async (registrationId: string, dataUrl: string, checkinIds: string[]): Promise<ApiRegistration> =>
    viaLane(
      () => uploadConsentPhoto(registrationId, dataUrl, checkinIds),
      async (stationId) => {
        // Kept on the box and named for the registration; it is sent and
        // attached when the link is back (the box's upload worker).
        const kept = await capturePhotoOnBox(stationId, registrationId, dataUrl, 'consent');
        if (kept.registration) return kept.registration;
        throw new Error('The photo is kept on this counter, but the registration it belongs to is not — register the family first.');
      },
    ),

  /**
   * SCRUM-1018 — a returning child's last stay at this park with a photo still
   * kept, for staff to compare with the child and guardian at the counter.
   * Platform only: offline the counter takes a new photo, as before (null).
   */
  lastChildPhoto: (childId: string, branchId: string) =>
    viaLane(
      () =>
        api.get<ApiResponse<'/checkin/children/{childId}/last-photo', 'get'>>(
          `/checkin/children/${encodeURIComponent(childId)}/last-photo?branchId=${encodeURIComponent(assertPlatformBranchId(branchId))}`,
        ),
      async () => ({ photo: null }),
    ),

  /**
   * `service` on an entry is the Drop-Off / Nanny switch as the paid cart
   * line carried it: the platform, and the box with the link down, apply it
   * to the stay in the check-in's own write and check the nanny against it;
   * the box's `checkin.updated` fact carries it to the platform on replay.
   */
  checkInNow: (body: {
    saleId: string;
    entries: { checkinId: string; nannyId?: string | null; service?: SupervisionRequirement }[];
  }) =>
    viaLane(
      () =>
        api.post<CheckInNowAnswer>('/checkin/check-in-now', body, { idempotencyKey: idemKey() }),
      (stationId) =>
        onBox<CheckInNowAnswer>(stationId, BRIDGE_CHECKIN_INTENTS.update, {
          event: 'check_in_now',
          saleId: body.saleId,
          entries: body.entries,
          staffName: bridgeStaffName(),
        }),
    ),

  leaveAsBooked: (body: { saleId: string; scheduledFor?: string; entries: { checkinId: string }[] }) =>
    viaLane(
      () =>
        api.post<{ saleId: string; children: ApiCheckin[] }>('/checkin/leave-as-booked', body, { idempotencyKey: idemKey() }),
      (stationId) =>
        onBox<{ saleId: string; children: ApiCheckin[] }>(stationId, BRIDGE_CHECKIN_INTENTS.update, {
          event: 'leave_as_booked',
          ...body,
        }),
    ),
};

/**
 * THE BOARD'S "CHECK IN" HAND-OVER, READ FROM THE PLATFORM (the prototype read
 * `getCheckIns()` from its in-memory store). One registration's children still
 * waiting to be checked in and not yet paid for, in the prototype's `CheckIn`
 * shape the till's drop-off line builder reads. A child already paid for
 * ("Leave as booked", or online: SCRUM-730, who has no sale until the booking
 * is redeemed) is checked in from the board without a payment, so the till
 * never loads one onto a second sale. Read through the waiting list, so
 * the box answers it while the link is down. `nannies` names a nanny already
 * assigned (the roster the till holds); when it does not, the park's roster
 * is read here (SCRUM-873).
 */
export async function waitingStaysOf(
  branchId: string,
  registrationId: string,
  nannies: readonly ApiNanny[] = [],
): Promise<CheckIn[]> {
  // Named, so a family the board still shows from an earlier day loads too (SCRUM-862).
  const { registrations } = await checkinApi.awaiting(branchId, registrationId);
  const reg = registrations.find((r) => r.id === registrationId);
  if (!reg) return [];
  const waiting = reg.children.filter(
    (c) => c.status === 'registered' && !c.saleId && !c.paidOnline && !paidAtTillOf(c),
  );
  // SCRUM-873 — a nanny assigned on the board before payment is named from
  // the park's roster, read here when the one handed in does not name her:
  // the till's hand-over runs from its first render, where its own roster
  // is still empty. A roster that cannot be read leaves her assigned by id.
  let roster = nannies;
  if (waiting.some((c) => c.nannyId && !roster.some((n) => n.id === c.nannyId))) {
    try {
      roster = (await checkinApi.config(branchId)).nannies;
    } catch {
      // the stay keeps `assignedNannyId`; only the name is missing
    }
  }
  return waiting.map((c) => {
    const base = apiCheckinToCheckIn(c, reg);
    const name = c.nannyId ? roster.find((n) => n.id === c.nannyId)?.name : undefined;
    return name ? { ...base, assignedNannyName: name } : base;
  });
}

/** What "Check in now" answers, on either lane. */
export interface CheckInNowAnswer {
  saleId: string;
  children: ApiCheckin[];
  bands: { id: string; checkinId: string; childName: string; shortCode?: string | null }[];
  printJobs: { id: string; kind: string; status: string }[];
  notes: string[];
}

/** The platform lane's consent photo: registered under the registration, stored through the same-origin API, attached. */
async function uploadConsentPhoto(registrationId: string, dataUrl: string, checkinIds: string[]): Promise<ApiRegistration> {
  const blob = blobOfDataUrl(dataUrl);
  const file = await api.post<{ id: string; uploadUrl: string }>(
    '/files',
    {
      id: newRecordId(),
      contentType: blob.type,
      ownerEntityType: 'registration',
      ownerEntityId: registrationId,
      filename: `consent.${blob.type.split('/')[1] ?? 'jpg'}`,
    },
    { idempotencyKey: idemKey() },
  );
  await api.put<void>(`/files/${encodeURIComponent(file.id)}/content`, blob);
  return api.post<ApiRegistration>(
    `/checkin/registrations/${registrationId}/photo`,
    { fileId: file.id, checkinIds },
    { idempotencyKey: idemKey() },
  );
}

// ================================================================================
// S2-13 round 2 — THE BOARD (plan §2.3). The DropOff page, its cards, the
// overstay banner and the admin panels call these where the prototype called
// `getCheckIns`, `getNannyRoster`, `updateCheckIn`, `assignNanny`,
// `checkInFamilyBooked`, the WhatsApp connection-check mutators and the
// catalogue store's supervision setters.
// ================================================================================

export type ApiBoardTab = 'registered' | 'in_park' | 'out';

export interface ApiContact {
  status: 'pending' | 'confirmed' | 'failed';
  sentAt: string | null;
  confirmedAt: string | null;
  /** SCRUM-1207 — 'sent' only when the text provider accepted the check; absent from an older platform. */
  delivery?: 'sent' | 'not_switched_on';
}

export interface ApiBoardChild extends ApiCheckin {
  nannyName: string | null;
  checkedOutAt: string | null;
  /** SCRUM-886 — set on a waiting stay for another trading day than today; absent on an older box copy. */
  bookedForDate?: string | null;
}

export interface ApiBoardFamily {
  registrationId: string;
  branchId: string;
  memberId: string | null;
  guardianName: string;
  guardianPhone: string | null;
  contactChannel: string;
  consentRecordedAt: string | null;
  source: string;
  photoFileId: string | null;
  createdAt: string;
  contact: ApiContact | null;
  tab: ApiBoardTab;
  children: ApiBoardChild[];
  /** SCRUM-886 — every child on the booking checked in or collected, whatever the day; absent on an older box copy. */
  checkedInChildNames?: string[];
}

export interface ApiBoard {
  families: ApiBoardFamily[];
  counts: Record<ApiBoardTab, number>;
  unconfirmedFamilies: number;
  nannies: ApiNanny[];
  nannyRatioSoftMax: number;
  prepaidFoodUnused: 'refund' | 'forfeit';
}

/** The editable fields of a stay (the prototype's `CheckInEdits`, mockApi.ts:5358). */
export interface CheckInEdits {
  childName: string;
  childAge: number;
  parentName: string;
  contactMethod: ContactChannel;
  phone: string;
  serviceType: DropOffServiceType;
  mayOrderFood: boolean;
  foodRestrictions?: string;
  allergiesMedical?: string;
  bookedDurationMinutes?: number;
  assignedNannyId?: string;
}

/** One change-log entry, read back from the audit rows (OD-C5). */
export interface ApiChangeLogEntry {
  id: string;
  field: string;
  oldValue: string;
  newValue: string;
  changedBy: string;
  changedById: string | null;
  changedAt: string;
}

/** A nanny as the pickers render her (the prototype's `NannyAvailability`). */
export interface NannyChoice {
  id: string;
  name: string;
  onShift: boolean;
  /** Children she covers OTHER than the one being edited. */
  load: number;
  coveredNames: string[];
  /** On shift = pickable; the server checks it again. */
  available: boolean;
}

function removeOne(names: readonly string[], name: string): string[] {
  const i = names.indexOf(name);
  return i < 0 ? [...names] : [...names.slice(0, i), ...names.slice(i + 1)];
}

/**
 * The roster for one child's picker (prototype `getNannyRoster(forCheckInId)`):
 * the child being edited is not counted against her own nanny.
 */
export function nannyChoicesFor(
  nannies: readonly ApiNanny[],
  forCheckIn?: Pick<CheckIn, 'childName' | 'assignedNannyId' | 'status'> | null,
): NannyChoice[] {
  return nannies.map((n) => {
    const own = !!forCheckIn && forCheckIn.assignedNannyId === n.id && forCheckIn.status !== 'out';
    return {
      id: n.id,
      name: n.name,
      onShift: n.onShift,
      load: own ? Math.max(0, n.load - 1) : n.load,
      coveredNames: own ? removeOne(n.coveredNames, forCheckIn.childName) : [...n.coveredNames],
      available: n.onShift,
    };
  });
}

// --- Photos: share reads only while the signed link is still usable -----------------

interface PhotoRead {
  promise: Promise<string | null>;
  url: string | null;
  refreshAt: number;
  /** The link looked older on arrival than one signed on request should. */
  arrivedOld: boolean;
}
const photoUrls = new Map<string, PhotoRead>();

/** Longer than a working reply takes: one board poll. */
const PHOTO_OLD_ON_ARRIVAL_MS = 30_000;

/**
 * MinIO/R2's signature carries its signing time and lifetime, not a client-side
 * TTL. Its time is on the server's clock and `receivedAt` is on this device's.
 *
 * The earlier of the two expiries holds a slow clock to the link's real lifetime.
 * On a fast clock the signature's expiry is the earlier one and can already have
 * passed, so that cap alone would ask again on every poll. The endpoint signs
 * when asked, which makes two old-looking links in a row a fact about this
 * device's clock rather than about the links: from then on the device measures
 * the lifetime from the moment it received the link.
 */
function photoTiming(url: string, receivedAt: number, previousArrivedOld: boolean): Pick<PhotoRead, 'refreshAt' | 'arrivedOld'> {
  try {
    const query = new URL(url).searchParams;
    const date = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(query.get('X-Amz-Date') ?? '');
    const seconds = Number(query.get('X-Amz-Expires'));
    if (!date || !Number.isFinite(seconds) || seconds <= 0) return { refreshAt: 0, arrivedOld: false };
    const signedAt = Date.UTC(+date[1], +date[2] - 1, +date[3], +date[4], +date[5], +date[6]);
    // The boards poll every thirty seconds. Reserve two intervals so a poll
    // just before this threshold still renews on the next one before expiry.
    const usable = seconds * 1000 - 60_000;
    const arrivedOld = receivedAt - signedAt > PHOTO_OLD_ON_ARRIVAL_MS;
    return {
      refreshAt: arrivedOld && previousArrivedOld ? receivedAt + usable : Math.min(signedAt + usable, receivedAt + usable),
      arrivedOld,
    };
  } catch {
    // An answer without a readable expiry may be used now, but never kept indefinitely.
    return { refreshAt: 0, arrivedOld: false };
  }
}

/** A late failure from an old image must not discard a newer or in-flight read. */
export function forgetPhotoUrl(fileId: string, failedUrl: string): void {
  if (photoUrls.get(fileId)?.url === failedUrl) photoUrls.delete(fileId);
}

/**
 * The consent photo's short-lived URL. Every read is access-logged on the
 * platform (R-94). Share concurrent reads and redraws, then renew shortly
 * before the signature expires through that same permission-checked endpoint.
 */
export function photoUrlOf(fileId: string): Promise<string | null> {
  const found = photoUrls.get(fileId);
  if (found && Date.now() < found.refreshAt) return found.promise;
  const next: PhotoRead = { promise: Promise.resolve(null), url: null, refreshAt: Infinity, arrivedOld: false };
  next.promise = api.get<{ url: string }>(`/files/${fileId}/url`)
    .then(({ url }) => {
      next.url = url;
      Object.assign(next, photoTiming(url, Date.now(), found?.arrivedOld === true));
      return url;
    })
    .catch(() => {
      if (photoUrls.get(fileId) === next) photoUrls.delete(fileId);
      return null;
    });
  photoUrls.set(fileId, next);
  return next.promise;
}

/**
 * A board row in the prototype's `CheckIn` shape, which the cards, the modals
 * and round 3's CheckOutModal render unchanged. The connection status is the
 * registration's (one channel per guardian, every sibling the same, as the
 * prototype stamped it).
 */
export function boardChildToCheckIn(c: ApiBoardChild, fam: ApiBoardFamily, photoUrl?: string | null): CheckIn {
  const base = apiCheckinToCheckIn(c, fam, photoUrl ? { childPhotoUrl: photoUrl } : {});
  return {
    ...base,
    confirmationsAccepted: !!fam.consentRecordedAt,
    ...(c.photoFileId || fam.photoFileId ? { photoOnFile: true } : {}),
    ...(c.nannyId ? { assignedNannyId: c.nannyId, ...(c.nannyName ? { assignedNannyName: c.nannyName } : {}) } : {}),
    ...(c.checkedInAt ? { checkedInAt: c.checkedInAt } : {}),
    ...(c.checkedOutAt ? { checkedOutAt: c.checkedOutAt } : {}),
    ...(c.bookedMinutes != null ? { bookedDurationMinutes: c.bookedMinutes } : {}),
    ...(c.bookedForDate ? { bookedForDate: c.bookedForDate } : {}),
    ...(fam.checkedInChildNames?.length ? { bookingCheckedIn: fam.checkedInChildNames } : {}),
    ...(fam.contact
      ? {
          waConnection: {
            status: fam.contact.status,
            ...(fam.contact.sentAt ? { sentAt: fam.contact.sentAt } : {}),
            ...(fam.contact.confirmedAt ? { confirmedAt: fam.contact.confirmedAt } : {}),
            ...(fam.contact.delivery ? { delivery: fam.contact.delivery } : {}),
          },
        }
      : {}),
  };
}

/** The edit modal's form as the PATCH body: only what differs from the stay as shown. */
export function editsToPatch(before: CheckIn, edits: CheckInEdits): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  if (edits.childName !== before.childName) body.childName = edits.childName;
  if (edits.childAge !== before.childAge) body.childAgeYears = edits.childAge;
  if (edits.parentName !== before.parentName) body.guardianName = edits.parentName;
  if (edits.contactMethod !== before.contactMethod) body.contactChannel = edits.contactMethod;
  if (edits.phone !== before.phone) body.guardianPhone = edits.phone || null;
  if (edits.serviceType !== before.serviceType) body.service = edits.serviceType;
  if (edits.mayOrderFood !== before.mayOrderFood) body.mayOrderFood = edits.mayOrderFood;
  if ((edits.foodRestrictions ?? '') !== (before.foodRestrictions ?? '')) body.foodRestrictions = edits.foodRestrictions || null;
  if ((edits.allergiesMedical ?? '') !== (before.allergiesMedical ?? '')) body.allergies = edits.allergiesMedical || null;
  const minutes = edits.bookedDurationMinutes && edits.bookedDurationMinutes > 0 ? edits.bookedDurationMinutes : null;
  if (minutes !== (before.bookedDurationMinutes ?? null)) body.bookedMinutes = minutes;
  if ((edits.assignedNannyId ?? null) !== (before.assignedNannyId ?? null)) body.nannyId = edits.assignedNannyId ?? null;
  return body;
}

export interface PolicyBody {
  bands: { id: string; label: string; minAge: number; maxAge: number | null; requirement: SupervisionRequirement }[];
  siblingWaiver: { enabled: boolean; guardianMinAge: number; waivableRequirement: SupervisionRequirement; staffOnly: boolean };
}

export interface PricingBody {
  oneTimeFee: { weekday: number; weekend: number };
  nannyHourly: { weekday: number; weekend: number };
  extraHour: { weekday: number; weekend: number };
  fullDayHours: number;
  nannyRatioSoftMax: number;
  prepaidFoodUnused: 'refund' | 'forfeit';
}

/** The board's edit fields the box takes offline; the guardian's own details wait for the link. */
const BOX_EDIT_FIELDS = ['childName', 'childAgeYears', 'service', 'mayOrderFood', 'foodRestrictions', 'allergies', 'bookedMinutes'] as const;

export const boardApi = {
board: (branchId: string) =>
    viaLane(
      () => api.get<ApiBoard>(`/checkin/board?branchId=${encodeURIComponent(assertPlatformBranchId(branchId))}`),
      (stationId) => onBox<ApiBoard>(stationId, BRIDGE_CHECKIN_INTENTS.board, {}),
    ),
today: (branchId: string) =>
    viaLane(
      () =>
        api.get<{ inPark: number; upcoming: number }>(
          `/checkin/today?branchId=${encodeURIComponent(assertPlatformBranchId(branchId))}`,
        ),
      async (stationId) => {
        const board = await onBox<ApiBoard>(stationId, BRIDGE_CHECKIN_INTENTS.board, {});
        const stays = board.families.flatMap((f) => f.children);
        return {
          inPark: stays.filter((c) => c.status === 'in_park').length,
          upcoming: stays.filter((c) => c.status === 'registered').length,
        };
      },
    ),
edit: (checkinId: string, body: Record<string, unknown>) =>
    viaLane(
      () =>
        api.patch<{ checkin: ApiBoardChild; changed: number; warnings: string[]; contact: ApiContact | null }>(
          `/checkin/checkins/${checkinId}`,
          body,
          { idempotencyKey: idemKey() },
        ),
      (stationId) => {
        if ('guardianName' in body || 'guardianPhone' in body || 'contactChannel' in body) {
          throw needsInternet("Changing the guardian's name, phone or channel");
        }
        const fields = Object.fromEntries(BOX_EDIT_FIELDS.filter((k) => k in body).map((k) => [k, body[k]]));
        return onBox<{ checkin: ApiBoardChild; changed: number; warnings: string[]; contact: ApiContact | null }>(
          stationId,
          BRIDGE_CHECKIN_INTENTS.update,
          { event: 'edit', checkinId, fields, ...('nannyId' in body ? { nannyId: body.nannyId ?? null } : {}) },
        );
      },
    ),
history: (checkinId: string) =>
    viaLane(
      () => api.get<{ entries: ApiChangeLogEntry[] }>(`/checkin/checkins/${checkinId}/history`),
      async () => ({ entries: [] as ApiChangeLogEntry[] }),
    ),
assignNanny: (checkinId: string, nannyId: string) =>
    viaLane(
      () =>
        api.post<{ checkin: ApiBoardChild; warnings: string[]; bandSaleId?: string | null }>(
          `/checkin/checkins/${checkinId}/nanny`,
          { nannyId },
          { idempotencyKey: idemKey() },
        ),
      (stationId) =>
        onBox<{ checkin: ApiBoardChild; warnings: string[]; bandSaleId?: string | null }>(stationId, BRIDGE_CHECKIN_INTENTS.update, {
          event: 'assign_nanny',
          checkinId,
          nannyId,
        }),
    ),
checkInBooked: (body: { entries: { checkinId: string; nannyId?: string | null }[]; consentAcknowledged?: boolean }) => {
    // Keep the counter's acknowledgement time across a failed platform call
    // and all per-sale box requests; replay must not supply a later time.
    const consent = body.consentAcknowledged ? { acknowledged: true as const, at: new Date().toISOString() } : undefined;
    return viaLane(
      () =>
        api.post<{
          saleIds: string[];
          children: ApiCheckin[];
          bands: { id: string; checkinId: string; childName: string }[];
          printJobs: { id: string; kind: string; status: string }[];
          notes: string[];
        }>('/checkin/check-in-booked', body, { idempotencyKey: idemKey() }),
      async (stationId) => {
        // On the box: each booked child is checked in on the sale they were
        // paid on, exactly as "Check in now" does after a payment (R-90: no
        // second sale).
        const board = await onBox<ApiBoard>(stationId, BRIDGE_CHECKIN_INTENTS.board, {});
        const saleOf = new Map(board.families.flatMap((f) => f.children).map((c) => [c.id, c.saleId] as const));
        const bySale = new Map<string, { checkinId: string; nannyId?: string | null }[]>();
        for (const e of body.entries) {
          const saleId = saleOf.get(e.checkinId);
          if (!saleId) throw new Error('This child has no payment on file at this counter — check them in when the connection is back.');
          bySale.set(saleId, [...(bySale.get(saleId) ?? []), e]);
        }
        const out = { saleIds: [] as string[], children: [] as ApiCheckin[], bands: [] as CheckInNowAnswer['bands'], printJobs: [] as CheckInNowAnswer['printJobs'], notes: [] as string[] };
        for (const [saleId, entries] of bySale) {
          const res = await onBox<CheckInNowAnswer>(stationId, BRIDGE_CHECKIN_INTENTS.update, {
            event: 'check_in_now',
            saleId,
            entries,
            ...(consent ? { consent } : {}),
            staffName: bridgeStaffName(),
          });
          out.saleIds.push(saleId);
          out.children.push(...res.children);
          out.bands.push(...res.bands);
          out.printJobs.push(...res.printJobs);
          out.notes.push(...res.notes);
        }
        return out;
      },
    );
  },
contactTest: (registrationId: string) =>
    viaLane(
      () => api.post<ApiContact>(`/checkin/registrations/${registrationId}/contact-test`, {}, { idempotencyKey: idemKey() }),
      async () => {
        throw needsInternet('Testing the guardian’s chat channel');
      },
    ),
contactStatus: (registrationId: string, status: 'confirmed' | 'failed') =>
    viaLane(
      () =>
        api.post<ApiContact>(
          `/checkin/registrations/${registrationId}/contact-status`,
          { status },
          { idempotencyKey: idemKey() },
        ),
      async () => {
        throw needsInternet('Recording the chat channel’s answer');
      },
    ),
};

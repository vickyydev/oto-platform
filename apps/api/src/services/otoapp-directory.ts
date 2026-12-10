import type { FastifyBaseLogger } from 'fastify';
import type { Env } from '../env';

/**
 * THE POS'S ONLY WAY TO WRITE TO THE OTO APP — its directory API (events-kiosk
 * PLAN §8 round 0, S2-20 E2).
 *
 * The OTO App is the master of every event registration (conflict C10, Q1).
 * When a till adds a walk-up or sells an event pass, the child is added there
 * with `POST /api/directory/events/:id/attendees`, authenticated by a key the
 * app issued to this api for ONE tenant (`directory_clients`), so the tenant a
 * write lands in is the key's and never the request's. Every call carries the
 * attendee id the till minted: the app looks it up first, so a retry after a
 * lost answer — or a press of Retry on the Failures page — is a replay there,
 * never a second child.
 *
 * S2-20 E4 adds `POST /api/directory/events/:id/edits`: a party's own fields
 * as a till edited them, carrying the edit's id and the moment it was made, so
 * the app can refuse an edit older than its own latest change.
 *
 * Nothing here reads or writes a database. The POS reads the app's state back
 * through the app's published views, in the one read-only repository
 * (`otoapp-events.ts`), and the H1 grep holds every file in `src` to that.
 *
 * What a call can come back as, and what the caller does with it:
 *
 *   - ok — the attendee the app holds (made now, replayed, or merged into a
 *     registration the app already had under the same name and phone);
 *   - refused — a 4xx the app chose to answer (an event it no longer has, an
 *     id it holds for another child, a body it will not take). Repeating the
 *     same call gets the same answer, so it is not retried by itself;
 *   - unavailable — no answer, a timeout, a 5xx, a 429, or this deployment has
 *     no directory configured. A retry may well succeed.
 */

/** The child, as the app's directory takes it (`attendeeBodySchema`, the app's eventRoutes.ts). */
export interface DirectoryAttendeeBody {
  id: string;
  childFullName: string;
  dateOfBirth?: string | null;
  ageYears?: number | null;
  primaryLanguage?: string | null;
  allergies?: string | null;
  foodRestrictions?: string | null;
  parentName?: string | null;
  parentPhone?: string | null;
  parentAttending: boolean;
  attendanceDays: string[];
  notes?: string | null;
  bookingId?: string | null;
  source: 'pos' | 'booking' | 'kiosk';
  createdBy?: string | null;
}

/** What the app answers with (`AttendeeResult`, the app's eventWrites.ts). */
export interface DirectoryAttendeeAnswer {
  attendee: {
    id: string;
    eventId: string;
    recordKind: 'camp_registration' | 'event_attendee';
    childName: string;
    parentName: string | null;
    parentPhone: string | null;
    parentAttending: boolean;
    attendanceDays: string[];
    createdAt: string;
  };
  replayed: boolean;
  merged: boolean;
}

/**
 * S2-20 E3 — a check-in, as the app's directory takes it (`checkinBodySchema`,
 * the app's eventRoutes.ts): the POS's own check-in id, the branch's business
 * date, when it happened and who did it.
 */
export interface DirectoryCheckinBody {
  id: string;
  date: string;
  checkedInAt?: string | null;
  checkedInBy?: string | null;
}

/** What the app answers a check-in with (`CheckinResult`, the app's eventWrites.ts). */
export interface DirectoryCheckinAnswer {
  checkin: {
    id: string;
    checkinRef: string | null;
    attendeeId: string;
    eventId: string;
    date: string;
    status: 'waiting' | 'checked_in' | 'checked_out';
    checkedInAt: string | null;
    checkedInBy: string | null;
  };
  replayed: boolean;
}

export type DirectoryOutcome<T> =
  | { ok: true; status: number; body: T }
  | {
      ok: false;
      /** The HTTP status, or null when nothing answered. */
      status: number | null;
      /** Short and non-leaking: the app's own error code, or ours for no answer. */
      code: string;
      message: string;
      /** False only for a refusal the app chose; a retry of it gets the same answer. */
      retryable: boolean;
      /**
       * SCRUM-1200 — what the app said with its refusal (`details`), when it
       * said anything: a fourth party at the same time carries the overlap.
       */
      details?: unknown;
    };

/**
 * S2-20 E4 — a party's own fields as a till edited them, in the app's words
 * (`editBodySchema`, the app's eventRoutes.ts). Money is whole baht, as the app
 * keeps it.
 */
export interface DirectoryEventEditFields {
  title?: string;
  status?: string;
  eventDate?: string;
  startTime?: string;
  endTime?: string | null;
  location?: string | null;
  numChildren?: number | null;
  numAdults?: number | null;
  childName?: string | null;
  kidTurningAge?: number | null;
  parentName?: string | null;
  whatsappPhone?: string | null;
  decoration?: string | null;
  activities?: string | null;
  totalValueThb?: number | null;
  prepaymentAmountThb?: number | null;
  prepaymentDate?: string | null;
  /**
   * SCRUM-804 — the sale that settled the party at the till, written back by
   * the platform once it is paid (the app keeps it in
   * `beo_event_billing.pos_order_ref`). Never a till's field.
   */
  posSaleId?: string;
}

/** `POST /api/directory/events/:id/edits` — the edit's own id, and when it was made at the till. */
export interface DirectoryEventEditBody {
  id: string;
  editedAt: string;
  fields: DirectoryEventEditFields;
  /**
   * SCRUM-825 — the edit reports a FACT, not a till's change: a deposit the
   * family paid through the gateway (`prepaymentAmountThb` and
   * `prepaymentDate` only). The app records it whatever it changed since,
   * the way it takes SCRUM-803's settlement sale, instead of refusing it as
   * `edit_superseded` after a BEO save. SCRUM-1100 (H1): `pos_deposit`, a
   * deposit taken at the POS, is recorded the same way and never lowers the
   * deposit the app holds.
   */
  fact?: 'gateway_deposit' | 'pos_deposit';
  /**
   * SCRUM-1100 (H2, D34 A) — a till's edit of the base price, the deposit or
   * its date was made by an account holding `pos:party:deposit_update` at the
   * party's branch. The app refuses a till's edit of those three without it
   * (a fact, above, needs none: it is money the platform took).
   */
  depositUpdate?: true;
}

/** What the app answers with (`EventEditResult`, the app's eventWrites.ts). */
export interface DirectoryEventEditAnswer {
  edit: { id: string; eventId: string; editedAt: string; fields: string[] };
  event: Record<string, unknown> & { id: string; updatedAt: string };
  replayed: boolean;
}

/**
 * SCRUM-775 — a birthday booked from the inbox, as the app's directory takes
 * it (`inboxEventBodySchema`, the app's eventRoutes.ts): the inbox's own id
 * for the event, the PLATFORM branch (the app finds its own branch mapped to
 * it), the conversation it came from, and what a person confirmed.
 */
export interface DirectoryInboxEventBody {
  id: string;
  coreBranchId: string;
  inboxConversationId: string;
  title: string;
  eventDate: string;
  startTime: string;
  numChildren?: number | null;
  numAdults?: number | null;
  childName?: string | null;
  kidTurningAge?: number | null;
  bookingName?: string | null;
  parentName?: string | null;
  whatsappPhone?: string | null;
  /** Trusted platform assertion backed by the original gateway attempt, never browser input. */
  verifiedDeposit?: { draftId: string; attemptId: string; amountSatang: number; paidDate: string; provider: '2c2p' | 'simulator' };
}

/** What the app answers with (`InboxEventResult`, the app's eventWrites.ts). */
export interface DirectoryInboxEventAnswer {
  event: {
    id: string;
    branchId: string;
    coreBranchId: string;
    eventType: 'birthday';
    title: string;
    /** The app's stored status value (`tentative`, or the value of a status the park group named Tentative). */
    status: string;
    statusName: string;
    eventDate: string;
    startTime: string;
    numChildren: number | null;
    numAdults: number | null;
    inboxConversationId: string;
    createdAt: string;
  };
  replayed: boolean;
}

/**
 * SCRUM-823 — a notice in a person's OTO App bell, as the app's directory takes
 * it (`notificationBodySchema`, the app's notificationRoutes.ts): the id the
 * platform minted (a retry is a replay there), the app user, and words that
 * name no customer. The app keeps it as a `notifications` row of type
 * `inbox_handover` pointing at the conversation.
 */
export interface DirectoryNotificationBody {
  id: string;
  recipientUserId: string;
  title: string;
  body: string;
  referenceType: 'inbox_conversation';
  referenceId: string;
}

/** What the app answers with (`NotificationAnswer`, the app's notificationRoutes.ts). */
export interface DirectoryNotificationAnswer {
  notification: { id: string; recipientUserId: string; type: 'inbox_handover'; createdAt: string };
  replayed: boolean;
}

/**
 * SCRUM-907 — a party's kitchen and bar plan as a manager changed it on the
 * till, as the app's directory takes it (`kitchenPlanEditBodySchema`, the
 * app's directory/kitchenPlanRoutes.ts): the edit's own id (the same id again
 * writes nothing), when it was made, who made it on the platform, and the
 * changes, in `PartyKitchenChange`'s words.
 */
export interface DirectoryKitchenPlanEditBody {
  id: string;
  editedAt: string;
  by: { name: string; role: string };
  changes: unknown[];
}

/** What the app answers with (`TillKitchenEditResult`, the app's lib/tillKitchenEdit.ts). */
export interface DirectoryKitchenPlanEditAnswer {
  paidLinesKept?: { itemName: string; paidQuantity: number }[];
  additionalBilling?: { status: "synced" | "plan_only" | "pending"; message: string };
  edit: { id: string; eventId: string; changes: number };
  replayed: boolean;
}

/** SCRUM-907 — the set menu's choice groups, as the app's directory answers them. */
export interface DirectoryKitchenPlanChoicesAnswer {
  setMenu: { templateName: string; groups: { label: string; options: string[]; allowMultiple: boolean }[] } | null;
}

/**
 * SCRUM-1200 — a manager's approval asked from the POS, in the app's words
 * (`approvalRequestBodySchema`, the app's directory/approvalRequestRoutes.ts):
 * `POST /api/directory/approval-requests`. The id is the platform's.
 */
export interface DirectoryApprovalRequestBody {
  id: string;
  coreBranchId: string;
  requestType: 'party_fourth_at_time' | 'party_cancel_deposit';
  reason: string;
  subject: { type: 'party_slot' | 'party'; id?: string | null; label: string };
  payload: Record<string, unknown>;
  requestedByName: string;
  requestedByAccountId?: string | null;
}

/** The request as the app answers it (`ApprovalRequestView`). */
export interface DirectoryApprovalRequest {
  id: string;
  coreBranchId: string | null;
  requestType: string;
  reason: string;
  subject: { type: string; id: string | null; label: string };
  payload: Record<string, unknown>;
  status: 'pending' | 'approved' | 'refused';
  requestedByName: string;
  decidedByName: string | null;
  decisionNote: string | null;
  decidedAt: string | null;
  createdAt: string;
}

export interface DirectoryApprovalRequestCreateAnswer {
  request: DirectoryApprovalRequest;
  replayed: boolean;
}

export interface DirectoryApprovalRequestReadAnswer {
  request: DirectoryApprovalRequest;
}

/**
 * SCRUM-1200 — a birthday party booked at the POS, as the app's directory takes
 * it (`POST /api/directory/party-bookings`, CONTRACT §3.1): the id the api
 * minted (a retry is a replay there), the PLATFORM branch, the date, the time,
 * one of the app's birthday packages, the phone in E.164 and the host's answer.
 */
export interface DirectoryPartyBookingBody {
  id: string;
  coreBranchId: string;
  eventDate: string;
  startTime: string;
  packageTemplateId: string;
  contactPhone: string;
  hostName?: string;
  childName?: string;
  kids?: number;
  adults?: number;
  note?: string;
  guestOrdersPaidBy: 'guests_pay' | 'host_pays';
  createdByName: string;
  approvalRequestId?: string;
  /** SCRUM-1200 — a Custom Party's priced build (CUSTOM_PARTY_CONTRACT §7.2). */
  custom?: DirectoryCustomPartyBuild;
}

/** What the app answers a booking with (CONTRACT §3.1). */
export interface DirectoryPartyBookingAnswer {
  event: {
    id: string;
    bookingNumber: string | null;
    branchId: string;
    coreBranchId: string;
    status: string;
    statusName: string;
    eventDate: string;
    startTime: string;
    endTime: string | null;
    packageTemplateId: string;
    packageName: string;
    guestOrdersPaidBy: 'guests_pay' | 'host_pays';
    createdAt: string;
  };
  overlapCount: number;
  replayed: boolean;
}

/** SCRUM-1200 — one of the app's birthday packages (`GET /api/directory/birthday-packages`, CONTRACT §3.2). Satang. */
export interface DirectoryBirthdayPackage {
  templateId: string;
  name: string;
  description: string | null;
  includedSummary: string | null;
  kidsIncluded: number | null;
  adultsIncluded: number | null;
  hours: number | null;
  priceWeekdaySatang: number;
  priceWeekendSatang: number;
  extraChildWeekdaySatang: number | null;
  extraChildWeekendSatang: number | null;
  extraAdultWeekdaySatang: number | null;
  extraAdultWeekendSatang: number | null;
  sortOrder: number;
  /** SCRUM-1200 (Custom Party, CUSTOM_PARTY_CONTRACT §7.1): `custom` for the package built per party. Absent reads as fixed. */
  pricingMode?: 'fixed' | 'custom';
  /** The package's add-on lines (decoration, reservations), satang. Absent reads as none. */
  addOns?: DirectoryBirthdayPackageAddOn[];
}

export interface DirectoryBirthdayPackageAddOn {
  templateLineId: string;
  label: string;
  category: string | null;
  unitSatang: number;
  priceIsFrom: boolean;
}

export interface DirectoryBirthdayPackagesAnswer {
  packages: DirectoryBirthdayPackage[];
}

export interface OtoAppDirectory {
  /** Whether this deployment has a directory to call at all. */
  readonly configured: boolean;
  /**
   * SCRUM-907 — write a party's kitchen-plan changes to its BEO:
   * `POST /api/directory/events/:id/kitchen-plan`, under the `events:write`
   * key. Optional so a directory built before it (a test's stub) still types;
   * one without it is answered "not configured".
   */
  editKitchenPlan?(eventId: string, body: DirectoryKitchenPlanEditBody): Promise<DirectoryOutcome<DirectoryKitchenPlanEditAnswer>>;
  /** SCRUM-907 — the set menu's choice groups: `GET /api/directory/events/:id/kitchen-plan/choices`. */
  kitchenPlanChoices?(eventId: string): Promise<DirectoryOutcome<DirectoryKitchenPlanChoicesAnswer>>;
  /**
   * SCRUM-823 — put an inbox hand-over notice in a person's bell:
   * `POST /api/directory/notifications`, under a key carrying
   * `notifications:write`. Optional so a directory built before it (a test's
   * stub) still types; one without it is answered "not configured".
   */
  notify?(body: DirectoryNotificationBody): Promise<DirectoryOutcome<DirectoryNotificationAnswer>>;
  /**
   * SCRUM-775 — make a tentative birthday from the inbox's Book Date:
   * `POST /api/directory/events`. The body carries the event's own id, so a
   * retry is a replay in the app. Optional so a directory built before it (a
   * test's stub) still types; one without it is answered "not configured".
   */
  createInboxEvent?(body: DirectoryInboxEventBody): Promise<DirectoryOutcome<DirectoryInboxEventAnswer>>;
  addAttendee(eventId: string, body: DirectoryAttendeeBody): Promise<DirectoryOutcome<DirectoryAttendeeAnswer>>;
  /**
   * S2-20 E4 — write a till's party edit back. Optional so a directory built
   * before E4 (a test's stub) still types; one without it is answered as
   * "not configured", and the edit waits as pending.
   */
  editEvent?(eventId: string, body: DirectoryEventEditBody): Promise<DirectoryOutcome<DirectoryEventEditAnswer>>;
  /**
   * S2-20 E3 — check an attendee in for a day:
   * `POST /api/directory/events/:id/attendees/:attendeeId/checkins`. The body
   * carries the POS's check-in id, so a retry is a replay in the app.
   */
  checkinAttendee(
    eventId: string,
    attendeeId: string,
    body: DirectoryCheckinBody,
  ): Promise<DirectoryOutcome<DirectoryCheckinAnswer>>;
  // --- SCRUM-1200, approvals -----------------------------------------------
  /**
   * Ask the managers of a branch for approval: `POST /api/directory/approval-requests`
   * under the `events:write` key. Optional so a directory built before it (a
   * test's stub) still types; one without it is answered "not configured".
   */
  createApprovalRequest?(body: DirectoryApprovalRequestBody): Promise<DirectoryOutcome<DirectoryApprovalRequestCreateAnswer>>;
  /** What came of one: `GET /api/directory/approval-requests/:id`. */
  readApprovalRequest?(id: string): Promise<DirectoryOutcome<DirectoryApprovalRequestReadAnswer>>;
  // --- SCRUM-1200 (TILL): a birthday party booked at the POS ---
  /**
   * The app's active birthday packages for the app branch mapped to this
   * platform branch: `GET /api/directory/birthday-packages?coreBranchId=`.
   * Optional so a directory built before it (a test's stub) still types.
   */
  listBirthdayPackages?(coreBranchId: string): Promise<DirectoryOutcome<DirectoryBirthdayPackagesAnswer>>;
  /**
   * Make the party in the app: `POST /api/directory/party-bookings`. The body
   * carries the party's own id, so a retry is a replay in the app.
   */
  createPartyBooking?(body: DirectoryPartyBookingBody): Promise<DirectoryOutcome<DirectoryPartyBookingAnswer>>;
  // --- SCRUM-1200 (TILL): the Custom Party (CUSTOM_PARTY_CONTRACT §7.6) ---
  /** The programmes a Custom Party can add: `GET /api/directory/entertainment-options`. */
  listEntertainmentOptions?(): Promise<DirectoryOutcome<DirectoryEntertainmentOptionsAnswer>>;
  /** A booked Custom Party's lines: `GET /api/directory/party-bookings/:id/custom-lines`. */
  readCustomPartyLines?(eventId: string): Promise<DirectoryOutcome<DirectoryCustomPartyLinesAnswer>>;
  /** Change them until the bill is settled: `PUT /api/directory/party-bookings/:id/custom-lines`. */
  changeCustomPartyLines?(
    eventId: string,
    body: DirectoryCustomPartyLinesChangeBody,
  ): Promise<DirectoryOutcome<DirectoryCustomPartyLinesAnswer>>;
}

// --- SCRUM-1200 (TILL): the Custom Party, in the app's words (CUSTOM_PARTY_CONTRACT §7.2 to §7.5) ---

type CustomPriceBasis = 'catalogue' | 'agreed' | 'free';

export interface DirectoryCustomPartyBuild {
  guestRate: string;
  rateMode: 'weekday' | 'weekend';
  /**
   * The admission pair. SCRUM-1218: both null on a party with no admission lines (nothing charged
   * for entry; its counts are the party's own, as a fixed package's are). Never one without the other.
   */
  kids: {
    lineId: string;
    ticketPackageId: string;
    name: string;
    quantity: number;
    unitSatang: number;
    priceBasis: CustomPriceBasis;
    catalogueUnitSatang: number | null;
    priceSetByName: string | null;
  } | null;
  adults: {
    lineId: string;
    name: string;
    quantity: number;
    unitSatang: number;
    priceBasis: CustomPriceBasis;
    catalogueUnitSatang: number | null;
    freePerKid: number;
    included: number;
    priceSetByName: string | null;
  } | null;
  socksFree: number;
  items: {
    lineId: string;
    category: string;
    sourceKind: string;
    sourceRef: string | null;
    label: string;
    quantity: number;
    unitSatang: number;
    priceBasis: CustomPriceBasis;
    catalogueUnitSatang: number | null;
    note: string | null;
    priceSetByName: string | null;
  }[];
  programmes: {
    lineId: string;
    templateId: string;
    name: string;
    unitSatang: number;
    priceBasis: CustomPriceBasis;
    catalogueUnitSatang: number | null;
    note: string | null;
    priceSetByName: string | null;
  }[];
  food?: {
    lineId: string;
    list: 'food' | 'bar';
    name: string;
    productCode: string;
    quantity: number;
    unitSatang: number;
    note: string | null;
  }[];
}

export interface DirectoryEntertainmentOption {
  templateId: string;
  name: string;
  category: string | null;
  unitSatang: number;
  unit: string | null;
  priceIsFrom: boolean;
  durationMinutes: number | null;
  maxKids: number | null;
  extraChildSatang: number | null;
}

export interface DirectoryEntertainmentOptionsAnswer {
  options: DirectoryEntertainmentOption[];
}

export interface DirectoryCustomPartyLinesAnswer {
  custom: DirectoryCustomPartyBuild;
}

export interface DirectoryCustomPartyLinesChangeBody {
  changeId: string;
  custom: Omit<DirectoryCustomPartyBuild, 'food'>;
  by: { name: string };
}

/** Said when this deployment has no directory: the write waits, it is not lost. */
export const DIRECTORY_NOT_CONFIGURED = 'OTOAPP_DIRECTORY_NOT_CONFIGURED';
/** Said when nothing answered in time. */
export const DIRECTORY_UNREACHABLE = 'OTOAPP_DIRECTORY_UNREACHABLE';

const MAX_MESSAGE = 300;

/** The app answers `{ error, message }`; anything else is said as its status. */
function refusalOf(status: number, payload: unknown): { code: string; message: string; details?: unknown } {
  const body = (payload && typeof payload === 'object' ? payload : {}) as {
    error?: unknown;
    message?: unknown;
    details?: unknown;
  };
  const raw = typeof body.error === 'string' && body.error.trim() ? body.error.trim() : `HTTP_${status}`;
  // The app's codes are snake_case words ("event_not_found") or short phrases
  // ("Validation error"); either becomes one upper-case token.
  const code = `OTOAPP_${raw.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '').toUpperCase()}`.slice(0, 80);
  const message =
    typeof body.message === 'string' && body.message.trim()
      ? body.message.trim().slice(0, MAX_MESSAGE)
      : `The OTO App answered ${status}`;
  // SCRUM-1200 — the app's own `details`, kept as said (a fourth party's overlap).
  return body.details === undefined ? { code, message } : { code, message, details: body.details };
}

// --- S2-17b round 3: the app's night work, run by this platform -------------

/**
 * The app's batches this platform runs (`NIGHT_JOB_NAMES`, the app's
 * lib/nightJobs.ts): the three night batches (S2-17b round 3) and, from round
 * 4b, the Attention engine and the no-show check.
 */
export type OtoAppNightJob = 'midnight' | 'reconcile' | 'presence' | 'attention' | 'no_show';

/** One park group whose night work this platform runs, and the `jobs:run` key it holds for it. */
export interface OtoAppJobGroup {
  /** The app's tenant (park group) id, lower case. */
  tenantId: string;
  /** The tenant-bound directory key. Secret: never logged, never in a run's detail. */
  key: string;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DIRECTORY_KEY_RE = /^odk_[A-Za-z0-9_-]{20,}$/;

/**
 * `OTOAPP_JOBS_KEYS`: `<tenant uuid>:<key>`, comma-separated, one per park
 * group. Throws on a malformed entry, naming its position and never its key.
 */
export function parseOtoAppJobKeys(raw: string): OtoAppJobGroup[] {
  const groups: OtoAppJobGroup[] = [];
  const entries = raw
    .split(',')
    .map((e) => e.trim())
    .filter(Boolean);
  entries.forEach((entry, i) => {
    const at = entry.indexOf(':');
    const tenantId = at > 0 ? entry.slice(0, at).trim().toLowerCase() : '';
    const key = at > 0 ? entry.slice(at + 1).trim() : '';
    if (!UUID_RE.test(tenantId)) {
      throw new Error(`entry ${i + 1} does not start with a park group (tenant) uuid and a colon`);
    }
    if (!DIRECTORY_KEY_RE.test(key)) {
      throw new Error(`entry ${i + 1} (park group ${tenantId}) does not carry an odk_ directory key`);
    }
    if (groups.some((g) => g.tenantId === tenantId)) {
      throw new Error(`park group ${tenantId} is named twice`);
    }
    groups.push({ tenantId, key });
  });
  return groups;
}

/** One step of a batch, as the app answers it (`NightStepResult`, the app's lib/nightJobs.ts). */
export interface NightStepAnswer {
  step: string;
  ok: boolean;
  /** What the app's own batch does after this step fails. */
  onFailure: 'continue' | 'stop';
  counts: Record<string, number>;
  error?: string;
  skipped?: boolean;
}

/** The app's answer to one park group's batch (`NightJobAnswer`, the app's lib/nightJobs.ts). */
export interface NightJobAnswer {
  job: OtoAppNightJob;
  tenantId: string;
  ok: boolean;
  startedAt: string;
  finishedAt: string;
  steps: NightStepAnswer[];
}

/** The code a 409 from the app carries when that park group's batch is already running. */
export const NIGHT_JOB_RUNNING = 'OTOAPP_JOB_RUNNING';

export interface OtoAppJobsClient {
  /** Whether this deployment runs any park group's night work at all. */
  readonly configured: boolean;
  /** The park groups it runs it for, in the order configured. Never the keys. */
  readonly tenantIds: readonly string[];
  /** Run one park group's batch: `POST /api/directory/jobs/:name/run`, synchronously. */
  run(name: OtoAppNightJob, tenantId: string): Promise<DirectoryOutcome<NightJobAnswer>>;
}

const isNightJobAnswer = (answer: unknown, name: OtoAppNightJob, tenantId: string): answer is NightJobAnswer => {
  const a = answer as Partial<NightJobAnswer> | null;
  return (
    !!a &&
    a.job === name &&
    typeof a.tenantId === 'string' &&
    a.tenantId.toLowerCase() === tenantId &&
    typeof a.ok === 'boolean' &&
    Array.isArray(a.steps) &&
    a.steps.every((s) => !!s && typeof s.step === 'string' && typeof s.ok === 'boolean')
  );
};

/**
 * The night-job client over HTTP (S2-17b round 3). The same directory origin
 * as the write-backs (`OTOAPP_DIRECTORY_URL`), one `jobs:run` key per park
 * group (`OTOAPP_JOBS_KEYS`), and the same reading of an answer: a 2xx the
 * caller can use, a refusal the app chose (its own code), or no answer.
 */
export function buildOtoAppJobsClient(
  env: Pick<Env, 'OTOAPP_DIRECTORY_URL' | 'OTOAPP_JOBS_KEYS' | 'OTOAPP_JOBS_TIMEOUT_MS'>,
  log?: FastifyBaseLogger,
  fetchImpl: typeof fetch = fetch,
): OtoAppJobsClient {
  const origin = env.OTOAPP_DIRECTORY_URL.replace(/\/+$/, '');
  const groups = env.OTOAPP_JOBS_KEYS ? parseOtoAppJobKeys(env.OTOAPP_JOBS_KEYS) : [];
  const configured = Boolean(origin) && groups.length > 0;
  return {
    configured,
    tenantIds: configured ? groups.map((g) => g.tenantId) : [],
    async run(name, tenantId) {
      const group = groups.find((g) => g.tenantId === tenantId.toLowerCase());
      if (!configured || !group) {
        return {
          ok: false,
          status: null,
          code: DIRECTORY_NOT_CONFIGURED,
          message: 'This deployment holds no OTO App jobs key for that park group',
          retryable: true,
        };
      }
      let res: Response;
      try {
        res = await fetchImpl(`${origin}/api/directory/jobs/${encodeURIComponent(name)}/run`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${group.key}` },
          body: JSON.stringify({ tenantId: group.tenantId }),
          signal: AbortSignal.timeout(env.OTOAPP_JOBS_TIMEOUT_MS),
        });
      } catch (err) {
        // The key never reaches a log line; the error's name and the host do.
        log?.warn({ err: (err as Error)?.name, host: new URL(origin).host, job: name }, 'otoapp night job unreachable');
        return { ok: false, status: null, code: DIRECTORY_UNREACHABLE, message: 'The OTO App did not answer', retryable: true };
      }
      let payload: unknown = null;
      try {
        payload = await res.json();
      } catch {
        payload = null;
      }
      if (res.ok) {
        if (!isNightJobAnswer(payload, name, group.tenantId)) {
          return {
            ok: false,
            status: res.status,
            code: 'OTOAPP_UNREADABLE_ANSWER',
            message: "The OTO App answered without the batch's steps",
            retryable: true,
          };
        }
        return { ok: true, status: res.status, body: payload };
      }
      const refusal = refusalOf(res.status, payload);
      return {
        ok: false,
        status: res.status,
        ...refusal,
        retryable: res.status >= 500 || res.status === 429 || res.status === 408,
      };
    },
  };
}

/**
 * The directory, over HTTP. A deployment with no URL or no key answers every
 * call `unavailable` without making one — the caller records the child as
 * pending, which is the truth.
 */
export function buildOtoAppDirectory(
  env: Pick<Env, 'OTOAPP_DIRECTORY_URL' | 'OTOAPP_DIRECTORY_KEY' | 'OTOAPP_DIRECTORY_TIMEOUT_MS'>,
  log?: FastifyBaseLogger,
  fetchImpl: typeof fetch = fetch,
): OtoAppDirectory {
  const origin = env.OTOAPP_DIRECTORY_URL.replace(/\/+$/, '');
  const key = env.OTOAPP_DIRECTORY_KEY;
  const configured = Boolean(origin && key);

  /**
   * One POST to the directory, and what came of it. `readable` says whether a
   * 2xx carries what the caller needs; one that does not is a fault to retry.
   */
  async function post<T>(
    path: string,
    body: unknown,
    readable: (answer: unknown) => answer is T,
    missing: string,
    notConfigured: string,
    /** SCRUM-1200 — the Custom Party's change of lines is a PUT; every other write a POST. */
    method: 'POST' | 'PUT' = 'POST',
  ): Promise<DirectoryOutcome<T>> {
    if (!configured) {
      return { ok: false, status: null, code: DIRECTORY_NOT_CONFIGURED, message: notConfigured, retryable: true };
    }
    let res: Response;
    try {
      res = await fetchImpl(`${origin}${path}`, {
        method,
        headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(env.OTOAPP_DIRECTORY_TIMEOUT_MS),
      });
    } catch (err) {
      // The key never reaches a log line; the error's name and the host do.
      log?.warn({ err: (err as Error)?.name, host: new URL(origin).host }, 'otoapp directory unreachable');
      return {
        ok: false,
        status: null,
        code: DIRECTORY_UNREACHABLE,
        message: 'The OTO App did not answer',
        retryable: true,
      };
    }
    let payload: unknown = null;
    try {
      payload = await res.json();
    } catch {
      payload = null;
    }
    if (res.ok) {
      if (!readable(payload)) {
        return { ok: false, status: res.status, code: 'OTOAPP_UNREADABLE_ANSWER', message: missing, retryable: true };
      }
      return { ok: true, status: res.status, body: payload };
    }
    const refusal = refusalOf(res.status, payload);
    return {
      ok: false,
      status: res.status,
      ...refusal,
      retryable: res.status >= 500 || res.status === 429 || res.status === 408,
    };
  }

  /** SCRUM-907 — one GET of the directory, read as a POST's answer is. */
  async function get<T>(
    path: string,
    readable: (answer: unknown) => answer is T,
    missing: string,
    notConfigured: string,
  ): Promise<DirectoryOutcome<T>> {
    if (!configured) {
      return { ok: false, status: null, code: DIRECTORY_NOT_CONFIGURED, message: notConfigured, retryable: true };
    }
    let res: Response;
    try {
      res = await fetchImpl(`${origin}${path}`, {
        method: 'GET',
        headers: { authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(env.OTOAPP_DIRECTORY_TIMEOUT_MS),
      });
    } catch (err) {
      log?.warn({ err: (err as Error)?.name, host: new URL(origin).host }, 'otoapp directory unreachable');
      return { ok: false, status: null, code: DIRECTORY_UNREACHABLE, message: 'The OTO App did not answer', retryable: true };
    }
    let payload: unknown = null;
    try {
      payload = await res.json();
    } catch {
      payload = null;
    }
    if (res.ok) {
      if (!readable(payload)) {
        return { ok: false, status: res.status, code: 'OTOAPP_UNREADABLE_ANSWER', message: missing, retryable: true };
      }
      return { ok: true, status: res.status, body: payload };
    }
    const refusal = refusalOf(res.status, payload);
    return { ok: false, status: res.status, ...refusal, retryable: res.status >= 500 || res.status === 429 || res.status === 408 };
  }

  return {
    configured,
    editKitchenPlan(eventId, body) {
      return post(
        `/api/directory/events/${encodeURIComponent(eventId)}/kitchen-plan`,
        body,
        (answer): answer is DirectoryKitchenPlanEditAnswer => {
          const edit = (answer as Partial<DirectoryKitchenPlanEditAnswer> | null)?.edit;
          return !!edit?.id && edit.id.toLowerCase() === body.id.toLowerCase();
        },
        'The OTO App answered without the kitchen plan edit',
        'This deployment has no OTO App directory configured, so the kitchen plan cannot be changed from the till',
      );
    },
    kitchenPlanChoices(eventId) {
      return get(
        `/api/directory/events/${encodeURIComponent(eventId)}/kitchen-plan/choices`,
        (answer): answer is DirectoryKitchenPlanChoicesAnswer =>
          !!answer && typeof answer === 'object' && 'setMenu' in (answer as Record<string, unknown>),
        "The OTO App answered without the set menu's choices",
        'This deployment has no OTO App directory configured, so the set menu cannot be read from the till',
      );
    },
    notify(body) {
      return post(
        '/api/directory/notifications',
        body,
        (answer): answer is DirectoryNotificationAnswer => {
          const n = (answer as Partial<DirectoryNotificationAnswer> | null)?.notification;
          return !!n?.id && n.id.toLowerCase() === body.id.toLowerCase();
        },
        'The OTO App answered without the notification',
        'This deployment has no OTO App directory configured, so no notification was put in the bell',
      );
    },
    createInboxEvent(body) {
      return post(
        '/api/directory/events',
        body,
        (answer): answer is DirectoryInboxEventAnswer => {
          const event = (answer as Partial<DirectoryInboxEventAnswer> | null)?.event;
          return !!event?.id && event.id.toLowerCase() === body.id.toLowerCase() && typeof event.eventDate === 'string';
        },
        'The OTO App answered without the event',
        'This deployment has no OTO App directory configured, so no event was made there',
      );
    },
    addAttendee(eventId, body) {
      return post(
        `/api/directory/events/${encodeURIComponent(eventId)}/attendees`,
        body,
        (answer): answer is DirectoryAttendeeAnswer => !!(answer as Partial<DirectoryAttendeeAnswer> | null)?.attendee?.id,
        'The OTO App answered without the attendee',
        'This deployment has no OTO App directory configured, so the child was not written there yet',
      );
    },
    checkinAttendee(eventId, attendeeId, body) {
      return post(
        `/api/directory/events/${encodeURIComponent(eventId)}/attendees/${encodeURIComponent(attendeeId)}/checkins`,
        body,
        (answer): answer is DirectoryCheckinAnswer => !!(answer as Partial<DirectoryCheckinAnswer> | null)?.checkin?.id,
        'The OTO App answered without the check-in',
        'This deployment has no OTO App directory configured, so the check-in was not written there yet',
      );
    },
    async editEvent(eventId, body) {
      if (!configured) {
        return {
          ok: false,
          status: null,
          code: DIRECTORY_NOT_CONFIGURED,
          message: 'This deployment has no OTO App directory configured, so the edit was not written there yet',
          retryable: true,
        };
      }
      const url = `${origin}/api/directory/events/${encodeURIComponent(eventId)}/edits`;
      let res: Response;
      try {
        res = await fetchImpl(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(env.OTOAPP_DIRECTORY_TIMEOUT_MS),
        });
      } catch (err) {
        log?.warn({ err: (err as Error)?.name, host: new URL(origin).host }, 'otoapp directory unreachable');
        return {
          ok: false,
          status: null,
          code: DIRECTORY_UNREACHABLE,
          message: 'The OTO App did not answer',
          retryable: true,
        };
      }
      let payload: unknown = null;
      try {
        payload = await res.json();
      } catch {
        payload = null;
      }
      if (res.ok) {
        const answer = payload as Partial<DirectoryEventEditAnswer> | null;
        if (!answer?.edit?.id || !answer.event?.id) {
          return {
            ok: false,
            status: res.status,
            code: 'OTOAPP_UNREADABLE_ANSWER',
            message: 'The OTO App answered without the edit',
            retryable: true,
          };
        }
        return { ok: true, status: res.status, body: answer as DirectoryEventEditAnswer };
      }
      const refusal = refusalOf(res.status, payload);
      return {
        ok: false,
        status: res.status,
        ...refusal,
        retryable: res.status >= 500 || res.status === 429 || res.status === 408,
      };
    },
    // --- SCRUM-1200, approvals ---------------------------------------------
    createApprovalRequest(body) {
      return post(
        '/api/directory/approval-requests',
        body,
        (answer): answer is DirectoryApprovalRequestCreateAnswer => {
          const request = (answer as Partial<DirectoryApprovalRequestCreateAnswer> | null)?.request;
          return !!request?.id && request.id.toLowerCase() === body.id.toLowerCase() && typeof request.status === 'string';
        },
        'The OTO App answered without the approval request',
        'This deployment has no OTO App directory configured, so no manager can be asked',
      );
    },
    readApprovalRequest(id) {
      return get(
        `/api/directory/approval-requests/${encodeURIComponent(id)}`,
        (answer): answer is DirectoryApprovalRequestReadAnswer => {
          const request = (answer as Partial<DirectoryApprovalRequestReadAnswer> | null)?.request;
          return !!request?.id && request.id.toLowerCase() === id.toLowerCase() && typeof request.status === 'string';
        },
        'The OTO App answered without the approval request',
        'This deployment has no OTO App directory configured, so the approval request cannot be read',
      );
    },
    // --- SCRUM-1200 (TILL): a birthday party booked at the POS ---
    listBirthdayPackages(coreBranchId) {
      return get(
        `/api/directory/birthday-packages?coreBranchId=${encodeURIComponent(coreBranchId)}`,
        (answer): answer is DirectoryBirthdayPackagesAnswer =>
          Array.isArray((answer as Partial<DirectoryBirthdayPackagesAnswer> | null)?.packages),
        "The OTO App answered without the birthday packages",
        'This deployment has no OTO App directory configured, so the birthday packages cannot be read',
      );
    },
    createPartyBooking(body) {
      return post(
        '/api/directory/party-bookings',
        body,
        (answer): answer is DirectoryPartyBookingAnswer => {
          const event = (answer as Partial<DirectoryPartyBookingAnswer> | null)?.event;
          return !!event?.id && event.id.toLowerCase() === body.id.toLowerCase();
        },
        'The OTO App answered without the party',
        'This deployment has no OTO App directory configured, so the party was not booked',
      );
    },
    // --- SCRUM-1200 (TILL): the Custom Party ---
    listEntertainmentOptions() {
      return get(
        '/api/directory/entertainment-options',
        (answer): answer is DirectoryEntertainmentOptionsAnswer =>
          Array.isArray((answer as Partial<DirectoryEntertainmentOptionsAnswer> | null)?.options),
        'The OTO App answered without the programmes',
        'This deployment has no OTO App directory configured, so the programmes cannot be read',
      );
    },
    readCustomPartyLines(eventId) {
      return get(
        `/api/directory/party-bookings/${encodeURIComponent(eventId)}/custom-lines`,
        isCustomPartyLinesAnswer,
        "The OTO App answered without the party's lines",
        "This deployment has no OTO App directory configured, so the party's lines cannot be read",
      );
    },
    changeCustomPartyLines(eventId, body) {
      return post(
        `/api/directory/party-bookings/${encodeURIComponent(eventId)}/custom-lines`,
        body,
        isCustomPartyLinesAnswer,
        "The OTO App answered without the party's lines",
        "This deployment has no OTO App directory configured, so the party's lines were not changed",
        'PUT',
      );
    },
  };
}

/**
 * A Custom Party's lines as the app answers them: the build, its admission pair as two objects, or
 * (SCRUM-1218) as two nulls on a party with no admission lines.
 */
function isCustomPartyLinesAnswer(answer: unknown): answer is DirectoryCustomPartyLinesAnswer {
  const custom = (answer as Partial<DirectoryCustomPartyLinesAnswer> | null)?.custom as Record<string, unknown> | null | undefined;
  if (!custom || typeof custom !== 'object' || !Array.isArray(custom.items)) return false;
  // An object, or null; never absent, and never one without the other.
  return typeof custom.kids === 'object' && typeof custom.adults === 'object' && (custom.kids === null) === (custom.adults === null);
}

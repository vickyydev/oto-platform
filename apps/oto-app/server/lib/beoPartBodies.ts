import { z } from "zod";
import { supportingHostsSchema } from "@shared/beoSupportingHosts";
import { ADULTS_MODES } from "@shared/kitchenAdults";
import { kitchenPlanLineSchema } from "./kitchenPlanBody";
import { MOVE_PLAN_MAX_MINUTES } from "./beoMovePlan";
import { PARTY_EXTRA_MONEY_MAX, PARTY_EXTRAS_MAX } from "@shared/beoPartyExtras";
import { GUEST_ORDERS_PAID_BY_VALUES } from "@shared/partyBookingLabel";

/**
 * SCRUM-1093 (BEO redesign story A, BUILD_PLAN.md 2.1): WHAT EACH PART'S SAVE
 * MAY HOLD, checked before anything is written.
 *
 * Each body lists exactly the fields its window writes: a field it does not
 * name is refused in words (the editor's Save spread its `event` straight into
 * the party's row). Every body carries the part's `version`, the one the
 * window read (`GET /api/events/:eventId/beo` answers `partVersions`). A field
 * left out of a body is not changed: a window may send only what it holds (on
 * a phone the Food & Drinks Save sends only the allergies).
 *
 * The contract the later stories call is written down in
 * docs/progress/plans/beo-redesign-20261130/PART_ROUTES.md.
 */

/** The longest text of a note box, and of a short field. */
const NOTE_MAX = 8000;
const FIELD_MAX = 500;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** A time of day as the pickers write it. */
const CLOCK = /^(?:[01]?\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export const version = z.string({ required_error: "the version this window opened with is missing", invalid_type_error: "the version is text" }).min(1, "the version this window opened with is missing").max(200, "the version is not one this app gives");
export const uuidOf = (what: string) => z.string({ invalid_type_error: `${what} is not one of the app's records` }).regex(UUID, `${what} is not one of the app's records`);
/** Text, or none ("" and blanks are none). */
export const textOrNone = (what: string, max: number) =>
  z
    .string({ invalid_type_error: `${what} is text` })
    .max(max, `${what} is at most ${max.toLocaleString("en-US")} characters`)
    .nullable()
    .transform((v) => (v === null || v.trim() === "" ? null : v));
export const clockOrNone = (what: string) =>
  z
    .string({ invalid_type_error: `${what} is a time such as 14:00, or empty` })
    .refine((v) => v.trim() === "" || CLOCK.test(v.trim()), `${what} is a time such as 14:00, or empty`)
    .nullable()
    .transform((v) => (v === null || v.trim() === "" ? null : v.trim()));
const countOf = (what: string, max: number) =>
  z
    .number({ invalid_type_error: `${what} is a whole number` })
    .int(`${what} is a whole number`)
    .min(0, `${what} is 0 or more`)
    .max(max, `${what} is at most ${max.toLocaleString("en-US")}`);

// ─── Event ──────────────────────────────────────────────────────────────────

/** A person who hosts: a member of staff, a login, or (the party host only) a role. */
const hostOf = (roles: boolean) =>
  z
    .object(
      {
        type: roles
          ? z.enum(["employee", "user", "role"], { errorMap: () => ({ message: "the host is a member of staff, a login or a role" }) })
          : z.enum(["employee", "user"], { errorMap: () => ({ message: "the second host is a member of staff or a login" }) }),
        id: z.string({ invalid_type_error: "the host is not one of the park's staff" }).min(1, "the host is not one of the park's staff").max(100, "the host is not one of the park's staff"),
      },
      { invalid_type_error: "the host is not a person" },
    )
    .strict()
    .nullable();

/** One add-on of the party's package, named by its line on the party or, after a package is applied in the same Save, by the package's own line. */
const addOnSchema = z
  .object(
    {
      id: uuidOf("the add-on").optional(),
      templateLineId: uuidOf("the add-on").optional(),
      qty: countOf("the add-on's quantity", 9999).optional(),
      /** Satang for each, as the package's lines keep it. */
      unitPrice: countOf("the add-on's price", 100_000_000).optional(),
      billable: z.boolean({ invalid_type_error: "whether the add-on is billed is on or off" }).optional(),
      notes: textOrNone("the add-on's note", 2000).optional(),
      /** Only on the "Other extra (type its price)" line (D10, M4). */
      label: z.string({ invalid_type_error: "the add-on's name is text" }).trim().min(1, "the add-on's name is empty").max(200, "the add-on's name is at most 200 characters").optional(),
    },
    { invalid_type_error: "an add-on is not an add-on" },
  )
  .strict()
  .refine((a) => !!a.id || !!a.templateLineId, "an add-on names its line");

const PARTY_EXTRA_NAME_MAX = 200;
const PARTY_EXTRA_NOTE_MAX = 500;

/** One extra as a part's Save or an approval sends it (satang). */
const partyExtraSchema = z
  .object(
    {
      id: z.string({ invalid_type_error: "an extra is not an extra" }).min(1, "an extra is not an extra").max(100, "an extra is not an extra"),
      confirmationLineKey: z.string().regex(/^[a-f0-9]{32}-[1-9]\d{0,5}$/).optional(),
      label: z.string({ invalid_type_error: "the extra's name is text" }).trim().min(1, "the extra's name is empty").max(PARTY_EXTRA_NAME_MAX, `the extra's name is at most ${PARTY_EXTRA_NAME_MAX} characters`),
      qty: z.number({ invalid_type_error: "the extra's count is a whole number" }).int("the extra's count is a whole number").min(1, "the extra's count is 1 or more").max(9999, "the extra's count is at most 9,999"),
      unitPrice: z.number({ invalid_type_error: "the extra's price is an amount" }).int("the extra's price is an amount").min(0, "the extra's price is 0 or more").max(PARTY_EXTRA_MONEY_MAX, "the extra's price is too large").nullable(),
      total: z.number({ invalid_type_error: "the extra's total is an amount" }).int("the extra's total is an amount").min(0, "the extra's total is 0 or more").max(PARTY_EXTRA_MONEY_MAX, "the extra's total is too large"),
      notes: z.string({ invalid_type_error: "the extra's note is text" }).max(PARTY_EXTRA_NOTE_MAX, `the extra's note is at most ${PARTY_EXTRA_NOTE_MAX} characters`).optional(),
    },
    { invalid_type_error: "an extra is not an extra" },
  )
  .strict();

const partyExtrasSchema = z.array(partyExtraSchema, { invalid_type_error: "the extras are a list" }).max(PARTY_EXTRAS_MAX, `the extras are at most ${PARTY_EXTRAS_MAX}`);

export const eventPartBodySchema = z
  .object(
    {
      version,
      event: z
        .object(
          {
            title: z.string({ invalid_type_error: "the party's name is text" }).trim().min(1, "the party's name is empty").max(FIELD_MAX, `the party's name is at most ${FIELD_MAX} characters`).optional(),
            eventDate: z
              .string({ invalid_type_error: "the date is a day such as 2026-12-12" })
              .refine((v) => DAY.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v, "the date is a day such as 2026-12-12")
              .optional(),
            // Checked by the start-time rule itself (shared/eventStartTime.ts), so its words are the editor's.
            startTime: z.unknown().optional(),
            endTime: clockOrNone("the end time").optional(),
            locationText: textOrNone("the room", FIELD_MAX).optional(),
            childName: textOrNone("the child's name", FIELD_MAX).optional(),
            kidTurningAge: countOf("the age", 120).nullable().optional(),
            numChildren: countOf("the number of children", 9999).nullable().optional(),
            numAdults: countOf("the number of adults", 9999).nullable().optional(),
            // Checked by the guests-and-socks rule itself (shared/beoGuestsSocks.ts), as the editor's Save is.
            expectedExtraKids: z.unknown().optional(),
            expectedExtraAdults: z.unknown().optional(),
            socksArrangement: z.unknown().optional(),
            socksNote: z.unknown().optional(),
            bookingName: textOrNone("the booking name", FIELD_MAX).optional(),
            whatsappPhoneRaw: textOrNone("the WhatsApp number", 64).optional(),
            color: textOrNone("the calendar colour", 50).optional(),
            /**
             * SCRUM-1218: who pays for what guests order during the party, as a manager sets it on the
             * record (shared/partyBookingLabel.ts): the POS reads it at each order's scan.
             */
            guestOrdersPaidBy: z
              .enum(GUEST_ORDERS_PAID_BY_VALUES, { errorMap: () => ({ message: "who pays for what guests order is the host or each guest" }) })
              .optional(),
          },
          { invalid_type_error: "the event's fields are not the event's" },
        )
        .strict()
        .optional(),
      partyHost: hostOf(true).optional(),
      secondHost: hostOf(false).optional(),
      supportingHosts: supportingHostsSchema.optional(),
      /** Apply or change the package (`templateId`; `reapply` copies the same package again), or remove it (null). */
      package: z
        .object(
          { templateId: uuidOf("the package"), reapply: z.boolean({ invalid_type_error: "re-apply is on or off" }).optional() },
          { invalid_type_error: "the package is not a package" },
        )
        .strict()
        .nullable()
        .optional(),
      addOns: z.array(addOnSchema, { invalid_type_error: "the add-ons are a list" }).max(200, "the add-ons are at most 200").optional(),
      /**
       * SCRUM-1170: the party's own extras (entry tickets, a table reservation, a cake service fee:
       * a name, a count and a price typed on the party, with a package or without one), the whole
       * list as the window leaves it (shared/beoPartyExtras.ts). Left out: not changed.
       */
      extras: partyExtrasSchema.optional(),
      /**
       * SCRUM-1095 (C1, D25): "Move all" after the start moved: every other time of the plan moves
       * by the same minutes in this Save (server/lib/beoMovePlan.ts). It writes Food & Drinks' and
       * the Programme's times, so it carries the versions of both parts the window read.
       */
      movePlan: z
        .object(
          {
            minutes: z
              .number({ invalid_type_error: "the plan moves by a whole number of minutes" })
              .int("the plan moves by a whole number of minutes")
              .min(-MOVE_PLAN_MAX_MINUTES, "the plan moves by less than a day")
              .max(MOVE_PLAN_MAX_MINUTES, "the plan moves by less than a day")
              .refine((n) => n !== 0, "the plan moves by some minutes"),
            foodVersion: version,
            programmeVersion: version,
          },
          { invalid_type_error: "the move of the plan is not a move" },
        )
        .strict()
        .optional(),
    },
    { invalid_type_error: "what was sent is not the Event part" },
  )
  .strict();
export type EventPartBody = z.infer<typeof eventPartBodySchema>;

// ─── Food & Drinks ──────────────────────────────────────────────────────────

const linesOf = (list: string) =>
  z.array(kitchenPlanLineSchema, { invalid_type_error: `${list} is a list of lines` }).max(500, `${list} holds at most 500 lines`);

export const foodPartBodySchema = z
  .object(
    {
      version,
      /** The one Allergies box (D8): the party's `allergies_notes`. */
      allergies: textOrNone("the allergies", NOTE_MAX).optional(),
      kitchenNotes: textOrNone("the kitchen notes", NOTE_MAX).optional(),
      /** "No food for this party" is this, off. */
      foodRequired: z.boolean({ invalid_type_error: "\"No food for this party\" is on or off" }).optional(),
      setMenu: z
        .object(
          {
            enabled: z.boolean({ invalid_type_error: "the set menu is on or off" }),
            templateId: uuidOf("the set menu").nullable(),
          },
          { invalid_type_error: "the set menu is not a set menu" },
        )
        .strict()
        .optional(),
      kids: z
        .object({ lines: linesOf("the kids' menu").optional(), foodTime: clockOrNone("the kids' food time").optional() }, { invalid_type_error: "the kids' menu is not a menu" })
        .strict()
        .optional(),
      adults: z
        .object(
          {
            mode: z.enum(ADULTS_MODES, { errorMap: () => ({ message: "the adults' food is their own menu, the same as the kids', none, or not chosen yet" }) }),
            lines: linesOf("the adults' menu").optional(),
            foodTime: clockOrNone("the adults' food time").optional(),
          },
          { invalid_type_error: "the adults' menu is not a menu" },
        )
        .strict()
        .refine((a) => a.mode === "own" || !a.lines || a.lines.length === 0, "the adults' dishes are kept only with a menu of their own")
        .optional(),
      bar: z
        .object({ serviceTime: clockOrNone("the bar's time").optional(), items: linesOf("the bar").optional() }, { invalid_type_error: "the bar is not a bar" })
        .strict()
        .optional(),
      setup: z
        .object(
          {
            readyBy: clockOrNone("the setup's ready time").optional(),
            /** Who sets up, as the editor keeps it: the words shown, and the person or department they name. */
            responsible: textOrNone("who sets up", FIELD_MAX).optional(),
            responsibleId: textOrNone("who sets up", 100).optional(),
            responsibleType: textOrNone("who sets up", 40).optional(),
            tasks: z
              .array(
                z
                  .object(
                    {
                      id: z.string({ invalid_type_error: "a setup task is not a task" }).min(1).max(100),
                      itemLabel: z.string({ invalid_type_error: "a setup task's words are text" }).max(FIELD_MAX, `a setup task's words are at most ${FIELD_MAX} characters`),
                      notes: z.string({ invalid_type_error: "a setup task's note is text" }).max(2000, "a setup task's note is at most 2,000 characters").optional(),
                    },
                    { invalid_type_error: "a setup task is not a task" },
                  )
                  .strict(),
                { invalid_type_error: "the setup tasks are a list" },
              )
              .max(100, "the setup tasks are at most 100")
              .optional(),
            notes: textOrNone("the setup notes", NOTE_MAX).optional(),
            decoration: textOrNone("the decoration", NOTE_MAX).optional(),
          },
          { invalid_type_error: "the setup is not a setup" },
        )
        .strict()
        .optional(),
      /** The cake, with no price (D12: the POS never charged it; a stored price stays as it is). */
      cake: z
        .object(
          {
            mode: z.enum(["NONE", "INTERNAL", "EXTERNAL"], { errorMap: () => ({ message: "the cake is no cake, our cake or the family's own" }) }).optional(),
            quantity: z.number({ invalid_type_error: "the cake count is a whole number from 1 to 99" }).int("the cake count is a whole number from 1 to 99").min(1, "the cake count is a whole number from 1 to 99").max(99, "the cake count is a whole number from 1 to 99").optional(),
            time: clockOrNone("the cake time").optional(),
            notes: textOrNone("the cake notes", NOTE_MAX).optional(),
            included: z.boolean({ invalid_type_error: "whether the cake is in the package is on or off" }).optional(),
          },
          { invalid_type_error: "the cake is not a cake" },
        )
        .strict()
        .optional(),
      /** The kitchen and bar slips' time of a party with a package. */
      slipsTime: z.string({ invalid_type_error: "the slips time is a time such as 11:00" }).regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/, "the slips time is a time such as 11:00").optional(),
    },
    { invalid_type_error: "what was sent is not the Food & Drinks part" },
  )
  .strict();
export type FoodPartBody = z.infer<typeof foodPartBodySchema>;

// ─── Notes ──────────────────────────────────────────────────────────────────

/** A reminder (not billed): a line of words the team reads, never on the POS bill (the old "POS Line Items"). */
const reminderSchema = z
  .object(
    {
      id: z.string({ invalid_type_error: "a reminder is not a reminder" }).min(1, "a reminder is not a reminder").max(100, "a reminder is not a reminder"),
      description: z.string({ invalid_type_error: "a reminder's words are text" }).max(FIELD_MAX, `a reminder's words are at most ${FIELD_MAX} characters`),
      type: z.enum(["included", "extra"], { errorMap: () => ({ message: "a reminder is in the package or an extra" }) }).optional(),
      notes: z.string({ invalid_type_error: "a reminder's note is text" }).max(2000, "a reminder's note is at most 2,000 characters").optional(),
    },
    { invalid_type_error: "a reminder is not a reminder" },
  )
  .strict();

export const notesPartBodySchema = z
  .object(
    {
      version,
      /** "Requests and notes for the team", printed on the Staff BEO: the party's `special_requests`. */
      requests: textOrNone("the requests and notes for the team", NOTE_MAX).optional(),
      /** "Final message to the family", not printed: the party's `internal_staff_notes`. */
      finalMessage: textOrNone("the final message to the family", NOTE_MAX).optional(),
      reminders: z.array(reminderSchema, { invalid_type_error: "the reminders are a list" }).max(100, "the reminders are at most 100").optional(),
    },
    { invalid_type_error: "what was sent is not the Notes part" },
  )
  .strict();
export type NotesPartBody = z.infer<typeof notesPartBodySchema>;

// ─── Refusals in words ──────────────────────────────────────────────────────

const LIST_NAMES = new Map<unknown, string>([
  ["lines", "the menu"],
  ["items", "the bar"],
  ["tasks", "the setup tasks"],
  ["addOns", "the add-ons"],
  ["extras", "the extras"],
  ["reminders", "the reminders"],
]);

/** "The Food & Drinks part was not saved: line 2 of the kids' menu: the count is a number." */
export function partBodyRefusal(partName: string, error: z.ZodError): string {
  return bodyRefusal(`The ${partName} part was not saved`, error);
}

/** A body refused in words: "<lead>: it does not save "sourceKey"." or "<lead>: <what is wrong>." */
export function bodyRefusal(lead: string, error: z.ZodError): string {
  const first = error.issues[0];
  if (!first) return `${lead}: what was sent is not that part.`;
  if (first.code === z.ZodIssueCode.unrecognized_keys) {
    const keys = first.keys.map((k) => `"${k}"`).join(", ");
    return `${lead}: it does not save ${keys}.`;
  }
  const path = first.path;
  const at = path.findIndex((p, i) => typeof p === "number" && i > 0 && LIST_NAMES.has(path[i - 1]));
  const list = at > 0 ? (path[at - 2] === "kids" ? "the kids' menu" : path[at - 2] === "adults" ? "the adults' menu" : LIST_NAMES.get(path[at - 1])) : null;
  const where = at >= 0 && list ? `line ${(path[at] as number) + 1} of ${list}: ` : "";
  const words = /^[a-z"]/.test(first.message) ? first.message : "a value is not one this part holds";
  return `${lead}: ${where}${words}.`;
}

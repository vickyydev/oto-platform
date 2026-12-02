import { z } from "zod";
import { ACTIVITY_NOTE_MAX, ACTIVITY_PEOPLE_MAX } from "@shared/beoActivityPeople";
import { clockOrNone, textOrNone, uuidOf, version } from "./beoPartBodies";

/**
 * SCRUM-1096 (BEO redesign story D2, BUILD_PLAN.md 2.2): WHAT THE PROGRAMME WINDOW'S ONE SAVE MAY
 * HOLD (`PUT /api/events/:eventId/beo/programme`), checked before anything is written, in the
 * style of the part bodies (server/lib/beoPartBodies.ts): every level strict, a field left out is
 * not changed, refusals in words.
 *
 *   activities        added or changed, each by an id minted on the device when it first appears
 *                     (so a double press, a retry, or Enter and a click store it once)
 *   removeActivities  the activities taken off the programme
 *   words             words on a row the BEO makes, by its key (set; empty clears)
 *   removeRows        older rows typed by hand, removed (no new typed rows: D22)
 *   hide, show        rows hidden from the timeline or shown again, by key
 *   times             a new time for a row the BEO makes: a new time of its field (D23: a new
 *                     Drinks time is the new bar time); with `foodVersion`, the Food & Drinks
 *                     version the window read, since it writes that part
 *
 * The contract: docs/progress/plans/beo-redesign-20261130/PART_ROUTES.md section 13.
 */

/** The longest name of an activity, and of the words on a row. */
export const PROGRAMME_NAME_MAX = 200;
export const PROGRAMME_WORDS_MAX = 500;

/** A row of the programme, named by its key (shared/beoProgramme.ts). */
const keyOf = (what: string) =>
  z.string({ invalid_type_error: `${what} is named by its key` }).min(1, `${what} is named by its key`).max(300, `${what} is not a row of the programme`);

const activitySchema = z
  .object(
    {
      /** Minted on the device the moment the row appears (`crypto.randomUUID()`): the activity's own id. */
      id: uuidOf("the activity"),
      name: z.string({ invalid_type_error: "the activity's name is text" }).trim().min(1, "the activity's name is empty").max(PROGRAMME_NAME_MAX, `the activity's name is at most ${PROGRAMME_NAME_MAX} characters`).optional(),
      time: clockOrNone("the activity's time").optional(),
      note: textOrNone("the activity's note", ACTIVITY_NOTE_MAX).optional(),
      /** D28: run by an outside company (a magician the family books), never charged. */
      outsideCompany: z.boolean({ invalid_type_error: "whether an outside company runs it is on or off" }).optional(),
      /** SCRUM-1032's people, as `PUT …/entertainment-items/:id/people` takes them (shared/beoActivityPeople.ts). */
      people: z.array(z.unknown(), { invalid_type_error: "the activity's people are a list" }).max(ACTIVITY_PEOPLE_MAX, `an activity names at most ${ACTIVITY_PEOPLE_MAX} people`).optional(),
      /** D3: kept as its own activity although it reads like a row the BEO makes at the same minute. */
      keepAsActivity: z.boolean({ invalid_type_error: "keep as its own activity is on or off" }).optional(),
    },
    { invalid_type_error: "an activity is not an activity" },
  )
  .strict();

export const programmeBodySchema = z
  .object(
    {
      version,
      activities: z.array(activitySchema, { invalid_type_error: "the activities are a list" }).max(100, "the activities are at most 100").optional(),
      removeActivities: z.array(uuidOf("an activity removed"), { invalid_type_error: "the activities removed are a list" }).max(100, "the activities removed are at most 100").optional(),
      words: z
        .array(
          z
            .object(
              { key: keyOf("the row"), words: textOrNone("the words", PROGRAMME_WORDS_MAX) },
              { invalid_type_error: "words on a row are a row's key and its words" },
            )
            .strict(),
          { invalid_type_error: "the words on rows are a list" },
        )
        .max(100, "the words on rows are at most 100")
        .optional(),
      removeRows: z.array(uuidOf("an older row removed"), { invalid_type_error: "the older rows removed are a list" }).max(200, "the older rows removed are at most 200").optional(),
      hide: z.array(keyOf("a row hidden"), { invalid_type_error: "the rows hidden are a list" }).max(100, "the rows hidden are at most 100").optional(),
      show: z.array(keyOf("a row shown again"), { invalid_type_error: "the rows shown again are a list" }).max(100, "the rows shown again are at most 100").optional(),
      times: z
        .array(
          z
            .object({ key: keyOf("the row"), time: clockOrNone("the new time") }, { invalid_type_error: "a new time is a row's key and its time" })
            .strict(),
          { invalid_type_error: "the new times are a list" },
        )
        .max(50, "the new times are at most 50")
        .optional(),
      /** The Food & Drinks version the window read: needed with `times`, which write that part. */
      foodVersion: version.optional(),
    },
    { invalid_type_error: "what was sent is not the Programme" },
  )
  .strict()
  .refine((body) => !body.times || body.times.length === 0 || !!body.foodVersion, {
    message: "a new time changes Food & Drinks, so the Food & Drinks version the window read is needed (foodVersion)",
    path: ["foodVersion"],
  });
export type ProgrammeBody = z.infer<typeof programmeBodySchema>;
export type ProgrammeActivityBody = NonNullable<ProgrammeBody["activities"]>[number];

/** The hide route's body: one row, by its key. */
export const hideRowBodySchema = z.object({ key: keyOf("the row") }, { invalid_type_error: "what was sent is not a row to hide" }).strict();

const LIST_NAMES: Record<string, string> = {
  activities: "activity",
  removeActivities: "activity removed",
  words: "words",
  removeRows: "older row removed",
  hide: "row hidden",
  show: "row shown again",
  times: "new time",
};

/** "The Programme was not saved: activity 2: the activity's time is a time such as 14:00, or empty." */
export function programmeBodyRefusal(error: z.ZodError, lead = "The Programme was not saved"): string {
  const first = error.issues[0];
  if (!first) return `${lead}: what was sent is not the Programme.`;
  if (first.code === z.ZodIssueCode.unrecognized_keys) return `${lead}: it does not save ${first.keys.map((k) => `"${k}"`).join(", ")}.`;
  const [list, index] = first.path;
  const where = typeof list === "string" && LIST_NAMES[list] && typeof index === "number" ? `${LIST_NAMES[list]} ${index + 1}: ` : "";
  const words = /^[a-z"]/.test(first.message) ? first.message : "a value is not one the Programme holds";
  return `${lead}: ${where}${words}.`;
}

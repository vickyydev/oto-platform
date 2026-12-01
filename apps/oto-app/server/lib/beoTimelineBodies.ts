import { z } from "zod";
import { bodyRefusal } from "./beoPartBodies";

/**
 * SCRUM-1093 (BEO redesign story A, A6; BUILD_PLAN.md 2.2): WHAT A TIMELINE
 * ROW TYPED BY HAND MAY BE GIVEN through the old timeline routes
 * (`POST /api/events/:eventId/beo/timeline`, `PATCH` and `PUT …/timeline/:id`),
 * which today's editor ("Add Step", "Load into Editor") and the Day-of view
 * still use until story D's Programme window replaces them.
 *
 * Those routes spread the body into the row, so a body could make a row look
 * made by the BEO (`isSystemGenerated`, `sourceKey`: the generator would then
 * rewrite or delete it), tick it done, give it to another party or to any
 * login. Now each body names exactly what a person types for a row: its words,
 * its time from the start, who it is for, and its place in the list. Anything
 * else is refused in words before anything is written; what the editor and
 * the Day-of view send today is taken as before.
 */

const label = z
  .string({ required_error: "the step's words are missing", invalid_type_error: "the step's words are text" })
  .max(2000, "the step's words are at most 2,000 characters");
const offsetFromStartMinutes = z
  .number({ invalid_type_error: "the step's time is whole minutes from the start" })
  .int("the step's time is whole minutes from the start")
  .min(-1440, "the step's time is at most a day from the start")
  .max(1440, "the step's time is at most a day from the start");
const assignedToType = z.enum(["PARTY_HOST", "SETUP_RESPONSIBLE", "KITCHEN_RESPONSIBLE", "ENTERTAINMENT", "SPECIFIC_USER"], {
  errorMap: () => ({ message: "who the step is for is the party host, setup, the kitchen, entertainment or a person" }),
});
const sortOrder = z
  .number({ invalid_type_error: "the step's place in the list is a whole number" })
  .int("the step's place in the list is a whole number")
  .min(0, "the step's place in the list is 0 or more")
  .max(100_000, "the step's place in the list is at most 100,000");

/** "Add Step", "Load into Editor" and the Day-of view's new step. */
export const timelineRowCreateSchema = z
  .object(
    { label, offsetFromStartMinutes: offsetFromStartMinutes.optional(), assignedToType: assignedToType.optional(), sortOrder: sortOrder.optional() },
    { invalid_type_error: "what was sent is not a timeline step" },
  )
  .strict();

/** A row's words, time, who it is for or place changed (PATCH and PUT take the same). */
export const timelineRowChangeSchema = z
  .object(
    { label: label.optional(), offsetFromStartMinutes: offsetFromStartMinutes.optional(), assignedToType: assignedToType.optional(), sortOrder: sortOrder.optional() },
    { invalid_type_error: "what was sent is not a timeline step" },
  )
  .strict();

/** "The timeline step was not saved: it does not save "sourceKey"." */
export const timelineRowRefusal = (error: z.ZodError): string => bodyRefusal("The timeline step was not saved", error);

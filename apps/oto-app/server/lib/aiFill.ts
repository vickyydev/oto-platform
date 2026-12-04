import { z } from "zod";
import { chatClockOf } from "@shared/beoClock";
import { DEFAULT_AI_MODEL, stripJsonFences, type AiCompleteOptions } from "./anthropic";

/**
 * THE EVENTS PAGE'S AI HELPER, AND WHAT A BEO FILL SHARES WITH IT.
 *
 * The AI Event Assistant (`POST /api/ai/extract-event`) reads notes about a booking into the
 * Events form. Its instruction is the one built in below.
 *
 * SCRUM-1170: the instructions are no longer editable. The five per-park-group settings (a
 * model, and an advice and an output format for each of two helpers) are not read any more:
 * their rows stay stored and nothing reads them, so a text saved in May no longer replaces the
 * instruction the code was written against. The BEO's AI Fill is no helper of this file now:
 * it is one read whose answer the API holds to the BEO's own fields
 * (server/lib/beoFillEngine.ts, shared/beoFillFields.ts).
 *
 * The model's answer is validated before it reaches a screen: an answer that
 * is not the shape the form needs is a plain message a person can act on,
 * never a crash and never half applied. Nothing here logs the customer's
 * message, the prompt or the answer; the routes log sizes and the outcome.
 */

// --- The instruction ----------------------------------------------------------------

/**
 * The settings of before, by their stored keys. Nothing of AI Fill or the event assistant
 * reads them (SCRUM-1170); the payroll's clause reader still asks for the stored model.
 */
export const AI_SETTING_KEYS = {
  model: "ai_event_extraction_model",
  eventAdvice: "ai_event_extraction_advice",
  eventOutputFormat: "ai_event_extraction_output_format",
  beoAdvice: "ai_beo_parsing_advice",
  beoOutputFormat: "ai_beo_parsing_output_format",
} as const;

export const BUILT_IN_EVENT_EXTRACTION_ADVICE = `You extract structured event data from notes about a booking at a children's indoor play park.

The notes may be written in Thai, English or Russian, or mix them, and may contain casual wording, abbreviations or emojis. Ignore emojis and decorative symbols.

Extraction rules:
- Do not invent or guess information that is not explicitly written in the notes
- Do not estimate timing, calculate totals, or round numbers
- If the same information appears more than once, use the latest confirmed version
- Keep exact dates, times, and numbers as stated; write a Buddhist-era year (2569) as its Common Era year (2026)
- Keep the notes' own wording and language in every free-text field (names, programme, cake, requests, notes). Do not translate.

Branch selection:
The available branches are listed at the end of this prompt, each with their current local date, time, and timezone. If the notes mention a location or branch name that matches one of them, include a "suggested_branch_id" key at the top level of your JSON response with the matching branch id. Use the local date and time of the matched branch to resolve any relative date expressions (e.g. "next Saturday", "this weekend"). If no branch is mentioned or the location is ambiguous, omit "suggested_branch_id" entirely.`;

/** The output format the old full seed held, unchanged: the Events form reads these keys. */
export const BUILT_IN_EVENT_EXTRACTION_OUTPUT_FORMAT = `Given notes about an event (like a birthday party booking), extract the following fields when present:
- title: A short title for the event
- event_type: One of "birthday", "private_event", "school_group", or "other"
- event_date: Date in YYYY-MM-DD format
- start_time: Time in HH:MM format (24-hour)
- end_time: Time in HH:MM format (24-hour) if mentioned
- child_name: Name of the birthday child or main guest
- booking_name: Name used for the booking (could be company or parent)
- parent_name: Parent/guardian name
- whatsapp_phone: Phone number (preserve format as given)
- num_children: Number of children expected
- num_adults: Number of adults expected
- program_name: Name of the program/package booked
- program_details: Additional program details
- allergies_notes: Any allergy information
- cake_notes: Cake requirements or notes. State whether the cake is external (guest-provided) or ordered/included.
- special_requests: Any special requests or requirements, including decoration notes
- internal_staff_notes: Notes for staff only
- total_value: Total event price/value in THB (integer, extract number only, do not calculate or estimate)
- prepayment_amount: Deposit or prepayment amount in THB (integer, extract number only, do not calculate or estimate)
- prepayment_date: Date deposit was paid in YYYY-MM-DD format
- prepayment_method: Payment method used (cash, bank_transfer, credit_card, promptpay, or other)

Return a JSON object with these keys:
{
  "extracted": {
    // only include fields that were found in the text
    // use null for fields that weren't mentioned
  },
  "missing_required": ["list", "of", "missing", "required", "fields"],
  "assumptions": ["list any assumptions you made"],
  "suggested_branch_id": "branch-uuid-here" // only if a matching branch was identified
}

Required fields are: event_date, start_time, child_name (for birthday), num_children`;

// --- The fields the app's code reads (SCRUM-816) ---------------------------------------

/**
 * Every run's prompt names, after the output format, each key the code reads the answer by
 * and its format, taken from the very schema that reads it, so the list cannot drift from the
 * code.
 */
export const REQUIRED_FIELDS_HEADING = "FIELDS THE APP REQUIRES";

type AnyZod = z.ZodTypeAny;
type ZodDefLike = {
  typeName?: string;
  innerType?: AnyZod;
  schema?: AnyZod;
  checks?: Array<{ kind: string; message?: string }>;
  values?: readonly string[];
};

/** The schema under its wrappers (optional, nullable, default, preprocess, transform), and the first description met. */
function unwrapField(schema: AnyZod): { inner: AnyZod; optional: boolean; description: string | undefined } {
  let at = schema;
  let optional = false;
  let description: string | undefined;
  for (;;) {
    description ??= at.description;
    const def = at._def as ZodDefLike;
    if (def.typeName === "ZodOptional" || def.typeName === "ZodNullable" || def.typeName === "ZodDefault") {
      optional = true;
      at = def.innerType!;
    } else if (def.typeName === "ZodEffects") {
      at = def.schema!;
    } else {
      return { inner: at, optional, description };
    }
  }
}

/** A value's format as its schema checks it. */
function formatOf(schema: AnyZod): string {
  const def = schema._def as ZodDefLike;
  switch (def.typeName) {
    case "ZodString":
      return def.checks?.find((c) => c.kind === "regex")?.message ?? "text";
    case "ZodNumber":
      return def.checks?.some((c) => c.kind === "int") ? "a whole number" : "a number";
    case "ZodBoolean":
      return "true or false";
    case "ZodEnum":
      return `one of ${(def.values ?? []).map((v) => JSON.stringify(v)).join(", ")}`;
    default:
      return "a value";
  }
}

/** One line per key the schema reads: its path in the answer and its format; a list's entries as `list[].key`. */
function fieldLines(schema: AnyZod, path: string, inEntry: boolean, out: string[]): void {
  const { inner, optional, description } = unwrapField(schema);
  const typeName = (inner._def as ZodDefLike).typeName;
  if (!description && typeName === "ZodObject") {
    for (const [key, value] of Object.entries((inner as z.AnyZodObject).shape)) {
      fieldLines(value as AnyZod, path ? `${path}.${key}` : key, inEntry, out);
    }
    return;
  }
  if (!description && typeName === "ZodArray") {
    const entry = unwrapField((inner as z.ZodArray<AnyZod>).element);
    if (!entry.description && (entry.inner._def as ZodDefLike).typeName === "ZodObject") {
      fieldLines(entry.inner, `${path}[]`, true, out);
    } else {
      out.push(`- ${path}: a list, each entry ${entry.description ?? formatOf(entry.inner)}`);
    }
    return;
  }
  out.push(`- ${path}: ${description ?? formatOf(inner)}${inEntry && !optional ? " (in every entry)" : ""}`);
}

/**
 * The block every run's system prompt carries after the output format: each
 * key of `shape` (the schema the code reads this run's answer by) with its
 * format, required in addition to whatever the format above describes.
 */
export function requiredFieldsBlock(shape: AnyZod): string {
  const lines: string[] = [];
  fieldLines(shape, "", false, lines);
  return (
    `\n\n${REQUIRED_FIELDS_HEADING}\n` +
    "The app's own code reads your answer by the keys below. They are required in addition to whatever the format above " +
    "describes: answer with exactly these key names, at these places in the JSON object and in these formats, including " +
    'any key the format above leaves out or names differently. "a[]" is a list and "a[].b" a key of each of its entries. ' +
    "A key the text does not speak to may be left out or given as null: the app reads both as nothing said.\n" +
    lines.join("\n")
  );
}

// --- Reading the model's answer ------------------------------------------------------

/** Empty, null and absent are the same: nothing said. */
const blank = (v: unknown) => v === null || v === undefined || (typeof v === "string" && v.trim() === "");

const optText = (max: number) =>
  z.preprocess(
    (v) => (blank(v) ? undefined : typeof v === "number" ? String(v) : typeof v === "string" ? v.trim() : v),
    z.string().max(max).optional(),
  );

/** A whole count: 12, "12". */
const optCount = z.preprocess(
  (v) => (blank(v) ? undefined : typeof v === "string" && /^\s*\d+\s*$/.test(v) ? Number(v) : v),
  z.number().int().min(0).max(100_000).optional(),
);

/** An amount in baht: 1500, "1,500", "1500฿". */
const optAmount = z.preprocess((v) => {
  if (blank(v)) return undefined;
  if (typeof v === "string") {
    const cleaned = v.replace(/[,\s฿]|THB|บาท/gi, "");
    return /^\d+(\.\d+)?$/.test(cleaned) ? Number(cleaned) : v;
  }
  return v;
}, z.number().min(0).max(100_000_000).optional()).describe("an amount in baht, as a number");

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * "14:00", "9:30" and "14.00" are a time, and so is the start of a range ("15:30-17:00", SCRUM-1099,
 * D29: a bar service is often given as one); anything else is not, and stays as written for the
 * format to refuse.
 */
const normaliseTime = (v: unknown) => {
  if (blank(v)) return undefined;
  if (typeof v !== "string") return v;
  return chatClockOf(v)?.time ?? v;
};
const optTime = z.preprocess(normaliseTime, z.string().regex(TIME, "a time as HH:MM on the 24-hour clock").optional());
const optDate = z.preprocess(
  (v) => (blank(v) ? undefined : v),
  z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "a date as YYYY-MM-DD").optional(),
);

/** A list: null is none; blank entries (null, or with every value empty) are dropped, as a person would. */
const list = <T extends z.ZodTypeAny>(item: T, max = 100) =>
  z.preprocess((v) => {
    if (v === null || v === undefined) return undefined;
    if (!Array.isArray(v)) return v;
    return v.filter(
      (entry) =>
        entry !== null &&
        entry !== undefined &&
        !(typeof entry === "object" && !Array.isArray(entry) && Object.values(entry).every(blank)),
    );
  }, z.array(item).max(max).optional());

const EVENT_TYPES = ["birthday", "private_event", "school_group", "other"] as const;

/** The AI Event Assistant: the Events form's keys (`client/src/components/ai-event-assistant.tsx`). */
export const EventExtractionSchema = z.object({
  extracted: z.preprocess(
    (v) => (v === null || v === undefined ? {} : v),
    z.object({
      title: optText(300),
      event_type: z.preprocess(
        (v) => (blank(v) ? undefined : typeof v === "string" ? v.trim().toLowerCase() : v),
        z.enum(EVENT_TYPES).optional(),
      ),
      event_date: optDate,
      start_time: optTime,
      end_time: optTime,
      child_name: optText(200),
      booking_name: optText(200),
      parent_name: optText(200),
      whatsapp_phone: optText(60),
      num_children: optCount,
      num_adults: optCount,
      program_name: optText(300),
      program_details: optText(4000),
      allergies_notes: optText(4000),
      cake_notes: optText(4000),
      special_requests: optText(4000),
      internal_staff_notes: optText(4000),
      total_value: optAmount,
      prepayment_amount: optAmount,
      prepayment_date: optDate,
      prepayment_method: optText(60),
    }),
  ),
  missing_required: list(z.string().max(100), 40),
  assumptions: list(z.string().max(1000), 40),
  suggested_branch_id: optText(100).describe(
    "the id of one of the branches listed at the end of this prompt, only when the notes name that branch",
  ),
});
export type EventExtraction = z.infer<typeof EventExtractionSchema>;

export type ReadOutcome<T> = { ok: true; value: T } | { ok: false; issues: string[] };

/**
 * The answer as the schema reads it, or why it cannot be read. The issues name
 * paths and rules only, never a value, so they can be logged.
 */
export function readModelAnswer<T>(text: string, schema: z.ZodType<T, z.ZodTypeDef, unknown>): ReadOutcome<T> {
  const stripped = stripJsonFences(text ?? "");
  let raw: unknown;
  try {
    raw = JSON.parse(stripped);
  } catch {
    // A sentence before or after the object: the object alone, once.
    const start = stripped.indexOf("{");
    const end = stripped.lastIndexOf("}");
    if (start < 0 || end <= start) return { ok: false, issues: ["not JSON"] };
    try {
      raw = JSON.parse(stripped.slice(start, end + 1));
    } catch {
      return { ok: false, issues: ["not JSON"] };
    }
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, issues: ["not a JSON object"] };
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      issues: parsed.error.issues.slice(0, 10).map((i) => `${i.path.join(".") || "(root)"}: ${i.code}`),
    };
  }
  return { ok: true, value: parsed.data };
}

// --- Running a helper ------------------------------------------------------------------

export type AiFailReason = "not_configured" | "quota" | "model_error" | "unreadable";

export const AI_FILL_MESSAGES: Record<AiFailReason, string> = {
  not_configured: "AI is not available on this server. Ask the system administrator.",
  quota: "AI service quota exceeded. Please try again later.",
  model_error: "The AI service did not answer, so nothing was filled in. Try again in a moment, or fill the form by hand.",
  unreadable: "The AI's answer could not be read, so nothing was filled in. Try again, or fill the form by hand.",
};

const STATUS: Record<AiFailReason, number> = { not_configured: 503, quota: 429, model_error: 502, unreadable: 502 };

export interface AiDeps {
  /** Whether this server holds an AI key at all. */
  configured: () => boolean;
  /** One system+user round trip returning the answer text (`aiComplete`). */
  complete: (opts: AiCompleteOptions) => Promise<string>;
}

/** What a run tells the log and the activity row: sizes, sources and the outcome; never the text. */
export interface AiRunFacts {
  helper: "event_extraction";
  model: string | null;
  inputChars: number;
  answerChars: number;
  outcome: "filled" | AiFailReason;
  issues: string[];
  /** SCRUM-903: how many times the model was asked (2 when a run that may retry once did). */
  attempts?: number;
}

export type AiRun<T> =
  | { ok: true; value: T; facts: AiRunFacts }
  | { ok: false; status: number; reason: AiFailReason; message: string; facts: AiRunFacts };

const errorStatus = (error: unknown): number | null => {
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status === "number" ? status : null;
};

function failureOf(error: unknown): AiFailReason {
  const status = errorStatus(error);
  const message = (error as { message?: unknown } | null)?.message;
  if (status === 401 || status === 403 || (typeof message === "string" && message.includes("API key"))) return "not_configured";
  if (status === 429 || (error as { code?: unknown } | null)?.code === "insufficient_quota") return "quota";
  return "model_error";
}

/**
 * One run of the event assistant: the built-in instruction, the app's model, and the answer
 * read through `schema`. Never throws for a model problem.
 */
export async function runAiHelper<T>(
  deps: AiDeps,
  input: {
    schema: z.ZodType<T, z.ZodTypeDef, unknown>;
    /** Appended to the system prompt after the advice, the output format and the required fields (the branch list). */
    systemExtra?: string;
    user: string;
    inputChars: number;
  },
): Promise<AiRun<T>> {
  const facts: AiRunFacts = {
    helper: "event_extraction",
    model: null,
    inputChars: input.inputChars,
    answerChars: 0,
    outcome: "not_configured",
    issues: [],
  };
  const fail = (reason: AiFailReason): AiRun<T> => {
    facts.outcome = reason;
    return { ok: false, status: STATUS[reason], reason, message: AI_FILL_MESSAGES[reason], facts };
  };
  if (!deps.configured()) return fail("not_configured");

  const system =
    BUILT_IN_EVENT_EXTRACTION_ADVICE +
    "\n\n" +
    BUILT_IN_EVENT_EXTRACTION_OUTPUT_FORMAT +
    requiredFieldsBlock(input.schema) +
    (input.systemExtra ?? "") +
    "\n\nReturn ONLY a valid JSON object, with no markdown fences or commentary.";

  let answer: string;
  facts.model = DEFAULT_AI_MODEL;
  try {
    // No temperature: the app's default model takes none, and the answer is read
    // by the schema, not trusted for its sampling.
    answer = await deps.complete({ model: DEFAULT_AI_MODEL, system, user: input.user, maxTokens: 16_000 });
  } catch (error) {
    return fail(failureOf(error));
  }

  facts.answerChars = answer?.length ?? 0;
  if (!answer || !answer.trim()) return fail("unreadable");
  const read = readModelAnswer(answer, input.schema);
  if (!read.ok) {
    facts.issues = read.issues;
    return fail("unreadable");
  }
  facts.outcome = "filled";
  return { ok: true, value: read.value, facts };
}

/** The log line of a run: sizes, sources and outcome. */
export function runLogFields(facts: AiRunFacts): Record<string, unknown> {
  return {
    helper: facts.helper,
    model: facts.model,
    inputChars: facts.inputChars,
    answerChars: facts.answerChars,
    outcome: facts.outcome,
    issues: facts.issues,
  };
}

/**
 * SCRUM-660: whether the form's "Final Message to Parent" is empty, so Create BEO's AI Fill
 * may put the team's confirmation there, word for word. Once a person has put one there it
 * stays theirs.
 */
export function finalMessageEmpty(existingData: unknown): boolean {
  const formEvent = existingData && typeof existingData === "object" ? (existingData as Record<string, unknown>).event : undefined;
  const held = formEvent && typeof formEvent === "object" ? (formEvent as Record<string, unknown>).internalStaffNotes : undefined;
  return typeof held !== "string" || held.trim() === "";
}

/** The longest text a person may paste, or the inbox may hand over, for one run. */
export const AI_TEXT_MAX = 20_000;

// --- Today, for the BEO fill (SCRUM-814) ----------------------------------------------

/** The parks' zone, when a park names none (or an unknown one): every branch is in Bangkok today. */
export const DEFAULT_PARK_TIME_ZONE = "Asia/Bangkok";

/** The park a fill is for: its name and its zone. */
export interface ParkPlace {
  name: string | null;
  timeZone: string;
}

/** The park's own calendar day, clock and weekday at `now`, read field by field (no locale's pattern). */
export function parkClockAt(now: Date, timeZone: string): { date: string; time: string; weekday: string; timeZone: string } {
  const read = (zone: string) => {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      calendar: "gregory",
      numberingSystem: "latn",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
      weekday: "long",
    }).formatToParts(now);
    const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? "";
    return {
      date: `${get("year").padStart(4, "0")}-${get("month").padStart(2, "0")}-${get("day").padStart(2, "0")}`,
      time: `${get("hour").padStart(2, "0")}:${get("minute").padStart(2, "0")}`,
      weekday: get("weekday"),
      timeZone: zone,
    };
  };
  try {
    return read(timeZone);
  } catch {
    // A zone this runtime does not know: the parks' own.
    return read(DEFAULT_PARK_TIME_ZONE);
  }
}

/**
 * Today at the park, as a BEO fill is told it ("2026-12-04 (Friday), 14:30 local time"), so a
 * year-less or relative date ("9 ноября", "next Saturday") is read against the park's day.
 * Without it the model guessed the year (a deposit of "9 ноября" read as 2025).
 */
export function beoTodayOf(place: ParkPlace, now: Date): string {
  const clock = parkClockAt(now, place.timeZone);
  return `${clock.date} (${clock.weekday}), ${clock.time} local time`;
}

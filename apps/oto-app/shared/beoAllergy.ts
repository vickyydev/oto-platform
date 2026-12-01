/**
 * SCRUM-1093 (BEO redesign story A, A5; BUILD_PLAN.md 2.3, D8): THE PARTY'S
 * ONE ALLERGIES VALUE.
 *
 * Allergies have one home, the party's `allergies_notes` (the Allergies box:
 * the Food & Drinks window, the Day-of view, and AI approval once story G
 * moves it there). Until story K moves the older places into it, a party can
 * still hold an allergy in two more places, and every reader must see them:
 *
 *   - the Day-of view's "Dietary Notes" box (`beo_kitchen_plans.dietary_notes`);
 *   - the "Allergy: …" lines AI Fill writes into Special Requests
 *     (`client/src/lib/beo-ai-review.ts`, `requestLineText`).
 *
 * `beoAllergyOf` joins the three into the one value the record's header, the
 * kitchen print and the Day-of view read, in that order of places, each line
 * once (case, spacing and an "Allergy:" in front aside). Nothing here ever
 * says the party is clear of allergies: with nothing recorded the state is
 * `none_recorded` and the words are "No allergy recorded. Ask the family."
 * The text is only ever words staff or the family wrote.
 */

export const BEO_ALLERGY_SOURCES = ["allergies", "day_of_dietary_notes", "special_requests"] as const;
export type BeoAllergySource = (typeof BEO_ALLERGY_SOURCES)[number];

export type BeoAllergyState = "recorded" | "none_recorded";

export interface BeoAllergy {
  /** Every allergy line recorded, one per line, or null when none is. */
  text: string | null;
  /** Where each part of the text was written, in the order the text joins them. */
  sources: { source: BeoAllergySource; text: string }[];
  state: BeoAllergyState;
}

/** What a reader shows when no allergy is recorded (BUILD_PLAN.md 4.6): never "all clear". */
export const NO_ALLERGY_RECORDED = "No allergy recorded. Ask the family.";

/** A Special Requests line that names an allergy, as AI Fill writes it ("Allergy: no nuts"). */
const ALLERGY_LINE = /^\s*allerg(?:y|ies)\s*:\s*/i;

const linesOf = (value: unknown): string[] =>
  typeof value === "string" ? value.split(/\r?\n/).map((line) => line.trim()).filter((line) => line.length > 0) : [];

/** The same allergy, whatever its case, spacing or "Allergy:" in front. */
const sameKey = (line: string): string => line.replace(ALLERGY_LINE, "").normalize("NFC").toLowerCase().replace(/\s+/g, " ").trim();

/** The allergy lines of Special Requests, their "Allergy:" taken off. */
export function allergyLinesOfRequests(specialRequests: unknown): string[] {
  return linesOf(specialRequests)
    .filter((line) => ALLERGY_LINE.test(line))
    .map((line) => line.replace(ALLERGY_LINE, "").trim())
    .filter((line) => line.length > 0);
}

/** The party's one Allergies value, from the box, the Day-of view's dietary notes and Special Requests. */
export function beoAllergyOf(party: { allergiesNotes?: unknown; dietaryNotes?: unknown; specialRequests?: unknown }): BeoAllergy {
  const places: [BeoAllergySource, string[]][] = [
    ["allergies", linesOf(party.allergiesNotes)],
    ["day_of_dietary_notes", linesOf(party.dietaryNotes)],
    ["special_requests", allergyLinesOfRequests(party.specialRequests)],
  ];
  const seen = new Set<string>();
  const lines: string[] = [];
  const sources: BeoAllergy["sources"] = [];
  for (const [source, held] of places) {
    if (held.length === 0) continue;
    sources.push({ source, text: held.join("\n") });
    for (const line of held) {
      const key = sameKey(line);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      lines.push(line);
    }
  }
  return lines.length > 0 ? { text: lines.join("\n"), sources, state: "recorded" } : { text: null, sources: [], state: "none_recorded" };
}

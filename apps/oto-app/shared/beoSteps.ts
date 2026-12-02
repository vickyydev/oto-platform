/**
 * SCRUM-1101 (BEO redesign story I; BUILD_PLAN.md 4.7, R2): THE NEW PARTY'S STEPS, the part both
 * the server and the screen read.
 *
 * A party made by New Event or by the inbox's "Book the date" opens in Steps until its Review is
 * finished (`core_events.beo_steps_done_at` empty, R2): Event, Food & Drinks in five parts,
 * Programme, Notes, Review, each step the record's own edit window saving its own part. A person
 * who leaves half way comes back at the first step not yet done: one passed on this device, or one
 * whose part a Save has stored since the party was made (the activity rows, PART_ROUTES.md 9).
 */

/** The four parts a step saves, in the steps' order. */
export const STEP_PARTS = ["event", "food", "programme", "notes"] as const;
export type StepPart = (typeof STEP_PARTS)[number];

/** Food & Drinks' five parts (boards/B-NewParty, BUILD_PLAN.md 4.7). */
export const FOOD_SUBS = ["allergy", "kids", "adults", "barcake", "setup"] as const;
export type FoodSub = (typeof FOOD_SUBS)[number];

/** One step: a part (Food & Drinks with its part), or Review. */
export type StepKey = "event" | `food.${FoodSub}` | "programme" | "notes" | "review";

/** Every step in order, Review last. */
export const STEP_SEQUENCE: readonly StepKey[] = ["event", ...FOOD_SUBS.map((sub) => `food.${sub}` as const), "programme", "notes", "review"];

export const isStepKey = (value: unknown): value is StepKey => typeof value === "string" && (STEP_SEQUENCE as readonly string[]).includes(value);

/** The part a step saves (Review saves none). */
export function partOfStep(step: StepKey): StepPart | null {
  if (step === "review") return null;
  if (step.startsWith("food.")) return "food";
  return step as StepPart;
}

/** Food & Drinks' part a step shows, or null for any other step. */
export function foodSubOf(step: StepKey): FoodSub | null {
  return step.startsWith("food.") ? (step.slice(5) as FoodSub) : null;
}

/** The step before and after this one (null at the ends). */
export function stepBefore(step: StepKey): StepKey | null {
  const i = STEP_SEQUENCE.indexOf(step);
  return i > 0 ? STEP_SEQUENCE[i - 1]! : null;
}
export function stepAfter(step: StepKey): StepKey | null {
  const i = STEP_SEQUENCE.indexOf(step);
  return i >= 0 && i < STEP_SEQUENCE.length - 1 ? STEP_SEQUENCE[i + 1]! : null;
}

/** A part a Save stored counts every step of that part as done (Food & Drinks: its five parts). */
export function stepsOfPart(part: StepPart): StepKey[] {
  return part === "food" ? FOOD_SUBS.map((sub) => `food.${sub}` as const) : [part];
}

/**
 * The steps done: those passed on this device, and the steps of each part a Save stored on the server
 * (from any device) that this device knows nothing of. A part this device holds steps of is read from
 * this device alone: the server says only that a part was saved, not which of Food & Drinks' five parts,
 * so a person who saved its allergy and left comes back at its kids' menu, not past it.
 */
export function stepsDoneOf(passed: Iterable<StepKey>, saved: Iterable<StepPart> = []): Set<StepKey> {
  const done = new Set<StepKey>(passed);
  const here = new Set(done);
  for (const part of saved) {
    const steps = stepsOfPart(part);
    if (steps.some((step) => here.has(step))) continue;
    for (const step of steps) done.add(step);
  }
  return done;
}

/**
 * Where a person comes back to: the step of a part whose typing this device kept unsaved (`held`, the
 * window's device draft: that step offers it back, so a reload never passes it by to Review), else the
 * first step not done (`stepsDoneOf`), Review when every step is. Food & Drinks held: its first part not
 * done, else its first part (its one draft holds all five, and Restore brings all of it back).
 */
export function resumeStepOf(passed: Iterable<StepKey>, saved: Iterable<StepPart> = [], held: Iterable<StepPart> = []): StepKey {
  const done = stepsDoneOf(passed, saved);
  const kept = new Set(held);
  const typed = STEP_PARTS.find((part) => kept.has(part));
  if (typed) {
    const steps = stepsOfPart(typed);
    return steps.find((step) => !done.has(step)) ?? steps[0]!;
  }
  return STEP_SEQUENCE.find((step) => step !== "review" && !done.has(step)) ?? "review";
}

/** The activity rows a step's Save leaves (PART_ROUTES.md 9): a part's Save, the Programme's, the Event's move of the plan. */
export const STEPS_SAVED_ROW_TYPES = ["beo_part_saved", "beo_programme_changed", "beo_plan_moved"] as const;

/** The parts the rows say were saved (`part`, or each of `parts`), in the steps' order; rows of another party are left out. */
export function stepsSavedPartsOf(metas: readonly Record<string, unknown>[], eventId: string): StepPart[] {
  const saved = new Set<StepPart>();
  const isPart = (value: unknown): value is StepPart => typeof value === "string" && (STEP_PARTS as readonly string[]).includes(value);
  for (const meta of metas) {
    if (meta.eventId !== eventId) continue;
    if (isPart(meta.part)) saved.add(meta.part);
    if (Array.isArray(meta.parts)) for (const part of meta.parts) if (isPart(part)) saved.add(part);
  }
  return STEP_PARTS.filter((part) => saved.has(part));
}

/**
 * Whether a party opens in Steps: its steps are open (`beoStepsDoneAt` read and empty: a read from a
 * server before story A, with no word of the steps, is an older party), it is a party with a BEO (a
 * birthday or a private event), and the person changes BEOs (a manager: Steps save as they go).
 * Everyone else opens the record.
 */
export function opensInSteps(beo: { beoStepsDoneAt?: unknown; eventType?: unknown } | null | undefined, canEdit: boolean): boolean {
  if (!beo || !canEdit) return false;
  if (!("beoStepsDoneAt" in beo) || beo.beoStepsDoneAt !== null) return false;
  const type = typeof beo.eventType === "string" && beo.eventType ? beo.eventType : "birthday";
  return type === "birthday" || type === "private_event";
}

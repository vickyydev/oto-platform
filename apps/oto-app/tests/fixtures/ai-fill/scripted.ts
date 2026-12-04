// A BEO fill's reader as a check scripts it (SCRUM-1170).
//
// The routes ask a fill of one dependency, the reader (`AiRouteDeps.fill`): in the app it is the
// engine (one model call, its answer held to the field map by the API, then checked against the
// park's lists: tests/beo-fill-engine.check.ts holds that part). The checks written before the
// engine script the read AFTER that step: their stub answers the `catalogue` section the
// resolver has always read (the package, the set menu and its choices, the menu lines, the
// entertainment, the event's fields, the cake, the deposit, the requests, the timed steps), and
// everything the routes do with a read (the resolver's rules, a question nobody answered, the
// steps put in their place, the review, the approval) is held by them exactly as before.
import type { AiCompleteOptions } from "../../../server/lib/anthropic";
import { FILL_READ_MESSAGES, emptyFillBeyond, type FillReadFacts, type FillReader } from "../../../server/lib/beoFillEngine";

/** What the scripted stubs look for in a call's system text to answer the conversation's read. */
export const SCRIPTED_SYSTEM = "THE CONVERSATION\nTHE PARK'S CATALOGUE";

/**
 * A reader over a stub of before: `complete` is asked with the numbered text as its `user` and
 * answers JSON text holding a `catalogue` section. As the engine does, a read that throws or
 * cannot be read is asked once more, and one that fails twice fills nothing.
 */
export function scriptedFillReader(
  complete: (call: AiCompleteOptions) => Promise<string>,
  options: { configured?: () => boolean } = {},
): FillReader {
  return async (input) => {
    const facts = (outcome: FillReadFacts["outcome"], attempts: number): FillReadFacts => ({
      outcome,
      mode: input.mode,
      model: "scripted",
      attempts,
      ms: 0,
      inputChars: input.inputChars,
    });
    if (options.configured && !options.configured()) {
      return { ok: false, reason: "not_configured", message: FILL_READ_MESSAGES.not_configured, status: 503, facts: facts("not_configured", 0) };
    }
    let last: "model_error" | "unreadable" = "model_error";
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      let text: string;
      try {
        text = await complete({ system: SCRIPTED_SYSTEM, user: `Today is ${input.today}.\n\n${input.text}`, maxTokens: 24_000 });
      } catch {
        last = "model_error";
        continue;
      }
      try {
        const parsed = JSON.parse(text) as { catalogue?: unknown };
        const raw = parsed && typeof parsed === "object" && parsed.catalogue && typeof parsed.catalogue === "object" ? (parsed.catalogue as Record<string, unknown>) : {};
        return { ok: true, raw, beyond: emptyFillBeyond(), facts: facts("filled", attempt) };
      } catch {
        last = "unreadable";
      }
    }
    return { ok: false, reason: last, message: FILL_READ_MESSAGES[last], status: 502, facts: facts(last, 2) };
  };
}

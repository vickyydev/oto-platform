import { foldStepWords } from "@shared/beoTimeline";

/** A timeline row as stored (`beo_timeline_items`) or as Load into Editor would post it. */
export interface TimelineRowWords {
  label: string | null | undefined;
  offsetFromStartMinutes: number;
}

/** The step a row is: its minute from the start and its words, case, spacing and punctuation aside; none without words. */
function stepOf(row: TimelineRowWords): string | null {
  const words = foldStepWords(row.label);
  return words ? `${row.offsetFromStartMinutes} ${words}` : null;
}

/**
 * SCRUM-1092: the steps of an AI Fill answer that Load into Editor may still post. Load into
 * Editor writes the answer's timed steps at once, before the form's Save; run again, it posted
 * every step again. A step is left out when it repeats a stored row (the same minute and the same
 * words: the timeline's own "same step", shared/beoTimeline.ts), an earlier step of the same
 * answer, or says nothing (the editor never stores a step without words either). Anything less
 * than the same step is posted, as before: a step is never dropped on a guess.
 */
export function timelineStepsToPost<T extends TimelineRowWords>(stored: readonly TimelineRowWords[], proposed: readonly T[]): T[] {
  const held = new Set<string>();
  for (const row of stored) {
    const step = stepOf(row);
    if (step) held.add(step);
  }
  const toPost: T[] = [];
  for (const row of proposed) {
    const step = stepOf(row);
    if (!step || held.has(step)) continue;
    held.add(step);
    toPost.push(row);
  }
  return toPost;
}

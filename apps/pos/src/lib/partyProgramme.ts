import type { PartyProgrammeRow } from '@oto/shared';

/**
 * SCRUM-1100 (H3; BUILD_PLAN.md 3.5, R7; decision D36 A) — THE PROGRAMME ON THE
 * PARTY PAGE.
 *
 * The BEO's Activities box is gone: the programme is planned in the BEO as one
 * list, and the HR app's view publishes its rows (each activity not hidden from
 * the timeline: its time, its name, whether an outside company runs it). The
 * party page lists them in the view's order: timed rows by minute, then the
 * rest. None from a platform or a view before it, and none planned, draw
 * nothing: the page reads as it did.
 */

/** Said beside a row an outside company runs (D28): the park does not run it, and it is never charged. */
export const PARTY_PROGRAMME_OUTSIDE = 'Outside company';
/** Said in the time column of a row with no time. */
export const PARTY_PROGRAMME_NO_TIME = 'No time';

export interface PartyProgrammeLine {
  key: string;
  time: string;
  name: string;
  mark: string | null;
}

export function partyProgrammeLinesOf(rows: readonly PartyProgrammeRow[] | null | undefined): PartyProgrammeLine[] {
  if (!Array.isArray(rows)) return [];
  return rows.map((r, i) => ({
    key: r.id || `programme-${i + 1}`,
    time: r.time ?? PARTY_PROGRAMME_NO_TIME,
    name: r.name,
    mark: r.outsideCompany ? PARTY_PROGRAMME_OUTSIDE : null,
  }));
}

/** One line's words in the value column: "ZZ TEST Magician · Outside company". */
export const partyProgrammeWords = (line: PartyProgrammeLine): string => (line.mark ? `${line.name} · ${line.mark}` : line.name);

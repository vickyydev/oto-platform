import { programmeRowLine, type BeoProgramme, type BeoProgrammeRow } from "@shared/beoProgramme";

/**
 * SCRUM-1096 (BEO redesign story D, D5; PART_ROUTES.md 13.6): how the screens beside the record (the
 * Day-of view, the read-only Party Details page, the calendar preview, the side sheet's preview) say a
 * row of the ONE list, and what a tick on it sends. Pure: the Day-of view's check and the readers'
 * check read it without a browser.
 */

/** A row's moment, as a reader shows it first: its words and what the BEO says beside it ("Cake moment: Own cake: Candles"). */
export function programmeMomentOf(row: Pick<BeoProgrammeRow, "label" | "detail">): string {
  return `${row.label}${row.detail ? `: ${row.detail}` : ""}`;
}

/** What follows the moment: the words put on the row, "Outside company", who runs it ("photo zone, free play", "Outside company · ZZ Nok"). */
export function programmeAfterMomentOf(row: Pick<BeoProgrammeRow, "words" | "outsideCompany" | "person">): string {
  return [row.words, row.outsideCompany ? "Outside company" : null, row.person].filter(Boolean).join(" · ");
}

/**
 * The rows with no time a reader of the timeline lists under it, "No time set: …": a typed row on a
 * party with no start. A dish, the bar, the cake, a setup task or an activity with no time is listed
 * in its own block (the print's rule, `beoPdfProgrammeLinesOf`).
 */
export function programmeUntimedLines(programme: Pick<BeoProgramme, "untimed">): string[] {
  return programme.untimed.filter((row) => row.home === "timeline").map(programmeRowLine);
}

/**
 * The calls one press on a row's tick sends (13.6). Ticking (not every part done): each part not done
 * yet; unticking (every part done): each done part. A part stored already ticks through its row, which
 * toggles (`POST …/beo/timeline/:rowId/complete`), so a part already done is never sent with a tick, or
 * a joined row half done would untick it; a part not stored yet through its key (`POST
 * …/beo/timeline/steps/:key/complete`), which stores its row ticked. "Party ends" has no tick.
 */
export function tickPathsOf(eventId: string, row: Pick<BeoProgrammeRow, "ticks">): string[] {
  if (row.ticks.length === 0) return [];
  const ticking = !row.ticks.every((t) => t.isCompleted);
  return row.ticks
    .filter((t) => t.isCompleted !== ticking)
    .map((t) => (t.rowId
      ? `/api/events/${eventId}/beo/timeline/${t.rowId}/complete`
      : `/api/events/${eventId}/beo/timeline/steps/${encodeURIComponent(t.key)}/complete`));
}

/** Every part of the row done (a row with no tick is never done). */
export const programmeRowDone = (row: Pick<BeoProgrammeRow, "ticks">): boolean => row.ticks.length > 0 && row.ticks.every((t) => t.isCompleted);

import { useQuery } from "@tanstack/react-query";
import { ListOrdered } from "lucide-react";
import type { BeoProgramme } from "@shared/beoProgramme";
import { queryClient } from "@/lib/queryClient";
import { programmeReadKey } from "./record/RecordContext";
import { isProgramme } from "./record/programmeRead";
import { programmeAfterMomentOf, programmeMomentOf, programmeUntimedLines } from "./programmeLines";

export { programmeAfterMomentOf, programmeMomentOf, programmeRowDone, programmeUntimedLines, tickPathsOf } from "./programmeLines";

/**
 * SCRUM-1096 (BEO redesign story D, D5; BUILD_PLAN.md 2.2, 4.8, D22, D36; PART_ROUTES.md 13.6):
 * THE ONE LIST, AS EVERY SCREEN BESIDE THE RECORD READS IT.
 *
 * The Day-of view, the read-only Party Details page, the calendar preview and the side-sheet
 * editor's preview read the party's programme from `GET /api/events/:eventId/beo/programme`
 * (shared/beoProgramme.ts), the list the record's Programme part and the Staff BEO read: each
 * moment once, food and drinks at one minute one row, "Party ends" from the end time, the words a
 * manager put on a row, an outside company's activity marked. They no longer read the timeline of
 * before (`GET …/beo/timeline/built`, `buildBeoTimeline`). The key is the record's own
 * (`programmeReadKey`), under the BEO's prefix: a Programme Save, any part's Save and a tick on the
 * Day-of view (each invalidates `["/api/events", id, "beo"]`) read it again.
 */

/** `GET …/beo/programme` as answered (13.1). */
export interface ProgrammeAnswer {
  version?: string;
  partVersions?: Record<string, string>;
  programme?: unknown;
}

export function useProgrammeList(eventId: string, options: { refetchInterval?: number; enabled?: boolean } = {}) {
  const query = useQuery<ProgrammeAnswer>({
    queryKey: programmeReadKey(eventId),
    enabled: !!eventId && options.enabled !== false,
    retry: false,
    ...(options.refetchInterval ? { refetchInterval: options.refetchInterval } : {}),
  });
  const programme = isProgramme(query.data?.programme) ? query.data.programme : null;
  return { programme, isLoading: query.isLoading, isError: query.isError };
}

/** Every screen beside the record that wrote to the timeline reads the one list again (its key is not under the timeline's). */
export function invalidateProgrammeList(eventId: string): Promise<void> {
  return queryClient.invalidateQueries({ queryKey: programmeReadKey(eventId) });
}

/**
 * The programme read-only: each row's time and its one line ("Guests arrive · photo zone, free play",
 * "Magician · Outside company · ZZ Nok"), then a typed row with no time. The dishes and drinks are the
 * Kitchen's and the Bar's.
 */
export function BeoProgrammeList({ programme, testId = "programme-list" }: { programme: BeoProgramme | null | undefined; testId?: string }) {
  const rows = programme?.rows ?? [];
  const untimed = programme ? programmeUntimedLines(programme) : [];
  if (rows.length === 0 && untimed.length === 0) {
    return <p className="text-sm text-muted-foreground" data-testid={`${testId}-empty`}>No timed steps yet.</p>;
  }
  return (
    <div className="space-y-1" data-testid={testId}>
      {rows.map((row) => {
        const after = programmeAfterMomentOf(row);
        return (
          <div key={row.key} className="flex items-start gap-3 py-1" data-testid={`${testId}-step`} data-key={row.key}>
            <span className="text-sm font-mono font-medium text-primary w-16 shrink-0">{row.time}</span>
            <span className="text-sm flex-1 min-w-0">
              {programmeMomentOf(row)}
              {after && <span className="text-muted-foreground"> · {after}</span>}
            </span>
          </div>
        );
      })}
      {untimed.length > 0 && (
        <p className="text-xs text-muted-foreground pt-1" data-testid={`${testId}-untimed`}>
          No time set: {untimed.join("; ")}
        </p>
      )}
    </div>
  );
}

/**
 * The calendar preview's programme (BUILD_PLAN.md 4.8, D36 A, the operations lead's B42): the party's
 * rows in time order, in place of the Activities text. Read when the preview opens; nothing is shown
 * for a party with nothing planned, or when the list cannot be read.
 */
export function BeoPreviewProgramme({ eventId }: { eventId: string }) {
  const { programme } = useProgrammeList(eventId);
  const rows = programme?.rows ?? [];
  if (rows.length === 0) return null;
  return (
    <div className="flex items-start gap-2 text-sm" data-testid="preview-programme">
      <ListOrdered className="h-4 w-4 text-muted-foreground flex-shrink-0 mt-0.5" aria-hidden="true" />
      <div className="min-w-0 flex-1 space-y-0.5" role="list" aria-label="Programme, in time order">
        {rows.map((row) => {
          const after = programmeAfterMomentOf(row);
          return (
            <div key={row.key} role="listitem" className="flex gap-2" data-testid="preview-programme-row" data-time={row.time ?? ""}>
              <span className="font-mono tabular-nums text-muted-foreground w-11 shrink-0">{row.time}</span>
              <span className="min-w-0">
                <span data-moment>{programmeMomentOf(row)}</span>
                {after && <span className="text-muted-foreground"> · {after}</span>}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

import { useRecord } from "../RecordContext";
import { PartWindow } from "./PartWindow";
import { usePartWindow } from "./usePartWindow";
import { renameBodyOf, renameRefusalOf, type RenameDraft } from "./eventWindowModel";
import type { RecordWindowProps } from ".";

/**
 * SCRUM-1095 (BEO redesign story C; BUILD_PLAN.md R8, MINIMAL_BRIEF.md 2.7, PART_ROUTES.md 14.4:
 * "More gains Rename, Change park, Archive…"): RENAME, from the record's More.
 *
 * The party's name is the Event part's (`event.title`, PART_ROUTES.md 4), so Rename is a small
 * window on the same frame that saves it through the Event part's own route, with the Event part's
 * version: a name changed meanwhile is refused "Changed by … at …" like every window, never written
 * over. Its device draft has a name of its own ("rename"), so it is never offered to the Event
 * window, nor the Event window's to it.
 */
export function RenameWindow({ onClose }: RecordWindowProps) {
  const { eventId } = useRecord();
  const c = usePartWindow<RenameDraft>({
    part: "event",
    draftName: "rename",
    seedOf: (b) => ({ title: typeof b.title === "string" ? b.title : "" }),
    path: `/api/events/${encodeURIComponent(eventId)}/beo/parts/event`,
    refusalOf: renameRefusalOf,
    bodyOf: renameBodyOf,
    savedWords: "Saved.",
    fieldWords: () => "the party's name",
    onClose,
  });
  return (
    <PartWindow controller={c} title="Rename" hint="The calendar, the BEO and the prints show this name." width={640} size="small" testId="beo-window-rename">
      <div className="br-fld">
        <label className="br-lb" htmlFor="rw-title">
          <span>The party&apos;s name</span>
        </label>
        <input id="rw-title" className="br-in" value={c.draft.title} onChange={(e) => c.update({ title: e.target.value })} data-testid="rw-title" />
      </div>
    </PartWindow>
  );
}

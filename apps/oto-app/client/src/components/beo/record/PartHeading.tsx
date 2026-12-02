import type { ReactNode } from "react";
import { Pencil } from "lucide-react";
import { useRecord } from "./RecordContext";
import { RECORD_PART_INFO, type RecordPart } from "./recordModel";
import { partBandStyle } from "./recordTones";

/**
 * SCRUM-1094: a part's heading row (MINIMAL_BRIEF.md 2.10): the 8 px dot, the title, then the
 * way in. Event, Food & Drinks, Programme and Notes carry the outline "Edit" button, which calls
 * the record's `edit(part)` (today's side sheet in story B; the part's window from story C).
 * Money and Family links are read-only parts: no Edit; `aside` holds their quiet words.
 *
 * On a phone the part's page has its own header (back, dot, title: PhoneRecord.tsx), so the
 * heading draws nothing there; on the read-only Party Details page (B7) it has no Edit.
 *
 * SCRUM-1116: the heading is a light band in the part's own colour with its dot's colour as the
 * left edge (recordTones.ts); Family links, with no dot, a quiet one.
 */
export function PartHeading({ part, aside }: { part: RecordPart; aside?: ReactNode }) {
  const { canEdit, edit, layout, mode } = useRecord();
  if (mode === "record" && layout === "phone") return null;
  const info = RECORD_PART_INFO[part];
  const editable = info.marked && canEdit && mode === "record";
  // SCRUM-1101 (story I, boards/B-NewParty "Review"): on a new party's Review each part has a Change
  // link, which goes back to that part's step (and from there "Back to Review").
  const changeable = info.marked && canEdit && mode === "steps";
  return (
    <div className="br-part-head br-part-band" style={partBandStyle(info.dot)}>
      {info.dot ? <span aria-hidden="true" className="br-part-dot" style={{ background: info.dot }} /> : null}
      <h2 className="br-h2" style={aside ? { flex: "none" } : undefined} id={`beo-part-title-${part}`}>
        {info.label}
      </h2>
      {aside ? <span className="br-mu" style={{ flex: 1 }}>{aside}</span> : null}
      {changeable ? (
        <button type="button" className="br-tb br-change" onClick={() => edit(part)} aria-label={`Change ${info.spoken}`} data-testid={`beo-steps-change-${part}`}>
          Change
        </button>
      ) : null}
      {editable ? (
        <button type="button" className="br-ob" onClick={() => edit(part)} aria-label={`Edit ${info.spoken}`} data-testid={`beo-record-edit-${part}`}>
          <Pencil size={16} strokeWidth={1.75} aria-hidden="true" className="br-icon" />
          <span>Edit</span>
        </button>
      ) : null}
    </div>
  );
}

import { PartHeading } from "../PartHeading";
import { useRecord } from "../RecordContext";
import { notesPaneOf, type PaneRead } from "../paneModel";
import { OlderBoxes, ReadRows } from "./parts";

/**
 * SCRUM-1094 (B4; BUILD_PLAN.md 4.3, D5, boards/C-Overview "NOTES (read)"): the Notes part,
 * read-only. Requests and notes for the team (printed on the Staff BEO); Reminders (not billed);
 * the Final message to the family (not printed); each with a grey line saying who reads it. An
 * older party's POS notes and cake notes show under "From older boxes", only when present. The
 * notes are one of the two things a phone changes (D3): its page ends with "Edit the notes".
 */
export function NotesPane() {
  const { beo, layout, mode, canEdit, edit } = useRecord();
  const pane = notesPaneOf(beo as PaneRead);
  return (
    <>
      <PartHeading part="notes" />
      <ReadRows rows={pane.rows} testId="beo-record-notes-rows" />
      {pane.older.length > 0 ? (
        <OlderBoxes testId="beo-record-notes-older">
          <ReadRows rows={pane.older} testId="beo-record-notes-older-rows" />
        </OlderBoxes>
      ) : null}
      {mode === "record" && layout === "phone" && canEdit ? (
        <div className="br-actions" style={{ marginTop: 16 }}>
          <button type="button" className="br-tb" onClick={() => edit("notes")} data-testid="beo-record-notes-edit-phone">Edit the notes</button>
        </div>
      ) : null}
    </>
  );
}

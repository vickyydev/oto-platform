import type { ReactNode } from "react";
import { useRecord } from "../RecordContext";
import { notesPaneOf, type PaneRead } from "../paneModel";
import { OlderBoxes, ReadRows } from "../panes/parts";
import { PartWindow } from "./PartWindow";
import { usePartWindow } from "./usePartWindow";
import { NOTES_FIELD_WORDS, NOTE_AMOUNT_WORDS, noteHoldsAmount, notesBodyOf, notesDraftOf, notesRefusalOf, type NotesDraft } from "./notesWindowModel";
import type { RecordWindowProps } from ".";

/**
 * SCRUM-1095 (BEO redesign story C, C3; BUILD_PLAN.md 4.4 "Notes", D5, D3, B27/R-10; boards/
 * C-Overview "NOTES window: each box says who reads it", C-Tablet, C-TabletUpright, C-Phone
 * "Edit the notes"): THE NOTES WINDOW.
 *
 * Three boxes, each with a grey line saying who reads it (D5): Requests and notes for the team
 * ("Printed on the Staff BEO"), Reminders, not billed ("For the team. Nothing here goes on the POS
 * bill"; one a line), the Final message to the family ("For the family. Not printed"). An amount
 * typed into the notes for the team is said to wait for the owner (B27/R-10), as every Notes board
 * draws it; nothing is refused for it. An older party's POS notes and cake notes are shown under
 * "From older boxes", read-only, as the part shows them.
 *
 * 640 wide on a wide screen, centred at 720 on a tablet (`small`), and on a phone the one sheet the
 * phone changes besides the allergy (D3), titled "Edit the notes". One Save (usePartWindow.ts):
 * only the Notes part, with its version and the boxes that changed (notesWindowModel.ts).
 */

function Box({ label, sub, htmlFor, children }: { label: string; sub: string; htmlFor: string; children: ReactNode }) {
  return (
    <div className="br-fld">
      <label className="br-lb" htmlFor={htmlFor}>
        <span>{label}</span>
      </label>
      {children}
      <span className="br-mu">{sub}</span>
    </div>
  );
}

export function NotesWindow({ onClose }: RecordWindowProps) {
  const { eventId, beo, layout } = useRecord();
  const phone = layout === "phone";
  const c = usePartWindow<NotesDraft>({
    part: "notes",
    seedOf: (b) => notesDraftOf(b as PaneRead),
    path: `/api/events/${encodeURIComponent(eventId)}/beo/parts/notes`,
    refusalOf: notesRefusalOf,
    bodyOf: ({ draft, seed, versions }) => notesBodyOf({ draft, seed, versions }),
    savedWords: "Saved.",
    fieldWords: (key) => NOTES_FIELD_WORDS[key] ?? key,
    onClose,
  });
  const { draft, update } = c;
  const older = notesPaneOf(beo as PaneRead).older;

  return (
    <PartWindow controller={c} title={phone ? "Edit the notes" : "Edit Notes"} hint={null} width={640} size="small">
      <div className="br-win-col br-nw" data-testid="beo-window-notes-fields">
        <div className="br-fld">
          <Box label="Requests and notes for the team" sub="Printed on the Staff BEO" htmlFor="nw-requests">
            <textarea
              id="nw-requests"
              className="br-ta"
              value={draft.requests}
              placeholder="Anything the team should know"
              onChange={(e) => update({ requests: e.target.value })}
              data-testid="nw-requests"
            />
          </Box>
          {noteHoldsAmount(draft.requests) ? (
            <div role="status" className="br-nw-amount" data-testid="nw-amount">
              <span className="br-dot" aria-hidden="true" />
              <span>{NOTE_AMOUNT_WORDS}</span>
            </div>
          ) : null}
        </div>
        <Box label="Reminders (not billed)" sub="For the team. Nothing here goes on the POS bill" htmlFor="nw-reminders">
          <textarea
            id="nw-reminders"
            className="br-ta"
            value={draft.reminders}
            placeholder="Anything to remember on the day"
            onChange={(e) => update({ reminders: e.target.value })}
            data-testid="nw-reminders"
          />
        </Box>
        <Box label="Final message to the family" sub="For the family. Not printed" htmlFor="nw-final">
          <textarea
            id="nw-final"
            className="br-ta"
            value={draft.finalMessage}
            placeholder="A thank-you or a reminder for the family"
            onChange={(e) => update({ finalMessage: e.target.value })}
            data-testid="nw-final"
          />
        </Box>
        {older.length > 0 ? (
          <OlderBoxes testId="nw-older">
            <ReadRows rows={older} testId="nw-older-rows" />
          </OlderBoxes>
        ) : null}
      </div>
    </PartWindow>
  );
}

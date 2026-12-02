import { OctagonAlert } from "lucide-react";
import type { RecordPart, SummaryCell } from "./recordModel";
import type { RecordLayout } from "./useRecordLayout";

/**
 * SCRUM-1094 (B3, B6; BUILD_PLAN.md 4.2, MINIMAL_BRIEF.md 3.C): the five key facts on top of the
 * record, each a button that shows its part: When · Guests · Allergy · Deposit · Still to pay.
 * The Allergy cell is the record's one compact allergy mention (2.13): red words on its pale red
 * when one is recorded (red words alone on a tablet, boards/C-Tablet), grey on the subtle fill
 * when none is ("Not recorded · Ask the family"), never green and never "all clear". The money
 * cells are the POS's figures (D31). An upright tablet writes each fact on two short lines
 * (boards/C-TabletUpright: "Sat 12 Dec" / "14:00–17:00 · 3 h").
 */
export function SummaryBar({ cells, onGo, layout = "wide" }: { cells: readonly SummaryCell[]; onGo: (part: RecordPart) => void; layout?: RecordLayout }) {
  const shown = (cell: SummaryCell) => (layout === "upright" && cell.upright ? cell.upright : { value: cell.value, sub: cell.sub });
  return (
    <div role="group" aria-label="Key facts" className="br-sum" data-testid="beo-record-summary">
      {cells.map((cell) =>
        cell.id === "allergy" ? (
          <button key={cell.id} type="button" className="br-cell br-cell-allergy" onClick={() => onGo(cell.part)} aria-label={cell.aria} data-testid="beo-record-cell-allergy" data-state={cell.allergyState}>
            <span className={`br-cell-allergy-inner ${cell.allergyState === "recorded" ? "br-recorded" : "br-none"}`}>
              <span className="br-cell-label">
                <OctagonAlert size={16} strokeWidth={1.75} aria-hidden="true" className="br-allergy-icon" style={{ flex: "none" }} />
                <span>{cell.label}</span>
              </span>
              <span className="br-cell-value">{cell.value}</span>
              <span className="br-cell-sub">{cell.sub}</span>
            </span>
          </button>
        ) : (
          <button key={cell.id} type="button" className="br-cell" onClick={() => onGo(cell.part)} aria-label={cell.aria} data-testid={`beo-record-cell-${cell.id}`}>
            <span className="br-cell-label">{cell.label}</span>
            <span className="br-cell-value">{shown(cell).value}</span>
            <span className="br-cell-sub">{shown(cell).sub}</span>
          </button>
        ),
      )}
    </div>
  );
}

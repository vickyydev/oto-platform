import { CalendarClock, OctagonAlert, Receipt, Users, Wallet, type LucideIcon } from "lucide-react";
import type { RecordPart, SummaryCell, SummaryCellId } from "./recordModel";
import { toneClass } from "./recordTones";
import type { RecordLayout } from "./useRecordLayout";

/**
 * SCRUM-1094 (B3, B6; BUILD_PLAN.md 4.2, MINIMAL_BRIEF.md 3.C): the five key facts on top of the
 * record, each a button that shows its part: When · Guests · Allergy · Deposit · Still to pay.
 * The Allergy cell is the record's one compact allergy mention (2.13): red words on its pale red
 * when one is recorded, never green and never "all clear". The money cells are the POS's figures
 * (D31). An upright tablet writes each fact on two short lines (boards/C-TabletUpright: "Sat 12
 * Dec" / "14:00–17:00 · 3 h").
 *
 * SCRUM-1116: each fact is a light tile in its tone (the cell's `tone`, recordModel.ts) with a
 * small icon by its label: When and Guests calm, Allergy red when recorded and amber when none is
 * ("Not recorded · Ask the family"), Deposit and Still to pay green settled, amber waiting, grey
 * with no figure. A money cell with no figure says it shorter on a tablet too, so it is never cut.
 */
export const SUMMARY_ICONS: Readonly<Record<SummaryCellId, LucideIcon>> = {
  when: CalendarClock,
  guests: Users,
  allergy: OctagonAlert,
  deposit: Wallet,
  still: Receipt,
};

/** A key fact's tile: its icon and label, its value, its sub-line (the phone's overview draws the same). */
export function SummaryTile({ cell, shown }: { cell: SummaryCell; shown: { value: string; sub: string } }) {
  const Icon = SUMMARY_ICONS[cell.id];
  return (
    <span className={`br-cell-tile ${toneClass(cell.tone)}`}>
      <span className="br-cell-label">
        <Icon size={14} strokeWidth={2} aria-hidden="true" className="br-cell-icon" />
        <span>{cell.label}</span>
      </span>
      <span className="br-cell-value">{shown.value}</span>
      <span className="br-cell-sub">{shown.sub}</span>
    </span>
  );
}

export function SummaryBar({ cells, onGo, layout = "wide" }: { cells: readonly SummaryCell[]; onGo: (part: RecordPart) => void; layout?: RecordLayout }) {
  // On a landscape tablet the two money cells are the narrow columns: they take their short lines too.
  const shown = (cell: SummaryCell) =>
    layout === "tablet" && cell.part === "money" && cell.upright ? cell.upright : layout === "upright" && cell.upright ? cell.upright : { value: cell.value, sub: cell.sub };
  return (
    <div role="group" aria-label="Key facts" className="br-sum" data-testid="beo-record-summary">
      {cells.map((cell) => (
        <button
          key={cell.id}
          type="button"
          className={`br-cell br-cell-tiled${cell.id === "allergy" ? " br-cell-allergy" : ""}`}
          onClick={() => onGo(cell.part)}
          aria-label={cell.aria}
          data-testid={`beo-record-cell-${cell.id}`}
          data-tone={cell.tone}
          data-state={cell.id === "allergy" ? cell.allergyState : undefined}
        >
          <SummaryTile cell={cell} shown={shown(cell)} />
        </button>
      ))}
    </div>
  );
}

import { Fragment, type ComponentType } from "react";
import { Check, ChevronLeft, ChevronRight, X } from "lucide-react";
import { useRecord } from "./RecordContext";
import { MoreMenu, type MoreItem } from "./RecordHeader";
import { RecordPane } from "./panes";
import { AllergyLineView } from "./panes/parts";
import { allergyLineOf } from "./paneModel";
import {
  RECORD_PART_GROUPS,
  RECORD_PART_INFO,
  markerSpoken,
  markerWords,
  type PartMarker,
  type RecordHeaderWords,
  type RecordPart,
  type SummaryCell,
} from "./recordModel";

/**
 * SCRUM-1094 (B6; BUILD_PLAN.md 4.4 "On a phone (D3 A)", boards/C-Phone): THE RECORD ON A PHONE.
 *
 * Not the tablet frame narrowed: its own overview page and one page per part.
 *   - The overview: × and the party's name, More; when, and the status line; four key facts two
 *     a row (When, Guests, Deposit, Still to pay: the POS's figures, D31); the allergy as a line
 *     (the phone's one compact allergy mention, in place of the summary bar's cell; never "all
 *     clear", D8) with its way in; the phone rule in one sentence; the parts as a list, one
 *     marker each, Money and Family links after a rule.
 *   - A part's page: ‹ back to the overview, the part's dot and title (Notes: "Edit"), then the
 *     part's read-only pane as on a tablet, in one column. Event, the menus, the programme and
 *     money say they are changed on a tablet or computer (D3); the notes and the allergy carry
 *     their way in, which calls `edit(part)` like every Edit of the record (today's side sheet in
 *     story B; story C's phone windows from then on).
 */
export function PhoneRecord({
  words,
  cells,
  markers,
  moreItems,
  dirty,
  view,
  onView,
  onClose,
  panes,
}: {
  words: RecordHeaderWords;
  cells: readonly SummaryCell[];
  markers: Readonly<Record<RecordPart, PartMarker>>;
  moreItems: readonly MoreItem[];
  dirty: boolean;
  /** The overview ("home") or one part's page. */
  view: RecordPart | "home";
  onView: (view: RecordPart | "home") => void;
  onClose: () => void;
  panes?: Partial<Record<RecordPart, ComponentType>>;
}) {
  const { beo, attention, canEdit, edit } = useRecord();

  if (view !== "home") {
    const info = RECORD_PART_INFO[view];
    return (
      <div className="br-ph" data-testid="beo-record-phone-part" data-part={view}>
        <div className="br-ph-bar br-ph-part">
          <button type="button" className="br-ib" onClick={() => onView("home")} aria-label="Back to the overview" data-testid="beo-record-phone-back">
            <ChevronLeft size={20} strokeWidth={1.75} aria-hidden="true" />
          </button>
          {info.dot ? <span aria-hidden="true" className="br-part-dot" style={{ background: info.dot }} /> : null}
          <h2 className="br-h2" id={`beo-part-title-${view}`}>{info.label}</h2>
          {view === "notes" && canEdit ? (
            <button type="button" className="br-tb" onClick={() => edit("notes")} aria-label="Edit the notes" data-testid="beo-record-edit-notes">
              Edit
            </button>
          ) : null}
        </div>
        <div className="br-ph-scroll">
          <div className="br-ph-body">
            <RecordPane part={view} panes={panes} />
          </div>
        </div>
      </div>
    );
  }

  const status = words.status.filter((item) => item !== words.kind);
  const facts = cells.filter((cell) => cell.id !== "allergy");
  return (
    <div className="br-ph" data-testid="beo-record-phone-home">
      <div className="br-ph-bar">
        <button type="button" className="br-ib" onClick={onClose} aria-label="Close the BEO and go back to the calendar" data-testid="beo-record-close">
          <X size={20} strokeWidth={1.75} aria-hidden="true" />
        </button>
        <h1 className="br-ph-title" data-testid="beo-record-title">{words.title}</h1>
        <MoreMenu items={moreItems} />
      </div>
      <div className="br-ph-scroll">
        <div className="br-ph-intro">
          <p className="br-ph-when" data-testid="beo-record-when">{words.when}</p>
          <p className="br-ph-status" data-testid="beo-record-status">
            {status.join(" · ")}
            {dirty ? (
              <>
                {status.length ? " · " : ""}
                <span style={{ display: "inline-flex", alignItems: "center", gap: 8, fontWeight: 600 }}>
                  <span className="br-dot" aria-hidden="true" />
                  Unsaved changes
                </span>
              </>
            ) : words.saved ? (
              <>
                {status.length ? " · " : ""}
                <span className="br-saved">{words.saved}</span>
              </>
            ) : null}
          </p>
        </div>
        <div role="group" aria-label="Key facts" className="br-ph-facts" data-testid="beo-record-summary">
          {facts.map((cell) => {
            const shown = cell.phone ?? { value: cell.value, sub: cell.sub };
            return (
              <button key={cell.id} type="button" className="br-cell" onClick={() => onView(cell.part)} aria-label={cell.aria} data-testid={`beo-record-cell-${cell.id}`}>
                <span className="br-cell-label">{cell.label}</span>
                <span className="br-cell-value">{shown.value}</span>
                <span className="br-cell-sub">{shown.sub}</span>
              </button>
            );
          })}
        </div>
        <div className="br-ph-block">
          <AllergyLineView
            allergy={allergyLineOf(beo.allergy)}
            attention={attention.some((item) => item.key === "allergy")}
            onEdit={canEdit ? () => edit("food") : undefined}
          />
          <p className="br-mu" style={{ margin: "12px 0 0" }} data-testid="beo-record-phone-rule">
            On a phone you can change the notes and the allergy. Menus and money are changed on a tablet or computer.
          </p>
        </div>
        <nav aria-label="Parts of the BEO" className="br-ph-parts" data-testid="beo-record-parts">
          {RECORD_PART_GROUPS.map((group, index) => (
            <Fragment key={index}>
              {index > 0 ? <div aria-hidden="true" className="br-ph-rule" /> : null}
              {group.map((part) => {
                const info = RECORD_PART_INFO[part];
                const marker = markers[part];
                return (
                  <button key={part} type="button" className="br-ph-row" onClick={() => onView(part)} aria-label={markerSpoken(part, marker)} data-testid={`beo-record-part-${part}`} data-marker={marker.kind}>
                    <span aria-hidden="true" className="br-part-dot" style={{ background: info.dot ?? "transparent" }} />
                    <span>{info.label}</span>
                    <span style={{ flex: 1 }} />
                    {marker.kind === "done" ? <Check size={16} strokeWidth={2} aria-hidden="true" className="br-icon" /> : null}
                    {marker.kind === "open" || marker.kind === "to_check" ? (
                      <span className="br-mark-open" aria-hidden="true">
                        <span className="br-dot" />
                        {markerWords(marker)}
                      </span>
                    ) : null}
                    {marker.kind === "changed" ? <span className="br-mark-quiet" aria-hidden="true">{markerWords(marker)}</span> : null}
                    <ChevronRight size={20} strokeWidth={1.75} aria-hidden="true" className="br-icon" />
                  </button>
                );
              })}
            </Fragment>
          ))}
        </nav>
      </div>
    </div>
  );
}


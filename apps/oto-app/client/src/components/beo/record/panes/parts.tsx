import type { ReactNode } from "react";
import { OctagonAlert, Pencil } from "lucide-react";
import type { AllergyLine, DishRow, ReadRow } from "../paneModel";
import { Chip, StrongTimes } from "../Tone";

/**
 * SCRUM-1094 (B4, B5; MINIMAL_BRIEF.md 2.9, 2.10, 2.13): the building blocks every read-only part
 * draws with, in the record's own look (recordStyles.ts): the attention dot after a label, label
 * rows, dish rows with "× n" on the right, a group title with its muted words, and the allergy
 * line. No card, no shadow; SCRUM-1116's light tints only where the model gives a state its tone
 * (a required value not set, the allergy line), times in strong ink.
 */

/** The 8 px accent dot after a field's label: the field needs attention (a mark, never a block). */
export function AttentionDot() {
  return <span role="img" aria-label="Needs attention" className="br-dot" />;
}

/** Label rows: the label (with the attention dot), the value or "Not set" in muted, the sub-line. */
export function ReadRows({ rows, testId }: { rows: readonly ReadRow[]; testId: string }) {
  return (
    <div className="br-block" data-testid={testId}>
      {rows.map((r) => (
        <div key={r.id} className="br-rr" data-testid={`${testId}-${r.id}`} data-empty={r.empty ? "true" : undefined}>
          <span className="br-rl">
            <span>{r.label}</span>
            {r.attention ? <AttentionDot /> : null}
          </span>
          <div style={{ minWidth: 0 }}>
            <div className={`br-val br-pre${r.empty ? " br-empty" : ""}`}>
              {r.swatch ? <span aria-hidden="true" className="br-swatch" style={{ background: r.swatch }} /> : null}
              {r.tone ? <Chip tone={r.tone}>{r.value}</Chip> : r.strong ? <span className="br-strong">{r.value}</span> : r.value}
              {r.extra ? <span className="br-val-extra">{` · ${r.extra}`}</span> : null}
            </div>
            {r.sub ? <div className="br-mu">{r.sub}</div> : null}
          </div>
        </div>
      ))}
    </div>
  );
}

/** A group title inside a part ("Kids' set menu", then ", served 14:45" in muted). */
export function GroupTitle({ title, extra, attention }: { title: string; extra?: string | null; attention?: boolean }) {
  return (
    <div className="br-group">
      <h3 className="br-h3">{title}</h3>
      {extra ? <span className="br-group-extra"><StrongTimes words={extra} /></span> : null}
      {attention ? <span style={{ marginLeft: 8, display: "inline-flex" }}><AttentionDot /></span> : null}
    </div>
  );
}

/** Dish or drink rows: the name, muted words after it, "× 2" on the right; an extra the POS does not charge says so. */
export function DishRows({ rows, testId, empty }: { rows: readonly DishRow[]; testId: string; empty?: string }) {
  if (rows.length === 0) {
    return empty ? <p className="br-val br-empty" style={{ margin: 0 }} data-testid={`${testId}-empty`}>{empty}</p> : null;
  }
  return (
    <div role="list" data-testid={testId}>
      {rows.map((dish) => (
        <div key={dish.id} role="listitem" className="br-dr" data-testid={`${testId}-row`}>
          <span className="br-dn">
            {dish.name}
            {dish.note ? <span className="br-dish-note">{` · ${dish.note}`}</span> : null}
            {dish.notCharged ? <span className="br-flag">No price yet · not charged</span> : null}
          </span>
          <span className="br-dc">{dish.count}</span>
        </div>
      ))}
    </div>
  );
}

/**
 * The allergy line (2.13), the only red: the full line at the top of Food & Drinks. With nothing
 * recorded, the same shape in amber (SCRUM-1116) with "No allergy recorded. Ask the family.",
 * never green. On a
 * phone (D3) it carries its own way in, "Edit the allergy" ("Add the allergy" with none), and it
 * is also the phone overview's allergy, in place of the summary bar's cell (boards/C-Phone).
 */
export function AllergyLineView({ allergy, attention, onEdit }: { allergy: AllergyLine; attention: boolean; onEdit?: () => void }) {
  const recorded = allergy.state === "recorded";
  return (
    <div role="note" className={`${recorded ? "br-allergy" : "br-allergy-none"}${onEdit ? " br-has-edit" : ""}`} style={{ marginTop: 24 }} data-testid="beo-record-allergy-line" data-state={allergy.state} data-tone={allergy.tone}>
      <OctagonAlert size={16} strokeWidth={1.75} aria-hidden="true" className="br-allergy-icon" />
      <span className="br-allergy-lines">
        {allergy.lines.map((line, i) => (
          <span key={i}>{line}</span>
        ))}
        {allergy.alsoFrom ? <span className="br-allergy-from">{allergy.alsoFrom}</span> : null}
      </span>
      {!recorded && attention ? <AttentionDot /> : null}
      {onEdit ? (
        <button type="button" className="br-ib br-allergy-edit" onClick={onEdit} aria-label={recorded ? "Edit the allergy" : "Add the allergy"} data-testid="beo-record-allergy-edit">
          <Pencil size={20} strokeWidth={1.75} aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
}

/** A few quiet words for a phone (D3): what is changed on a tablet or computer, not here. */
export function OnATablet({ words, boxed = false, testId }: { words: string; boxed?: boolean; testId: string }) {
  return <p className={boxed ? "br-ph-box" : "br-ph-hint"} data-testid={testId}>{words}</p>;
}

/** A thin rule between the blocks of a part (24 above and below). */
export function Rule() {
  return <div aria-hidden="true" className="br-rule br-narrow" />;
}

/** "From older boxes": what an older party holds in a box the BEO no longer has, read-only. */
export function OlderBoxes({ children, testId }: { children: ReactNode; testId: string }) {
  return (
    <div data-testid={testId}>
      <p className="br-older-title">From older boxes</p>
      {children}
    </div>
  );
}

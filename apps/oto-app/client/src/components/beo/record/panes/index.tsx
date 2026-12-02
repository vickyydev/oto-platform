import type { ComponentType } from "react";
import { PartHeading } from "../PartHeading";
import { RECORD_PART_INFO, type RecordPart } from "../recordModel";

/**
 * SCRUM-1094 (BEO redesign story B): the read-only pane of each part, shown on the record's
 * right. B4 (Event, Food & Drinks, Programme, Notes, Family links) and B5 (Money) put each part's
 * body in its own file in this folder and name it here; every pane reads the record through
 * `useRecord()` and starts with its `PartHeading`.
 */
const headingOnly = (part: RecordPart): ComponentType => {
  const Pane = () => <PartHeading part={part} />;
  Pane.displayName = `${RECORD_PART_INFO[part].label} pane`;
  return Pane;
};

function MoneyHeadingPane() {
  return <PartHeading part="money" aside="from the POS · read-only" />;
}

export const RECORD_PANES: Readonly<Record<RecordPart, ComponentType>> = {
  event: headingOnly("event"),
  food: headingOnly("food"),
  programme: headingOnly("programme"),
  notes: headingOnly("notes"),
  money: MoneyHeadingPane,
  family: headingOnly("family"),
};

/** The chosen part, read-only. `panes` replaces some parts' panes (a check's own, say). */
export function RecordPane({ part, panes }: { part: RecordPart; panes?: Partial<Record<RecordPart, ComponentType>> }) {
  const Pane = panes?.[part] ?? RECORD_PANES[part];
  return (
    <section aria-labelledby={`beo-part-title-${part}`} className="br-pane-body" data-testid={`beo-record-pane-${part}`}>
      <Pane />
    </section>
  );
}

import type { ComponentType } from "react";
import type { RecordPart } from "../recordModel";
import { EventPane } from "./EventPane";
import { FoodPane } from "./FoodPane";
import { ProgrammePane } from "./ProgrammePane";
import { NotesPane } from "./NotesPane";
import { MoneyPane } from "./MoneyPane";
import { FamilyPane } from "./FamilyPane";

/**
 * SCRUM-1094 (BEO redesign story B): the read-only pane of each part, shown on the record's
 * right. Each part's body is its own file in this folder (B4: Event, Food & Drinks, Programme,
 * Notes, Family links; B5: Money); every pane reads the record through `useRecord()`, starts with
 * its `PartHeading` (whose outline "Edit" is where story C mounts the part's window) and draws
 * what `paneModel.ts` (and, for the Programme, `programmeRead.ts`) answers.
 */
export const RECORD_PANES: Readonly<Record<RecordPart, ComponentType>> = {
  event: EventPane,
  food: FoodPane,
  programme: ProgrammePane,
  notes: NotesPane,
  money: MoneyPane,
  family: FamilyPane,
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

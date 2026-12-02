import type { ComponentType } from "react";
import type { RecordPart } from "../recordModel";
import type { RecordLayout } from "../useRecordLayout";
import { EventWindow } from "./EventWindow";
import { FoodWindow } from "./FoodWindow";
import { NotesWindow } from "./NotesWindow";
import { ProgrammeWindow } from "./ProgrammeWindow";

/**
 * SCRUM-1095 (BEO redesign story C): THE EDIT WINDOW OF EACH PART.
 *
 * The record's `edit(part)` opens the part's window when it is named here, and today's
 * side-sheet editor over the record for a part with no window yet (R9: the side sheet also stays
 * reachable from More, "Edit in the older BEO form", until K4 retires it). Each window is its own
 * file in this folder, takes `onClose`, reads the record through `useRecord()` and is built on the
 * shared frame (PartWindow.tsx, usePartWindow.ts; the device draft: ../useWindowDraft.ts).
 *
 * Built: Event (C1), Food & Drinks (C2, with the phone's allergy and kitchen-notes sheets), Notes
 * (C3, the phone's notes sheet) and the Programme (SCRUM-1096, story D's D4: the one list and its
 * one Save; not on a phone, D3). Every part with an Edit has its window now; today's side sheet is
 * reached from More's "Edit in the older BEO form" (R9) until K4 retires it.
 */
export interface RecordWindowProps {
  onClose: () => void;
  /** Which field a way in asked for (a phone's kitchen-notes pencil opens the kitchen notes' own sheet). */
  focus?: RecordWindowFocus | null;
}

/** The field a way in names: on a phone Food & Drinks opens the allergy's sheet, or the kitchen notes' (boards/C-Phone). */
export type RecordWindowFocus = "allergy" | "kitchenNotes";

export const RECORD_WINDOWS: Readonly<Partial<Record<RecordPart, ComponentType<RecordWindowProps>>>> = {
  event: EventWindow,
  food: FoodWindow,
  notes: NotesWindow,
  programme: ProgrammeWindow,
};

/**
 * Whether a part's window opens at this width (D3: on a phone only the notes and the allergy are
 * changed; Event, the menus, the programme and money say "changed on a tablet or computer").
 */
export function windowOpensOn(part: RecordPart, layout: RecordLayout): boolean {
  if (!RECORD_WINDOWS[part]) return false;
  return layout !== "phone" || part === "notes" || part === "food";
}

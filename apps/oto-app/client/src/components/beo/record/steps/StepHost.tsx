import { createContext, useContext } from "react";
import type { FoodSub, StepFooter, StepHeading, StepKey } from "./stepsModel";

/**
 * SCRUM-1101 (BEO redesign story I, I2; BUILD_PLAN.md 4.7): WHERE AN EDIT WINDOW IS A STEP.
 *
 * "The step bodies are the record's window bodies, so there is one set of fields to build and
 * test." Each step mounts the part's own window (windows/index.tsx) inside this context; the
 * window's frame (windows/PartWindow.tsx) then draws the step instead of a dialog: the step's
 * heading, the window's own banners and fields, and the steps' footer, whose Back and Next save
 * the part as the window's Save does (only what changed, with the version it opened with) and
 * then go on. Food & Drinks shows one of its five parts per step (`foodSub`).
 */
export interface StepHostValue {
  step: StepKey;
  /** Food & Drinks' part this step shows, or null for any other step. */
  foodSub: FoodSub | null;
  heading: StepHeading;
  footer: StepFooter;
  /**
   * Back or the primary action pressed: where to go once the window's Save went through (or had
   * nothing to save). The window's `onClose` takes the steps there.
   */
  aim: (to: StepKey) => void;
  /** The steps are moving on (the party read again before the next step opens). */
  moving: boolean;
}

export const StepHostContext = createContext<StepHostValue | null>(null);

/** The step a window is drawn as, or null in the record (the window is a dialog there). */
export function useStepHost(): StepHostValue | null {
  return useContext(StepHostContext);
}

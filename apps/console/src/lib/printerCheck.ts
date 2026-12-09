import type { LabelDeviceSettings, LivenessQuestion } from '@oto/shared';

/**
 * SCRUM-1208 — the band printer's check, as the edit form holds it.
 *
 * Before a band, and again after it, the box asks a band printer a question
 * that moves no paper and holds the band when nothing answers (the 4B-2082A
 * answers no status question in a fault over the network). `auto` leaves the
 * box's default: asked for a printer on a network address, not for one behind
 * the box's own USB link. Null in a number is "not set": the key is left out
 * and the box uses its default (1500 ms wait, 2000 ms pause).
 */
export interface PrinterCheck {
  ask: 'auto' | 'on' | 'off';
  question: LivenessQuestion | null;
  waitMs: number | null;
  afterMs: number | null;
}

export function printerCheckOf(label: LabelDeviceSettings | null | undefined): PrinterCheck {
  return {
    ask: label?.liveness === undefined ? 'auto' : label.liveness ? 'on' : 'off',
    question: label?.livenessQuestion ?? null,
    waitMs: label?.livenessWaitMs ?? null,
    afterMs: label?.livenessAfterMs ?? null,
  };
}

export const samePrinterCheck = (a: PrinterCheck, b: PrinterCheck): boolean =>
  a.ask === b.ask && a.question === b.question && a.waitMs === b.waitMs && a.afterMs === b.afterMs;

/** The row's label section with the check written over it; everything else rides along. */
export function withPrinterCheck(
  label: LabelDeviceSettings | null | undefined,
  check: PrinterCheck,
): LabelDeviceSettings {
  const next: LabelDeviceSettings = { ...(label ?? {}) };
  if (check.ask === 'auto') delete next.liveness;
  else next.liveness = check.ask === 'on';
  if (check.question === null) delete next.livenessQuestion;
  else next.livenessQuestion = check.question;
  if (check.waitMs === null) delete next.livenessWaitMs;
  else next.livenessWaitMs = check.waitMs;
  if (check.afterMs === null) delete next.livenessAfterMs;
  else next.livenessAfterMs = check.afterMs;
  return next;
}

export const PRINTER_CHECK_OPTIONS: { value: PrinterCheck['ask']; label: string }[] = [
  { value: 'auto', label: 'Automatic (on for a network printer)' },
  { value: 'on', label: 'Always ask' },
  { value: 'off', label: 'Never ask' },
];

export const PRINTER_CHECK_QUESTIONS: { value: 'default' | LivenessQuestion; label: string }[] = [
  { value: 'default', label: 'Model question (~!T), the default' },
  { value: 'model', label: 'Model question (~!T)' },
  { value: 'status', label: 'Status question (ESC ! ?)' },
];

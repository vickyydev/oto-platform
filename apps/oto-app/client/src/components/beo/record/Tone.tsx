import type { ReactNode } from "react";
import { CircleAlert, Info } from "lucide-react";
import { toneClass, type RecordTone } from "./recordTones";

/**
 * SCRUM-1116: the record's pieces of colour (recordTones.ts), each with its words: a chip for a
 * short state ("Paid", "Not in yet", "Link expired"), a note box with its icon for what explains a
 * missing figure or waits on a person, and times in strong ink inside a line of words. The tone
 * is the model's (recordModel.ts, paneModel.ts); these only draw it.
 */

/**
 * A short state on its light tint. `wrap` lets a long one take two lines (a payment link's
 * headline); `amount` keeps a figure at the size of the words around it, in strong ink's weight.
 */
export function Chip({ tone, children, wrap = false, amount = false, testId }: { tone: RecordTone; children: ReactNode; wrap?: boolean; amount?: boolean; testId?: string }) {
  return (
    <span className={`br-chip ${toneClass(tone)}${wrap ? " br-chip-wrap" : ""}${amount ? " br-chip-amount" : ""}`} data-tone={tone} data-testid={testId}>
      {children}
    </span>
  );
}

/** A note's icon: a warning for what waits on a person or was refused (amber, red), else ⓘ. */
export function NoteIcon({ tone }: { tone: RecordTone }) {
  const Icon = tone === "amber" || tone === "red" ? CircleAlert : Info;
  return <Icon size={16} strokeWidth={1.75} aria-hidden="true" className="br-note-icon" />;
}

/** A note on its light tint with an icon: why a figure is missing, or what waits on a person. */
export function Note({ tone, children, testId, role }: { tone: RecordTone; children: ReactNode; testId?: string; role?: "note" | "alert" | "status" }) {
  return (
    <p className={`br-note ${toneClass(tone)}`} data-tone={tone} data-testid={testId} role={role}>
      <NoteIcon tone={tone} />
      <span>{children}</span>
    </p>
  );
}

const CLOCK = /(\b\d{1,2}:\d{2}\b)/;

/** Words with each time in them ("14:45") in strong ink, the words around it as they were. */
export function StrongTimes({ words }: { words: string }) {
  const pieces = words.split(CLOCK);
  if (pieces.length === 1) return <>{words}</>;
  return (
    <>
      {pieces.map((piece, i) => (i % 2 === 1 ? <span key={i} className="br-strong br-num">{piece}</span> : piece))}
    </>
  );
}

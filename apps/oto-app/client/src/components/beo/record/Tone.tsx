import { Fragment, type ReactNode } from "react";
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
export function Chip({ tone, children, wrap = false, amount = false, line = false, testId }: { tone: RecordTone; children: ReactNode; wrap?: boolean; amount?: boolean; line?: boolean; testId?: string }) {
  return (
    <span className={`br-chip ${toneClass(tone)}${wrap ? " br-chip-wrap" : ""}${amount ? " br-chip-amount" : ""}${line ? " br-chip-line" : ""}`} data-tone={tone} data-testid={testId}>
      {children}
    </span>
  );
}

/**
 * SCRUM-1127: a line made of pieces joined by " · ", each piece with a tone drawn as a chip inside the
 * line (`.br-chip-line`: the line keeps its height, so no row grows), the rest plain words; a piece
 * marked `counts` (who runs it: "2 × Party Host") has its counts and times in strong ink.
 */
export function ToneLine({ parts }: { parts: ReadonlyArray<{ words: string; tone: RecordTone | null; counts?: boolean }> }) {
  return (
    <>
      {parts.map((p, i) => (
        <Fragment key={i}>
          {i > 0 ? " · " : null}
          {p.tone ? <Chip tone={p.tone} line>{p.words}</Chip> : p.counts ? <StrongTimes words={p.words} counts /> : p.words}
        </Fragment>
      ))}
    </>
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
/** SCRUM-1127: a time, or a count before "×" ("2 × Party Host") or of moments ("5 moments"). */
const CLOCK_OR_COUNT = /(\b\d{1,2}:\d{2}\b|\b\d+ ×|\b\d+ moments?\b)/;

/**
 * Words with each time in them ("14:45") in strong ink, the words around it as they were. With
 * `counts` (SCRUM-1127, the programme), a count is in strong ink too ("2 × Party Host", "5 moments").
 */
export function StrongTimes({ words, counts = false }: { words: string; counts?: boolean }) {
  const pieces = words.split(counts ? CLOCK_OR_COUNT : CLOCK);
  if (pieces.length === 1) return <>{words}</>;
  return (
    <>
      {pieces.map((piece, i) => (i % 2 === 1 ? <span key={i} className="br-strong br-num">{piece}</span> : piece))}
    </>
  );
}

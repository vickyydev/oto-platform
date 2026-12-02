import { useQuery } from "@tanstack/react-query";
import { Info } from "lucide-react";
import { PartHeading } from "../PartHeading";
import { programmeReadKey, useRecord } from "../RecordContext";
import type { PaneRead } from "../paneModel";
import { isProgramme, programmeReadOf, PROGRAMME_STATE_TONES, type ProgrammeRead, type ProgrammeRow, type ProgrammeWords } from "../programmeRead";
import { StrongTimes, ToneLine } from "../Tone";
import { AttentionDot, OlderBoxes, OnATablet } from "./parts";

/**
 * SCRUM-1094 (B4, B6; BUILD_PLAN.md 4.3, D22, D26 B, D28, D36, boards/C-Overview "PROGRAMME
 * (read)", C-Tablet, C-TabletUpright, C-Phone): the Programme part, read-only: one list in time
 * order. Rows the BEO makes from its own times read grey with where they come from; an outside
 * company's activity is marked; a show the POS bills says "On the POS bill" with the POS's
 * amount. SCRUM-1096 (D4): the list is the ONE list (`GET …/beo/programme`, read by
 * `programmeReadOf`), each moment once, with the words a manager put on a row the BEO makes and
 * an older typed row's likely repeat marked; an older party's Activities box shows under "From
 * older boxes".
 *
 * Drawn as each board draws it: wide, Time · Moment · Who runs it with the source under the
 * moment (C-Overview); a tablet, Time · Moment · Who · Note (C-Tablet, C-TabletUpright); a phone
 * and the read-only Party Details, the time and the moment with one quiet line under it (C-Phone).
 *
 * SCRUM-1127: SCRUM-1116's light colours, as the model tones them, at every width: the marks as
 * chips inside their line (no row grows), times and counts in strong ink, the party's end plain,
 * rows the BEO makes quiet with their small icon and no tint.
 */

/** The party's programme as one list, read with the record (one refresh reads it again: its key is under the BEO's prefix). */
export function useProgrammeRead(eventId: string): { read: ProgrammeRead | null; loading: boolean } {
  const { beo, reads } = useRecord();
  const list = useQuery<{ programme?: unknown }>({ queryKey: programmeReadKey(eventId), staleTime: 0, refetchOnMount: "always", retry: false });
  if (list.isLoading) return { read: null, loading: true };
  if (list.isError) return { read: null, loading: false };
  const programme = isProgramme(list.data?.programme) ? list.data.programme : null;
  return { read: programmeReadOf({ beo: beo as PaneRead, programme, till: reads.till }), loading: false };
}

/** A row's spoken words: its time, its moment, who runs it. */
const spoken = (r: ProgrammeRow) => `${r.time ?? "No time"}, ${r.name}${r.who ? `, run by ${r.who}` : ""}`;

/** The moment with its own words after it, on one line ("Guests arrive · photo zone, free play"). */
const momentLine = (r: ProgrammeRow) => (r.words ? `${r.name} · ${r.words}` : r.name);

/**
 * SCRUM-1127: the row's marks as the model tones them (programmeRead.ts): what an activity lacks first
 * (amber "Time not set", "Name not set"), then its mark (an outside company's neutral, a show on the
 * POS bill green, a likely repeat amber). Drawn as chips inside the line, so no row grows.
 */
const marksOf = (r: ProgrammeRow): ProgrammeWords[] => [
  ...r.notSet.map((words) => ({ words, tone: PROGRAMME_STATE_TONES.notSet })),
  ...(r.mark ? [{ words: r.mark, tone: r.markTone }] : []),
];

/** Who runs it, a role's count in strong ink ("2 × Party Host"). */
const Who = ({ who }: { who: string | null }) => (who ? <StrongTimes words={who} counts /> : null);

export function ProgrammePane() {
  const { eventId, layout, mode } = useRecord();
  const { read, loading } = useProgrammeRead(eventId);
  const narrow = layout === "phone";
  const tablet = layout === "tablet" || layout === "upright";
  return (
    <>
      <PartHeading part="programme" />
      {!read ? (
        <p className="br-pane-sub" role="status">{loading ? "Reading the programme…" : "The programme could not be read."}</p>
      ) : (
        <>
          <p className="br-pane-sub" data-testid="beo-record-programme-summary"><StrongTimes words={read.summary} counts /></p>
          {read.rows.length > 0 ? (
            <div className={`br-prog${tablet ? " br-prog4" : ""}`} data-layout={narrow ? "narrow" : tablet ? "tablet" : "wide"}>
              {narrow ? null : (
                <div aria-hidden="true" className="br-prog-head br-lb">
                  <span>Time</span>
                  <span>Moment</span>
                  <span>{tablet ? "Who" : "Who runs it"}</span>
                  {tablet ? <span>Note</span> : null}
                </div>
              )}
              <div role="list" aria-label="Programme, in time order" data-testid="beo-record-programme-rows">
                {read.rows.map((r) => {
                  const marks = marksOf(r);
                  return (
                    <div key={r.key} role="listitem" className={`br-prog-row${r.made ? " br-made" : ""}${r.end ? " br-prog-end" : ""}`} data-testid="beo-record-programme-row" data-key={r.key} data-tone={r.markTone ?? undefined} aria-label={spoken(r)}>
                      <span className="br-prog-time">
                        {r.time ?? "–"}
                        {r.attentionKey ? <AttentionDot /> : null}
                      </span>
                      {narrow ? (
                        <span className="br-prog-name">
                          <span>{momentLine(r)}</span>
                          {r.who || marks.length > 0 || r.source ? (
                            <span className="br-prog-sub">
                              <ToneLine parts={[...(r.who ? [{ words: r.who, tone: null, counts: true }] : []), ...marks, ...(r.source ? [{ words: r.source, tone: null }] : [])]} />
                            </span>
                          ) : null}
                        </span>
                      ) : tablet ? (
                        <>
                          <span className="br-prog-name"><span>{momentLine(r)}</span></span>
                          <span className="br-prog-who"><Who who={r.who} /></span>
                          <span className="br-prog-note"><ToneLine parts={[...marks, ...(r.source ? [{ words: r.source, tone: null }] : [])]} /></span>
                        </>
                      ) : (
                        <>
                          <span className="br-prog-name">
                            <span>{r.name}</span>
                            {r.words ? <span className="br-mu">{r.words}</span> : null}
                            {marks.length > 0 ? <span className="br-mark"><ToneLine parts={marks} /></span> : null}
                            {r.source ? (
                              <span className="br-mu br-prog-source">
                                {r.made ? <Info size={14} strokeWidth={1.75} aria-hidden="true" /> : null}
                                {r.source}
                              </span>
                            ) : null}
                          </span>
                          <span className="br-prog-who"><Who who={r.who} /></span>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
              {read.hidden > 0 ? (
                <p className="br-foot" data-testid="beo-record-programme-hidden">
                  {read.hidden === 1 ? "1 moment is hidden from the print. Show it again in Edit." : `${read.hidden} moments are hidden from the print. Show them again in Edit.`}
                </p>
              ) : null}
            </div>
          ) : null}
          {read.olderActivities ? (
            <OlderBoxes testId="beo-record-programme-older">
              <div className="br-block">
                <div className="br-rr">
                  <span className="br-rl">Activities</span>
                  <div style={{ minWidth: 0 }}>
                    <div className="br-val br-pre">{read.olderActivities}</div>
                    <div className="br-mu">Still printed</div>
                  </div>
                </div>
              </div>
            </OlderBoxes>
          ) : null}
          {mode === "record" && narrow ? <OnATablet words="The programme is changed on a tablet or computer." testId="beo-record-programme-on-a-tablet" /> : null}
        </>
      )}
    </>
  );
}

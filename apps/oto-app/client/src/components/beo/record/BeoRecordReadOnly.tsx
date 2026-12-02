import { useCallback, useMemo } from "react";
import { queryClient } from "@/lib/queryClient";
import { BEO_RECORD_CSS } from "./recordStyles";
import { RECORD_TONES_CSS } from "./recordTones";
import { RecordPane } from "./panes";
import { attentionOf, type RecordPart } from "./recordModel";
import { RecordContext, beoRecordReadKey, type RecordContextValue } from "./RecordContext";
import { useRecordReads } from "./useRecordReads";

/**
 * SCRUM-1094 (B7, the read-only Party Details aligned; BUILD_PLAN.md 4.8): the BEO record's parts,
 * read-only, on the Party Details page (`client/src/pages/core/event-detail.tsx`), shown where the
 * party's park has the record switched on. The same reads and the same panes as the record
 * (`useRecordReads`, `RECORD_PANES`), so the two never disagree: Event, Food & Drinks with the
 * allergy line (D8: never "all clear"), the Programme with an outside company's mark (D28) and a
 * billed show's POS amount, Notes, and Money from the POS (D31). Nothing is changed here: no
 * Edit, no money action, no family link made (Family links stays the record's).
 *
 * Drawn narrow at any width (`.br-compact`): the page is one column of at most 512 px.
 */
export const DETAILS_PARTS: readonly RecordPart[] = ["event", "food", "programme", "notes", "money"];

const nothing = () => undefined;
// Nothing is asked here: no window opens on this page and nothing leaves it unsaved.
const noQuestion = async () => null;
const goOn = async () => true;

export function BeoRecordReadOnly({ eventId }: { eventId: string }) {
  const { beoRead, reads } = useRecordReads(eventId);
  const beo = beoRead.data ?? null;

  const refresh = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: beoRecordReadKey(eventId) });
  }, [eventId]);
  const goTo = useCallback((part: RecordPart) => {
    document.getElementById(`beo-details-part-${part}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);

  const context: RecordContextValue | null = useMemo(
    () =>
      beo && reads
        ? { eventId, beo, reads, attention: attentionOf(reads), canEdit: false, layout: "phone", mode: "details", edit: nothing, goTo, setDraft: nothing, refresh, toast: nothing, ask: noQuestion, beforeOutside: goOn }
        : null,
    [eventId, beo, reads, goTo, refresh],
  );

  return (
    <div className="beo-rec br-details br-compact" data-testid="beo-record-details" data-event-id={eventId}>
      <style>{BEO_RECORD_CSS}</style>
      <style>{RECORD_TONES_CSS}</style>
      {beoRead.error?.status === 404 ? (
        <p className="br-message br-mu" role="alert" data-testid="beo-record-details-not-yours">This party is not available to you</p>
      ) : beoRead.error ? (
        <p className="br-message br-mu" role="alert" data-testid="beo-record-details-read-failed">The BEO could not be read.</p>
      ) : !context ? (
        <p className="br-message br-mu" role="status" data-testid="beo-record-details-loading">Opening the BEO…</p>
      ) : (
        <RecordContext.Provider value={context}>
          {DETAILS_PARTS.map((part) => (
            <div key={part} id={`beo-details-part-${part}`} className="br-details-part">
              <RecordPane part={part} />
            </div>
          ))}
        </RecordContext.Provider>
      )}
    </div>
  );
}

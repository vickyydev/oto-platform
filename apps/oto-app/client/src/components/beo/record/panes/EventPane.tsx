import { PartHeading } from "../PartHeading";
import { useRecord } from "../RecordContext";
import { eventPaneOf, type PaneRead } from "../paneModel";
import { OlderBoxes, OnATablet, ReadRows } from "./parts";

/**
 * SCRUM-1094 (B4; BUILD_PLAN.md 4.3, boards/C-Overview "EVENT (read)"): the Event part, read-only.
 * When, where, guests (with those beyond the package), the package with what it includes, the
 * add-ons charged at the POS; then the hosts, the family contact (D4), what reception expects on
 * arrival, a studio event's calendar colour; and an older party's POS name under "From older
 * boxes" (D36). The attention dot sits after the label of a required value that is missing. On a
 * phone the part is read only: "Event is changed on a tablet or computer." (D3, boards/C-Phone).
 */
export function EventPane() {
  const { beo, attention, layout, mode } = useRecord();
  const pane = eventPaneOf(beo as PaneRead, attention);
  return (
    <>
      <PartHeading part="event" />
      <ReadRows rows={pane.facts} testId="beo-record-event-facts" />
      <ReadRows rows={pane.people} testId="beo-record-event-people" />
      {pane.older.length > 0 ? (
        <OlderBoxes testId="beo-record-event-older">
          <ReadRows rows={pane.older} testId="beo-record-event-older-rows" />
        </OlderBoxes>
      ) : null}
      {mode === "record" && layout === "phone" ? <OnATablet words="Event is changed on a tablet or computer." testId="beo-record-event-on-a-tablet" /> : null}
    </>
  );
}

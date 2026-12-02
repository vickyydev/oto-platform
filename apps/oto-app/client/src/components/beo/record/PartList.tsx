import { Fragment } from "react";
import { Check } from "lucide-react";
import { RECORD_PART_GROUPS, RECORD_PART_INFO, markerSpoken, markerToneOf, markerWords, type PartMarker, type RecordPart } from "./recordModel";

/**
 * SCRUM-1094 (B3; MINIMAL_BRIEF.md 2.8, 2.9): the parts of the BEO, one tap each. Event, Food &
 * Drinks, Programme, Notes, a rule, then Money and Family links. One marker per item, on its
 * right: ✓ (complete), the attention dot and "1 open", "2 to check" (AI), "Changed" (a window's
 * draft not saved). Money and Family links carry none. On an upright tablet the list is a strip of
 * tabs under the key facts, each marker right after its label (boards/C-TabletUpright); a phone
 * draws its own list on its overview page (PhoneRecord.tsx).
 *
 * SCRUM-1116: "1 open" is a small amber pill and the ✓ of a complete part is green
 * (recordTones.ts, `markerToneOf`), the words beside each as before.
 */
export function PartList({ current, markers, onGo }: { current: RecordPart; markers: Readonly<Record<RecordPart, PartMarker>>; onGo: (part: RecordPart) => void }) {
  return (
    <nav aria-label="Parts of the BEO" className="br-nav" data-testid="beo-record-parts">
      {RECORD_PART_GROUPS.map((group, index) => (
        <Fragment key={index}>
          {index > 0 ? <div aria-hidden="true" className="br-nav-rule" /> : null}
          {group.map((part) => {
            const info = RECORD_PART_INFO[part];
            const marker = markers[part];
            const words = markerWords(marker);
            return (
              <button
                key={part}
                type="button"
                className="br-nav-item"
                aria-current={current === part ? "true" : undefined}
                aria-label={markerSpoken(part, marker)}
                onClick={() => onGo(part)}
                data-testid={`beo-record-part-${part}`}
                data-marker={marker.kind}
                data-tone={markerToneOf(marker) ?? undefined}
              >
                <span aria-hidden="true" className={`br-part-dot${info.dot ? "" : " br-no-dot"}`} style={{ background: info.dot ?? "transparent" }} />
                <span className="br-nav-label">{info.label}</span>
                <span className="br-nav-gap" />
                {marker.kind === "done" ? <Check size={16} strokeWidth={2} aria-hidden="true" className="br-icon br-tick" /> : null}
                {marker.kind === "open" || marker.kind === "to_check" ? (
                  <span className="br-mark-open" aria-hidden="true">
                    <span className="br-dot" />
                    {words}
                  </span>
                ) : null}
                {marker.kind === "changed" ? <span className="br-mark-quiet" aria-hidden="true">{words}</span> : null}
              </button>
            );
          })}
        </Fragment>
      ))}
    </nav>
  );
}

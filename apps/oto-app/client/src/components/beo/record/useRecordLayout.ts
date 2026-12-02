import { useEffect, useState } from "react";

/**
 * SCRUM-1094 (B6; BUILD_PLAN.md 4.4 "On a phone", 4.9 Sizes; boards/C-Overview, C-Tablet,
 * C-TabletUpright, C-Phone): which of the four boards the record is drawn as.
 *
 *   - "wide": 1280 and wider (1440, 1366): the frame 16 px in over the calendar, the parts on the
 *     left, Food & Drinks in two columns (C-Overview);
 *   - "tablet": 1024 to 1279 (a landscape iPad, 1180): the record fills the screen, the columns
 *     narrower, kitchen notes first, the programme's own Note column (C-Tablet);
 *   - "upright": 640 to 1023 (an upright iPad, 820): the parts a strip of tabs under the key
 *     facts, each key fact on two short lines, one column (C-TabletUpright);
 *   - "phone": up to 639 (390): its own overview page (the key facts, the allergy as a line, the
 *     parts as a list) and one page per part; only the notes and the allergy are changed on a
 *     phone (D3, C-Phone).
 *
 * The same breakpoints as the record's style sheet (recordStyles.ts). Where the window cannot be
 * measured (a check under jsdom with no matchMedia), the record is "wide".
 */
export type RecordLayout = "wide" | "tablet" | "upright" | "phone";

export const RECORD_LAYOUT_QUERIES: readonly (readonly [Exclude<RecordLayout, "wide">, string])[] = [
  ["phone", "(max-width: 639px)"],
  ["upright", "(max-width: 1023px)"],
  ["tablet", "(max-width: 1279px)"],
];

/** The layout for the window as it is now: the narrowest query it matches. */
export function recordLayoutNow(): RecordLayout {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return "wide";
  for (const [layout, query] of RECORD_LAYOUT_QUERIES) {
    try {
      if (window.matchMedia(query).matches) return layout;
    } catch {
      return "wide";
    }
  }
  return "wide";
}

/** The record's layout, kept up to date as the window turns or is resized. */
export function useRecordLayout(): RecordLayout {
  const [layout, setLayout] = useState<RecordLayout>(recordLayoutNow);
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const onChange = () => setLayout(recordLayoutNow());
    const lists = RECORD_LAYOUT_QUERIES.map(([, query]) => {
      try {
        return window.matchMedia(query);
      } catch {
        return null;
      }
    }).filter((mql): mql is MediaQueryList => !!mql);
    for (const mql of lists) {
      if (typeof mql.addEventListener === "function") mql.addEventListener("change", onChange);
      else if (typeof mql.addListener === "function") mql.addListener(onChange);
    }
    onChange();
    return () => {
      for (const mql of lists) {
        if (typeof mql.removeEventListener === "function") mql.removeEventListener("change", onChange);
        else if (typeof mql.removeListener === "function") mql.removeListener(onChange);
      }
    };
  }, []);
  return layout;
}

/**
 * SCRUM-1094 (BEO redesign story B, B4; BUILD_PLAN.md 4.3, D22, D26 B, D28, D36): THE PROGRAMME
 * PART'S ONE READER.
 *
 * Story B reads the programme as the party stores it today: the one timeline the server builds
 * (`GET /api/events/:eventId/beo/timeline/built`, shared/beoTimeline.ts) with the party's
 * activities (`GET …/beo/entertainment-items`). The one list of story D (D1: "Party ends", words
 * on a row the BEO makes, food at the same minute joined, stable keys) arrives later: D4 swaps
 * THIS function, and the Programme pane, which draws only what it answers, stays as it is.
 *
 * Pure. Rows the BEO makes from its own times read grey, with where they come from (the field
 * that sets them); activities read in ink, with who runs them, an outside company's marked
 * (D28), a show the POS bills marked "On the POS bill" with the POS's own amount when its quote
 * names the line (D26 B; the HR app adds nothing up). Older rows typed on the timeline are shown
 * as they are (D24: both still print). Nothing is invented: a row with no time says so.
 */
import { beoMadeSteps, foldStepWords, type BeoTimeline, type BeoTimelineSource } from "@shared/beoTimeline";
import { bahtOfSatang, type TillBillingReading } from "@shared/tillBilling";
import type { ActivityRead } from "./recordModel";
import type { PaneRead } from "./paneModel";

export interface ProgrammeRow {
  key: string;
  /** HH:MM, or null: the row has no time yet (shown last, "–"). */
  time: string | null;
  name: string;
  /** Words under the name: the row's own (what the cake is, an activity's note). */
  words: string | null;
  /** Who runs it (an activity's people; "Outside company"); null when nobody is named. */
  who: string | null;
  /** A row the BEO makes from one of its own times: grey, with `source`. */
  made: boolean;
  /** Where a made row comes from ("Bar time, in Food & Drinks"); a typed row's "Typed on the timeline". */
  source: string | null;
  outsideCompany: boolean;
  /** A show on the POS bill (D26 B): the POS's amount when its quote or sale names the line, else null. */
  onPosBill: { amount: string | null } | null;
  /** The row's money mark in words: "On the POS bill ฿1,500", "Not on the POS bill" (an outside company's, D28). */
  mark: string | null;
  /** The attention key the row carries (`activity:<id>` for an activity with no time). */
  attentionKey: string | null;
}

export interface ProgrammeRead {
  rows: ProgrammeRow[];
  /** "9 moments, 13:30 to 17:00 · in time order. Grey rows come from the BEO's own times." */
  summary: string;
  /** Moments the BEO makes that staff hid from the print. */
  hidden: number;
  /** The older Activities box's words (D36): shown read-only under "From older boxes", still printed. */
  olderActivities: string | null;
}

export interface ProgrammeInput {
  beo: PaneRead;
  timeline: BeoTimeline | null | undefined;
  activities: readonly ActivityRead[] | null | undefined;
  till: TillBillingReading | null | undefined;
}

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

/** Where a row the BEO makes comes from, by its key (shared/beoTimeline.ts `beoMadeSteps`). */
export function madeRowSourceOf(key: string): string | null {
  const [head, rest] = key.split("::");
  switch (head) {
    case "setup_ready":
      return "Ready-by time, in Food & Drinks";
    case "setup_task":
    case "setup_item":
      return "A setup task, in Food & Drinks";
    case "guests_arrive":
      return "The party's start, in Event";
    case "party_end":
      return "The party's end, in Event";
    case "kids_food":
      return rest ? "A dish's own time, in Food & Drinks" : "Kids' menu time, in Food & Drinks";
    case "adults_food":
      return rest ? "A dish's own time, in Food & Drinks" : "Adults' menu time, in Food & Drinks";
    case "kitchen_service":
      return "An older service block, in Food & Drinks";
    case "bar_service":
      return rest ? "A drink's own time, in Food & Drinks" : "Bar time, in Food & Drinks";
    case "cake":
      return "Cake time, in Food & Drinks";
    default:
      return null;
  }
}

const minuteOf = (time: string | null): number => {
  const m = time ? /^(\d{2}):(\d{2})$/.exec(time) : null;
  return m ? Number(m[1]) * 60 + Number(m[2]) : Number.POSITIVE_INFINITY;
};

export function programmeReadOf({ beo, timeline, activities, till }: ProgrammeInput): ProgrammeRead {
  const acts = new Map((activities ?? []).filter((a) => typeof a.id === "string").map((a) => [a.id!, a] as const));
  // The shows AI approval billed (beo_entertainment_selections), by their name as the kitchen folds words.
  const billed = new Map(
    (beo.entertainmentSelections ?? [])
      .filter((s) => s.billable !== false && !!text(s.name))
      .map((s) => [foldStepWords(s.name), s] as const),
  );
  const tillLines = till && till.status === "ok"
    ? (till.billing.sale?.lines ?? till.billing.quote?.lines ?? []).filter((l) => l.role === "entertainment")
    : [];
  const posAmountOf = (name: string): string | null => {
    const line = tillLines.find((l) => foldStepWords(l.label) === foldStepWords(name));
    return line && line.totalSatang > 0 ? bahtOfSatang(line.totalSatang) : null;
  };
  const matched = new Set<string>();

  const rowOf = (step: { key: string; label: string; detail: string | null; person: string | null }, time: string | null): ProgrammeRow => {
    if (step.key.startsWith("entertainment::")) {
      const id = step.key.slice("entertainment::".length);
      const act = acts.get(id);
      const outside = act?.outsideCompany === true;
      const fold = foldStepWords(step.label);
      const show = !outside && fold && billed.has(fold) ? billed.get(fold)! : null;
      if (show) matched.add(fold);
      const who = step.person || (outside ? "Outside company" : null);
      const amount = show ? posAmountOf(show.name ?? step.label) : null;
      return {
        key: step.key,
        time,
        name: step.label,
        words: text(act?.notes) || null,
        who,
        made: false,
        source: null,
        outsideCompany: outside,
        onPosBill: show ? { amount } : null,
        mark: outside ? (who === "Outside company" ? "Not on the POS bill" : "Outside company · not on the POS bill") : show ? `On the POS bill${amount ? ` ${amount}` : ""}` : null,
        attentionKey: time ? null : `activity:${id}`,
      };
    }
    if (step.key.startsWith("row:")) {
      return { key: step.key, time, name: step.label, words: step.detail, who: step.person, made: false, source: "Typed on the timeline", outsideCompany: false, onPosBill: null, mark: null, attentionKey: null };
    }
    return { key: step.key, time, name: step.label, words: step.detail, who: step.person, made: true, source: madeRowSourceOf(step.key), outsideCompany: false, onPosBill: null, mark: null, attentionKey: null };
  };

  const timed = (timeline?.steps ?? []).map((step) => rowOf(step, step.time));
  // A step with no time is shown here only when the programme is its home: an activity waiting for its
  // time, a typed row on a party with no start. A dish, the bar, the cake or a setup task with no time
  // of its own is shown in Food & Drinks, where its time is set (shared/beoTimeline.ts, `home`).
  const untimed = (timeline?.untimed ?? []).filter((step) => step.home === "entertainment" || step.home === "timeline").map((step) => rowOf(step, null));
  // An activity the timeline has not been built for yet (read before it): its time from the activity itself.
  const seen = new Set([...timed, ...untimed].map((r) => r.key));
  const missing = [...acts.values()]
    .filter((a) => !seen.has(`entertainment::${a.id}`))
    .map((a) => rowOf({ key: `entertainment::${a.id}`, label: text(a.customName) || "Entertainment", detail: null, person: null }, /^\d{2}:\d{2}/.test(text(a.startTime)) ? text(a.startTime).slice(0, 5) : null));
  // A billed show with no activity of its own name (written before shows became activities): still on the POS bill.
  const showsAlone: ProgrammeRow[] = [...billed.entries()]
    .filter(([fold]) => !matched.has(fold) && ![...timed, ...untimed, ...missing].some((r) => foldStepWords(r.name) === fold))
    .map(([, s]) => {
      const amount = posAmountOf(text(s.name));
      return { key: `show:${s.id ?? s.name}`, time: null, name: text(s.name), words: null, who: null, made: false, source: null, outsideCompany: false, onPosBill: { amount }, mark: `On the POS bill${amount ? ` ${amount}` : ""}`, attentionKey: null };
    });

  const rows = [...timed, ...missing, ...untimed, ...showsAlone]
    .map((row, at) => ({ row, at }))
    .sort((a, b) => minuteOf(a.row.time) - minuteOf(b.row.time) || a.at - b.at)
    .map(({ row }) => row);

  const times = rows.map((r) => r.time).filter((t): t is string => !!t);
  const summary = rows.length === 0
    ? "Nothing in the programme yet."
    : `${rows.length} ${rows.length === 1 ? "moment" : "moments"}${times.length === 0 ? "" : times[0] === times[times.length - 1] ? `, at ${times[0]}` : `, ${times[0]} to ${times[times.length - 1]}`} · in time order. Grey rows come from the BEO's own times.`;

  // The moments staff hid from the print: the stored hidden keys of rows the BEO still makes.
  const suppressed = new Set(beo.suppressedTimelineSources ?? []);
  const source: BeoTimelineSource = {
    startTime: beo.startTime,
    endTime: beo.endTime,
    setupPlan: beo.setupPlan as BeoTimelineSource["setupPlan"],
    kitchenPlan: beo.kitchenPlan as BeoTimelineSource["kitchenPlan"],
    barPlan: beo.barPlan as BeoTimelineSource["barPlan"],
    activities: [...acts.values()].map((a) => ({ id: a.id!, customName: a.customName ?? null, startTime: a.startTime ?? null })),
  };
  const hidden = suppressed.size === 0 ? 0 : new Set(beoMadeSteps(source).map((s) => s.key).filter((key) => suppressed.has(key))).size;

  return { rows, summary, hidden, olderActivities: text(beo.activities) || null };
}

/**
 * SCRUM-1094 (BEO redesign story B, B4) and SCRUM-1096 (story D, D4; BUILD_PLAN.md 4.3, 4.5, D22,
 * D24, D26 B, D28, D36; PART_ROUTES.md 13.6): THE PROGRAMME PART'S ONE READER.
 *
 * Story D reads the programme as ONE list (`GET /api/events/:eventId/beo/programme`,
 * shared/beoProgramme.ts): the rows the BEO makes from its own fields and the activities people
 * add, each moment once, food and drinks at one minute as one row, "Party ends" from the end time,
 * the words a manager put on a row the BEO makes, older typed rows marked when they look like a
 * repeat (D24). The pane draws only what this answers, as story B built it.
 *
 * Pure. Rows the BEO makes read grey, with where their time comes from (the field that sets it);
 * activities read in ink, with who runs them, an outside company's marked (D28), a show the POS
 * bills marked "On the POS bill" with the POS's own amount when its quote names the line (D26 B;
 * the HR app adds nothing up). Nothing is invented: a row with no time says so.
 */
import { foldStepWords } from "@shared/beoTimeline";
import type { BeoProgramme, BeoProgrammeRow } from "@shared/beoProgramme";
import { bahtOfSatang, type TillBillingReading } from "@shared/tillBilling";
import type { PaneRead } from "./paneModel";

export interface ProgrammeRow {
  key: string;
  /** HH:MM, or null: the row has no time yet (shown last, "–"). */
  time: string | null;
  name: string;
  /** Words under the name: what the BEO says of it (the cake), the words a manager added, an activity's note. */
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
  /** The row's mark in words: "On the POS bill ฿1,500", "Not on the POS bill" (an outside company's, D28), an older row's likely repeat (D24). */
  mark: string | null;
  /** The attention key the row carries (`activity:<id>` for an activity with no time). */
  attentionKey: string | null;
}

export interface ProgrammeRead {
  rows: ProgrammeRow[];
  /** "9 moments, 13:30 to 17:00 · in time order. Grey rows come from the BEO's own times." */
  summary: string;
  /** Moments staff hid from the print. */
  hidden: number;
  /** The older Activities box's words (D36): shown read-only under "From older boxes", still printed. */
  olderActivities: string | null;
}

export interface ProgrammeInput {
  beo: PaneRead;
  /** The one list as `GET …/beo/programme` answers it (`programme`); null before it is read or when it could not be. */
  programme: BeoProgramme | null | undefined;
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

const IN_FOOD = ", in Food & Drinks";

/** Where a row of several keys comes from: "Kids' menu time and bar time, in Food & Drinks". */
export function madeRowSourcesOf(keys: readonly string[]): string | null {
  const sources = [...new Set(keys.map(madeRowSourceOf).filter((s): s is string => !!s))];
  if (sources.length <= 1) return sources[0] ?? null;
  if (sources.every((s) => s.endsWith(IN_FOOD))) {
    const heads = sources.map((s, i) => {
      const head = s.slice(0, -IN_FOOD.length);
      return i === 0 ? head : head.charAt(0).toLowerCase() + head.slice(1);
    });
    return `${heads.slice(0, -1).join(", ")} and ${heads[heads.length - 1]}${IN_FOOD}`;
  }
  return sources.join(" · ");
}

/** The POS's own lines for shows, read from its sale (once settled) or its quote. */
function posShowLines(till: TillBillingReading | null | undefined) {
  return till && till.status === "ok"
    ? (till.billing.sale?.lines ?? till.billing.quote?.lines ?? []).filter((l) => l.role === "entertainment")
    : [];
}

/** A show's amount as the POS bills it ("฿1,500"), when the POS's quote or sale names the line; else null (never the app's own figure). */
export function posShowAmountOf(till: TillBillingReading | null | undefined, name: string): string | null {
  const line = posShowLines(till).find((l) => foldStepWords(l.label) === foldStepWords(name));
  return line && line.totalSatang > 0 ? bahtOfSatang(line.totalSatang) : null;
}

/** A show the POS charges (D26 B): billable, and never an outside company's (D28). */
export const isBilledShow = (row: Pick<BeoProgrammeRow, "billedShow" | "outsideCompany">): boolean =>
  !!row.billedShow && row.billedShow.billable && !row.outsideCompany;

/** An older typed row that reads like a row the BEO makes at its minute (D24). */
export const repeatWords = (repeat: { label: string }): string => `Looks like a repeat of "${repeat.label}"`;

/** Whether an answer is the one list (a check's server, or an error page, may answer something else). */
export function isProgramme(value: unknown): value is BeoProgramme {
  const v = value as Partial<BeoProgramme> | null;
  return !!v && typeof v === "object" && Array.isArray(v.rows) && Array.isArray(v.hidden) && Array.isArray(v.untimed);
}

export function programmeReadOf({ beo, programme, till }: ProgrammeInput): ProgrammeRead {
  const rowOf = (row: BeoProgrammeRow): ProgrammeRow => {
    const time = row.time;
    if (row.origin === "activity" || row.origin === "billed_show") {
      const outside = row.outsideCompany;
      const billed = isBilledShow(row);
      const who = row.person || (outside ? "Outside company" : null);
      const amount = billed ? posShowAmountOf(till, row.billedShow!.name || row.label) : null;
      return {
        key: row.key,
        time,
        name: row.label,
        words: text(row.words) || null,
        who,
        made: false,
        source: null,
        outsideCompany: outside,
        onPosBill: billed ? { amount } : null,
        mark: outside ? (who === "Outside company" ? "Not on the POS bill" : "Outside company · not on the POS bill") : billed ? `On the POS bill${amount ? ` ${amount}` : ""}` : null,
        attentionKey: row.activity && !time ? `activity:${row.activity.id}` : null,
      };
    }
    if (row.origin === "typed") {
      return { key: row.key, time, name: row.label, words: null, who: null, made: false, source: "Typed on the timeline", outsideCompany: false, onPosBill: null, mark: row.repeatOf ? repeatWords(row.repeatOf) : null, attentionKey: null };
    }
    const words = [text(row.detail), text(row.words)].filter(Boolean).join(" · ");
    return { key: row.key, time, name: row.label, words: words || null, who: row.person, made: true, source: madeRowSourcesOf(row.keys), outsideCompany: false, onPosBill: null, mark: null, attentionKey: null };
  };

  const list = programme ?? { rows: [], hidden: [], untimed: [] };
  // A row with no time is shown here only when the programme is its home: an activity waiting for its
  // time, a typed row on a party with no start, a show on the POS bill with no activity. A dish, the bar,
  // the cake or a setup task with no time of its own is shown in Food & Drinks, where its time is set.
  const rows = [
    ...list.rows.map(rowOf),
    ...list.untimed.filter((row) => row.home === "entertainment" || row.home === "timeline").map(rowOf),
  ];

  const times = rows.map((r) => r.time).filter((t): t is string => !!t);
  const summary = rows.length === 0
    ? "Nothing in the programme yet."
    : `${rows.length} ${rows.length === 1 ? "moment" : "moments"}${times.length === 0 ? "" : times[0] === times[times.length - 1] ? `, at ${times[0]}` : `, ${times[0]} to ${times[times.length - 1]}`} · in time order. Grey rows come from the BEO's own times.`;

  return { rows, summary, hidden: list.hidden.length, olderActivities: text(beo.activities) || null };
}

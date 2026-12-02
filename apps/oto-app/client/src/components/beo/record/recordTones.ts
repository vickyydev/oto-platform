import type { CSSProperties } from "react";
import { RECORD_TOKENS as T } from "./recordStyles";

/**
 * SCRUM-1116 (part 2): LIGHT COLOUR ON THE IMPORTANT DETAILS of the BEO record.
 *
 * One meaning per colour, always beside words (a colour is never the only signal):
 *   - green: settled (paid, confirmed, complete, replies in);
 *   - amber: waiting, or needs a person (tentative, not recorded, not in yet, still to pay, asked
 *     and unpaid, link expired);
 *   - red: an allergy recorded, or refused (the record's own allergy red, recordStyles.ts);
 *   - grey: no information yet (no quote from the POS);
 *   - neutral: a calm tint for plain facts (When, Guests), their value in strong ink.
 * Each part keeps its own dot colour, drawn as a light band with a left edge on its heading.
 *
 * The tone of a fact is decided where its words are (recordModel.ts, paneModel.ts: a `tone` on
 * the cell or the value), so screens built later colour the same fact the same way; this file
 * only says how a tone looks. Every pair of words and tint meets 4.5:1 (the numbers are in
 * `RECORD_TONE_CONTRAST`, held by tests/beo-record-tones.check.ts); the tints are light so the
 * record still reads calm. Nothing here reaches the two prints.
 *
 * A string, rendered once beside the record's own style sheet (BeoRecord, BeoRecordReadOnly) and
 * inside the send and copy windows' (sendWindowStyles.ts), every rule under `.beo-rec` or
 * `.beo-send` so no other screen of the app changes.
 */

export type RecordTone = "green" | "amber" | "red" | "grey" | "neutral";

export const RECORD_TONES: readonly RecordTone[] = ["green", "amber", "red", "grey", "neutral"];

/** A tone's colours: the tint (`fill`), its edge, the words on it (`text`) and an icon's colour. */
export interface ToneColours {
  fill: string;
  edge: string;
  text: string;
  icon: string;
}

export const RECORD_TONE_TOKENS: Readonly<Record<RecordTone, ToneColours>> = {
  green: { fill: "#EAF6EE", edge: "#BCE0C7", text: "#1B5E34", icon: "#2F7D4A" },
  amber: { fill: "#FFF4DB", edge: "#EFD49A", text: "#7A4600", icon: "#A0640A" },
  // The record's allergy red (recordStyles.ts `allergy*`), so the allergy reads as it always has.
  red: { fill: T.allergyFill, edge: "#F3C7C1", text: T.allergyText, icon: T.allergy },
  grey: { fill: "#F1F0EE", edge: "#DCD8D3", text: "#575049", icon: T.muted },
  neutral: { fill: "#F2F5F9", edge: "#D7DFEA", text: "#3A4657", icon: "#56657A" },
};

/**
 * The contrast of every pair of words and tint the record draws, measured (WCAG 2.1 relative
 * luminance), to two places: the tone's own words, the record's ink, ink-2 and
 * muted on each tint, and (SCRUM-1127) the coral words of a text button on a tint (`accent`: the
 * answers in the programme's amber note boxes, a banner's, the set-menu banner's "Send the menu
 * link"). tests/beo-record-tones.check.ts measures them again and holds each at 4.5:1 or more.
 */
export const RECORD_TONE_CONTRAST: Readonly<Record<RecordTone, Readonly<Record<"text" | "ink" | "ink2" | "muted" | "accent", number>>>> = {
  green: { text: 7.01, ink: 15.21, ink2: 8.75, muted: 5.38, accent: 5.92 },
  amber: { text: 7.11, ink: 15.45, ink2: 8.89, muted: 5.46, accent: 6.01 },
  red: { text: 9.95, ink: 15.34, ink2: 8.83, muted: 5.43, accent: 5.97 },
  grey: { text: 6.96, ink: 14.82, ink2: 8.53, muted: 5.24, accent: 5.77 },
  neutral: { text: 8.75, ink: 15.44, ink2: 8.89, muted: 5.46, accent: 6.01 },
};

/**
 * A part's heading as a light band in its own colour (the four parts' dots, Money's ink-2):
 * the band's tint, about 8 parts in 100 of the dot's colour over white, and the dot's colour as
 * its left edge. Family links has no dot: a quiet band (`partBandStyle`).
 */
export const PART_BAND_FILL: Readonly<Record<string, string>> = {
  [T.dotEvent]: "#FAF0F5",
  [T.dotFood]: "#EEF4FA",
  [T.dotProgramme]: "#F4F2FB",
  [T.dotNotes]: "#F8F4EB",
  [T.ink2]: "#F3F2F1",
};

/** The class a tone is drawn with. */
export const toneClass = (tone: RecordTone): string => `br-tone-${tone}`;

/**
 * A part heading's band (`.br-part-band`): its tint and its left edge, from the part's dot. A part
 * with no dot (Family links) has a quiet band: the record's subtle tint and its line as the edge.
 */
export const partBandStyle = (dot: string | null): CSSProperties =>
  (dot ? { "--br-band-fill": PART_BAND_FILL[dot] ?? T.subtle, "--br-band-edge": dot } : { "--br-band-fill": T.subtle, "--br-band-edge": T.line }) as CSSProperties;

const SCOPES = [".beo-rec", ".beo-send"] as const;
/** One rule under both scopes: the record and the send windows (which may open over today's editor). */
const both = (selector: string, body: string): string =>
  `${SCOPES.map((scope) => selector.split(",").map((s) => `${scope} ${s.trim()}`).join(",")).join(",")}{${body}}`;

const toneVars = (tone: RecordTone): string => {
  const c = RECORD_TONE_TOKENS[tone];
  return `--br-t-fill:${c.fill};--br-t-edge:${c.edge};--br-t-text:${c.text};--br-t-icon:${c.icon}`;
};

const A = RECORD_TONE_TOKENS.amber;
const G = RECORD_TONE_TOKENS.green;
const R = RECORD_TONE_TOKENS.red;

export const RECORD_TONES_CSS = `
${SCOPES.join(",")}{${RECORD_TONES.map((tone) => {
  const c = RECORD_TONE_TOKENS[tone];
  return `--br-tone-${tone}:${c.fill};--br-tone-${tone}-edge:${c.edge};--br-tone-${tone}-text:${c.text};--br-tone-${tone}-icon:${c.icon}`;
}).join(";")}}
${RECORD_TONES.map((tone) => both(`.br-tone-${tone}`, toneVars(tone))).join("\n")}

/* A chip: a short state in words on its light tint ("Paid", "Not in yet", "Link expired"). */
${both(".br-chip", "display:inline-flex;align-items:center;gap:6px;max-width:100%;min-height:24px;padding:2px 10px;border:1px solid var(--br-t-edge,#DCD8D3);border-radius:999px;background:var(--br-t-fill,#F1F0EE);color:var(--br-t-text,#575049);font:600 13px/18px var(--br-font,'BEO Inter',system-ui,sans-serif);font-variant-numeric:tabular-nums;white-space:nowrap;vertical-align:middle;overflow:hidden;text-overflow:ellipsis")}
${both(".br-chip .br-chip-icon", "flex:none;color:var(--br-t-icon)")}
${both(".br-chip.br-chip-wrap", "white-space:normal;border-radius:12px;text-align:left")}
${both(".br-chip.br-chip-amount", "min-height:28px;padding:1px 10px;font-size:16px;line-height:24px")}

/* A note that says why a figure is missing, or what waits on a person, with its icon. */
${both(".br-note", "display:flex;align-items:flex-start;gap:8px;max-width:760px;margin:8px 0 0;padding:10px 14px;border:1px solid var(--br-t-edge,#DCD8D3);border-radius:8px;background:var(--br-t-fill,#F1F0EE);color:var(--br-t-text,#575049);font:400 13px/18px var(--br-font,'BEO Inter',system-ui,sans-serif);overflow-wrap:anywhere")}
${both(".br-note .br-note-icon", "flex:none;margin-top:1px;color:var(--br-t-icon)")}
${both(".br-note strong", "font-weight:600")}

/* A value in strong ink (an amount, a time, a count). */
${both(".br-strong", "font-weight:600;color:var(--br-ink,#1D1D1B)")}

/* The header: the party's status as a chip beside the type (on one line with the rest, as before). */
.beo-rec .br-status .br-chip,.beo-rec .br-ph-status .br-chip{margin:0 2px;min-height:22px;padding:1px 8px}
.beo-rec .br-ph-status .br-chip{margin:0;min-height:20px;padding:0 4px;border-radius:6px}

/* The five key facts: each a light tile by its state, a small icon by its label, white between
   the tiles (the tiles part them, so the rules between the cells go). The bar keeps its height. */
.beo-rec .br-sum,.beo-rec .br-ph-facts{background:var(--br-surface)}
.beo-rec .br-cell.br-cell-tiled{padding:8px}
.beo-rec .br-cell-tile{flex:1;min-width:0;width:100%;display:flex;flex-direction:column;justify-content:center;padding:0 16px;border-radius:8px;background:var(--br-t-fill);box-shadow:inset 0 0 0 1px var(--br-t-edge)}
.beo-rec .br-cell-tile .br-cell-label{display:flex;align-items:center;gap:6px;color:var(--br-t-text)}
.beo-rec .br-cell-tile .br-cell-icon{flex:none;color:var(--br-t-icon)}
.beo-rec .br-cell-tile .br-cell-value{color:var(--br-ink)}
.beo-rec .br-cell-tile.br-tone-red .br-cell-value,.beo-rec .br-cell-tile.br-tone-amber .br-cell-value,.beo-rec .br-cell-tile.br-tone-green .br-cell-value,.beo-rec .br-cell-tile.br-tone-grey .br-cell-value{color:var(--br-t-text)}
.beo-rec .br-cell-tile .br-cell-sub{color:var(--br-ink-2)}
.beo-rec .br-cell-tile.br-tone-red .br-cell-sub{color:var(--br-t-text)}
.beo-rec .br-cell.br-cell-tiled:hover{background:var(--br-surface)}
.beo-rec .br-cell.br-cell-tiled:hover .br-cell-tile{box-shadow:inset 0 0 0 1px var(--br-t-icon)}
@media (max-width: 1279px){
  .beo-rec .br-cell.br-cell-tiled{padding:8px 6px}
  .beo-rec .br-cell-tile{padding:0 8px}
}
@media (max-width: 1023px){
  .beo-rec .br-cell.br-cell-tiled{padding:6px}
  .beo-rec .br-cell-tile{padding:0 8px}
}
@media (max-width: 639px){
  .beo-rec .br-ph-facts .br-cell.br-cell-tiled{padding:6px 6px}
  .beo-rec .br-ph-facts .br-cell-tile{padding:0 10px}
}

/* The list on the left: "1 open" a small amber pill; the tick of a complete part green. */
.beo-rec .br-nav .br-mark-open,.beo-rec .br-ph-parts .br-mark-open{gap:6px;min-height:24px;padding:2px 10px;border:1px solid ${A.edge};border-radius:999px;background:${A.fill};color:${A.text}}
.beo-rec .br-nav .br-mark-open .br-dot,.beo-rec .br-ph-parts .br-mark-open .br-dot{width:6px;height:6px;background:${A.icon}}
.beo-rec .br-tick{color:${G.icon}}
/* The upright tablet's strip of parts: the pill as wide as the dot and words it replaces. */
@media (max-width: 1023px){
  .beo-rec .br-nav .br-mark-open{min-height:22px;padding:0 6px}
  .beo-rec .br-nav .br-mark-open .br-dot{display:none}
}

/* A part's heading: a light band in the part's own colour, its dot's colour as the left edge. */
.beo-rec .br-part-head.br-part-band{margin:0 0 8px;padding:0 8px 0 16px;border-radius:8px;background:var(--br-band-fill);box-shadow:inset 4px 0 0 var(--br-band-edge)}
.beo-rec .br-ph-bar.br-part-band{background:var(--br-band-fill);box-shadow:inset 0 -1px 0 var(--br-line),inset 4px 0 0 var(--br-band-edge);border-bottom:0}

/* The allergy line with nothing recorded: amber (a person asks the family), never green. */
.beo-rec .br-allergy-none{background:${A.fill};color:${A.text};box-shadow:inset 0 0 0 1px ${A.edge}}
.beo-rec .br-allergy-none .br-allergy-icon{color:${A.icon}}
.beo-rec .br-allergy-none .br-allergy-edit{color:${A.text}}
.beo-rec .br-allergy{box-shadow:inset 0 0 0 1px ${R.edge}}

/* Inside the parts: a set-menu choice not in yet, and an extra with no price, as amber chips. */
.beo-rec .br-choice-open{display:flex;width:fit-content;max-width:100%;min-height:32px;margin:4px 0;padding:4px 12px;border:1px solid ${A.edge};border-radius:8px;background:${A.fill};color:${A.text}}
.beo-rec .br-flag{padding:0 8px;border:1px solid ${A.edge};border-radius:999px;background:${A.fill};color:${A.text}}

/* SCRUM-1127: the programme (PART_ROUTES.md 18.4). A chip inside a line of words (a row's mark, an
   activity's "Not set"): it keeps the line's height, so no row grows, and wraps or is cut with its line. */
${both(".br-chip.br-chip-line", "display:inline;min-height:0;max-width:none;padding:0 6px;border-radius:6px;white-space:inherit;vertical-align:baseline;font-size:13px;line-height:18px;-webkit-box-decoration-break:clone;box-decoration-break:clone")}
/* In a window row's one line, cut at its end: the chip keeps its edge and cuts its own words. */
.beo-rec .br-pw-sub .br-chip.br-chip-line{display:inline-block;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;vertical-align:top;line-height:16px}
/* Times in strong ink, the rows the BEO makes too (their words stay quiet); the party's end plain. */
.beo-rec .br-prog-row.br-made .br-prog-time{color:var(--br-ink)}
.beo-rec .br-prog-row.br-prog-end .br-prog-time{color:var(--br-ink-2);font-weight:400}
.beo-rec .br-pw-row .br-pw-time{color:var(--br-ink)}
.beo-rec .br-pw-row.br-pw-end .br-pw-time{color:var(--br-ink-2);font-weight:400}
/* A question that waits on a person, in its tone (the same moment, a likely repeat): the note's look,
   its answers as they are. The edge is drawn inside, so the box keeps its size. */
.beo-rec .br-ask-box[data-tone]{background:var(--br-t-fill);box-shadow:inset 0 0 0 1px var(--br-t-edge)}
.beo-rec .br-ask-box[data-tone] .br-ask-q{display:flex;align-items:flex-start;gap:8px;color:var(--br-t-text)}
.beo-rec .br-ask-box[data-tone] .br-ask-q .br-note-icon{flex:none;margin-top:4px;color:var(--br-t-icon)}
.beo-rec .br-ask-box[data-tone] .br-tb:hover,.beo-rec .br-ask-box[data-tone] .br-qb:hover{background:rgba(29,29,27,.06)}
/* An edit window's banner in the send windows' colours: "Changed by … at …" amber, a refusal red, what
   loading the newest kept neutral; the tint spans the window, its note's icon before the words. */
.beo-rec .br-win-banner[data-tone]{background:var(--br-t-fill);color:var(--br-t-text);border-bottom-color:var(--br-t-edge)}
.beo-rec .br-win-banner[data-tone] .br-note-icon{display:inline-block;margin-right:8px;vertical-align:-3px;color:var(--br-t-icon)}

/* The Food & Drinks window's set-menu banner: the family's choices' tone across the whole row, its
   button ("Send the menu link") inside the tint, never on white beside it; the row keeps its height. */
.beo-rec .br-fw-setrow[data-tone]{padding:0 0 0 16px;border-radius:8px;background:var(--br-t-fill);box-shadow:inset 0 0 0 1px var(--br-t-edge)}
.beo-rec .br-fw-setrow[data-tone] .br-mu{color:var(--br-t-text)}
.beo-rec .br-fw-setrow[data-tone] .br-tb{margin-right:0}
.beo-rec .br-fw-setrow[data-tone] .br-tb:hover{background:rgba(29,29,27,.06)}
`;

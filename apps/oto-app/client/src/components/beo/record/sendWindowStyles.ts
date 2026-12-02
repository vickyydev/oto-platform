import { RECORD_TOKENS as T } from "./recordStyles";
import { RECORD_TONES_CSS, RECORD_TONE_TOKENS } from "./recordTones";

const A = RECORD_TONE_TOKENS.amber;
const N = RECORD_TONE_TOKENS.neutral;

/**
 * SCRUM-1116: THE LOOK OF THE WINDOW THAT ASKS BEFORE ANYTHING IS SENT TO A FAMILY, in the
 * record's look (recordStyles.ts: the coral main action, Prompt 600 for the title, Inter for the
 * text), and its own so the same window reads the same over today's BEO editor, where the
 * record's style sheet is not on the page. Everything sits under `.beo-send` (the window) and
 * `.beo-send-scrim` (its own dim layer, above the record's frame and its dialogs).
 *
 * The record's fonts are named again here (the same files, served with the app), so the title is
 * Prompt wherever the window opens.
 *
 * In the record's tones (recordTones.ts, carried here so they hold over today's editor too): who
 * receives it and the message on the calm tint, the link made on Send marked amber, "This changed
 * since you looked" an amber note, a refusal a red one.
 */

const FONT_DIR = "/beo-record/fonts";
const LATIN = "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD";
const THAI = "U+02D7, U+0303, U+0331, U+0E01-0E5B, U+200C-200D, U+25CC";
const face = (family: string, file: string, weight: string, range: string) =>
  `@font-face{font-family:'${family}';font-style:normal;font-weight:${weight};font-display:swap;src:url('${FONT_DIR}/${file}') format('woff2');unicode-range:${range}}`;

const FONT = "'BEO Inter','BEO Noto Sans Thai',system-ui,sans-serif";
const TITLE = "'BEO Prompt','BEO Inter','BEO Noto Sans Thai',system-ui,sans-serif";

export const SEND_WINDOW_CSS = `
${face("BEO Inter", "inter-latin.woff2", "400 700", LATIN)}
${face("BEO Prompt", "prompt-600-latin.woff2", "600", LATIN)}
${face("BEO Prompt", "prompt-600-thai.woff2", "600", THAI)}
${face("BEO Noto Sans Thai", "noto-sans-thai-thai.woff2", "400 700", THAI)}
${RECORD_TONES_CSS}
.beo-send-scrim{position:fixed;inset:0;z-index:70;background:rgba(29,29,27,.32)}
.beo-send{position:fixed;left:50%;top:50%;z-index:71;transform:translate(-50%,-50%);width:min(560px,calc(100vw - 32px));max-height:calc(100vh - 32px);overflow:auto;padding:32px;background:${T.surface};border-radius:16px;box-shadow:0 24px 64px -16px rgba(29,29,27,.35);font:400 16px/24px ${FONT};color:${T.ink};-webkit-font-smoothing:antialiased;text-align:left}
.beo-send *,.beo-send *::before,.beo-send *::after{box-sizing:border-box}
.beo-send:focus{outline:none}
.beo-send :focus{outline:none}
.beo-send :focus-visible{outline:2px solid ${T.accent};outline-offset:2px}
.beo-send .bsw-title{margin:0;font:600 18px/26px ${TITLE};color:${T.ink}}
.beo-send .bsw-lead{margin:8px 0 0;font:400 16px/24px ${FONT};color:${T.ink2}}
.beo-send .bsw-row{display:grid;grid-template-columns:88px minmax(0,1fr);column-gap:16px;align-items:start;margin-top:16px}
.beo-send .bsw-label{padding-top:3px;font:600 13px/18px ${FONT};color:${T.ink2}}
.beo-send .bsw-value{min-width:0;font:600 16px/24px ${FONT};color:${T.ink};overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
.beo-send .bsw-quote{margin:0;padding:12px 16px;border-left:3px solid ${N.edge};border-radius:0 8px 8px 0;background:${N.fill};font:400 16px/24px ${FONT};color:${T.ink};white-space:pre-wrap;overflow-wrap:anywhere}
.beo-send .bsw-ph{padding:0 4px;border:1px dashed ${A.icon};border-radius:4px;background:${A.fill};font-weight:600;color:${A.text};white-space:normal}
.beo-send .bsw-row .bsw-label{padding-top:7px}
.beo-send .bsw-to{display:inline-block;max-width:100%;padding:4px 12px;border-radius:8px;background:${N.fill};box-shadow:inset 0 0 0 1px ${N.edge};color:${T.ink}}
.beo-send .br-note{margin:16px 0 0;font-weight:600}
.beo-send .bsw-lead + .br-note{margin-top:12px}
.beo-send .bsw-quiet{margin:16px 0 0;font:400 13px/18px ${FONT};color:${T.muted}}
.beo-send .bsw-said{margin:16px 0 0;font:400 13px/18px ${FONT};color:${T.ink2}}
.beo-send .bsw-notice{margin:16px 0 0;padding:8px 12px;border-radius:8px;background:${T.subtle};font:600 13px/18px ${FONT};color:${T.accentText}}
.beo-send .bsw-refused{margin:16px 0 0;font:600 13px/18px ${FONT};color:${T.accentText}}
.beo-send .bsw-actions{margin-top:32px;display:flex;justify-content:flex-end;align-items:center;flex-wrap:wrap;gap:8px}
.beo-send .bsw-pb{display:inline-flex;align-items:center;justify-content:center;height:44px;padding:0 24px;border:0;border-radius:8px;background:${T.accent};color:#FFFFFF;font:600 16px/24px ${FONT};white-space:nowrap;cursor:pointer}
.beo-send .bsw-pb:hover{background:${T.accentText}}
.beo-send .bsw-pb:active{background:${T.accentPressed}}
.beo-send .bsw-pb:disabled{opacity:.6;cursor:default;background:${T.accent}}
.beo-send .bsw-qb{display:inline-flex;align-items:center;gap:8px;height:44px;padding:0 12px;border:0;border-radius:8px;background:transparent;color:${T.ink};font:600 16px/24px ${FONT};white-space:nowrap;cursor:pointer}
.beo-send .bsw-qb:hover{background:${T.subtle}}
.beo-send .bsw-qb:disabled{color:${T.disabled};background:transparent;cursor:default}
.beo-send .bsw-select{display:block;height:44px;min-width:160px;padding:0 12px;border:1px solid ${T.control};border-radius:8px;background:${T.surface};font:400 16px/24px ${FONT};color:${T.ink}}
@media (max-width: 639px){
  .beo-send{padding:24px 16px}
  .beo-send .bsw-row{grid-template-columns:minmax(0,1fr);row-gap:4px}
  .beo-send .bsw-actions{margin-top:24px}
}
`;

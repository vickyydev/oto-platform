/**
 * SCRUM-1094 (BEO redesign story B, B6; BUILD_PLAN.md 4.9, MINIMAL_BRIEF.md 2.1 to 2.13):
 * THE BEO RECORD'S LOOK, scoped to the record so no other screen of the app changes.
 *
 * V1: one coral main action, `#C04F15` (hover `#9E4011`, pressed `#84350E`), deepened from the
 * POS's coral so white text on it passes (redesign/BRAND.md 3.2). V2: Prompt 600 for the party
 * name, part and window titles; Inter 400/600 for everything else; Noto Sans Thai behind both.
 * The fonts are served with the app (`client/public/beo-record/fonts/`, its README), under names
 * of their own, never from an outside host.
 *
 * Everything sits under `.beo-rec` (the record's root) or `.beo-rec-scrim` (the dim layer over
 * the calendar): tokens as custom properties, then the building blocks the boards draw
 * (`boards/C-*.dc.html`): buttons, the menu, rows, dish rows, labels, the allergy line, the frame.
 * Stories C, D and I build their windows and steps from the same classes.
 *
 * Four layouts, the same breakpoints as useRecordLayout.ts: wide (C-Overview), a landscape
 * tablet up to 1279 (C-Tablet), an upright tablet up to 1023 (C-TabletUpright), a phone up to 639
 * (C-Phone, its own overview and part pages: `.br-ph-*`). The read-only Party Details page draws
 * the same parts narrow at any width (`.br-details.br-compact`).
 *
 * A string, rendered once by the record as a <style> element, rather than an imported .css
 * file: the app's screen checks bundle the client with esbuild without an output folder, where a
 * CSS import cannot be bundled.
 */

const FONT_DIR = "/beo-record/fonts";

const LATIN = "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD";
const LATIN_EXT = "U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C4, U+2113, U+2C60-2C7F, U+A720-A7FF";
const CYRILLIC = "U+0301, U+0400-045F, U+0490-0491, U+04B0-04B1, U+2116";
const THAI = "U+02D7, U+0303, U+0331, U+0E01-0E5B, U+200C-200D, U+25CC";

const face = (family: string, file: string, weight: string, range: string) =>
  `@font-face{font-family:'${family}';font-style:normal;font-weight:${weight};font-display:swap;src:url('${FONT_DIR}/${file}') format('woff2');unicode-range:${range}}`;

const FONTS = [
  face("BEO Inter", "inter-latin.woff2", "400 700", LATIN),
  face("BEO Inter", "inter-latin-ext.woff2", "400 700", LATIN_EXT),
  face("BEO Inter", "inter-cyrillic.woff2", "400 700", CYRILLIC),
  face("BEO Prompt", "prompt-600-latin.woff2", "600", LATIN),
  face("BEO Prompt", "prompt-600-latin-ext.woff2", "600", LATIN_EXT),
  face("BEO Prompt", "prompt-600-thai.woff2", "600", THAI),
  // The baht sign (U+0E3F) is in the Thai block: Inter has none, so it comes from here.
  face("BEO Noto Sans Thai", "noto-sans-thai-thai.woff2", "400 700", THAI),
].join("\n");

/** The record's tokens (MINIMAL_BRIEF.md 2.1, 2.2), as custom properties a pane or window can read. */
export const RECORD_TOKENS = {
  surface: "#FFFFFF",
  subtle: "#F6F3EF",
  line: "#E6E0D9",
  control: "#8C8279",
  ink: "#1D1D1B",
  ink2: "#4A433D",
  muted: "#6B6259",
  disabled: "#A39A91",
  accent: "#C04F15",
  accentText: "#9E4011",
  accentPressed: "#84350E",
  dotEvent: "#C23E82",
  dotFood: "#2C78C2",
  dotProgramme: "#7A5CC8",
  dotNotes: "#A87800",
  allergy: "#9B1B12",
  allergyText: "#7A1209",
  allergyFill: "#FFF1EF",
} as const;

const T = RECORD_TOKENS;

export const BEO_RECORD_CSS = `
${FONTS}
.beo-rec-scrim{position:fixed;inset:0;z-index:50;background:rgba(29,29,27,.48)}
.beo-rec{
  --br-surface:${T.surface};--br-subtle:${T.subtle};--br-line:${T.line};--br-control:${T.control};
  --br-ink:${T.ink};--br-ink-2:${T.ink2};--br-muted:${T.muted};--br-disabled:${T.disabled};
  --br-accent:${T.accent};--br-accent-text:${T.accentText};--br-accent-pressed:${T.accentPressed};
  --br-dot-event:${T.dotEvent};--br-dot-food:${T.dotFood};--br-dot-programme:${T.dotProgramme};--br-dot-notes:${T.dotNotes};
  --br-allergy:${T.allergy};--br-allergy-text:${T.allergyText};--br-allergy-fill:${T.allergyFill};
  --br-scrim-2:rgba(29,29,27,.32);
  --br-shadow-modal:0 24px 64px -16px rgba(29,29,27,.35);
  --br-shadow-pop:0 8px 24px -8px rgba(29,29,27,.18);
  --br-font:'BEO Inter','BEO Noto Sans Thai',system-ui,sans-serif;
  --br-font-title:'BEO Prompt','BEO Inter','BEO Noto Sans Thai',system-ui,sans-serif;
  font-family:var(--br-font);font-size:16px;line-height:24px;font-weight:400;color:var(--br-ink);
  -webkit-font-smoothing:antialiased;
}
.beo-rec *,.beo-rec *::before,.beo-rec *::after{box-sizing:border-box}
.beo-rec button,.beo-rec input,.beo-rec textarea,.beo-rec select{font-family:inherit;color:inherit}
.beo-rec button{cursor:pointer}
.beo-rec button:disabled{cursor:default}
.beo-rec :focus{outline:none}
.beo-rec :focus-visible{outline:2px solid var(--br-accent);outline-offset:2px}
.beo-rec input:focus-visible,.beo-rec textarea:focus-visible{outline-offset:0}
.beo-rec a{color:var(--br-accent-text)}
.beo-rec a:hover{color:var(--br-accent-pressed)}
.beo-rec .br-num{font-variant-numeric:tabular-nums}

/* Type (2.2): four sizes, two weights. */
.beo-rec .br-title{margin:0;font:600 24px/32px var(--br-font-title);color:var(--br-ink)}
.beo-rec .br-h2{margin:0;flex:1;min-width:0;font:600 18px/26px var(--br-font-title);color:var(--br-ink)}
.beo-rec .br-h3{margin:0;font:600 16px/24px var(--br-font);color:var(--br-ink)}
.beo-rec .br-body{font:400 16px/24px var(--br-font);color:var(--br-ink)}
.beo-rec .br-lb{font:600 13px/18px var(--br-font);color:var(--br-ink-2)}
.beo-rec .br-mu{font:400 13px/18px var(--br-font);color:var(--br-muted)}
.beo-rec .br-empty{color:var(--br-muted)}

/* Buttons (2.7, 2.12): one coral primary at a time; text, quiet, icon and outline buttons. */
.beo-rec .br-pb{display:inline-flex;align-items:center;justify-content:center;height:44px;padding:0 24px;border:0;border-radius:8px;background:var(--br-accent);color:#FFFFFF;font:600 16px/24px var(--br-font);white-space:nowrap}
.beo-rec .br-pb:hover{background:var(--br-accent-text)}
.beo-rec .br-pb:active{background:var(--br-accent-pressed)}
.beo-rec .br-tb,.beo-rec .br-qb{display:inline-flex;align-items:center;gap:8px;height:44px;padding:0 8px;border:0;border-radius:8px;background:transparent;font:600 16px/24px var(--br-font);white-space:nowrap;text-decoration:none}
.beo-rec .br-tb{color:var(--br-accent-text)}
.beo-rec .br-qb{color:var(--br-ink)}
.beo-rec .br-ib{display:inline-flex;align-items:center;justify-content:center;width:44px;height:44px;flex:none;padding:0;border:0;border-radius:8px;background:transparent;color:var(--br-ink-2)}
.beo-rec .br-ob{display:inline-flex;align-items:center;gap:8px;height:44px;flex:none;padding:0 16px;border:1px solid var(--br-control);border-radius:8px;background:var(--br-surface);color:var(--br-ink);font:600 16px/24px var(--br-font);text-decoration:none;white-space:nowrap}
.beo-rec .br-tb:hover,.beo-rec .br-qb:hover,.beo-rec .br-ib:hover,.beo-rec .br-ob:hover,.beo-rec .br-hover:hover{background:var(--br-subtle)}
.beo-rec .br-icon{flex:none;color:var(--br-ink-2)}

/* Markers (2.9). */
.beo-rec .br-dot{display:inline-block;width:8px;height:8px;border-radius:50%;flex:none;background:var(--br-accent)}
.beo-rec .br-part-dot{display:inline-block;width:8px;height:8px;border-radius:50%;flex:none}
.beo-rec .br-mark-open{display:inline-flex;align-items:center;gap:8px;font:600 13px/18px var(--br-font);color:var(--br-accent-text);white-space:nowrap}
.beo-rec .br-mark-quiet{font:400 13px/18px var(--br-font);color:var(--br-muted);white-space:nowrap}

/* Popovers and the More menu (2.4, 2.7). */
.beo-rec-pop{padding:8px 0;background:${T.surface};border:1px solid ${T.line};border-radius:8px;box-shadow:0 8px 24px -8px rgba(29,29,27,.18);font-family:'BEO Inter','BEO Noto Sans Thai',system-ui,sans-serif;z-index:60;min-width:296px}
.beo-rec-pop .br-mi{display:flex;align-items:center;gap:8px;width:100%;height:44px;padding:0 16px;border:0;background:transparent;text-align:left;font:400 16px/24px 'BEO Inter','BEO Noto Sans Thai',system-ui,sans-serif;color:${T.ink};white-space:nowrap;cursor:pointer;outline:none}
.beo-rec-pop .br-mi[data-highlighted],.beo-rec-pop .br-mi:hover{background:${T.subtle}}
.beo-rec-pop .br-mi[data-disabled]{color:${T.disabled};cursor:default}
.beo-rec-pop .br-sep{height:1px;margin:8px 0;background:${T.line}}

/* A read-only part (2.10). */
.beo-rec .br-part-head{display:flex;align-items:center;gap:8px;min-height:48px}
.beo-rec .br-rr{display:grid;grid-template-columns:208px minmax(0,1fr);column-gap:16px;align-items:start;padding:8px 0}
.beo-rec .br-rr3{display:grid;grid-template-columns:208px minmax(0,1fr) minmax(120px,max-content);column-gap:16px;align-items:start;padding:8px 0}
.beo-rec .br-rl{display:flex;align-items:center;gap:8px;padding-top:3px;font:600 13px/18px var(--br-font);color:var(--br-ink-2)}
.beo-rec .br-dr{display:grid;grid-template-columns:minmax(0,1fr) 96px;align-items:center;min-height:32px}
.beo-rec .br-dn{min-width:0;font:400 16px/24px var(--br-font);color:var(--br-ink)}
.beo-rec .br-dc{text-align:right;font:600 16px/24px var(--br-font);font-variant-numeric:tabular-nums;color:var(--br-ink)}
.beo-rec .br-group{display:flex;align-items:center;min-height:40px}
.beo-rec .br-rule{height:1px;margin:24px 0;background:var(--br-line)}

/* The allergy line (2.13): the only red. */
.beo-rec .br-allergy{display:flex;align-items:flex-start;gap:8px;min-height:48px;padding:12px 16px;border-radius:8px;background:var(--br-allergy-fill);font:600 16px/24px var(--br-font);color:var(--br-allergy-text)}
.beo-rec .br-allergy .br-allergy-icon{flex:none;margin-top:4px;color:var(--br-allergy)}
.beo-rec .br-allergy-none{display:flex;align-items:flex-start;gap:8px;min-height:48px;padding:12px 16px;border-radius:8px;background:var(--br-subtle);font:600 16px/24px var(--br-font);color:var(--br-ink)}
.beo-rec .br-allergy-none .br-allergy-icon{flex:none;margin-top:4px;color:var(--br-ink-2)}

/* Controls (2.12), for the edit windows. */
.beo-rec .br-in{display:block;width:100%;height:44px;padding:0 12px;border:1px solid var(--br-control);border-radius:8px;background:var(--br-surface);font:400 16px/24px var(--br-font);color:var(--br-ink)}
.beo-rec .br-in::placeholder,.beo-rec .br-ta::placeholder{color:var(--br-muted);opacity:1}
.beo-rec .br-tm{width:88px;padding:0 8px;text-align:center;font-variant-numeric:tabular-nums;flex:none}
.beo-rec .br-ct{width:72px;text-align:right;font-weight:600;font-variant-numeric:tabular-nums;flex:none}
.beo-rec .br-ta{display:block;width:100%;min-height:80px;padding:12px 16px;border:1px solid var(--br-control);border-radius:8px;background:var(--br-surface);font:400 16px/24px var(--br-font);color:var(--br-ink);resize:vertical}

/* The frame (2.6, 3.C): a full-screen modal over the Events calendar. */
.beo-rec.br-frame{position:fixed;left:16px;top:16px;right:16px;bottom:16px;z-index:50;display:flex;flex-direction:column;overflow:hidden;background:var(--br-surface);border-radius:16px;box-shadow:var(--br-shadow-modal)}
.beo-rec.br-frame:focus,.beo-rec.br-frame:focus-visible{outline:none}
.beo-rec .br-header{flex:none;height:96px;padding:0 32px;border-bottom:1px solid var(--br-line);display:flex;align-items:flex-start;gap:24px}
.beo-rec .br-header-text{flex:1;min-width:0;padding-top:20px}
.beo-rec .br-header-line1{display:flex;align-items:baseline;gap:16px;min-width:0}
.beo-rec .br-header-line1 .br-title{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
.beo-rec .br-header-when{font:400 16px/24px var(--br-font);color:var(--br-ink-2);font-variant-numeric:tabular-nums;white-space:nowrap}
.beo-rec .br-status{margin:8px 0 0;font:400 13px/18px var(--br-font);color:var(--br-ink-2);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.beo-rec .br-status .br-saved{color:var(--br-muted)}
.beo-rec .br-header-actions{align-self:center;flex:none;display:flex;align-items:center;gap:8px}
.beo-rec .br-sum{flex:none;height:88px;border-bottom:1px solid var(--br-line);display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:1px;background:var(--br-line)}
.beo-rec .br-cell{display:flex;flex-direction:column;justify-content:center;min-width:0;height:100%;padding:0 24px;border:0;background:var(--br-surface);text-align:left;color:var(--br-ink)}
.beo-rec .br-cell:hover{background:var(--br-subtle)}
.beo-rec .br-cell-label{font:600 13px/18px var(--br-font);color:var(--br-muted);white-space:nowrap}
.beo-rec .br-cell-value{max-width:100%;font:600 16px/24px var(--br-font);font-variant-numeric:tabular-nums;color:var(--br-ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.beo-rec .br-cell-sub{max-width:100%;font:400 13px/18px var(--br-font);font-variant-numeric:tabular-nums;color:var(--br-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.beo-rec .br-cell.br-cell-allergy{padding:8px}
.beo-rec .br-cell-allergy-inner{flex:1;min-width:0;width:100%;display:flex;flex-direction:column;justify-content:center;padding:0 16px;border-radius:8px}
.beo-rec .br-cell-allergy-inner.br-recorded{background:var(--br-allergy-fill)}
.beo-rec .br-cell-allergy-inner.br-recorded .br-cell-label,.beo-rec .br-cell-allergy-inner.br-recorded .br-cell-value,.beo-rec .br-cell-allergy-inner.br-recorded .br-cell-sub{color:var(--br-allergy-text)}
.beo-rec .br-cell-allergy-inner.br-recorded .br-allergy-icon{color:var(--br-allergy)}
.beo-rec .br-cell-allergy-inner.br-none{background:var(--br-subtle)}
.beo-rec .br-cell-allergy-inner.br-none .br-cell-label,.beo-rec .br-cell-allergy-inner.br-none .br-cell-sub{color:var(--br-ink-2)}
.beo-rec .br-cell-allergy-inner.br-none .br-allergy-icon{color:var(--br-ink-2)}
.beo-rec .br-cell-allergy-inner .br-cell-label{display:flex;align-items:center;gap:8px}
.beo-rec .br-body-row{flex:1;min-height:0;display:flex}
.beo-rec .br-nav{flex:none;width:264px;padding:24px 16px;border-right:1px solid var(--br-line);display:flex;flex-direction:column;gap:4px;overflow-y:auto}
.beo-rec .br-nav-item{display:flex;align-items:center;gap:12px;width:100%;height:48px;flex:none;padding:0 12px;border:0;border-radius:8px;background:transparent;text-align:left;color:var(--br-ink);font:400 16px/24px var(--br-font)}
.beo-rec .br-nav-item:hover{background:var(--br-subtle)}
.beo-rec .br-nav-item[aria-current="true"]{background:var(--br-subtle);font-weight:600}
.beo-rec .br-nav-label{white-space:nowrap}
.beo-rec .br-nav-rule{height:1px;margin:12px 0;flex:none;background:var(--br-line)}
.beo-rec .br-pane{flex:1;min-width:0;overflow:auto;padding:32px 48px}
.beo-rec .br-pane-body{max-width:1048px}
.beo-rec .br-message{max-width:560px;margin:96px auto 0;text-align:center}
.beo-rec .br-message .br-h2{flex:none}

/* The read-only parts (B4, B5; boards/C-Overview, C-Money). */
.beo-rec .br-pane-sub{margin:0;font:400 13px/18px var(--br-font);color:var(--br-muted)}
.beo-rec .br-intro{margin:0;max-width:760px;font:400 16px/24px var(--br-font);color:var(--br-ink-2)}
.beo-rec .br-block{margin-top:8px;max-width:760px}
.beo-rec .br-block+.br-block{margin-top:24px}
.beo-rec .br-val{min-width:0;font:400 16px/24px var(--br-font);color:var(--br-ink);overflow-wrap:anywhere}
.beo-rec .br-val.br-empty{color:var(--br-muted)}
.beo-rec .br-val-extra{color:var(--br-muted)}
.beo-rec .br-pre{white-space:pre-line}
.beo-rec .br-swatch{display:inline-block;width:16px;height:16px;margin-right:8px;border-radius:4px;border:1px solid var(--br-line);vertical-align:-3px}
.beo-rec .br-older-title{margin:24px 0 0;font:600 13px/18px var(--br-font);color:var(--br-muted)}
.beo-rec .br-cols{display:flex;flex-wrap:wrap;align-items:flex-start;gap:24px 48px;margin-top:24px}
.beo-rec .br-col{flex:1 1 380px;min-width:0;max-width:500px;display:flex;flex-direction:column;gap:24px}
.beo-rec .br-group-extra{font:400 16px/24px var(--br-font);color:var(--br-muted);white-space:pre-wrap}
.beo-rec .br-dish-note{color:var(--br-muted)}
.beo-rec .br-flag{display:inline-block;margin-left:8px;font:600 13px/18px var(--br-font);color:var(--br-accent-text);white-space:nowrap}
.beo-rec .br-choice-open{display:flex;align-items:center;gap:8px;min-height:32px;font:600 16px/24px var(--br-font);color:var(--br-allergy-text)}
.beo-rec .br-included-label{display:flex;align-items:center;height:24px;margin-top:8px;font:600 13px/18px var(--br-font);color:var(--br-muted)}
.beo-rec .br-foot{margin:8px 0 0;font:400 13px/18px var(--br-font);color:var(--br-muted)}
.beo-rec .br-sr{display:grid;grid-template-columns:120px minmax(0,1fr);column-gap:16px;align-items:center;min-height:32px}
.beo-rec .br-sr .br-lb{display:flex;align-items:center;gap:8px}
.beo-rec .br-allergy-lines{display:flex;flex-direction:column;min-width:0;overflow-wrap:anywhere}
.beo-rec .br-allergy-from{margin-top:4px;font:400 13px/18px var(--br-font);color:var(--br-allergy-text)}
.beo-rec .br-allergy-none .br-dot{margin-top:8px}
.beo-rec .br-prog{margin-top:16px;max-width:900px}
.beo-rec .br-prog-head,.beo-rec .br-prog-row{display:grid;grid-template-columns:64px minmax(0,1fr) 224px;column-gap:16px}
.beo-rec .br-prog-head{align-items:center;height:32px;border-bottom:1px solid var(--br-line)}
.beo-rec .br-prog-row{align-items:start;padding:6px 0}
.beo-rec .br-prog-time{display:flex;align-items:center;gap:8px;font:600 16px/24px var(--br-font);font-variant-numeric:tabular-nums;color:var(--br-ink)}
.beo-rec .br-prog-name{min-width:0;display:flex;flex-direction:column;font:400 16px/24px var(--br-font);color:var(--br-ink);overflow-wrap:anywhere}
.beo-rec .br-prog-row.br-made .br-prog-time,.beo-rec .br-prog-row.br-made .br-prog-name{color:var(--br-ink-2)}
.beo-rec .br-prog-source{display:inline-flex;align-items:center;gap:4px}
.beo-rec .br-prog-who{min-width:0;font:400 16px/24px var(--br-font);color:var(--br-ink);overflow-wrap:anywhere}
.beo-rec .br-mark{font:600 13px/18px var(--br-font);color:var(--br-ink-2)}
.beo-rec .br-bd{margin-top:8px;max-width:760px}
.beo-rec .br-bd-row{display:grid;grid-template-columns:minmax(0,1fr) minmax(120px,max-content);column-gap:16px;align-items:center;min-height:40px}
.beo-rec .br-bd-row.br-rule-top{margin-top:8px;border-top:1px solid var(--br-line)}
.beo-rec .br-bd-label{min-width:0;font:400 16px/24px var(--br-font);color:var(--br-ink)}
.beo-rec .br-bd-row.br-strong .br-bd-label{font-weight:600}
.beo-rec .br-bd-amount{text-align:right;font:600 16px/24px var(--br-font);font-variant-numeric:tabular-nums;color:var(--br-ink)}
.beo-rec .br-rule.br-narrow{max-width:760px}
.beo-rec .br-actions{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:8px 0 0 -8px}
.beo-rec .br-actions>.br-mu{padding-left:8px}
.beo-rec .br-inline{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-top:8px}
.beo-rec .br-money-in{width:160px;text-align:right;font-variant-numeric:tabular-nums}
.beo-rec .br-said{margin:8px 0 0;max-width:760px;font:400 13px/18px var(--br-font);color:var(--br-ink-2)}
.beo-rec .br-refused{margin:8px 0 0;max-width:760px;font:600 13px/18px var(--br-font);color:var(--br-accent-text)}
.beo-rec .br-select{appearance:auto;width:auto;min-width:160px}
.beo-rec .br-field{display:flex;flex-direction:column;gap:8px;margin-top:24px}
.beo-rec .br-field .br-lb{color:var(--br-ink-2)}
.beo-rec .br-tb:disabled,.beo-rec .br-qb:disabled,.beo-rec .br-ob:disabled{color:var(--br-disabled);background:transparent}
.beo-rec .br-pb:disabled{opacity:.6}

/* Dialogs inside the record (the leave question; story C's windows). */
.beo-rec-dialog-scrim{position:fixed;inset:0;z-index:60;background:rgba(29,29,27,.32)}
.beo-rec.br-ask{position:fixed;left:50%;top:50%;z-index:61;transform:translate(-50%,-50%);width:min(520px,calc(100vw - 32px));padding:32px;background:var(--br-surface);border-radius:16px;box-shadow:var(--br-shadow-modal)}
.beo-rec .br-ask-actions{margin-top:32px;display:flex;justify-content:flex-end;align-items:center;flex-wrap:wrap;gap:8px}

/* SCRUM-1095 (story C): an edit window over the dimmed record (boards/C-Overview, C-Tablet,
   C-TabletUpright: "Edit window: only that part's fields, one Save"). Wide: centred, the part's
   own width, at most 904 tall; a tablet: 24 px in from each edge; upright: 16 px. Its height
   follows the visible part of the screen (--br-vvh, --br-vvt: the on-screen keyboard), so the
   footer with Save stays above the keyboard (risk C2). */
.beo-rec-scrim.br-win-scrim{z-index:55;background:rgba(29,29,27,.32)}
.beo-rec.br-win{position:fixed;z-index:56;left:50%;top:calc(var(--br-vvt,0px) + var(--br-vvh,100vh) / 2);transform:translate(-50%,-50%);width:min(var(--br-win-w,1088px),calc(100vw - 32px));max-height:min(904px,calc(var(--br-vvh,100vh) - 32px));display:flex;flex-direction:column;overflow:hidden;background:var(--br-surface);border-radius:16px;box-shadow:var(--br-shadow-modal)}
.beo-rec.br-win.br-win-tall{height:min(904px,calc(var(--br-vvh,100vh) - 32px))}
.beo-rec.br-win:focus,.beo-rec.br-win:focus-visible{outline:none}
.beo-rec .br-win-head{flex:none;height:72px;padding:0 24px 0 32px;border-bottom:1px solid var(--br-line);display:flex;align-items:center;gap:8px}
.beo-rec .br-win-head .br-h2{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.beo-rec .br-win-body{position:relative;flex:1 1 auto;min-height:0;overflow:auto;padding:32px}
.beo-rec .br-win-foot{flex:none;height:80px;padding:0 32px;border-top:1px solid var(--br-line);display:flex;align-items:center;gap:8px}
.beo-rec .br-win-foot .br-mu{flex:1;min-width:0}
.beo-rec .br-win-banner{flex:none;display:flex;flex-wrap:wrap;align-items:center;gap:8px 16px;margin:0;padding:12px 32px;border-bottom:1px solid var(--br-line);background:var(--br-subtle);font:400 16px/24px var(--br-font);color:var(--br-ink)}
.beo-rec .br-win-banner .br-win-banner-words{flex:1 1 320px;min-width:0}
/* A refusal's banner and the question before a Save carry .br-refused for their weight; the Money
   part's own .br-refused line (760 wide, a margin above) must not narrow them: the tint spans the window. */
.beo-rec .br-win-banner.br-refused{max-width:none;margin:0}
.beo-rec .br-win-banner.br-refused .br-win-banner-words{font-weight:600}
.beo-rec .br-win-banner .br-dot{margin-right:8px;vertical-align:2px}
.beo-rec .br-win-cols{display:flex;flex-wrap:wrap;align-items:flex-start;gap:24px 48px}
.beo-rec .br-win-col{flex:1 1 400px;min-width:0;max-width:488px;display:flex;flex-direction:column;gap:24px}
.beo-rec .br-fld{display:flex;flex-direction:column;gap:8px;min-width:0}
.beo-rec .br-fld-row{display:flex;gap:16px;align-items:flex-end}
.beo-rec .br-fld-row>.br-fld{flex:1;min-width:0}
.beo-rec .br-fld-row>.br-fld.br-fit{flex:none}
.beo-rec .br-fld .br-lb{display:inline-flex;align-items:center;gap:8px}
.beo-rec .br-pick{position:relative;display:block}
.beo-rec .br-pick select{appearance:none;-webkit-appearance:none;padding-right:40px;cursor:pointer}
.beo-rec .br-pick .br-pick-icon{position:absolute;right:12px;top:14px;pointer-events:none;color:var(--br-ink-2)}
.beo-rec .br-seg{display:inline-flex;align-items:center;flex-wrap:wrap;gap:4px;align-self:flex-start;min-height:44px;padding:4px;border-radius:8px;background:var(--br-subtle)}
.beo-rec .br-seg button{height:36px;padding:0 12px;border:1px solid transparent;border-radius:8px;background:transparent;color:var(--br-ink-2);font:400 16px/24px var(--br-font);white-space:nowrap}
.beo-rec .br-seg button[aria-pressed="true"]{border-color:var(--br-control);background:var(--br-surface);color:var(--br-ink);font-weight:600}
.beo-rec .br-ask-box{display:flex;flex-direction:column;gap:8px;padding:16px;border-radius:8px;background:var(--br-subtle)}
.beo-rec .br-ask-box .br-ask-q{font:600 16px/24px var(--br-font);color:var(--br-ink)}
.beo-rec .br-ask-box .br-actions{margin-top:0}
.beo-rec .br-addon{display:flex;flex-wrap:wrap;align-items:center;gap:8px;min-height:56px;padding:4px 0}
.beo-rec .br-addon-name{flex:1 1 160px;min-width:0;display:flex;flex-direction:column}
.beo-rec .br-addon-price{display:inline-flex;align-items:center;gap:4px}
.beo-rec .br-check{display:inline-flex;align-items:center;gap:8px;font:400 13px/18px var(--br-font);color:var(--br-muted);cursor:pointer}
.beo-rec .br-check input{width:16px;height:16px;margin:0;accent-color:var(--br-accent)}
.beo-rec .br-swatches{display:flex;flex-wrap:wrap;gap:8px}
.beo-rec .br-swatch-pick{width:44px;height:44px;padding:0;border:2px solid transparent;border-radius:50%;background:transparent;display:inline-flex;align-items:center;justify-content:center}
.beo-rec .br-swatch-pick[aria-pressed="true"]{border-color:var(--br-ink)}
.beo-rec .br-swatch-pick span{display:block;width:28px;height:28px;border-radius:50%}
.beo-rec .br-alert-line{display:flex;align-items:center;gap:8px;font:400 13px/18px var(--br-font);color:var(--br-ink)}
.beo-rec .br-alert-line svg{flex:none;color:var(--br-accent)}
.beo-rec .br-in.br-wrong{border:2px solid var(--br-accent);padding-left:11px;padding-right:11px}
/* SCRUM-1095 (C2, boards/C-Food): the Food & Drinks window. The Allergy box in the allergy's red;
   a section's title with its serving time on the right; a dish row (its name and the words under
   it open its details, a typed count with − and +); the details one tap deeper on the subtle fill;
   + Add a dish's matches, each a tap to choose; the ⋯ options under the window's header. */
.beo-rec .br-fw-allergy-label{color:var(--br-allergy-text)}
.beo-rec .br-fw-allergy-label svg{flex:none;color:var(--br-allergy)}
.beo-rec .br-ta.br-fw-allergy{border-color:var(--br-allergy);background:var(--br-allergy-fill);color:var(--br-allergy-text);font-weight:600}
.beo-rec .br-ta.br-fw-allergy::placeholder{color:var(--br-allergy-text);font-weight:400;opacity:.8}
.beo-rec .br-fw-elsewhere{display:flex;flex-direction:column;gap:4px}
.beo-rec .br-fw-head{display:flex;align-items:center;gap:8px;min-height:44px}
.beo-rec .br-fw-head .br-h3{flex:1;min-width:0;display:inline-flex;align-items:center;gap:8px}
.beo-rec .br-fw-served{display:inline-flex;align-items:center;gap:8px}
.beo-rec .br-fw-rows{display:flex;flex-direction:column}
.beo-rec .br-fw-row{border-bottom:1px solid var(--br-line)}
.beo-rec .br-fw-line{display:flex;align-items:center;gap:8px;min-height:56px}
.beo-rec .br-fw-name{flex:1;min-width:0;display:flex;align-items:center;gap:8px;padding:4px 0;border:0;background:transparent;text-align:left;color:var(--br-ink);cursor:pointer}
.beo-rec .br-fw-name-words{flex:1;min-width:0;display:flex;flex-direction:column}
.beo-rec .br-fw-sub{font:400 13px/18px var(--br-font);color:var(--br-muted);overflow-wrap:anywhere}
.beo-rec .br-fw-sub.br-fw-flag{font-weight:600;color:var(--br-accent-text)}
.beo-rec .br-fw-chev{flex:none;color:var(--br-muted);transition:transform .15s}
.beo-rec .br-fw-row.br-open .br-fw-chev{transform:rotate(180deg)}
.beo-rec .br-fw-count{display:inline-flex;align-items:center;gap:4px;flex:none}
.beo-rec .br-fw-step:disabled{color:var(--br-disabled);background:transparent}
.beo-rec .br-fw-details{display:flex;flex-direction:column;gap:16px;margin:0 0 12px;padding:16px;border-radius:8px;background:var(--br-subtle)}
.beo-rec .br-fw-details .br-fld-row{flex-wrap:wrap}
.beo-rec .br-fw-details .br-seg{background:var(--br-surface);border:1px solid var(--br-line)}
.beo-rec .br-fw-included{display:grid;grid-template-columns:minmax(0,1fr) auto 72px;column-gap:16px;align-items:center;min-height:40px}
.beo-rec .br-fw-open{display:flex;flex-wrap:wrap;align-items:center;gap:8px 16px;min-height:56px}
.beo-rec .br-fw-open .br-pick{flex:1 1 200px}
.beo-rec .br-fw-unpriced{display:flex;align-items:center;gap:8px;margin:0;font:600 13px/18px var(--br-font);color:var(--br-accent-text)}
.beo-rec .br-fw-add{display:flex;flex-direction:column;gap:8px}
.beo-rec .br-fw-found{display:flex;flex-direction:column;border:1px solid var(--br-line);border-radius:8px;overflow:hidden}
.beo-rec .br-fw-pick{display:flex;align-items:center;justify-content:space-between;gap:16px;min-height:48px;padding:0 16px;border:0;border-bottom:1px solid var(--br-line);background:var(--br-surface);text-align:left;color:var(--br-ink)}
.beo-rec .br-fw-pick:last-child{border-bottom:0}
.beo-rec .br-fw-pick:hover{background:var(--br-subtle)}
.beo-rec .br-fw-task{display:flex;align-items:center;gap:8px;min-height:44px;border-bottom:1px solid var(--br-line)}
.beo-rec .br-fw-task .br-dn{flex:1}
.beo-rec .br-fw-opts-wrap{position:relative;display:inline-flex}
.beo-rec .br-fw-opts{position:absolute;right:0;top:48px;z-index:3;width:320px;display:flex;flex-direction:column;gap:12px;padding:16px;border:1px solid var(--br-line);border-radius:12px;background:var(--br-surface);box-shadow:var(--br-shadow-pop)}
.beo-rec .br-fw-opt{display:flex;align-items:center;gap:12px;min-height:44px;font:400 16px/24px var(--br-font);color:var(--br-ink)}
.beo-rec .br-fw-opt input[type="checkbox"]{width:20px;height:20px;margin:0;accent-color:var(--br-accent)}
/* SCRUM-1095 (C4): the family's menu link beside the set menu; "Reset the family's choices" in ⋯. */
.beo-rec .br-fw-setrow{display:flex;flex-wrap:wrap;align-items:center;gap:0 8px;min-height:44px}
.beo-rec .br-fw-setrow .br-mu{flex:1 1 240px;min-width:0;margin:0}
.beo-rec .br-fw-setrow .br-tb{flex:none;margin-right:-8px}
.beo-rec .br-fw-opt-act{align-self:flex-start;margin-left:-8px}
/* SCRUM-1095 (C3, boards/C-Overview "NOTES window"): the boxes fill the window's width; an amount typed
   into the notes for the team is said to wait for the owner (B27/R-10), on the subtle fill. */
.beo-rec .br-win-col.br-nw{max-width:none}
.beo-rec .br-nw-amount{display:flex;align-items:flex-start;gap:8px;padding:12px 16px;border-radius:8px;background:var(--br-subtle);font:400 13px/18px var(--br-font);color:var(--br-ink)}
.beo-rec .br-nw-amount .br-dot{flex:none;margin-top:5px}
/* SCRUM-1096 (D4, boards/C-Programme "the Programme window"): the one list on the left (Time · Moment ·
   Who runs it, a time box on a row whose time is changed here, the row a press that chooses it), "Add to
   the programme" under it; the chosen moment on the right; the window's count beside its title. */
.beo-rec.br-win[data-testid="beo-window-programme"] .br-win-head .br-h2{flex:none}
.beo-rec .br-pw-count{flex:1;min-width:0;margin-left:8px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.beo-rec .br-pw{display:grid;grid-template-columns:minmax(0,560px) minmax(0,400px);column-gap:64px;row-gap:32px;align-items:start}
.beo-rec .br-pw-offer{margin-bottom:24px}
.beo-rec .br-pw-list,.beo-rec .br-pw-side{min-width:0}
.beo-rec .br-pw-head{display:flex;align-items:center;gap:8px;height:24px}
.beo-rec .br-pw-head-time{width:88px;flex:none;text-align:center}
.beo-rec .br-pw-head-moment{flex:1;padding-left:8px}
.beo-rec .br-pw-head-who{width:172px;flex:none}
.beo-rec .br-pw-row{display:flex;align-items:center;gap:8px;min-height:48px;margin:0 -8px;padding:0 8px;border-radius:8px}
.beo-rec .br-pw-row.br-on{background:var(--br-subtle)}
.beo-rec .br-pw-time{width:88px;flex:none;text-align:center;font:600 16px/24px var(--br-font);font-variant-numeric:tabular-nums;color:var(--br-ink-2)}
.beo-rec .br-pw-pick{flex:1;min-width:0;min-height:48px;display:flex;align-items:center;gap:8px;padding:4px 8px;border:0;border-radius:8px;background:transparent;text-align:left;color:var(--br-ink)}
.beo-rec .br-pw-pick:hover{background:var(--br-subtle)}
.beo-rec .br-pw-words{flex:1;min-width:0;display:flex;flex-direction:column}
.beo-rec .br-pw-name{font:400 16px/24px var(--br-font);color:var(--br-ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.beo-rec .br-pw-name.br-made{color:var(--br-ink-2)}
.beo-rec .br-pw-name.br-hid{color:var(--br-muted)}
.beo-rec .br-pw-sub{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.beo-rec .br-pw-who{width:140px;flex:none;font:400 16px/24px var(--br-font);color:var(--br-ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.beo-rec .br-pw-chev{flex:none;color:var(--br-muted);transform:rotate(-90deg)}
.beo-rec .br-pw-addh{margin-top:16px}
.beo-rec .br-pw-add{display:flex;align-items:center;gap:8px;margin-top:8px}
.beo-rec .br-pw-add-name{flex:1;min-width:0}
.beo-rec .br-pw-add-who{width:168px;flex:none}
.beo-rec .br-pw-add-alert,.beo-rec .br-pw-list .br-ask-box{margin-top:8px}
.beo-rec .br-pw-same{display:flex;align-items:center;gap:8px}
.beo-rec .br-pw-chosen{display:flex;flex-direction:column;gap:16px}
.beo-rec .br-pw-none{margin:0;font:400 16px/24px var(--br-font);color:var(--br-muted)}
.beo-rec .br-pw-rule{margin:24px 0}
.beo-rec .br-pw-notes{display:flex;flex-direction:column;gap:8px}
.beo-rec .br-pw-notes p{margin:0}
.beo-rec .br-pw-chips{display:flex;flex-wrap:wrap;gap:8px}
.beo-rec .br-pw-chip{display:inline-flex;align-items:center;gap:0;min-height:44px;padding:0 0 0 12px;border:1px solid var(--br-line);border-radius:22px;background:var(--br-subtle);font:400 16px/24px var(--br-font);color:var(--br-ink)}
.beo-rec .br-pw-chip-words{padding-right:4px;white-space:nowrap}
.beo-rec .br-pw-step{width:40px;height:40px}
.beo-rec .br-pw-outside{font-size:16px;line-height:24px;color:var(--br-ink);min-height:44px}
.beo-rec .br-pw-outside input{width:20px;height:20px}
/* SCRUM-1136: the time field of the windows and the steps (windows/TimeField.tsx). The box keeps its 88 by 44, a
   small clock button inside it at its right, the digits centred in the room left of it. The picker is a small panel
   anchored to the box, drawn inside the window above its body, banners and footer: Hour and Minute, each a column
   of 40 high rows (24-hour; minutes in 5-minute steps), the value marked as a segment's chosen button, "Clear" under
   them where the time may stay empty; never taller than the room it has. */
.beo-rec .br-tf{position:relative;display:inline-flex;flex:none;width:88px;height:44px}
.beo-rec .br-tf>.br-in.br-tm{width:100%;padding:0 30px 0 4px}
.beo-rec .br-tf>.br-in.br-tm.br-wrong{padding:0 29px 0 3px}
.beo-rec .br-tf-btn{position:absolute;top:1px;right:1px;bottom:1px;width:28px;display:inline-flex;align-items:center;justify-content:center;padding:0;border:0;border-radius:0 7px 7px 0;background:transparent;color:var(--br-ink-2)}
.beo-rec .br-tf-btn:hover,.beo-rec .br-tf.br-open .br-tf-btn{background:var(--br-subtle);color:var(--br-ink)}
.beo-rec .br-tf>.br-in.br-wrong+.br-tf-btn{top:2px;right:2px;bottom:2px;border-radius:0 6px 6px 0}
.beo-rec .br-tf-btn:focus-visible{outline-offset:-2px}
.beo-rec.br-tp{z-index:5;display:flex;flex-direction:column;width:168px;max-height:min(316px,var(--radix-popover-content-available-height,316px));padding:8px;border:1px solid var(--br-line);border-radius:12px;background:var(--br-surface);box-shadow:var(--br-shadow-pop)}
.beo-rec .br-tp-in{flex:1 1 auto;min-height:0;display:flex;flex-direction:column}
.beo-rec .br-tp-cols{flex:1 1 auto;min-height:0;display:flex;gap:4px}
.beo-rec .br-tp-col{flex:1 1 0;min-width:0;min-height:0;display:flex;flex-direction:column}
.beo-rec .br-tp-h{display:block;padding:0 0 4px;text-align:center}
.beo-rec .br-tp-list{position:relative;flex:1 1 auto;min-height:88px;max-height:212px;overflow-y:auto;overscroll-behavior:contain;display:flex;flex-direction:column;gap:2px;padding:2px;scrollbar-width:thin}
.beo-rec .br-tp-opt{flex:none;height:40px;padding:0;border:1px solid transparent;border-radius:8px;background:transparent;font:400 16px/24px var(--br-font);font-variant-numeric:tabular-nums;color:var(--br-ink-2)}
.beo-rec .br-tp-opt:hover{background:var(--br-subtle);color:var(--br-ink)}
.beo-rec .br-tp-opt[aria-selected="true"]{border-color:var(--br-control);background:var(--br-subtle);font-weight:600;color:var(--br-ink)}
.beo-rec .br-tp-opt:focus-visible{outline-offset:-2px}
.beo-rec .br-tp-foot{flex:none;margin-top:8px;padding-top:4px;border-top:1px solid var(--br-line)}
.beo-rec .br-tp-clear{height:40px;margin-left:-4px}
@media (max-width: 1279px){
  .beo-rec .br-pw{grid-template-columns:minmax(0,1fr) minmax(0,400px);column-gap:48px}
}
@media (max-width: 1023px){
  .beo-rec .br-pw{grid-template-columns:minmax(0,1fr)}
}
@media (max-width: 1279px){
  .beo-rec.br-win{left:24px;right:24px;top:calc(var(--br-vvt,0px) + 24px);transform:none;width:auto;max-height:calc(var(--br-vvh,100vh) - 48px)}
  .beo-rec.br-win.br-win-tall,.beo-rec.br-win.br-win-full{height:calc(var(--br-vvh,100vh) - 48px)}
  .beo-rec.br-win.br-win-small{left:50%;right:auto;top:calc(var(--br-vvt,0px) + var(--br-vvh,100vh) / 2);transform:translate(-50%,-50%);width:min(720px,calc(100vw - 48px));height:auto;max-height:min(628px,calc(var(--br-vvh,100vh) - 48px))}
  .beo-rec .br-win-col{max-width:none}
  .beo-rec .br-win-head{height:64px;padding:0 16px 0 24px}
  .beo-rec .br-win-body{padding:24px}
  .beo-rec .br-win-foot{height:72px;padding:0 24px}
  .beo-rec .br-win-banner{padding:12px 24px}
}
@media (max-width: 1023px){
  .beo-rec.br-win{left:16px;right:16px;top:calc(var(--br-vvt,0px) + 16px);max-height:calc(var(--br-vvh,100vh) - 32px)}
  .beo-rec.br-win.br-win-tall,.beo-rec.br-win.br-win-full{height:calc(var(--br-vvh,100vh) - 32px)}
  .beo-rec.br-win.br-win-small{width:min(720px,calc(100vw - 32px));max-height:min(640px,calc(var(--br-vvh,100vh) - 32px))}
  .beo-rec .br-win-col{max-width:none}
}
/* A phone (boards/C-Phone, "The edit sheet: only notes and the allergy on a phone", D3): the window is a
   sheet from below the phone's top bar to the foot of the visible screen (above the keyboard), its
   title alone with ×, the body 16 in, Cancel and Save at the right of a 72 high foot. */
@media (max-width: 639px){
  .beo-rec.br-win,.beo-rec.br-win.br-win-small,.beo-rec.br-win.br-win-tall,.beo-rec.br-win.br-win-full{left:0;right:0;top:calc(var(--br-vvt,0px) + 48px);transform:none;width:auto;height:calc(var(--br-vvh,100vh) - 48px);max-height:none;border-radius:16px 16px 0 0}
  .beo-rec .br-win-head{height:56px;padding:0 4px 0 16px}
  .beo-rec .br-win-head .br-part-dot{display:none}
  .beo-rec .br-win-body{padding:16px}
  .beo-rec .br-win-foot{height:72px;padding:0 16px;justify-content:flex-end}
  .beo-rec .br-win-foot .br-mu:empty{display:none}
  .beo-rec .br-win-banner{padding:12px 16px}
  .beo-rec.br-win .br-ta{min-height:104px}
  .beo-rec.br-win .br-ta.br-fw-allergy{min-height:128px}
}

/* A short line at the foot of the screen (2.14: "Saved." and the like). */
.beo-rec .br-toast{position:absolute;left:50%;bottom:32px;z-index:30;transform:translateX(-50%);padding:12px 16px;border-radius:8px;background:var(--br-ink);color:#FFFFFF;font:400 16px/24px var(--br-font);white-space:nowrap;box-shadow:var(--br-shadow-pop)}

/* The list's own piece: the gap before the marker. */
.beo-rec .br-nav-gap{flex:1}

/* The programme on a tablet (boards/C-Tablet, C-TabletUpright): Time · Moment · Who · Note. */
.beo-rec .br-prog4 .br-prog-head,.beo-rec .br-prog4 .br-prog-row{grid-template-columns:56px minmax(0,2fr) minmax(0,1fr) minmax(0,1fr)}
.beo-rec .br-prog4 .br-prog-row{padding:10px 0}
.beo-rec .br-prog-note{min-width:0;padding-top:3px;font:400 13px/18px var(--br-font);color:var(--br-muted);overflow-wrap:anywhere}
.beo-rec .br-prog-sub{font:400 13px/18px var(--br-font);color:var(--br-muted)}

/* The allergy line with its way in (a phone: "Edit the allergy"). */
.beo-rec .br-allergy.br-has-edit,.beo-rec .br-allergy-none.br-has-edit{padding:12px 4px 12px 16px}
.beo-rec .br-has-edit .br-allergy-lines{flex:1}
.beo-rec .br-allergy-edit{margin:-10px 0 -10px 0}
.beo-rec .br-allergy .br-allergy-edit{color:var(--br-allergy-text)}
.beo-rec .br-allergy-edit:hover{background:rgba(29,29,27,.06)}

/* A phone (390 wide, boards/C-Phone, D3): its own overview page (the key facts two a row, the
   allergy as a line, the parts as a list) and one page per part with a back arrow. */
.beo-rec .br-ph{flex:1;min-height:0;display:flex;flex-direction:column}
.beo-rec .br-ph-bar{height:56px;flex:none;padding:0 4px;display:flex;align-items:center;gap:4px}
.beo-rec .br-ph-bar.br-ph-part{padding:0 8px 0 4px;gap:8px;border-bottom:1px solid var(--br-line)}
.beo-rec .br-ph-bar .br-h2{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.beo-rec .br-ph-title{flex:1;min-width:0;margin:0;font:600 20px/28px var(--br-font-title);color:var(--br-ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.beo-rec .br-ph-scroll{flex:1;min-height:0;overflow:auto}
.beo-rec .br-ph-intro{padding:0 16px 16px}
.beo-rec .br-ph-when{margin:0;font:400 16px/24px var(--br-font);color:var(--br-ink-2);font-variant-numeric:tabular-nums}
.beo-rec .br-ph-status{margin:4px 0 0;font:400 13px/18px var(--br-font);color:var(--br-ink-2)}
.beo-rec .br-ph-status .br-saved{color:var(--br-muted)}
.beo-rec .br-ph-facts{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:1px;background:var(--br-line);border-top:1px solid var(--br-line);border-bottom:1px solid var(--br-line)}
.beo-rec .br-ph-facts .br-cell{height:72px;padding:0 16px}
.beo-rec .br-ph-block{padding:16px}
.beo-rec .br-ph-block .br-allergy,.beo-rec .br-ph-block .br-allergy-none{margin-top:0 !important}
.beo-rec .br-ph-parts{padding-bottom:16px}
.beo-rec .br-ph-row{display:flex;align-items:center;gap:12px;width:100%;height:56px;padding:0 16px;border:0;background:transparent;text-align:left;color:var(--br-ink);font:400 16px/24px var(--br-font)}
.beo-rec .br-ph-row:hover{background:var(--br-subtle)}
.beo-rec .br-ph-rule{height:1px;margin:8px 16px;background:var(--br-line)}
.beo-rec .br-ph-body{padding:16px 16px 32px}
.beo-rec .br-ph-hint{margin:16px 0 0;font:400 13px/18px var(--br-font);color:var(--br-muted)}
.beo-rec .br-ph-box{margin:24px 0 0;max-width:760px;padding:12px 16px;border-radius:8px;background:var(--br-subtle);font:400 13px/18px var(--br-font);color:var(--br-muted)}
.beo-rec .br-ph-group{display:flex;align-items:center;justify-content:space-between;min-height:44px}

/* The same parts read-only on the Party Details page (B7): no frame, one column, a rule between parts. */
.beo-rec.br-details{display:block;padding:8px 0 16px;background:var(--br-surface)}
.beo-rec.br-details .br-details-part+.br-details-part{margin-top:24px;padding-top:24px;border-top:1px solid var(--br-line)}
.beo-rec.br-details .br-message{margin:24px auto}

/* A landscape tablet (1180 wide, boards/C-Tablet): the record fills the screen. */
@media (max-width: 1279px){
  .beo-rec.br-frame{left:0;top:0;right:0;bottom:0;border-radius:0}
  .beo-rec .br-header{height:80px;padding:0 16px 0 24px;align-items:center}
  .beo-rec .br-header-text{padding-top:0}
  .beo-rec .br-sum{height:80px;grid-template-columns:1.25fr 1fr 1.15fr .8fr .8fr}
  .beo-rec .br-cell{padding:0 16px}
  .beo-rec .br-cell-allergy-inner{padding:0 8px}
  .beo-rec .br-cell-allergy-inner.br-recorded{background:transparent}
  .beo-rec .br-nav{width:240px;padding:24px 12px}
  .beo-rec .br-nav-item{gap:8px;padding:0 8px}
  .beo-rec .br-pane{padding:24px 32px 40px}
}
/* An upright tablet (820 wide, boards/C-TabletUpright): the parts become a strip of tabs under
   the key facts, each marker right after its label; each key fact on two short lines. */
@media (max-width: 1023px){
  .beo-rec .br-header{padding:0 8px 0 24px;gap:4px}
  .beo-rec .br-header-when{min-width:0;overflow:hidden;text-overflow:ellipsis}
  .beo-rec .br-status{margin-top:4px}
  .beo-rec .br-sum{grid-template-columns:repeat(5,minmax(0,1fr))}
  .beo-rec .br-cell{padding:0 12px}
  .beo-rec .br-cell-allergy-inner{padding:0 4px}
  .beo-rec .br-body-row{flex-direction:column}
  .beo-rec .br-nav{width:auto;height:56px;flex:none;padding:6px 16px;flex-direction:row;align-items:center;overflow-x:auto;overflow-y:hidden;border-right:0;border-bottom:1px solid var(--br-line)}
  .beo-rec .br-nav-item{width:auto;height:44px;padding:0 10px}
  .beo-rec .br-nav-gap,.beo-rec .br-nav .br-no-dot{display:none}
  .beo-rec .br-nav-rule{width:1px;height:24px;margin:0 8px}
  .beo-rec .br-col{max-width:none}
  .beo-rec .br-rr{grid-template-columns:160px minmax(0,1fr)}
  .beo-rec .br-rr3{grid-template-columns:160px minmax(0,1fr) minmax(120px,max-content)}
  .beo-rec .br-prog-head,.beo-rec .br-prog-row{grid-template-columns:64px minmax(0,1fr) 160px}
  .beo-rec .br-prog4 .br-prog-head,.beo-rec .br-prog4 .br-prog-row{grid-template-columns:56px minmax(0,2fr) minmax(0,1fr) minmax(0,1fr)}
}
${narrowPartRules("@media (max-width: 639px){", ".beo-rec", "}")}
${narrowPartRules("", ".beo-rec.br-compact", "")}
`;

/**
 * The parts on a narrow width: one column of label rows, the money rows' amounts beside their
 * words (C-Phone), the programme with its time and one line under the moment. Written once for
 * a phone (a media query) and for the read-only Party Details page, which is narrow at any width
 * (`.br-compact`).
 */
function narrowPartRules(open: string, root: string, close: string): string {
  return `${open}
  ${root} .br-rr{grid-template-columns:minmax(0,1fr);row-gap:4px}
  ${root} .br-rr3{grid-template-columns:minmax(0,1fr) auto;row-gap:4px}
  ${root} .br-rr3>:first-child{grid-column:1 / -1}
  ${root} .br-prog-head{display:none}
  ${root} .br-prog-row{grid-template-columns:56px minmax(0,1fr)}
  ${root} .br-prog-who{grid-column:2}
  ${root} .br-prog-who:empty{display:none}
  ${root} .br-bd-row{grid-template-columns:minmax(0,1fr) minmax(96px,max-content)}
  ${root} .br-col{max-width:none}
${close}`;
}
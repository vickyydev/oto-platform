/**
 * SCRUM-1101 (BEO redesign story I; boards/B-NewParty.dc.html, BUILD_PLAN.md 4.9): THE NEW PARTY'S
 * STEPS' LOOK, under the record's own root (`.beo-rec`) and its tokens, so no other screen changes.
 *
 * Wide (the board, 1440): the stepper 280 on the left, the step in the centre (its fields 640 wide,
 * the footer 80 high under it), the summary 288 on the right with a rule. A landscape tablet (to
 * 1279): the same three columns, narrower at the sides. An upright tablet (to 1023): the stepper a
 * strip of steps under the header and the summary a row of four short facts under it, the step
 * below in one column. A phone opens the record (D3), never the steps.
 */
export const STEPS_CSS = `
.beo-rec .br-steps{flex:1;min-height:0;display:flex}
.beo-rec .br-steps-nav{flex:none;width:280px;padding:32px 16px;overflow-y:auto}
.beo-rec .br-steps-progress{padding:0 12px}
.beo-rec .br-steps-progress .br-lb{margin:0}
.beo-rec .br-steps-bar{margin-top:8px;width:224px;max-width:100%;height:4px;border-radius:2px;background:var(--br-line);overflow:hidden}
.beo-rec .br-steps-bar span{display:block;height:4px;border-radius:2px;background:var(--br-ink)}
.beo-rec .br-steps-list{position:relative;margin:24px 0 0;padding:0;list-style:none;display:flex;flex-direction:column;gap:8px}
.beo-rec .br-steps-list::before{content:"";position:absolute;z-index:1;left:15.5px;top:23px;bottom:41px;width:1px;background:var(--br-line);pointer-events:none}
.beo-rec .br-steps-entry{display:flex;flex-direction:column;gap:4px}
.beo-rec .br-steps-item{position:relative;display:grid;grid-template-columns:8px minmax(0,1fr);column-gap:12px;align-items:start;width:100%;min-height:64px;padding:11px 12px;border:0;border-radius:8px;background:var(--br-surface);text-align:left;color:var(--br-ink)}
.beo-rec .br-steps-item:hover,.beo-rec .br-steps-sub:hover{background:var(--br-subtle)}
.beo-rec .br-steps-item.br-on{background:var(--br-subtle)}
.beo-rec .br-steps-item:disabled,.beo-rec .br-steps-sub:disabled{cursor:default}
.beo-rec .br-steps-dot{position:relative;z-index:2;margin-top:8px}
.beo-rec .br-steps-words{display:flex;flex-direction:column;min-width:0}
.beo-rec .br-steps-labelrow{display:flex;align-items:center;gap:8px}
.beo-rec .br-steps-label{flex:1;min-width:0;font:400 16px/24px var(--br-font);color:var(--br-ink)}
.beo-rec .br-steps-label.br-strong,.beo-rec .br-steps-sublabel.br-strong{font-weight:600}
.beo-rec .br-steps-check{flex:none;color:var(--br-ink-2)}
.beo-rec .br-steps-line{font:400 13px/18px var(--br-font);color:var(--br-muted);font-variant-numeric:tabular-nums;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.beo-rec .br-steps-subs{margin:0;padding:0;list-style:none;display:flex;flex-direction:column}
.beo-rec .br-steps-sub{display:flex;align-items:center;gap:8px;width:100%;height:44px;padding:0 12px 0 8px;border:0;border-radius:8px;background:var(--br-surface);text-align:left}
.beo-rec .br-steps-sub.br-on{background:var(--br-subtle)}
.beo-rec .br-steps-submark{position:relative;z-index:2;width:16px;height:16px;flex:none;display:flex;align-items:center;justify-content:center;color:var(--br-ink-2)}
.beo-rec .br-steps-submark svg{background:var(--br-surface);border-radius:50%}
.beo-rec .br-steps-sublabel{flex:1;min-width:0;font:400 16px/24px var(--br-font);color:var(--br-ink-2);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.beo-rec .br-steps-sub.br-on .br-steps-sublabel{color:var(--br-ink)}

.beo-rec .br-steps-main{flex:1;min-width:0;display:flex;flex-direction:column;background:var(--br-surface)}
.beo-rec .br-steps-main>.br-message{margin-top:96px}
.beo-rec .br-step{flex:1;min-height:0;display:flex;flex-direction:column}
.beo-rec .br-step-scroll{flex:1;min-height:0;overflow-y:auto}
.beo-rec .br-step-inner{width:640px;max-width:calc(100% - 48px);margin:0 auto;padding:40px 0 48px}
.beo-rec .br-step-kicker{display:flex;align-items:center;gap:8px;margin:0;font:600 13px/18px var(--br-font);color:var(--br-muted)}
.beo-rec .br-step-titlerow{display:flex;align-items:center;gap:8px;margin-top:8px;min-height:26px}
.beo-rec .br-step-titlerow .br-h2{flex:1}
.beo-rec .br-step-titlerow .br-pw-count{flex:none;margin:0}
.beo-rec .br-step-intro{margin:8px 0 0}
.beo-rec .br-step-banners .br-win-banner{margin-top:16px;padding:12px 16px;border:0;border-radius:8px}
.beo-rec .br-step-body{margin-top:24px}
/* The window's fields in one column of the step (the windows' two columns stack). */
.beo-rec .br-step-body .br-win-cols{flex-direction:column;flex-wrap:nowrap;gap:24px}
.beo-rec .br-step-body .br-win-col{flex:none;max-width:none;width:100%}
.beo-rec .br-step-body .br-win-col:empty{display:none}
.beo-rec .br-step-body .br-pw{grid-template-columns:minmax(0,1fr);row-gap:24px}
.beo-rec .br-step-foot{flex:none;height:80px;border-top:1px solid var(--br-line);background:var(--br-surface)}
.beo-rec .br-step-foot-inner{width:640px;max-width:calc(100% - 48px);height:79px;margin:0 auto;display:flex;align-items:center;gap:16px}
.beo-rec .br-step-back{margin-left:-8px}
.beo-rec .br-step-hint{flex:1;min-width:0;text-align:right}
.beo-rec .br-step-review-head{margin-bottom:24px}
.beo-rec .br-step-review-part{max-width:none}
.beo-rec .br-step-review-part.br-ruled{margin-top:24px;padding-top:24px;border-top:1px solid var(--br-line)}
.beo-rec .br-step-review-part .br-cols{flex-direction:column;flex-wrap:nowrap}
.beo-rec .br-step-review-part .br-col{max-width:none;flex:none;width:100%}
.beo-rec .br-step-review-part .br-rr{grid-template-columns:184px minmax(0,1fr)}
.beo-rec .br-step-review-part .br-prog-head,.beo-rec .br-step-review-part .br-prog-row{grid-template-columns:64px minmax(0,1fr) 160px}
.beo-rec .br-change{margin-right:-8px}

.beo-rec .br-steps-aside{flex:none;width:288px;padding:32px 24px;border-left:1px solid var(--br-line);background:var(--br-surface);display:flex;flex-direction:column;gap:24px;overflow-y:auto}
.beo-rec .br-steps-fact{display:flex;flex-direction:column;gap:8px;min-width:0}
.beo-rec .br-steps-fact-label{margin:0;font:600 13px/18px var(--br-font);color:var(--br-muted)}
.beo-rec .br-steps-fact-tile{padding:12px;border-radius:8px;background:var(--br-t-fill,var(--br-subtle));min-width:0}
.beo-rec .br-steps-fact-label-in{margin-bottom:4px}
.beo-rec .br-steps-fact-value{margin:0;font:600 16px/24px var(--br-font);font-variant-numeric:tabular-nums;color:var(--br-t-text,var(--br-ink));overflow-wrap:anywhere}
.beo-rec .br-steps-fact-sub{margin:0;font:400 13px/18px var(--br-font);font-variant-numeric:tabular-nums;color:var(--br-t-text,var(--br-muted));overflow-wrap:anywhere}

/* A landscape tablet (1180, the record fills the screen): the sides narrower, the step 640 at most. */
@media (max-width: 1279px){
  .beo-rec .br-steps-nav{width:256px;padding:24px 12px}
  .beo-rec .br-steps-bar{width:208px}
  .beo-rec .br-steps-aside{width:240px;padding:24px 16px}
  .beo-rec .br-step-inner{padding:32px 0 40px}
}
/* An upright tablet (820): the steps a strip under the header, the facts a row under it, the step in one column. */
@media (max-width: 1023px){
  .beo-rec .br-steps{flex-direction:column}
  .beo-rec .br-steps-nav{order:0;width:auto;flex:none;padding:8px 16px;display:flex;align-items:center;gap:16px;overflow-x:auto;overflow-y:hidden;border-bottom:1px solid var(--br-line)}
  .beo-rec .br-steps-progress{flex:none;padding:0}
  .beo-rec .br-steps-bar{width:120px}
  .beo-rec .br-steps-list{margin:0;flex-direction:row;gap:4px}
  .beo-rec .br-steps-list::before{display:none}
  .beo-rec .br-steps-entry{flex-direction:row}
  .beo-rec .br-steps-item{width:auto;min-height:44px;padding:10px 10px;grid-template-columns:8px auto;column-gap:8px;align-items:center}
  .beo-rec .br-steps-dot{margin-top:0}
  .beo-rec .br-steps-line,.beo-rec .br-steps-subs{display:none}
  .beo-rec .br-steps-label{flex:none;white-space:nowrap}
  .beo-rec .br-steps-aside{order:1;width:auto;flex:none;flex-direction:row;gap:12px;padding:12px 16px;border-left:0;border-bottom:1px solid var(--br-line);overflow-x:auto;overflow-y:hidden}
  .beo-rec .br-steps-fact{flex:1 1 0;min-width:150px;gap:4px}
  .beo-rec .br-steps-fact-tile{padding:8px 10px}
  .beo-rec .br-steps-fact-tile+.br-steps-fact-tile{display:none}
  .beo-rec .br-steps-fact-value,.beo-rec .br-steps-fact-sub{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .beo-rec .br-steps-main{order:2;flex:1;min-height:0}
  .beo-rec .br-step-inner{max-width:calc(100% - 32px);padding:24px 0 32px}
  .beo-rec .br-step-foot-inner{max-width:calc(100% - 32px)}
}
`;

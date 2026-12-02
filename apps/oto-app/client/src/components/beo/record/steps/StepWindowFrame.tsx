import type { ReactNode } from "react";
import { LeaveQuestion } from "../LeaveQuestion";
import type { PartWindowController } from "../windows/usePartWindow";
import { WindowBanners } from "../windows/WindowBanners";
import type { StepHostValue } from "./StepHost";
import type { StepFooter, StepKey } from "./stepsModel";

/**
 * SCRUM-1101 (BEO redesign story I, I2; boards/B-NewParty, "STEP 1: EVENT" to "STEP 4: NOTES"): a
 * part's edit window drawn as a step of the new party.
 *
 * The step's heading ("Step 1 of 4", its title and the board's one line under it, the window's own
 * actions beside the title: Food & Drinks' ⋯, the Programme's count), the window's banners (the
 * device draft offered back, a refusal with Load the newest, the question before a Save), the
 * window's own fields, then the steps' footer. Back and Next save the part exactly as the window's
 * Save does (usePartWindow.ts: only what changed, with the version the step opened on; a refusal
 * keeps the typing and stays on the step), then the steps go on.
 */
export function StepWindowFrame<D extends object>({
  controller: c,
  host,
  headerActions,
  testId,
  timeZone,
  children,
}: {
  controller: PartWindowController<D>;
  host: StepHostValue;
  headerActions?: ReactNode;
  testId: string;
  timeZone: string;
  children: ReactNode;
}) {
  const go = (to: StepKey | null) => {
    if (!to || c.saving || host.moving) return;
    host.aim(to);
    void c.save();
  };
  return (
    <section className="br-step" aria-label={`Step: ${host.heading.title}`} data-testid={testId} data-step={host.step}>
      <div className="br-step-scroll">
        <div className="br-step-inner">
          <StepHeadingView host={host} actions={headerActions} />
          <div className="br-step-banners">
            <WindowBanners controller={c} timeZone={timeZone} />
          </div>
          <div className="br-step-body" data-testid="beo-window-body">{children}</div>
        </div>
      </div>
      <StepFooterBar footer={host.footer} busy={c.saving || host.moving} onBack={() => go(host.footer.back)} onPrimary={() => go(host.footer.to)} />
      <LeaveQuestion open={c.asking} saving={c.saving} onStay={c.stay} onDiscard={c.discardAndClose} onSave={() => void c.saveAndClose()} />
    </section>
  );
}

/** A step's heading: the kicker with the part's dot, the title (Prompt 600), the one line under it. */
export function StepHeadingView({ host, actions }: { host: Pick<StepHostValue, "heading">; actions?: ReactNode }) {
  const { kicker, dot, title, intro } = host.heading;
  return (
    <div className="br-step-head">
      <p className="br-step-kicker" data-testid="beo-steps-kicker">
        <span aria-hidden="true" className="br-part-dot" style={{ background: dot }} />
        {kicker}
      </p>
      <div className="br-step-titlerow">
        <h2 className="br-h2" data-testid="beo-steps-title">{title}</h2>
        {actions}
      </div>
      <p className="br-mu br-step-intro">{intro}</p>
    </div>
  );
}

/** The steps' footer under the centre (boards/B-NewParty): Back, the one quiet line, the one coral action. */
export function StepFooterBar({ footer, busy, onBack, onPrimary, primaryWords }: { footer: StepFooter; busy: boolean; onBack: () => void; onPrimary: () => void; primaryWords?: string }) {
  return (
    <div className="br-step-foot">
      <div className="br-step-foot-inner">
        {footer.back ? (
          <button type="button" className="br-qb br-step-back" onClick={onBack} disabled={busy} data-testid="beo-steps-back">Back</button>
        ) : null}
        <span className="br-mu br-step-hint">{footer.hint}</span>
        <button type="button" className="br-pb" onClick={onPrimary} disabled={busy} data-testid="beo-steps-next">
          {busy ? "Saving…" : primaryWords ?? footer.primary}
        </button>
      </div>
    </div>
  );
}

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { apiRequest } from "@/lib/queryClient";
import { STEP_PARTS, foodSubOf, partOfStep, resumeStepOf, stepsDoneOf, stepsOfPart, type StepPart } from "@shared/beoSteps";
import { RecordContext, programmeReadKey, useRecord, type RecordContextValue, type RecordDraft } from "../RecordContext";
import { hasStoredDraft } from "../useWindowDraft";
import { RECORD_PANES } from "../panes";
import { RECORD_WINDOWS } from "../windows";
import type { RecordPart } from "../recordModel";
import { isProgramme } from "../programmeRead";
import { toneClass } from "../recordTones";
import { StepHostContext, type StepHostValue } from "./StepHost";
import { StepFooterBar, StepHeadingView } from "./StepWindowFrame";
import {
  forgetStepsPassed,
  progressOf,
  readStepsPassed,
  stepFooterOf,
  stepHeadingOf,
  stepperOf,
  stepsProgressKey,
  stepsSummaryOf,
  writeStepsPassed,
  type StepKey,
  type StepperItem,
} from "./stepsModel";

/**
 * SCRUM-1101 (BEO redesign story I, I2; BUILD_PLAN.md 4.7, R2; boards/B-NewParty.dc.html "B: STEPS"):
 * THE NEW PARTY'S STEPS, inside the record's frame.
 *
 * Left, the stepper: Event, Food & Drinks (its five parts while it is shown), Programme, Notes,
 * Review, each with its line and its ✓ or "1 open", and the progress over the four parts. Centre,
 * the step: the part's own edit window drawn in the page (windows/PartWindow.tsx with StepHost.tsx),
 * then the footer, Back and "Next: <step>". Right, the same facts on every step: When, Guests,
 * Allergy and the money from the POS.
 *
 * Each step saves its own part as the person goes, through the part's own route (the window's
 * Save: only what changed, with the version it opened on, refused in words when another person
 * changed it meanwhile). The party is read again before the next step opens, so every step starts
 * from what is stored. Review shows the record's own parts with a Change link each; Finish stamps
 * the steps done (`POST …/beo/steps/finish`) and the record opens. Leaving half way keeps what was
 * saved; coming back opens the first step not yet done: passed on this device, or saved on the
 * server from any device (`GET …/beo/steps`).
 */

export interface BeoStepsProps {
  /** Today's AI Fill review is open over the steps (the inbox's Create BEO, More's AI Fill): no step is drawn under it. */
  paused: boolean;
  /** Changes when that review closes: the step shown is drawn again from the party as it is now stored. */
  generation: number;
  /** The steps open on Event whatever was done before (a party booked from the inbox, after its review window). */
  startAt?: StepKey | null;
  /** The steps were finished: the record opens (BeoRecord reads the party again). */
  onFinished: () => void;
  /**
   * The step's unsaved typing, as the record holds it (its window's `setDraft`), or null. Leaving the step
   * through the stepper saves it first, exactly as Next does (the review of the lane).
   */
  heldDraft?: () => RecordDraft | null;
}

interface StepsRead {
  open: boolean;
  beoStepsDoneAt: string | null;
  saved: StepPart[];
}

const stepsReadKey = (eventId: string) => ["/api/events", eventId, "beo", "steps"] as const;

export function BeoSteps({ paused, generation, startAt = null, onFinished, heldDraft }: BeoStepsProps) {
  const record = useRecord();
  const { eventId, reads, attention, refresh, toast } = record;
  const { user } = useAuth();
  const progressKey = stepsProgressKey(user?.id, eventId);

  // ─── Where the steps stand: on this device, and saved on the server ───
  const stepsRead = useQuery<StepsRead>({ queryKey: stepsReadKey(eventId), staleTime: 0, refetchOnMount: "always", retry: false });
  const [passed, setPassed] = useState<Set<StepKey>>(() => new Set(readStepsPassed(progressKey)));
  const [step, setStep] = useState<StepKey | null>(startAt);
  const [fromReview, setFromReview] = useState(false);
  const stepRef = useRef(step);
  stepRef.current = step;
  useEffect(() => {
    if (step !== null || (!stepsRead.isSuccess && !stepsRead.isError)) return;
    // Coming back: the step whose typing this device kept unsaved (it offers it back), else the first step neither
    // passed here nor saved on the server; a read that failed counts this device only.
    const held = STEP_PARTS.filter((p) => hasStoredDraft(user?.id, eventId, p));
    setStep(resumeStepOf(passed, stepsRead.data?.saved ?? [], held));
  }, [step, stepsRead.isSuccess, stepsRead.isError, stepsRead.data, passed, user?.id, eventId]);
  // The steps done: this device's, and the parts a Save stored from any device that this device knows nothing of.
  const done = useMemo(() => stepsDoneOf(passed, stepsRead.data?.saved ?? []), [passed, stepsRead.data]);

  const markPassed = useCallback(
    (done: StepKey) => {
      setPassed((was) => {
        if (was.has(done)) return was;
        const next = new Set(was).add(done);
        writeStepsPassed(progressKey, next);
        return next;
      });
    },
    [progressKey],
  );

  // ─── Moving between steps: the party read again before the next step's window opens ───
  const [moving, setMoving] = useState(false);
  const moves = useRef(0);
  /** Where the step's Save goes on to: Back, Next or a stepper entry (`fromReview` false), or keep the Review return (null). */
  const aimed = useRef<{ to: StepKey; fromReview: boolean | null } | null>(null);
  const goNow = useCallback((to: StepKey, back: boolean) => {
    moves.current += 1;
    aimed.current = null;
    setMoving(false);
    setFromReview(back);
    setStep(to);
  }, []);
  const moveTo = useCallback(
    async (to: StepKey, fromReviewNow: boolean | null = null) => {
      const mine = ++moves.current;
      setMoving(true);
      try {
        await refresh();
      } finally {
        if (moves.current === mine) {
          setMoving(false);
          setFromReview((was) => (to === "review" ? false : fromReviewNow ?? was));
          setStep(to);
        }
      }
    },
    [refresh],
  );
  /** The step's window closed: its Save went through (or there was nothing to save). The step is passed; on to where Back or Next aimed. */
  const onWindowClose = useCallback(() => {
    const here = stepRef.current;
    if (!here) return;
    markPassed(here);
    const footer = stepFooterOf(here, false);
    const target = aimed.current ?? { to: footer.to ?? "review", fromReview: null };
    aimed.current = null;
    void moveTo(target.to, target.fromReview);
  }, [markPassed, moveTo]);
  /**
   * A stepper entry: with the step's typing unsaved, its own Save first, as Next does (only what changed, with
   * the version the step opened on); a refusal or a question keeps the step and its typing. Nothing typed: there.
   */
  const leaveTo = useCallback(
    (to: StepKey) => {
      const held = heldDraft?.() ?? null;
      if (!held) {
        goNow(to, false);
        return;
      }
      aimed.current = { to, fromReview: false };
      void held.save();
    },
    [heldDraft, goNow],
  );

  // ─── The record's way into a part, in the steps: that part's step (Review's Change links come back to Review) ───
  const edit = useCallback(
    (part: RecordPart) => {
      const target = part === "food" || part === "event" || part === "programme" || part === "notes" ? (stepsOfPart(part as StepPart)[0] ?? "event") : null;
      if (!target) return;
      goNow(target, stepRef.current === "review" || fromReview);
    },
    [goNow, fromReview],
  );
  const context: RecordContextValue = useMemo(() => ({ ...record, mode: "steps", edit: (part) => edit(part), goTo: (part) => edit(part) }), [record, edit]);

  // ─── The stepper, the progress, the summary ───
  const programmeList = useQuery<{ programme?: unknown }>({ queryKey: programmeReadKey(eventId), staleTime: 0, retry: false, enabled: done.has("programme") || step === "programme" });
  const moments = useMemo(() => {
    const list = programmeList.data?.programme;
    if (!isProgramme(list)) return null;
    const rows = list.rows as Array<{ time?: string | null }>;
    return { count: rows.length, first: rows[0]?.time ?? null, last: rows[rows.length - 1]?.time ?? null };
  }, [programmeList.data]);
  const current: StepKey = step ?? "event";
  const items = useMemo(() => stepperOf({ reads, attention, current, passed: done, programme: moments }), [reads, attention, current, done, moments]);
  const progress = progressOf(items, done);
  const facts = useMemo(() => stepsSummaryOf(reads), [reads]);

  // ─── Finish ───
  const [finishing, setFinishing] = useState(false);
  const [finishSaid, setFinishSaid] = useState<string | null>(null);
  const finish = async () => {
    if (finishing) return;
    setFinishing(true);
    setFinishSaid(null);
    try {
      await apiRequest("POST", `/api/events/${encodeURIComponent(eventId)}/beo/steps/finish`, {});
    } catch (err) {
      setFinishSaid(err instanceof Error && err.message.trim() ? err.message.trim() : "The steps were not finished. Try again.");
      setFinishing(false);
      return;
    }
    forgetStepsPassed(progressKey);
    await refresh();
    toast("Finished. The party's record is open.");
    onFinished();
  };

  // ─── The step's host: the part's window drawn as this step ───
  const host: StepHostValue | null = useMemo(
    () =>
      step && step !== "review"
        ? {
            step,
            foodSub: foodSubOf(step),
            heading: stepHeadingOf(step),
            footer: stepFooterOf(step, fromReview),
            aim: (to: StepKey) => {
              aimed.current = { to, fromReview: null };
            },
            moving,
          }
        : null,
    [step, fromReview, moving],
  );
  const part = step ? partOfStep(step) : null;
  const Window = part ? RECORD_WINDOWS[part] ?? null : null;

  return (
    <RecordContext.Provider value={context}>
      <div className="br-steps" data-testid="beo-steps" data-step={step ?? ""}>
        <nav className="br-steps-nav" aria-label="Steps for the new party">
          <div className="br-steps-progress">
            <p className="br-lb" data-testid="beo-steps-progress">{progress.words}</p>
            <div role="progressbar" aria-label="Parts done" aria-valuemin={0} aria-valuemax={4} aria-valuenow={progress.done} className="br-steps-bar">
              <span style={{ width: `${progress.done * 25}%` }} />
            </div>
          </div>
          <ol className="br-steps-list">
            {items.map((item) => (
              <StepperEntry key={item.part} item={item} onGo={leaveTo} disabled={moving || paused} />
            ))}
          </ol>
        </nav>

        <div className="br-steps-main">
          {paused ? (
            <p className="br-message br-mu" role="status" data-testid="beo-steps-paused">AI Fill is reading the chat. The steps go on with its values when its review closes.</p>
          ) : step === null ? (
            <p className="br-message br-mu" role="status" data-testid="beo-steps-loading">Opening the steps…</p>
          ) : step === "review" ? (
            <section className="br-step" aria-label="Step: Review" data-testid="beo-steps-review">
              <div className="br-step-scroll">
                <div className="br-step-inner">
                  <div className="br-step-review-head">
                    <StepHeadingView host={{ heading: stepHeadingOf("review") }} />
                  </div>
                  {(["event", "food", "programme", "notes"] as const).map((p, index) => {
                    const Pane = RECORD_PANES[p];
                    return (
                      <section key={p} className={`br-step-review-part${index > 0 ? " br-ruled" : ""}`} aria-labelledby={`beo-part-title-${p}`} data-testid={`beo-steps-review-${p}`}>
                        <Pane />
                      </section>
                    );
                  })}
                  {finishSaid ? <p className="br-refused" role="alert" data-testid="beo-steps-finish-said">{finishSaid}</p> : null}
                </div>
              </div>
              <StepFooterBar
                footer={stepFooterOf("review", false)}
                busy={finishing || moving}
                primaryWords={finishing ? "Finishing…" : undefined}
                onBack={() => goNow("notes", false)}
                onPrimary={() => void finish()}
              />
            </section>
          ) : Window && host ? (
            <StepHostContext.Provider value={host}>
              <Window key={`${step}:${generation}`} onClose={onWindowClose} />
            </StepHostContext.Provider>
          ) : null}
        </div>

        <aside className="br-steps-aside" aria-label="Party summary" data-testid="beo-steps-summary">
          {facts.map((fact) => (
            <div key={fact.id} className="br-steps-fact" data-testid={`beo-steps-fact-${fact.id}`} data-tone={fact.tone}>
              <p className="br-steps-fact-label">{fact.label}</p>
              <div className={`br-steps-fact-tile ${toneClass(fact.tone)}`}>
                {fact.valueLabel ? <p className="br-steps-fact-label br-steps-fact-label-in">{fact.valueLabel}</p> : null}
                <p className="br-steps-fact-value">{fact.value}</p>
                <p className="br-steps-fact-sub">{fact.sub}</p>
              </div>
              {fact.second ? (
                <div className={`br-steps-fact-tile ${toneClass(fact.second.tone)}`} data-testid={`beo-steps-fact-${fact.id}-second`}>
                  <p className="br-steps-fact-label br-steps-fact-label-in">{fact.second.label}</p>
                  <p className="br-steps-fact-value">{fact.second.value}</p>
                  <p className="br-steps-fact-sub">{fact.second.sub}</p>
                </div>
              ) : null}
            </div>
          ))}
        </aside>
      </div>
    </RecordContext.Provider>
  );
}

/** One step in the stepper: its dot, label and line, its ✓ or "1 open"; Food & Drinks' five parts under it while it is shown. */
function StepperEntry({ item, onGo, disabled }: { item: StepperItem; onGo: (to: StepKey) => void; disabled: boolean }) {
  return (
    <li className="br-steps-entry">
      <button
        type="button"
        className={`br-steps-item${item.current && item.subs.length === 0 ? " br-on" : ""}`}
        aria-current={item.current ? "step" : undefined}
        onClick={() => onGo(item.step)}
        disabled={disabled}
        data-testid={`beo-steps-item-${item.part}`}
        data-done={item.done ? "true" : "false"}
      >
        <span aria-hidden="true" className="br-part-dot br-steps-dot" style={{ background: item.dot }} />
        <span className="br-steps-words">
          <span className="br-steps-labelrow">
            <span className={`br-steps-label${item.current ? " br-strong" : ""}`}>{item.label}</span>
            {item.done ? <Check size={16} strokeWidth={2} role="img" aria-label="Done" className="br-steps-check" /> : null}
            {item.openWords ? (
              <span className="br-mark-open" data-testid={`beo-steps-open-${item.part}`}>
                <span className="br-dot" aria-hidden="true" />
                {item.openWords}
              </span>
            ) : null}
          </span>
          <span className="br-steps-line">{item.sub}</span>
        </span>
      </button>
      {item.subs.length > 0 ? (
        <ol className="br-steps-subs">
          {item.subs.map((sub) => (
            <li key={sub.step}>
              <button
                type="button"
                className={`br-steps-sub${sub.current ? " br-on" : ""}`}
                aria-current={sub.current ? "step" : undefined}
                onClick={() => onGo(sub.step)}
                disabled={disabled}
                data-testid={`beo-steps-sub-${sub.step}`}
              >
                <span className="br-steps-submark" aria-hidden={sub.done ? undefined : "true"}>
                  {sub.done ? <Check size={16} strokeWidth={2} role="img" aria-label="Done" /> : null}
                </span>
                <span className={`br-steps-sublabel${sub.current ? " br-strong" : ""}`}>{sub.label}</span>
                {sub.openWords ? (
                  <span className="br-mark-open">
                    <span className="br-dot" aria-hidden="true" />
                    {sub.openWords}
                  </span>
                ) : null}
              </button>
            </li>
          ))}
        </ol>
      ) : null}
    </li>
  );
}

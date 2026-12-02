import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { LeaveQuestion } from "../LeaveQuestion";
import { RECORD_PART_INFO } from "../recordModel";
import { useRecord } from "../RecordContext";
import { clockWordsOf } from "../paneModel";
import { toneClass } from "../recordTones";
import { NoteIcon } from "../Tone";
import type { PartWindowController } from "./usePartWindow";
import { WINDOW_QUESTION_TONE, windowBannerToneOf } from "./windowBanner";

/**
 * SCRUM-1095 (BEO redesign story C; BUILD_PLAN.md 4.4, MINIMAL_BRIEF.md 2.12 and 3.C; boards/
 * C-Overview, C-Tablet and C-TabletUpright, "Edit window: only that part's fields, one Save"):
 * THE FRAME EVERY EDIT WINDOW SHARES.
 *
 * One dialog over the dimmed record: the part's 8 px dot and "Edit <part>" (Prompt 600), the
 * window's own actions (Food & Drinks' ⋯), ×; the body, which scrolls; the footer with the
 * window's one hint, Cancel and the one coral **Save**. Across the top of the body: the device
 * draft's "Restore your unsaved changes from 15:42?" (Restore / Discard), a refusal in the
 * server's words with **Load the newest**, or what loading the newest kept. ×, Cancel and Esc go
 * through the leave question when there are unsaved changes.
 *
 * Sizes as the boards draw them: wide, centred, the part's width (Event, Food & Drinks and the
 * Programme 1088, Notes 640), at most 904 tall (`tall`: always 904, as the Food & Drinks and
 * Programme boards draw them); a landscape tablet 24 px in from each edge, an upright tablet 16
 * (a `small` window, Notes, stays centred at 720). The height follows the visible part of the
 * screen, so with the on-screen keyboard open the footer and Save stay above it (risk C2).
 *
 * SCRUM-1127: the banners in the send windows' colours (`windowBannerToneOf`): "Changed by … at …"
 * amber, a refusal red, what loading the newest kept neutral, the question before a Save amber; each
 * with its note's icon, the tint across the window.
 */
export function PartWindow<D extends object>({
  controller: c,
  title,
  hint,
  width,
  size = "full",
  headerActions,
  testId,
  children,
}: {
  controller: PartWindowController<D>;
  /** "Edit Event". */
  title: string;
  /** The footer's one hint ("Choosing another package applies it at Save."). */
  hint?: string | null;
  /** The window's width on a wide screen (the boards: 1088, Notes 640). */
  width: number;
  /** "full": as tall as it needs, full height on a tablet; "tall": always 904 (Food & Drinks, Programme); "small": centred on a tablet too (Notes). */
  size?: "full" | "tall" | "small";
  headerActions?: ReactNode;
  /** The window's test id when it is not its part's own window (More's Rename saves the Event part). */
  testId?: string;
  children: ReactNode;
}) {
  const { beo } = useRecord();
  const info = RECORD_PART_INFO[c.part];
  const frameRef = useRef<HTMLDivElement | null>(null);
  const viewport = useVisibleViewport();
  const timeZone = typeof beo.branch?.timezone === "string" && beo.branch.timezone ? beo.branch.timezone : "Asia/Bangkok";
  const style = {
    "--br-win-w": `${width}px`,
    ...(viewport ? { "--br-vvh": `${viewport.height}px`, "--br-vvt": `${viewport.top}px` } : {}),
  } as CSSProperties;
  // A tablet's keyboard opened (or closed) under a field: the window took the new height, so the field
  // being typed in is brought back into the body's view, above the keyboard (risk C2).
  const visibleHeight = viewport?.height ?? null;
  useEffect(() => {
    if (visibleHeight === null) return;
    const id = window.requestAnimationFrame(() => {
      const typing = document.activeElement;
      const body = frameRef.current?.querySelector(".br-win-body");
      if (typing instanceof HTMLElement && body?.contains(typing)) typing.scrollIntoView({ block: "nearest" });
    });
    return () => window.cancelAnimationFrame(id);
  }, [visibleHeight]);

  return (
    <>
      <DialogPrimitive.Root open onOpenChange={(open) => { if (!open) c.requestClose(); }}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="beo-rec-scrim br-win-scrim" data-testid="beo-window-scrim" />
          <DialogPrimitive.Content
            ref={frameRef}
            tabIndex={-1}
            className={`beo-rec br-win br-win-${size}`}
            style={style}
            aria-describedby={undefined}
            // The window itself takes the focus (not its first field: a tablet would open its keyboard).
            onOpenAutoFocus={(e) => {
              e.preventDefault();
              frameRef.current?.focus({ preventScroll: true });
            }}
            onEscapeKeyDown={(e) => {
              e.preventDefault();
              c.requestClose();
            }}
            onPointerDownOutside={(e) => e.preventDefault()}
            onInteractOutside={(e) => e.preventDefault()}
            data-testid={testId ?? `beo-window-${c.part}`}
          >
            <div className="br-win-head">
              {info.dot ? <span aria-hidden="true" className="br-part-dot" style={{ background: info.dot }} /> : null}
              <DialogPrimitive.Title className="br-h2">{title}</DialogPrimitive.Title>
              {headerActions}
              <button type="button" className="br-ib" onClick={c.requestClose} aria-label="Cancel" data-testid="beo-window-close">
                <X size={20} strokeWidth={1.75} aria-hidden="true" />
              </button>
            </div>
            {c.offer ? (
              <div className="br-win-banner" role="alert" data-testid="beo-window-restore">
                <span className="br-win-banner-words">Restore your unsaved changes from {clockWordsOf(c.offer.at, timeZone) ?? "before"}?</span>
                <span style={{ display: "inline-flex", gap: 8 }}>
                  <button type="button" className="br-ob" onClick={c.restore} data-testid="beo-window-restore-yes">Restore</button>
                  <button type="button" className="br-qb" onClick={c.discardOffer} data-testid="beo-window-restore-no">Discard</button>
                </span>
              </div>
            ) : null}
            {c.banner ? (
              <div
                className={`br-win-banner${c.banner.kind === "refused" ? " br-refused" : ""} ${toneClass(windowBannerToneOf(c.banner))}`}
                role={c.banner.kind === "loaded" ? "status" : "alert"}
                data-testid="beo-window-banner"
                data-kind={c.banner.kind}
                data-tone={windowBannerToneOf(c.banner)}
              >
                <span className="br-win-banner-words">
                  <NoteIcon tone={windowBannerToneOf(c.banner)} />
                  {c.banner.words}
                </span>
                {c.banner.kind === "refused" ? (
                  <button type="button" className="br-ob" onClick={() => void c.loadNewest()} disabled={c.loading} data-testid="beo-window-load-newest">
                    {c.loading ? "Loading…" : "Load the newest"}
                  </button>
                ) : null}
              </div>
            ) : null}
            {c.question ? (
              <div className={`br-win-banner br-refused ${toneClass(WINDOW_QUESTION_TONE)}`} role="alertdialog" aria-label="Before saving" data-testid="beo-window-question" data-tone={WINDOW_QUESTION_TONE}>
                <span className="br-win-banner-words">{c.question.words}</span>
                <span style={{ display: "inline-flex", gap: 8 }}>
                  <button type="button" className="br-ob" onClick={() => c.answerQuestion(true)} data-testid="beo-window-question-yes">{c.question.yes}</button>
                  <button type="button" className="br-qb" onClick={() => c.answerQuestion(false)} data-testid="beo-window-question-no">{c.question.no}</button>
                </span>
              </div>
            ) : null}
            <div className="br-win-body" data-testid="beo-window-body">{children}</div>
            <div className="br-win-foot">
              <span className="br-mu">{hint ?? ""}</span>
              <button type="button" className="br-qb" onClick={c.requestClose} data-testid="beo-window-cancel">Cancel</button>
              <button type="button" className="br-pb" onClick={() => void c.save()} disabled={c.saving} data-testid="beo-window-save">
                {c.saving ? "Saving…" : "Save"}
              </button>
            </div>
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>
      <LeaveQuestion open={c.asking} saving={c.saving} onStay={c.stay} onDiscard={c.discardAndClose} onSave={() => void c.saveAndClose()} />
    </>
  );
}

/**
 * The part of the screen the person can see (`window.visualViewport`): with a tablet's keyboard
 * open it is the part above the keyboard, so the window sizes itself to it. Null where there is
 * no visual viewport (the window then sizes to the screen).
 */
function useVisibleViewport(): { height: number; top: number } | null {
  const read = () => {
    const vv = typeof window !== "undefined" ? window.visualViewport : null;
    return vv ? { height: Math.round(vv.height), top: Math.round(vv.offsetTop) } : null;
  };
  const [box, setBox] = useState(read);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const onChange = () => setBox(read());
    vv.addEventListener("resize", onChange);
    vv.addEventListener("scroll", onChange);
    return () => {
      vv.removeEventListener("resize", onChange);
      vv.removeEventListener("scroll", onChange);
    };
  }, []);
  return box;
}

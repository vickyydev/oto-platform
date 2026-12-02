import { clockWordsOf } from "../paneModel";
import { toneClass } from "../recordTones";
import { NoteIcon } from "../Tone";
import type { PartWindowController } from "./usePartWindow";
import { WINDOW_QUESTION_TONE, windowBannerToneOf } from "./windowBanner";

/**
 * Across the top of a window's body (and of a step's): the device draft's "Restore your unsaved
 * changes from 15:42?", a refusal in the server's words with **Load the newest**, what loading the
 * newest kept, and the question asked before a Save is sent. SCRUM-1127: in the send windows' colours
 * (`windowBannerToneOf`): another person's change amber, a refusal red, what loading the newest kept
 * neutral, the question before a Save amber; each with its note's icon.
 */
export function WindowBanners<D extends object>({ controller: c, timeZone }: { controller: PartWindowController<D>; timeZone: string }) {
  return (
    <>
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
    </>
  );
}

import type { RecordTone } from "../recordTones";

/**
 * SCRUM-1095 and SCRUM-1127: the line across the top of an edit window's body (usePartWindow.ts,
 * drawn by PartWindow.tsx), and its tone. Pure, so the tone checks hold it without a browser.
 */

/** A line across the top of the window's body: a refusal, an error, or what "Load the newest" did. */
export interface WindowBanner {
  kind: "refused" | "error" | "loaded";
  words: string;
  /** SCRUM-1127: its tone when not its kind's (`windowBannerToneOf`): an answer that never came amber, as the send windows say it. */
  tone?: RecordTone;
}

/**
 * SCRUM-1127: a banner's tone, as the send windows colour theirs (SendToFamilyWindow.tsx): "Changed
 * by … at …" amber (another person's change: look again); a refusal red; what "Load the newest" kept
 * neutral (a plain fact). A banner may name its own (`tone`): a Save that never reached the app, or
 * a read that never came, amber; a question answered no, neutral.
 */
export function windowBannerToneOf(banner: Pick<WindowBanner, "kind" | "tone">): RecordTone {
  if (banner.tone) return banner.tone;
  return banner.kind === "refused" ? "amber" : banner.kind === "error" ? "red" : "neutral";
}

/** SCRUM-1127: the question asked before a Save waits on a person's answer: amber. */
export const WINDOW_QUESTION_TONE: RecordTone = "amber";

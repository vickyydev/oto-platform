/**
 * Signed documents rebuilt from their signing record (SCRUM-1090, SCRUM-1057).
 *
 * Two kinds of signed document could no longer be opened although everything
 * that went into them is still stored:
 *
 *  - a resignation or termination letter made WITHOUT a template: the signing
 *    page showed the employee a few fixed sentences of its own
 *    (client/src/pages/letter-signing-page.tsx, "Letter Content"), no letter
 *    text was saved, so the sign route made no PDF and Download answered
 *    "Missing signature data" (SCRUM-1090, here);
 *  - a signed contract whose PDF stayed on the old server's disk
 *    (SCRUM-1057, server/lib/signedContractRebuild.ts).
 *
 * Both are rebuilt with the app's own builders (server/pdf.ts), so the layout
 * is the one every signed letter and contract has; the only addition is one
 * quiet footer line saying the PDF was rebuilt from the signing record.
 *
 * What is here: the footer line; the letter's letterhead as the letter sign
 * route passes it (moved here, not changed); the leaving letter's wording,
 * word for word as the signing page shows it; and when its signing record no
 * longer says what was signed, so it is not rebuilt. No database,
 * configuration or Chromium import: the routes, the contract rebuild and the
 * checks read it.
 */
import { formatParkSignedDate } from "../timezone-utils";

/** The letterhead the PDF builders take (server/pdf.ts wrapContentInDocument). */
export interface PdfBranchHeader {
  name: string;
  address: string;
  logoUrl?: string;
}

/** A branch as the letterheads read it. */
export interface PdfBranchRecord {
  name: string;
  address: string | null;
  logoUrl: string | null;
}

/** HTML-escape a stored value for the letter's own HTML. */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// ── The footer line ──────────────────────────────────────────────────────────

/**
 * The one line a rebuilt PDF carries at the foot of every page, with the
 * park's date of the rebuild (DD/MM/YYYY, as every signed date prints). A
 * document made at signing never carries it.
 */
export function rebuiltFooterLine(now: Date): string {
  return `Rebuilt from the signing record on ${formatParkSignedDate(now)}`;
}

// ── The letter's letterhead (moved from the letter sign route, not changed) ──

/** The letter's branch as the letter sign route has always passed it. */
export function letterPdfBranchHeader(branch: PdfBranchRecord | null | undefined): PdfBranchHeader | undefined {
  if (!branch) return undefined;
  return {
    name: branch.name,
    address: branch.address || "",
    logoUrl: branch.logoUrl || undefined,
  };
}

// ── A leaving letter made without a template ─────────────────────────────────

/** The two letter types the signing page has its own wording for. */
export const LEAVING_LETTER_TYPES = ["resignation", "termination"] as const;
export type LeavingLetterType = typeof LEAVING_LETTER_TYPES[number];

export function isLeavingLetterType(letterType: string | null | undefined): letterType is LeavingLetterType {
  return (LEAVING_LETTER_TYPES as readonly string[]).includes(letterType ?? "");
}

export interface LeavingLetterFacts {
  /** "Resignation Letter" or "Termination Letter", the page's heading. */
  title: string;
  /** The name the employee signed under. */
  employeeName: string;
  /** "voluntarily": a resignation only, as the page writes it. */
  voluntarily: boolean;
  /** The offboarding's reason text, only when it has one (the page reads no other). */
  reasonText: string | null;
  /** The last working day as the page printed it (DD/MM/YYYY), when known. */
  lastWorkingDay: string | null;
}

type DateLike = Date | string | null | undefined;

/**
 * A date as the signing page printed it: `new Date(value)` on a phone in
 * Bangkok, DD/MM/YYYY (the page's formatDateDDMMYYYY), so on the park's
 * clock here; a value that is no date prints as it is, as the page's does.
 */
export function signingPageDate(value: DateLike): string | null {
  if (value === null || value === undefined || value === "") return null;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return formatParkSignedDate(date);
}

/**
 * What a leaving letter without a template says, by the signing page's own
 * rules: the name is the one the employee signed under (the page sends the
 * employee's full name as it signs); the reason is the offboarding's reason
 * text and nothing else; the last working day is the offboarding's, else the
 * letter's own copy of it.
 */
export function leavingLetterFacts(
  letter: {
    letterType: string;
    employeeSignedName?: string | null;
    metadataJson?: unknown;
  },
  offboarding: { reasonText?: string | null; lastWorkingDay?: DateLike } | null | undefined,
  employeeFullName?: string | null,
): LeavingLetterFacts {
  const resignation = letter.letterType === "resignation";
  const metadata = (letter.metadataJson && typeof letter.metadataJson === "object" ? letter.metadataJson : {}) as {
    lastWorkingDay?: DateLike;
  };
  return {
    title: `${resignation ? "Resignation" : "Termination"} Letter`,
    employeeName: letter.employeeSignedName || employeeFullName || "",
    voluntarily: resignation,
    reasonText: offboarding?.reasonText ? offboarding.reasonText : null,
    lastWorkingDay: signingPageDate(offboarding?.lastWorkingDay || metadata.lastWorkingDay),
  };
}

/** Why a leaving letter without a template is not rebuilt at Download. */
export type LeavingLetterRefusal = "no-signed-at" | "signed-date-differs" | "offboarding-changed-after-signing";

/**
 * Whether a leaving letter's signing record still says what the employee
 * signed, so that its PDF can be rebuilt from it; the reasons it cannot, else
 * an empty list.
 *
 *  - The stored signing date, when there is one, must be the date the
 *    builder prints from `signedAt` (the contract rebuild's own
 *    "signed-date-differs"), so the Acknowledgment never shows another date.
 *  - The reason and last working day are read from the offboarding, as the
 *    signing page read them. The offboarding can still be edited after the
 *    letter is signed (PATCH /api/employees/:employeeId/offboarding), and Onboard
 *    Again saves it too, so a save after the signing is checked against the
 *    letter's own copy taken when it was made (`metadataJson.reasonText` and
 *    `.lastWorkingDay`, the day on the park's clock): when what the rebuilt
 *    letter would print differs from that copy, the words the employee saw
 *    are no longer known and nothing is built. An offboarding with no save
 *    time is checked the same way.
 */
export function leavingLetterRefusals(
  letter: {
    letterType: string;
    signedAt: DateLike;
    employeeSignedDate?: string | null;
    employeeSignedName?: string | null;
    metadataJson?: unknown;
  },
  offboarding: { reasonText?: string | null; lastWorkingDay?: DateLike; updatedAt?: DateLike } | null | undefined,
): LeavingLetterRefusal[] {
  const refused: LeavingLetterRefusal[] = [];
  const signedAt = letter.signedAt ? new Date(letter.signedAt) : null;
  if (!signedAt || Number.isNaN(signedAt.getTime())) return ["no-signed-at"];
  if (letter.employeeSignedDate && letter.employeeSignedDate !== formatParkSignedDate(signedAt)) refused.push("signed-date-differs");
  if (offboarding) {
    const savedAt = offboarding.updatedAt ? new Date(offboarding.updatedAt) : null;
    const savedAfterSigning = !savedAt || Number.isNaN(savedAt.getTime()) || savedAt.getTime() > signedAt.getTime();
    if (savedAfterSigning) {
      const metadata = (letter.metadataJson && typeof letter.metadataJson === "object" ? letter.metadataJson : {}) as {
        reasonText?: string | null;
        lastWorkingDay?: DateLike;
      };
      const now = leavingLetterFacts(letter, offboarding);
      const copy = leavingLetterFacts(letter, { reasonText: metadata.reasonText, lastWorkingDay: metadata.lastWorkingDay });
      if (now.reasonText !== copy.reasonText || now.lastWorkingDay !== copy.lastWorkingDay) refused.push("offboarding-changed-after-signing");
    }
  }
  return refused;
}

const LEAVING_LETTER_REFUSAL_WORDS: Record<LeavingLetterRefusal, string> = {
  "no-signed-at": "no signing time",
  "signed-date-differs": "signed date differs",
  "offboarding-changed-after-signing": "offboarding changed after signing",
};

/** The log line for a letter not rebuilt: the reasons and the letter's id, nothing else. */
export function leavingLetterRefusalLogLine(letterId: string, refused: readonly LeavingLetterRefusal[]): string {
  return `[LetterPdf] not rebuilt: ${refused.map((r) => LEAVING_LETTER_REFUSAL_WORDS[r]).join(", ")} letter=${letterId}`;
}

/** What Download answers (400) for a letter not rebuilt, in words HR can act on. */
export function leavingLetterRefusalMessage(refused: readonly LeavingLetterRefusal[]): string {
  if (refused.includes("offboarding-changed-after-signing")) {
    return "This signed letter cannot be rebuilt: the last working day or reason was changed after the employee signed, so the signed wording is no longer known.";
  }
  if (refused.includes("signed-date-differs")) {
    return "This signed letter cannot be rebuilt: its stored signing date does not match its signing time.";
  }
  return "Unable to generate signed PDF. Missing signature data.";
}

/**
 * The letter's HTML: the page's heading, then its "Letter Content" box word
 * for word. The builder adds the letterhead above and the Acknowledgment
 * (signature, name, date) below, as for every signed letter.
 */
export function signingPageLetterHtml(facts: LeavingLetterFacts): string {
  const parts = [
    `<h1>${escapeHtml(facts.title)}</h1>`,
    `<p>This is to confirm that <strong>${escapeHtml(facts.employeeName)}</strong> is leaving the company${facts.voluntarily ? " voluntarily" : ""}.</p>`,
  ];
  if (facts.reasonText) parts.push(`<p>Reason: ${escapeHtml(facts.reasonText)}</p>`);
  if (facts.lastWorkingDay) parts.push(`<p>Last working day: ${escapeHtml(facts.lastWorkingDay)}</p>`);
  return parts.join("\n");
}

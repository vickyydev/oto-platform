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
 * route passes it (moved here, not changed); and the leaving letter's wording,
 * word for word as the signing page shows it. No database, configuration or
 * Chromium import: the routes, the contract rebuild and the checks read it.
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

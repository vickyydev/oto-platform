/**
 * The warning letter's own facts (SCRUM-1199).
 *
 * The Issue Warning window asks for a severity, an incident date, a reason, a
 * description and an expected improvement. The letter route used to make the
 * letter from the template and the employee alone, so every Warning field of
 * the template came out empty. This file is the one place that says how the
 * window's answers become the template's Warning fields, and what a warning
 * letter made without a template says.
 *
 * Pure: no database, no template engine. The route wraps the values for the
 * template; the window and the signing page read the labels.
 */
import { z } from "zod";

export const warningReasonCodes = [
  { value: "performance", label: "Performance issues" },
  { value: "attendance", label: "Attendance/Punctuality" },
  { value: "conduct", label: "Conduct/Behavior" },
  { value: "policy_violation", label: "Policy violation" },
  { value: "safety_violation", label: "Safety violation" },
  { value: "insubordination", label: "Insubordination" },
  { value: "quality_issues", label: "Quality issues" },
  { value: "other", label: "Other" },
] as const;

export const warningSeverityLevels = [
  { value: "verbal", label: "Verbal Warning" },
  { value: "written", label: "Written Warning" },
  { value: "final", label: "Final Warning" },
] as const;

/** The window's answers that belong in the letter. Internal notes never travel with it: the signing page is public. */
export const warningDetailsSchema = z.object({
  severity: z.string().trim().min(1).max(40),
  reasonCode: z.string().trim().min(1).max(60),
  incidentDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, "Incident date must be a date"),
  description: z.string().trim().min(1).max(5000),
  expectedImprovement: z.string().trim().max(5000).optional(),
});

export type WarningDetails = z.infer<typeof warningDetailsSchema>;

export function warningReasonLabel(code: string): string {
  return warningReasonCodes.find((r) => r.value === code)?.label ?? code;
}

export function warningSeverityLabel(severity: string): string {
  return warningSeverityLevels.find((s) => s.value === severity)?.label ?? severity;
}

/** "2026-12-09" as "09/12/2026", the day/month/year the signed documents print. */
export function warningDayMonthYear(isoDay: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDay);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : isoDay;
}

/** One year after the incident, the day the template calls the warning's expiry. 29 February lands on 28 February. */
export function warningExpiryDay(isoDay: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDay);
  if (!m) return "";
  const year = Number(m[1]) + 1;
  const day = m[2] === "02" && m[3] === "29" ? "28" : m[3];
  return `${year}-${m[2]}-${day}`;
}

function ordinal(n: number): string {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  const last = n % 10;
  return `${n}${last === 1 ? "st" : last === 2 ? "nd" : last === 3 ? "rd" : "th"}`;
}

/** The template's Warning fields as plain words, keyed by the names the template editor offers. */
export interface WarningLetterFacts {
  issued_date: string;
  violation_date: string;
  violation_time: string;
  violation_type: string;
  violation_details: string;
  warning_type: string;
  warning_number: string;
  warning_count: string;
  disciplinary_action: string;
  expiry_date: string;
  reason: string;
  expected_improvement: string;
}

/**
 * @param issuedDay the day the letter is made, as the park's own "YYYY-MM-DD"
 * @param earlierWarningLetters how many warning letters this employee already has
 */
export function warningLetterFacts(details: WarningDetails, issuedDay: string, earlierWarningLetters: number): WarningLetterFacts {
  const number = Math.max(0, earlierWarningLetters) + 1;
  const reason = warningReasonLabel(details.reasonCode);
  return {
    issued_date: warningDayMonthYear(issuedDay),
    violation_date: warningDayMonthYear(details.incidentDate),
    // The window does not ask the time of day.
    violation_time: "",
    violation_type: reason,
    violation_details: details.description,
    warning_type: warningSeverityLabel(details.severity),
    warning_number: String(number),
    warning_count: details.severity === "final" ? "Final" : ordinal(number),
    // The window has one free text about the matter. The branch's own template
    // prints this field under "Reason for Warning", so it carries that text too.
    disciplinary_action: details.description,
    expiry_date: warningDayMonthYear(warningExpiryDay(details.incidentDate)),
    reason,
    expected_improvement: details.expectedImprovement ?? "",
  };
}

/** The Warning fields that hold a typed paragraph: shown with their line breaks, not as one bold value. */
export const WARNING_PARAGRAPH_FIELDS: ReadonlyArray<keyof WarningLetterFacts> = [
  "violation_details",
  "disciplinary_action",
  "expected_improvement",
];

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** A typed paragraph as HTML: escaped, with its line breaks kept. */
export function warningParagraphHtml(value: string): string {
  return escapeHtml(value).replace(/\r?\n/g, "<br>");
}

/**
 * The letter a warning gets when no template is chosen ("A basic warning
 * letter will be generated"). The signing page shows it and the signed PDF is
 * made from it, as for a letter made from a template.
 */
export function basicWarningLetterHtml(
  facts: WarningLetterFacts,
  who: { employeeName: string; positionTitle?: string; branchName?: string },
): string {
  const row = (label: string, value: string | undefined) =>
    value ? `<strong>${label}:</strong> ${escapeHtml(value)}<br>` : "";
  const section = (heading: string, value: string) =>
    value ? `<h2>${heading}</h2><p>${warningParagraphHtml(value)}</p>` : "";
  return [
    `<h1>${escapeHtml(facts.warning_type || "Warning")}</h1>`,
    `<p>${row("Date", facts.issued_date)}${row("To", who.employeeName)}${row("Position", who.positionTitle)}${row("Branch", who.branchName)}</p>`,
    `<h2>Notice of Warning</h2>`,
    `<p>This letter serves as a formal warning regarding the following matter.</p>`,
    `<p>${row("Warning number", facts.warning_number)}${row("Reason", facts.reason)}${row("Date of incident", facts.violation_date)}</p>`,
    section("What happened", facts.violation_details),
    section("Expected improvement", facts.expected_improvement),
    `<h2>Employee Acknowledgment</h2>`,
    `<p>By signing below, I acknowledge that I have received and read this warning letter. My signature confirms receipt of this document and does not necessarily indicate agreement with its contents.</p>`,
  ].join("");
}

/** What a letter's heading, button and sentences call it, by its type. */
export function letterTypeWord(letterType: string | null | undefined): "Resignation" | "Termination" | "Warning" {
  return letterType === "resignation" ? "Resignation" : letterType === "warning" ? "Warning" : "Termination";
}

/**
 * Sample values for the letter fields of a template preview (SCRUM-1199).
 *
 * The previews knew the employee, the contract and the branch only, so a
 * resignation, termination or warning template showed empty places where its
 * date, reason and warning details go. These are invented values, shown only
 * in a preview; a real letter is filled by the server from the real record.
 */
export const sampleLetterData = {
  document: {
    todays_date: new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }),
  },
  termination: {
    last_working_day: "31/01/2026",
    notice_period_days: "30",
    reason: "End of the agreed employment period",
    severance_pay: "25,000",
    remaining_annual_leave: "3",
    remaining_public_holidays: "1",
    remaining_keep_day_off: "0",
    remaining_ot_lieu: "0",
    remaining_leave_total: "4",
    service_charge_months: "January 2026",
    service_charge_payout_dates: "10/02/2026",
    salary_due: "75,000",
    reason_code: "R1",
    unused_leave_payout: "10,000",
    notice_pay: "0",
    severance_amount: "25,000",
    service_charge_payout: "3,500",
    total_payout: "113,500",
  },
  warning: {
    issued_date: "15/01/2026",
    violation_date: "14/01/2026",
    violation_time: "10:30",
    violation_type: "Attendance/Punctuality",
    violation_details: "Arrived 45 minutes late for the morning shift without informing the manager.",
    warning_type: "Written Warning",
    warning_number: "1",
    warning_count: "1st",
    disciplinary_action: "Arrived 45 minutes late for the morning shift without informing the manager.",
    expiry_date: "14/01/2027",
    reason: "Attendance/Punctuality",
    expected_improvement: "Arrive on time for every shift and inform the manager before any delay.",
  },
} as const;

/** Fills "{{group.field}}" places of a template body with the sample letter values, for a preview that does not compile the template. */
export function fillSampleLetterFields(htmlBody: string): string {
  let content = htmlBody;
  for (const [group, fields] of Object.entries(sampleLetterData)) {
    for (const [key, value] of Object.entries(fields)) {
      content = content.split(`{{${group}.${key}}}`).join(value);
    }
  }
  return content;
}

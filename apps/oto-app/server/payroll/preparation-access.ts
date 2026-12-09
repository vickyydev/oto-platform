import { hasAccountantAccess } from "@shared/manager-hr-access";
import { canManagePayroll } from "@shared/payroll-config";
import type { HrSalarySubject } from "@shared/hr-salary-permission";

/** Server-only delegation, bound to the local authenticated account and its park group. */
export function canPreparePayroll(subject: HrSalarySubject, designation = process.env.OTO_PAYROLL_PREPARER): boolean {
  if (canManagePayroll(subject)) return true;
  if (!subject || typeof subject !== "object" || !hasAccountantAccess(subject)) return false;
  return !!subject.id && !!subject.tenantId && designation === JSON.stringify([subject.tenantId, subject.id]);
}

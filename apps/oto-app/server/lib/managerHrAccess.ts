import { canPreparePayroll } from "../payroll/preparation-access";
import { hasAccountantAccess, hasManagerHrRestrictions } from "@shared/manager-hr-access";
import type { NextFunction, Request, Response } from "express";

const restrictedFamilies = new Set([
  "access", "activity-logs", "advisors", "analytics", "assets", "casual-workers",
  "contracts", "data-admin", "departments", "directory", "employees", "finance",
  "kiosk-devices", "letters", "locations", "module-overrides", "offboarding",
  "operators", "org-chart", "payroll", "people", "permissions", "policies", "roles",
  "settings", "template-assignments", "templates", "users",
]);

// These reads and actions also serve the retained Dashboard, roster, rota and Events.
export function managerHrApiAllowed(method: string, path: string, body: unknown, advisorPicker: boolean) {
  const parts = path.toLowerCase().replace(/\/+$/, "").split("/");
  const [, api, family, id, action] = parts;
  if (api !== "api") return true;
  const read = method === "GET" || method === "HEAD";
  if (family === "branches") {
    // SCRUM-1133: Add Branch; the route gives the new branch to the manager who adds it.
    if (parts.length === 3 && method === "POST") return true;
    if (parts.length <= 4) return read;
    return read && parts.length === 5 && (action === "departments" || action === "shifts");
  }
  if (family === "admin" && id === "branches") return false;
  if (!restrictedFamilies.has(family)) return true;
  // SCRUM-1128: a manager keeps their own payslips, the list and each file. The
  // routes answer only the signed-in person's own; every other payroll door stays shut.
  if (family === "payroll") return read && id === "me" && action === "payslips" && (parts.length === 5 || parts.length === 6);
  if (family === "employees") {
    if (parts.length === 3) return read;
    if (parts.length === 4 && method === "POST" && id === "reorder") return true;
    if (parts.length === 4 && method === "PATCH") {
      return !!body && typeof body === "object" && Object.keys(body).length === 1 && Object.hasOwn(body, "weeklyOffDays");
    }
    if (parts.length !== 5) return false;
    if (method === "POST") return action === "complete-probation-review";
    return read && ["roles", "profile-photo", "leave-balance", "sick-leave-balance",
      "all-leave-balances", "leave-balances-dynamic", "time-events", "timekeeping-status", "time-off"].includes(action);
  }
  if (["departments", "roles", "locations"].includes(family)) {
    return (read && parts.length === 3) || (family === "departments" && method === "POST" && id === "reorder" && parts.length === 4);
  }
  if (family === "settings" && id === "line-item-templates") return true; // Event settings
  if (!read) return false;
  switch (family) {
    case "people": return advisorPicker && parts.length === 3;
    case "activity-logs": return id === "summary" && parts.length === 4;
    case "assets": return id === "unreturned" && action === "count" && parts.length === 5;
    case "permissions": return id === "me" && parts.length === 4;
    case "casual-workers": return id === "for-scheduling" && parts.length === 4;
    default: return false;
  }
}

/** Accountant payroll profile edits and reads still pass the destination route's park-group checks. */
export function accountantHrApiAllowed(method: string, path: string, canPrepare = false): boolean {
  if (canPrepare && method === "POST" && /^\/api\/payroll\/(?:setup\/entities|setup\/branches\/[^/]+\/details|month-end\/[^/]+\/[^/]+\/run)\/?$/i.test(path)) return true;
  if (canPrepare && method === "PATCH" && /^\/api\/payroll\/setup\/entities\/[^/]+\/?$/i.test(path)) return true;
  if (method === "PUT") return /^\/api\/payroll\/profiles\/[^/]+\/?$/i.test(path);
  if (method !== "GET" && method !== "HEAD") return false;
  return /^\/api\/(?:payroll(?:\/|$)|contracts(?:\/[^/]+(?:\/(?:pdf|download-signed-pdf-auth|signed-pdf))?)?\/?$)/i.test(path);
}

// SCRUM-1133: the Branches page's controls a manager uses: edit and delete a
// branch, its logo, the guest check-in QR, the reception kiosk set-up code and
// registering a time clock tablet. Each names its branch and is let through
// for a branch the manager is assigned to; each route still decides on its own
// (another park group's branch, an unassigned one, the delete right).
export function managerBranchToolBranch(method: string, path: string, body?: unknown): string | undefined {
  const parts = path.replace(/\/+$/, "").split("/");
  const [, api, family, id, action, tool] = parts.map(part => part.toLowerCase());
  if (api !== "api") return undefined;
  if ((method === "GET" || method === "HEAD") && parts.length === 6 && family === "admin" && id === "branches" && tool === "qr") return parts[4];
  if (family === "branches") {
    if ((method === "PATCH" || method === "DELETE") && parts.length === 4) return parts[3];
    if ((method === "POST" || method === "DELETE") && parts.length === 5 && action === "logo") return parts[3];
    if (method === "POST" && parts.length === 5 && action === "kiosk-code") return parts[3];
  }
  if (method === "POST" && parts.length === 3 && family === "kiosk-devices" && body && typeof body === "object") {
    const branchId = (body as { branchId?: unknown }).branchId;
    if (typeof branchId === "string" && branchId) return branchId;
  }
  return undefined;
}

const assignedTo = (user: { hasAllBranchesAccess: boolean; allowedBranchIds: string[] }, branchId: string) =>
  user.hasAllBranchesAccess || user.allowedBranchIds.includes(branchId);

export function managerHrFence(req: Request, res: Response, next: NextFunction) {
  if (hasAccountantAccess(req.userWithAccess) && accountantHrApiAllowed(req.method, req.path, canPreparePayroll(req.userWithAccess))) {
    return next();
  }
  const toolBranch = managerBranchToolBranch(req.method, req.path, req.body);
  if (hasManagerHrRestrictions(req.userWithAccess) && !(toolBranch === undefined
    ? managerHrApiAllowed(req.method, req.path, req.body, req.query.personType === "ADVISOR")
    : assignedTo(req.userWithAccess!, toolBranch))) {
    return res.status(403).json({ message: "Manager access is limited to Daily Operations and assigned branches in HR." });
  }
  next();
}

// SCRUM-1133: what the Branches page and the branch pickers read of a manager's
// assigned branch; the edit form sends the Drive folder back as it was.
const branchFields = ["id", "name", "address", "logoUrl", "calendarColor", "timezone", "archived", "coreBranchId",
  "createdAt", "googleDriveFolder", "googleDriveFolderName"];

export function managerBranch(row: object) {
  return Object.fromEntries(Object.entries(row).filter(([key]) => branchFields.includes(key)));
}

// Every field here is consumed by a Daily Operations screen or an Ops/Events picker.
const rosterFields = ["id", "userId", "branchId", "fullName", "nickname", "status", "profilePhotoPath",
  "primaryDepartmentId", "employmentState", "lastWorkingDay", "weeklyOffDays", "roles", "sortOrder",
  "isCasualWorker", "casualStartDate", "casualEndDate", "schedulingEngagement", "schedulingTransferInfo",
  "probationEndDate", "probationReviewCompletedAt", "email"];

export function managerRosterMember(row: object) {
  return Object.fromEntries(Object.entries(row).filter(([key]) => rosterFields.includes(key)));
}

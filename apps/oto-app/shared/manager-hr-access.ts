type ManagerHrSubject = {
  role?: string | null;
  accountantAccount?: boolean;
  hasAllBranchesAccess?: boolean;
  tenantId?: string | null;
  platformRoleMapping?: unknown;
};

/** The assigned local Accountant role keeps the effective Manager role and its branch scope. */
export function hasAccountantAccess(user: ManagerHrSubject | null | undefined): boolean {
  return user?.role === "manager" && user.accountantAccount === true
    && user.hasAllBranchesAccess === true && !!user.tenantId && user.platformRoleMapping === undefined;
}

/** An advisor can inherit the manager role through a separate access policy. */
export function hasManagerHrRestrictions(user: { role?: string; advisorAccount?: boolean } | null | undefined) {
  return user?.role === "manager" && !user.advisorAccount;
}

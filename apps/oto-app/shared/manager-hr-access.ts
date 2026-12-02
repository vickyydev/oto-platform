/** An advisor can inherit the manager role through a separate access policy. */
export function hasManagerHrRestrictions(user: { role?: string; advisorAccount?: boolean } | null | undefined) {
  return user?.role === "manager" && !user.advisorAccount;
}

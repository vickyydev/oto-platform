import { PERMISSION_WORDS, type Permission } from '@oto/shared/permissions';
import type { AdminBranch } from '../accounts/LoginUsersPanel';

export function permissionWords(permission: string): string {
  return Object.hasOwn(PERMISSION_WORDS, permission)
    ? PERMISSION_WORDS[permission as Permission]
    : permission;
}

/** A department as a scope reads it: its name and its park (SCRUM-1087). */
export interface ScopeDepartment { id: string; name: string; branch: { id: string; name: string } | null }

/** "Reception (HKT Central)": a department's name with its park, or "all parks" for an operator-wide one. */
export function departmentWords(department: ScopeDepartment): string {
  return `${department.name} (${department.branch?.name ?? 'all parks'})`;
}

/** Names only: the server decides scope ownership and effective access. */
export function scopeWords(scopeType: string, scopeId: string | null, branches: readonly AdminBranch[],
  departments: readonly ScopeDepartment[] = []): string {
  if (scopeType === 'operator') return scopeId ? 'operator-wide' : 'platform-wide';
  if (scopeType === 'branch') {
    const branch = branches.find((row) => (row.apiId ?? row.id) === scopeId);
    return branch ? `branch: ${branch.name}` : `branch: ${scopeId ?? 'unspecified'}`;
  }
  if (scopeType === 'department') {
    const department = departments.find((row) => row.id === scopeId);
    if (department) return `department: ${departmentWords(department)}`;
  }
  return scopeId ? `${scopeType}: ${scopeId}` : scopeType;
}

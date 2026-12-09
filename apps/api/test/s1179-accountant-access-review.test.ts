import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const appSource = (path: string) => readFileSync(new URL(`../../oto-app/${path}`, import.meta.url), 'utf8');
const routes = appSource('server/routes.ts');

describe('SCRUM-1179 Accountant access', () => {
  it('allows only an authorized HR administrator to switch an existing Manager and preserves the stored branch grants', () => {
    const userEdit = routes.slice(routes.indexOf('app.patch("/api/users/:id", requireGlobalAdmin'), routes.indexOf('// Admin reset user password endpoint'));
    const switchRole = userEdit.slice(userEdit.indexOf('if (nextRole !== targetUser.role && (nextRole === "accountant"'), userEdit.indexOf('const nextScope'));
    expect(userEdit).toContain('settings.manage_roles');
    expect(switchRole).toContain('row.tenantId !== tenantId');
    expect(switchRole).toContain('row.accessScope === "all_branches"');
    expect(switchRole).toContain('refuseManagedAdministration');
    expect(switchRole).toContain('eq(users.role, targetUser.role)');
    expect(switchRole).not.toMatch(/setUserBranchAccess|updateEmployee|updateData/);
  });

  it('requires an active Advisor and an explicit Accountant grant in the same park group', () => {
    const storage = appSource('server/storage.ts');
    const grant = storage.slice(storage.indexOf('const advisorGrant ='), storage.indexOf('let effectiveRole:'));
    expect(grant).toContain('user.role === "advisor" && user.isActive && user.accessMode === "full"');
    expect(grant).toContain('branchAccess.some(row => row.accessScope === "all_branches")');
    expect(grant).toContain('branchAccess.every(row => row.tenantId === tenantId)');
    expect(grant).toContain('eq(advisorAccountantGrants.userId, id), eq(advisorAccountantGrants.tenantId, tenantId)');
    expect(routes).toContain('Legacy payroll is unavailable to advisor accounts');
  });

  it('keeps the manager fence and withholds contract signing links from an Accountant', () => {
    const fence = appSource('server/lib/managerHrAccess.ts');
    const contracts = routes.slice(routes.indexOf('const contractForReader'), routes.indexOf('// Delete a contract'));
    expect(fence).toContain('hasAccountantAccess(req.userWithAccess) && accountantHrApiAllowed(req.method, req.path, canPreparePayroll(req.userWithAccess))');
    expect(fence).toContain('method !== "GET" && method !== "HEAD"');
    expect(contracts).toContain('signingToken: null');
    expect(contracts.match(/contractForReader\(req, contract\)/g)).toHaveLength(3);
  });
});

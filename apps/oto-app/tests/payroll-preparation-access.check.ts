import assert from "node:assert/strict";
import { canPreparePayroll } from "../server/payroll/preparation-access";
import { canConfirmPayroll, canLockPayroll, canManagePayroll } from "../shared/payroll-config";

const accountant = { role: "manager", accountantAccount: true, hasAllBranchesAccess: true, tenantId: "park", id: "first" };
const grant = JSON.stringify(["park", "first"]);
assert.equal(canPreparePayroll(accountant, grant), true);
for (const change of [{ id: "other" }, { tenantId: "other" }, { accountantAccount: false },
  { hasAllBranchesAccess: false }, { platformRoleMapping: {} }, { role: "staff" }]) {
  assert.equal(canPreparePayroll({ ...accountant, ...change }, grant), false);
}
assert.equal(canPreparePayroll(accountant, ""), false);
assert.equal(canPreparePayroll("admin", ""), true);
assert.equal(canManagePayroll(accountant), false);
assert.equal(canConfirmPayroll(accountant), false);
assert.equal(canLockPayroll(accountant), false);
console.log("Payroll preparation delegation checks passed");

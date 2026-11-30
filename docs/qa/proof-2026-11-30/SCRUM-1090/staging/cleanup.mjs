// Tidies the ZZ TEST records of this proof through the app's own routes: the
// ZZ TEST contract is archived (a signed contract cannot be deleted); the
// ZZ TEST employee stays offboarded (resigned, last working day passed), so it
// is out of the working lists; its letters stay with it. Only a record whose
// employee's name starts "ZZ TEST 1090 " is touched. Adds to receipt.json.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { openApp } from './session.mjs';

const HERE = import.meta.dirname;
const r = JSON.parse(readFileSync(resolve(HERE, 'receipt.json'), 'utf8'));
assert.ok(r.name.startsWith('ZZ TEST 1090 '));
const s = await openApp();
try {
  const emp = await (await s.call(`/api/employees/${r.employeeId}`)).json();
  assert.ok(String(emp.fullName).startsWith('ZZ TEST 1090 '), 'only the ZZ TEST employee of this proof');
  const c = await (await s.call(`/api/contracts/${r.contractId}`)).json();
  const contract = c.contract ?? c;
  assert.equal(contract.employeeId, r.employeeId);
  const res = contract.archivedAt ? null : await s.call(`/api/contracts/${r.contractId}/archive`, 'PATCH', {});
  const after = await (await s.call(`/api/contracts/${r.contractId}`)).json();
  r.cleanup = {
    at: new Date().toISOString(),
    contractArchive: res ? res.status() : 'already archived',
    contractArchived: !!(after.contract ?? after).archivedAt,
    employeeStatus: emp.status, employmentState: emp.employmentState,
  };
  writeFileSync(resolve(HERE, 'receipt.json'), JSON.stringify(r, null, 2) + '\n');
  console.log(JSON.stringify(r.cleanup, null, 2));
} finally {
  await s.close();
}

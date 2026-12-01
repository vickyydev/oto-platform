// Removes the ZZ TEST employee of receipt.json through the app's own delete
// door (admin), once proof.mjs has put the profile back as it was. Only an
// employee whose name starts "ZZ TEST 1091 " and that has no open offboarding
// is touched. Adds the answer to receipt.json.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { openApp } from './session.mjs';

const HERE = import.meta.dirname;
const r = JSON.parse(readFileSync(resolve(HERE, 'receipt.json'), 'utf8'));
const s = await openApp();
try {
  const emp = await (await s.call(`/api/employees/${r.employeeId}`)).json();
  assert.ok(String(emp.fullName).startsWith('ZZ TEST 1091 '), 'only the ZZ TEST employee of this proof');
  const open = await (await s.call(`/api/employees/${r.employeeId}/offboarding`)).json();
  assert.equal(open?.id ?? null, null, 'no open offboarding left');
  const del = await s.call(`/api/employees/${r.employeeId}`, 'DELETE');
  const body = await del.json().catch(() => ({}));
  const gone = (await s.call(`/api/employees/${r.employeeId}`)).status();
  r.cleanup = { at: new Date().toISOString(), deleteStatus: del.status(), message: body?.message ?? null, readAfter: gone };
  writeFileSync(resolve(HERE, 'receipt.json'), JSON.stringify(r, null, 2) + '\n');
  console.log(JSON.stringify(r.cleanup, null, 2));
} finally {
  await s.close();
}

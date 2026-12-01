// The Activity Logbook picture for the ZZ TEST employee of receipt.json, taken
// again after proof.mjs's first logbook picture searched by the full name (the
// log's lines carry the display name, the nickname). Reads only.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { openApp, origins } from './session.mjs';

const HERE = import.meta.dirname;
const r = JSON.parse(readFileSync(resolve(HERE, 'receipt.json'), 'utf8'));
const s = await openApp({ viewport: { width: 1440, height: 1200 } });
try {
  const emp = await (await s.call(`/api/employees/${r.employeeId}`)).json();
  assert.ok(String(emp.fullName).startsWith('ZZ TEST 1091 '), 'only the ZZ TEST employee of this proof');
  await s.page.goto(`${origins.app}/activity-logbook`);
  await s.page.getByTestId('input-search-activity').fill(emp.nickname);
  await s.page.getByText('Offboarding Cancelled').first().waitFor();
  await s.page.waitForTimeout(800);
  await s.page.screenshot({ path: resolve(HERE, '12-activity-logbook.png') });
  console.log('logbook picture taken', new Date().toISOString());
} finally {
  await s.close();
}

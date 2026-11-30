// The "before" pictures for the ZZ TEST letter of receipt.json, on the HR app
// staging before the lane: the Letters row, and what its Download opens.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { openApp } from './session.mjs';
import { openLetters, clickDownload } from './letters-ui.mjs';

const HERE = import.meta.dirname;
const r = JSON.parse(readFileSync(resolve(HERE, 'receipt.json'), 'utf8'));
const s = await openApp();
try {
  const version = (await (await s.call('/api/qa-reports/config')).json()).version;
  console.log('app version', version);
  const button = await openLetters(s, r.employeeId, r.letterId);
  await s.page.screenshot({ path: resolve(HERE, 'before-letters-row.png') });
  const tab = await clickDownload(s, button);
  await tab.waitForLoadState('load');
  await tab.setViewportSize({ width: 1100, height: 300 });
  await tab.waitForTimeout(500);
  await tab.screenshot({ path: resolve(HERE, 'before-letter-download.png') });
  console.log('tab url path', new URL(tab.url()).pathname);
} finally {
  await s.close();
}

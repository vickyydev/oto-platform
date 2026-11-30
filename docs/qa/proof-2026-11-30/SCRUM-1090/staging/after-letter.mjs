// SCRUM-1090 / SCRUM-1057 staging proof, step 3b (after.mjs stopped at the
// letter: Download opens a tab that hands the file over and closes, and the
// browser reports the download on the page that opened it). The first
// click of after.mjs already built the letter. This run: the contract's
// Contract Preview card (contract-preview.png); the letter's Download as the
// button gives it (letter-rebuilt.png) and the same file again from a second
// Download; then a ZZ TEST resignation letter without a template signed now has
// its PDF at signing with no "Rebuilt" line (letter-at-signing.png).
// Adds to after.json (ids, statuses, sizes, yes/no only).
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { openApp, origins, zzSignature } from './session.mjs';
import { openLetters } from './letters-ui.mjs';
import { pdfInfo, renderPages } from './pdf-pages.mjs';

const HERE = import.meta.dirname;
const SCRATCH = 'C:/Users/waqar/AppData/Local/Temp/claude/9d4c56906b777e8e/317fcfce-2754-44c9-bec5-9a762ab18d03/scratchpad/sd-proof';
const r = JSON.parse(readFileSync(resolve(HERE, 'receipt.json'), 'utf8'));
const out = JSON.parse(readFileSync(resolve(HERE, 'after.json'), 'utf8'));
const save = () => writeFileSync(resolve(HERE, 'after.json'), JSON.stringify(out, null, 2) + '\n');
const parkToday = () => { const [y, m, d] = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10).split('-'); return `${d}/${m}/${y}`; };
const FOOTER = `Rebuilt from the signing record on ${parkToday()}`;
const flat = (t) => t.replace(/\s+/g, ' ');

const s = await openApp();
try {
  const json = async (res, want, what) => { const b = await res.json().catch(() => ({})); assert.equal(res.status(), want, `${what}: ${res.status()} ${b.message ?? ''}`); return b; };
  out.letterRunAppVersion = (await json(await s.call('/api/qa-reports/config'), 200, 'version')).version;

  // the contract page, scrolled to its Contract Preview card
  await s.page.goto(`${origins.app}/contracts/${r.contractId}`);
  await s.page.getByTestId('button-download-signed-pdf').waitFor({ state: 'visible' });
  const preview = s.page.getByTestId('iframe-contract-detail');
  await preview.scrollIntoViewIfNeeded();
  await s.page.getByText('Contract Preview', { exact: true }).scrollIntoViewIfNeeded();
  await s.page.waitForTimeout(1500);
  await s.page.screenshot({ path: resolve(HERE, 'contract-preview.png') });

  // the letter, as the Download button gives it
  const lettersBefore = await json(await s.call(`/api/employees/${r.employeeId}/letters`), 200, 'letters');
  const storedPath = lettersBefore.find((l) => l.id === r.letterId)?.signedPdfPath ?? null;
  const button = await openLetters(s, r.employeeId, r.letterId);
  await s.page.screenshot({ path: resolve(HERE, 'after-letters-row.png') });
  // Download opens a tab that hands the file over and closes; the browser
  // reports the download on the page that opened it.
  const [dl] = await Promise.all([s.page.waitForEvent('download'), button.click()]);
  const letterFile = resolve(SCRATCH, 'rebuilt-letter.pdf');
  await dl.saveAs(letterFile);
  const letter = await pdfInfo(letterFile);
  const lt = flat(letter.text);
  out.letter = {
    namedFileBeforeThisRun: !!storedPath,
    bytes: readFileSync(letterFile).length, pages: letter.pages,
    title: lt.includes('Resignation Letter'),
    voluntarily: lt.includes(`This is to confirm that ${r.name} is leaving the company voluntarily.`),
    reason: lt.includes('Reason: ZZ TEST reason: moving to another ZZ city'),
    lastDay: lt.includes('Last working day: 29/11/2026'),
    acknowledgment: lt.includes('Acknowledgment'), signedName: lt.includes(`Name: ${r.name}`),
    footer: lt.includes(FOOTER),
  };
  await renderPages(letterFile, [1], () => resolve(HERE, 'letter-rebuilt.png'), 1.4);
  const second = await s.call(`/api/employees/${r.employeeId}/letters/${r.letterId}/download`);
  assert.equal(second.status(), 302);
  const secondBytes = await (await s.context.request.get(second.headers().location)).body();
  out.letter.secondDownloadSameFile = Buffer.compare(secondBytes, readFileSync(letterFile)) === 0;
  const lettersAfter = await json(await s.call(`/api/employees/${r.employeeId}/letters`), 200, 'letters');
  out.letter.storedPathUnchanged = lettersAfter.find((l) => l.id === r.letterId)?.signedPdfPath === storedPath;
  save();

  // a resignation letter without a template signed now: its PDF at signing, no "Rebuilt" line
  const d = await json(await s.call(`/api/employees/${r.employeeId}/letters`, 'POST', { letterType: 'resignation' }), 201, 'letter D');
  out.letterD = { id: d.id, savedText: d.renderedHtmlSnapshot !== '' };
  const dSigned = await json(await s.call(`/api/letter-sign/${d.signingToken}`, 'POST', { signatureImage: zzSignature(), signedName: r.name }), 200, 'letter D signing');
  out.letterD.signedAt = dSigned.signedAt;
  out.letterD.pdfAtSigning = !!dSigned.signedPdfPath;
  const dDl = await s.call(`/api/employees/${r.employeeId}/letters/${d.id}/download`);
  assert.equal(dDl.status(), 302);
  const dFile = resolve(SCRATCH, 'letter-at-signing.pdf');
  writeFileSync(dFile, await (await s.context.request.get(dDl.headers().location)).body());
  const dInfo = await pdfInfo(dFile);
  out.letterD.footer = flat(dInfo.text).includes('Rebuilt from the signing record');
  out.letterD.voluntarily = flat(dInfo.text).includes('is leaving the company voluntarily.');
  await renderPages(dFile, [1], () => resolve(HERE, 'letter-at-signing.png'), 1.4);
  out.finishedAt = new Date().toISOString(); save();
  console.log(JSON.stringify(out, null, 2));
} finally {
  await s.close();
}

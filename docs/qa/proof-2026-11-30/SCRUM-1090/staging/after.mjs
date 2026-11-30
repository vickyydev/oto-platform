// SCRUM-1090 / SCRUM-1057 staging proof, step 3: on the HR app staging with
// the lane deployed (fad4efc19), as a person uses it, ZZ TEST records only.
//
// Contract: the ZZ TEST contract of receipt.json, whose file the tool rebuilt
// (--write --only=<id>): its page in the HR app (contract-detail.png), its
// "Download Signed PDF" as the button gives it, the rebuilt PDF's first and
// last pages beside the original the app made at signing
// (contract-page1-original-vs-rebuilt.png, contract-page3-original-vs-rebuilt.png).
// Letter: the ZZ TEST resignation letter signed without a template before the
// deploy: its Download now gives the PDF, built once from the signing record
// (letter-rebuilt.png); a second Download serves the same file.
// Then a second ZZ TEST resignation letter without a template signed after the
// deploy has its PDF at signing, with no "Rebuilt" line (letter-at-signing.png).
// Writes after.json (ids, statuses, sizes, yes/no only).
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { openApp, origins, zzSignature } from './session.mjs';
import { openLetters, clickDownload } from './letters-ui.mjs';
import { pdfInfo, renderPages } from './pdf-pages.mjs';

const HERE = import.meta.dirname;
const SCRATCH = 'C:/Users/waqar/AppData/Local/Temp/claude/9d4c56906b777e8e/317fcfce-2754-44c9-bec5-9a762ab18d03/scratchpad/sd-proof';
const r = JSON.parse(readFileSync(resolve(HERE, 'receipt.json'), 'utf8'));
const out = { step: 'after', startedAt: new Date().toISOString() };
const save = () => writeFileSync(resolve(HERE, 'after.json'), JSON.stringify(out, null, 2) + '\n');
const parkToday = () => { const [y, m, d] = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10).split('-'); return `${d}/${m}/${y}`; };
const FOOTER = `Rebuilt from the signing record on ${parkToday()}`;
const flat = (t) => t.replace(/\s+/g, ' ');

const s = await openApp();
try {
  const json = async (res, want, what) => { const b = await res.json().catch(() => ({})); assert.equal(res.status(), want, `${what}: ${res.status()} ${b.message ?? ''}`); return b; };
  out.appVersion = (await json(await s.call('/api/qa-reports/config'), 200, 'version')).version;
  assert.ok(out.appVersion.startsWith('fad4efc19'), `staging runs ${out.appVersion}`);

  // ── the contract ──
  const c = await json(await s.call(`/api/contracts/${r.contractId}`), 200, 'contract');
  const contract = c.contract ?? c;
  out.contractStoredPath = String(contract.signedPdfPath).replace(r.contractId, '<id>');
  assert.equal(contract.signedPdfPath, `/uploads/signed-contracts/signed_contract_${r.contractId}.pdf`, 'the record is unchanged: still the old disk path');
  await s.page.goto(`${origins.app}/contracts/${r.contractId}`);
  const dlButton = s.page.getByTestId('button-download-signed-pdf');
  await dlButton.waitFor({ state: 'visible' });
  await s.page.waitForTimeout(1500);
  await s.page.screenshot({ path: resolve(HERE, 'contract-detail.png'), fullPage: true });
  const [download] = await Promise.all([s.page.waitForEvent('download'), dlButton.click()]);
  const rebuiltFile = resolve(SCRATCH, 'rebuilt-contract.pdf');
  await download.saveAs(rebuiltFile);
  out.contractDownloadName = download.suggestedFilename().replace(/ZZ_TEST_1090_Leaver_[0-9a-f]+/, 'ZZ_TEST_1090_Leaver_<n>');
  const rebuilt = await pdfInfo(rebuiltFile);
  const original = await pdfInfo(resolve(SCRATCH, 'original-contract.pdf'));
  out.contract = {
    rebuiltBytes: readFileSync(rebuiltFile).length, rebuiltPages: rebuilt.pages, originalPages: original.pages,
    footerOnRebuilt: flat(rebuilt.text).includes(FOOTER), footerOnOriginal: flat(original.text).includes('Rebuilt from the signing record'),
    textSameApartFromFooter: flat(rebuilt.text).split(FOOTER).join('').replace(/\s+/g, '') === flat(original.text).replace(/\s+/g, ''),
  };
  save();
  assert.equal(out.contract.footerOnRebuilt, true);
  assert.equal(out.contract.rebuiltPages, out.contract.originalPages);
  for (const n of [1, out.contract.rebuiltPages]) {
    const [o] = await renderPages(resolve(SCRATCH, 'original-contract.pdf'), [n], (p) => resolve(SCRATCH, `orig-p${p}.png`));
    const [b] = await renderPages(rebuiltFile, [n], (p) => resolve(SCRATCH, `rebuilt-p${p}.png`));
    await sideBySide(s, o, b, `Page ${n}: the original made at signing (left) and the rebuilt file (right)`, resolve(HERE, `contract-page${n}-original-vs-rebuilt.png`));
  }

  // ── the leaving letter signed before the deploy ──
  const button = await openLetters(s, r.employeeId, r.letterId);
  await s.page.screenshot({ path: resolve(HERE, 'after-letters-row.png') });
  const tab = await clickDownload(s, button);
  const letterDl = await tab.waitForEvent('download');
  const letterFile = resolve(SCRATCH, 'rebuilt-letter.pdf');
  await letterDl.saveAs(letterFile);
  await tab.close().catch(() => {});
  const letter = await pdfInfo(letterFile);
  const lt = flat(letter.text);
  out.letter = {
    bytes: readFileSync(letterFile).length, pages: letter.pages,
    title: lt.includes('Resignation Letter'), voluntarily: lt.includes(`This is to confirm that ${r.name} is leaving the company voluntarily.`),
    reason: lt.includes('Reason: ZZ TEST reason: moving to another ZZ city'), lastDay: lt.includes('Last working day: 29/11/2026'),
    acknowledgment: lt.includes('Acknowledgment'), footer: lt.includes(FOOTER),
  };
  save();
  await renderPages(letterFile, [1], () => resolve(HERE, 'letter-rebuilt.png'), 1.4);
  const lettersAfter = await json(await s.call(`/api/employees/${r.employeeId}/letters`), 200, 'letters');
  const stored = lettersAfter.find((l) => l.id === r.letterId);
  out.letter.nowNamesItsFile = !!stored?.signedPdfPath;
  const second = await s.call(`/api/employees/${r.employeeId}/letters/${r.letterId}/download`);
  assert.equal(second.status(), 302);
  const secondBytes = await (await s.context.request.get(second.headers().location)).body();
  out.letter.secondDownloadSameFile = Buffer.compare(secondBytes, readFileSync(letterFile)) === 0;
  const lettersAgain = await json(await s.call(`/api/employees/${r.employeeId}/letters`), 200, 'letters');
  out.letter.pathUnchangedBySecondDownload = lettersAgain.find((l) => l.id === r.letterId)?.signedPdfPath === stored?.signedPdfPath;
  save();

  // ── a leaving letter without a template signed now: its PDF at signing, no "Rebuilt" line ──
  const d = await json(await s.call(`/api/employees/${r.employeeId}/letters`, 'POST', { letterType: 'resignation' }), 201, 'letter D');
  out.letterD = { id: d.id, savedText: d.renderedHtmlSnapshot !== '' };
  const dSigned = await json(await s.call(`/api/letter-sign/${d.signingToken}`, 'POST', { signatureImage: zzSignature(), signedName: r.name }), 200, 'letter D signing');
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

async function sideBySide(sess, left, right, caption, file) {
  const page = await sess.context.newPage();
  const b64 = (f) => `data:image/png;base64,${readFileSync(f).toString('base64')}`;
  await page.setViewportSize({ width: 1700, height: 1300 });
  await page.setContent(`<!doctype html><html><body style="margin:0;background:#e5e7eb;font:15px system-ui,sans-serif">
    <div style="padding:10px 16px;color:#111">${caption}</div>
    <div style="display:flex;gap:16px;padding:0 16px 16px">
      <div><div style="color:#374151;margin-bottom:4px">Original (signed 30/11/2026, before the lane)</div><img style="width:820px;border:1px solid #9ca3af;background:#fff" src="${b64(left)}"></div>
      <div><div style="color:#374151;margin-bottom:4px">Rebuilt by the tool from the signing record</div><img style="width:820px;border:1px solid #9ca3af;background:#fff" src="${b64(right)}"></div>
    </div></body></html>`);
  await page.waitForTimeout(300);
  await page.screenshot({ path: file, fullPage: true });
  await page.close();
}

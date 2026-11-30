// SCRUM-1090 / SCRUM-1057 staging proof, step 1 of 3: on the HR app staging
// runs BEFORE the lane (568e06c0), through the app's own routes only.
//
// Makes one ZZ TEST employee in Head Office, gives them a contract from the
// park's standard employment template and signs it on the signing route (a
// drawn ZZ scribble, never anyone's signature), downloads that signed PDF as
// "the original" (kept in the session scratchpad, never committed), then
// records a resignation (ZZ reason text, last working day yesterday) and makes
// a resignation letter WITHOUT a template and signs it, as the app signed the
// 15 letters on production. Its Download answers "Missing signature data"
// (pictures: before-picture.mjs). Writes receipt.json (ids and statuses only).
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { openApp, zzSignature } from './session.mjs';

const HERE = import.meta.dirname;
const SCRATCH = 'C:/Users/waqar/AppData/Local/Temp/claude/9d4c56906b777e8e/317fcfce-2754-44c9-bec5-9a762ab18d03/scratchpad/sd-proof';
mkdirSync(SCRATCH, { recursive: true });
const HEAD_OFFICE = '57927bae-1d48-4797-8489-8c8aa3810fa5';
const STANDARD_TEMPLATE = '5cbfc85e-fb45-447a-a921-124ca4913f7e';
const suffix = randomBytes(2).toString('hex');
const NAME = `ZZ TEST 1090 Leaver ${suffix}`;
const receipt = { step: 'before', startedAt: new Date().toISOString(), name: NAME, made: [] };
const save = () => writeFileSync(resolve(HERE, 'receipt.json'), JSON.stringify(receipt, null, 2) + '\n');
const bkkDay = (n) => new Date(Date.now() + 7 * 3_600_000 + n * 86_400_000).toISOString().slice(0, 10);

const s = await openApp();
try {
  const json = async (r, want, what) => { const b = await r.json().catch(() => ({})); assert.equal(r.status(), want, `${what}: ${r.status()} ${b.message ?? ''}`); return b; };
  receipt.appVersion = (await json(await s.call('/api/qa-reports/config'), 200, 'version')).version;

  // 1. the ZZ TEST employee
  const emp = await json(await s.call('/api/employees', 'POST', {
    fullName: NAME, nickname: 'ZZ Leaver', email: `zz-test-1090-${suffix}@example.invalid`,
    branchId: HEAD_OFFICE, status: 'pending', employmentBasis: 'FULL_TIME', startDate: '2026-05-01',
  }), 201, 'employee');
  receipt.employeeId = emp.id; receipt.made.push({ kind: 'employee', id: emp.id, name: NAME }); save();

  // 2. a contract from the standard template, with a signing link
  const gen = await json(await s.call('/api/contracts/generate', 'POST', {
    employeeId: emp.id, templateId: STANDARD_TEMPLATE, generateSigningLink: true, language: 'en',
    mergeDataJson: { positionTitle: 'ZZ TEST Position', salaryThb: 10000, startDate: '2026-05-01' },
  }), 201, 'contract');
  const contract = gen.contract;
  assert.ok(contract.signingToken, 'the contract has a signing link');
  receipt.contractId = contract.id; receipt.made.push({ kind: 'contract', id: contract.id }); save();

  // 3. signed on the public signing route, as the employee's phone signs it
  const signed = await json(await s.call(`/api/signing/${contract.signingToken}/sign`, 'POST', {
    signatureImage: zzSignature(), agreedToTerms: true,
  }), 200, 'contract signing');
  receipt.contractSignedAt = signed.signedAt;
  const afterSign = await json(await s.call(`/api/contracts/${contract.id}`), 200, 'contract read');
  receipt.contractPathShape = String(afterSign.contract?.signedPdfPath ?? afterSign.signedPdfPath ?? '').replace(/^\/[^/]+\//, '/<bucket>/');

  // 4. "the original": the signed PDF the app made at signing
  const dl = await s.call(`/api/contracts/${contract.id}/download-signed-pdf-auth`);
  let original;
  if (dl.status() === 302) {
    const pdf = await s.context.request.get(dl.headers().location);
    assert.equal(pdf.status(), 200, 'the original signed PDF downloads');
    original = await pdf.body();
  } else {
    assert.equal(dl.status(), 200, `contract download: ${dl.status()}`);
    original = await dl.body();
  }
  assert.equal(original.subarray(0, 5).toString('latin1'), '%PDF-');
  writeFileSync(resolve(SCRATCH, 'original-contract.pdf'), original);
  receipt.originalBytes = original.length; save();

  // 5. the resignation, last working day yesterday (the profile is LEFT, as the 15 are)
  const off = await json(await s.call(`/api/employees/${emp.id}/offboarding`, 'POST', {
    offboardingType: 'resignation', reasonCode: 'personal_reasons', reasonText: 'ZZ TEST reason: moving to another ZZ city',
    lastWorkingDay: bkkDay(-1),
  }), 201, 'offboarding');
  receipt.offboardingId = off.id ?? off.offboarding?.id ?? null; receipt.lastWorkingDay = bkkDay(-1); save();

  // 6. a resignation letter WITHOUT a template, signed on the public letter route
  const letter = await json(await s.call(`/api/employees/${emp.id}/letters`, 'POST', { letterType: 'resignation' }), 201, 'letter');
  assert.equal(letter.renderedHtmlSnapshot, '', 'the letter saved no text, as the 15 did');
  receipt.letterId = letter.id; receipt.made.push({ kind: 'letter', id: letter.id }); save();
  const page = await json(await s.call(`/api/letter-sign/${letter.signingToken}`), 200, 'letter signing page');
  assert.equal(page.employee?.fullName, NAME);
  const lsigned = await json(await s.call(`/api/letter-sign/${letter.signingToken}`, 'POST', { signatureImage: zzSignature(), signedName: NAME }), 200, 'letter signing');
  receipt.letterSignedAt = lsigned.signedAt; receipt.letterSignedPdfPath = lsigned.signedPdfPath ?? null; save();
  assert.equal(lsigned.signedPdfPath ?? null, null, 'the app before the lane makes no PDF for it');

  // 7. Download today: "Missing signature data"
  const before = await s.call(`/api/employees/${emp.id}/letters/${letter.id}/download`);
  receipt.letterDownloadBefore = { status: before.status(), message: (await before.json().catch(() => ({}))).message ?? null }; save();
  assert.equal(before.status(), 400);

  // The pictures (the Letters row sits in the Leaving & property tab's
  // Offboarding section) are taken by before-picture.mjs, still before the deploy.
  receipt.finishedAt = new Date().toISOString(); save();
  console.log(JSON.stringify(receipt, null, 2));
} finally {
  await s.close();
}

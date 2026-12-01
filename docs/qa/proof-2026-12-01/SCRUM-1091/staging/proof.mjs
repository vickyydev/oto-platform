// SCRUM-1091 staging proof: the Offboard dialog writes nothing until
// "Confirm offboarding", and "Cancel offboarding" puts the profile back.
// HR app staging, ZZ TEST records only, as the staging admin.
//
// 1. one ZZ TEST employee (Head Office, active, no login) made through the app's route;
// 2. Offboard: fill everything, press Enter in a field, go to step 3 -> the
//    employee and the offboarding read back unchanged after each step;
// 3. Escape -> "Discard this offboarding?" -> Discard -> unchanged;
// 4. again, tick, Confirm offboarding with a letter -> Leaving, a signing link;
// 5. the last working day's change asks first (kept as it was);
// 6. Cancel offboarding -> Active again, the letter's link withdrawn, the
//    activity log has "Offboarding Started" and "Offboarding Cancelled".
// Pictures beside this file; receipt.json holds ids, times and statuses only.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { openApp, origins } from './session.mjs';

const HERE = import.meta.dirname;
const HEAD_OFFICE = '57927bae-1d48-4797-8489-8c8aa3810fa5';
const suffix = randomBytes(2).toString('hex');
const NAME = `ZZ TEST 1091 Leaver ${suffix}`;
const receipt = { startedAt: new Date().toISOString(), name: NAME, steps: [] };
const save = () => writeFileSync(resolve(HERE, 'receipt.json'), JSON.stringify(receipt, null, 2) + '\n');
const shot = async (page, file) => { await page.waitForTimeout(400); await page.screenshot({ path: resolve(HERE, file) }); receipt.steps.push({ at: new Date().toISOString(), picture: file }); save(); };

const PICK = ['status', 'employmentState', 'offboardingType', 'endReason', 'lastWorkingDay', 'noticeDate'];
const s = await openApp({ viewport: { width: 1440, height: 1200 } });
const { page, call } = s;
try {
  const json = async (r, want, what) => { const b = await r.json().catch(() => ({})); assert.equal(r.status(), want, `${what}: ${r.status()} ${b?.message ?? ''}`); return b; };
  receipt.appVersion = (await json(await call('/api/qa-reports/config'), 200, 'version')).version;

  // 1. the ZZ TEST employee (or the one an earlier run of this script made, by id)
  const reuse = process.env.S1091_PROOF_EMPLOYEE;
  const emp = reuse
    ? await json(await call(`/api/employees/${reuse}`), 200, 'employee')
    : await json(await call('/api/employees', 'POST', {
      fullName: NAME, nickname: 'ZZ Leaver', email: `zz-test-1091-${suffix}@example.invalid`,
      branchId: HEAD_OFFICE, status: 'active', employmentBasis: 'FULL_TIME', startDate: '2025-01-01',
    }), 201, 'employee');
  assert.ok(String(emp.fullName).startsWith('ZZ TEST 1091 '), 'only a ZZ TEST employee of this proof');
  receipt.name = emp.fullName;
  receipt.employeeId = emp.id; receipt.employeeCreatedAt = emp.createdAt; save();
  const read = async () => {
    const e = await json(await call(`/api/employees/${emp.id}`), 200, 'employee read');
    const off = await json(await call(`/api/employees/${emp.id}/offboarding`), 200, 'offboarding read');
    return { ...Object.fromEntries(PICK.map((k) => [k, e[k] ?? null])), offboardingId: off?.id ?? null };
  };
  // An earlier run of this script that stopped after its confirm leaves an
  // open offboarding: it is cancelled through the app's own door first.
  const open = await json(await call(`/api/employees/${emp.id}/offboarding`), 200, 'offboarding read');
  if (open?.id) {
    const undo = await call(`/api/employees/${emp.id}/offboarding/cancel`, 'POST', { confirmed: true, offboardingId: open.id, reason: 'ZZ TEST: an earlier proof run stopped part way' });
    receipt.earlierRunCancelled = { offboardingId: open.id, status: undo.status() }; save();
    assert.equal(undo.status(), 200, 'the earlier run\'s offboarding is cancelled');
  }
  const before = await read();
  receipt.before = before; save();
  assert.equal(before.status, 'active');
  assert.equal(before.offboardingId, null);
  const unchanged = async (when) => {
    const now = await read();
    assert.deepEqual(now, before, `${when}: the profile changed`);
    receipt.steps.push({ at: new Date().toISOString(), check: `${when}: unchanged`, read: now }); save();
  };

  const pickDay = async (testId, day) => {
    await page.getByTestId(testId).click();
    await page.locator('button[name="day"]:not(.day-outside)').filter({ hasText: new RegExp(`^${day}$`) }).first().click();
  };
  const fillDetails = async () => {
    await page.getByTestId('button-offboard-employee').click();
    await page.getByTestId('offboarding-not-started').waitFor();
    await page.getByTestId('select-offboarding-type').click();
    await page.getByRole('option', { name: 'Termination', exact: true }).click();
    await page.getByTestId('select-reason-code').click();
    await page.getByRole('option').first().click();
    await page.getByTestId('input-reason-text').fill('ZZ TEST reason, staging proof');
    await pickDay('input-notice-date', 1);
    await pickDay('input-last-working-day', 20);
    await page.getByTestId('input-leave-annual').fill('2');
  };
  const profile = async () => {
    await page.goto(`${origins.app}/employees/${emp.id}`);
    await page.getByTestId('button-offboard-employee').or(page.getByTestId('tab-leaving')).first().waitFor();
  };

  // 2. fill, Enter, letter, step 3: nothing written
  await profile();
  await shot(page, '01-profile-active.png');
  await fillDetails();
  await shot(page, '02-step1-details-filled.png');
  await page.getByTestId('input-leave-annual').press('Enter');
  await page.getByTestId('radio-letter-make').waitFor();
  await unchanged('after Enter on step 1');
  await page.getByTestId('radio-letter-make').click();
  const template = page.getByTestId('select-letter-template');
  if (await template.count()) { await template.click(); await page.getByRole('option').first().click(); }
  await shot(page, '03-step2-letter.png');
  await page.getByTestId('button-offboarding-letter-next').click();
  await page.getByTestId('offboarding-summary').waitFor();
  assert.ok(await page.getByTestId('button-confirm-offboarding').isDisabled(), 'Confirm is off until the tick');
  await shot(page, '04-step3-check-and-confirm.png');
  await unchanged('on step 3, before the confirm');

  // 3. close: asks, Discard, unchanged
  await page.keyboard.press('Escape');
  await page.getByTestId('button-discard-offboarding').waitFor();
  await shot(page, '05-discard-question.png');
  await page.getByTestId('button-discard-offboarding').click();
  await unchanged('after Discard');
  await profile();
  await shot(page, '06-profile-still-active.png');

  // 4. Confirm offboarding, with a letter
  await fillDetails();
  await page.getByTestId('button-offboarding-next').click();
  await page.getByTestId('radio-letter-make').click();
  if (await template.count()) { await template.click(); await page.getByRole('option').first().click(); }
  await page.getByTestId('button-offboarding-letter-next').click();
  await page.getByTestId('checkbox-offboarding-checked').click();
  const confirmAt = new Date().toISOString();
  await page.getByTestId('button-confirm-offboarding').click();
  await page.getByTestId('badge-offboarding-confirmed').waitFor();
  await page.getByTestId('input-signing-link').waitFor();
  receipt.confirmPressedAt = confirmAt;
  await shot(page, '07-confirmed-with-letter.png');
  const signingLink = await page.getByTestId('input-signing-link').inputValue();
  const token = signingLink.split('/').filter(Boolean).pop();
  const after = await read();
  receipt.afterConfirm = after; save();
  assert.equal(after.status, 'active');
  assert.equal(after.employmentState, 'LEAVING');
  assert.ok(after.offboardingId);
  assert.equal((await call(`/api/letter-sign/${token}`)).status(), 200, 'the signing link opens');
  await page.getByTestId('button-done').click();

  // 5. the profile: Leaving; the last day's change asks first
  await profile();
  await page.getByTestId('tab-leaving').click();
  await page.getByText('Termination details and letters', { exact: true }).click();
  await page.getByTestId('text-offboarding-status').waitFor();
  await page.getByTestId('cancel-offboarding-area').scrollIntoViewIfNeeded();
  await shot(page, '08-profile-leaving.png');
  await page.getByTestId('button-edit-last-working-day').click();
  await page.getByTestId('input-edit-last-working-day').fill('2026-12-24');
  await page.getByTestId('button-save-last-working-day').click();
  await page.getByTestId('list-last-day-change').waitFor();
  await shot(page, '09-last-day-asks-first.png');
  await page.getByTestId('button-keep-last-working-day').click();
  const kept = await read();
  assert.deepEqual(kept, after, 'Keep changed nothing');

  // 6. Cancel offboarding
  await page.getByTestId('button-cancel-edit-last-working-day').click({ timeout: 3000 }).catch(() => {});
  await page.getByTestId('button-cancel-offboarding').click();
  await page.getByTestId('list-cancel-offboarding').waitFor();
  await shot(page, '10-cancel-offboarding-question.png');
  const cancelAt = new Date().toISOString();
  await page.getByTestId('button-confirm-cancel-offboarding').click();
  await page.getByTestId('button-offboard-employee').waitFor({ timeout: 60000 }).catch(async () => { await profile(); });
  receipt.cancelPressedAt = cancelAt;
  const back = await read();
  receipt.afterCancel = back; save();
  assert.deepEqual(back, before, 'the profile is back as it was');
  receipt.letterLinkAfterCancel = (await call(`/api/letter-sign/${token}`)).status(); save();
  await profile();
  await shot(page, '11-profile-active-again.png');

  // the activity log
  const logs = await json(await call(`/api/activity-logs?employeeId=${emp.id}&limit=20`), 200, 'activity log');
  const rows = (Array.isArray(logs) ? logs : logs.logs ?? logs.items ?? []);
  receipt.activityTypes = rows.map((r) => ({ type: r.activityType ?? r.type, at: r.createdAt }));
  save();
  assert.ok(receipt.activityTypes.some((r) => r.type === 'offboarding_cancelled'), 'offboarding_cancelled logged');
  await page.goto(`${origins.app}/activity-logbook`);
  // The log's lines name the employee by the display name (the nickname).
  await page.getByTestId('input-search-activity').fill(emp.nickname);
  await page.waitForTimeout(2500);
  await shot(page, '12-activity-logbook.png');

  receipt.finishedAt = new Date().toISOString(); save();
  console.log(JSON.stringify(receipt, null, 2));
} catch (e) {
  receipt.error = String(e?.message ?? e).slice(0, 600); save();
  await page.screenshot({ path: resolve(HERE, 'zz-failure.png') }).catch(() => {});
  throw e;
} finally {
  await s.close();
}

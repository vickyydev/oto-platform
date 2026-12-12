import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import type { ConsentPrompt } from '@oto/shared';
import type { Page } from '@playwright/test';
import { DICTIONARY as dictionary } from '@/i18n/dictionary';
import { photoWithTeamLine, type ConsentMissing } from '@/lib/consentFinish';
import { startFamilyFormHarness } from './support/family-form-harness/server';

/**
 * SCRUM-1059 (7) — THE FAMILY IS TOLD THE TEAM IS CHECKING THE PHOTO.
 *
 * On a returning family's short form, a child's last photo is staff's to
 * compare on the till ("Still matches" or "Take a new one"), and the
 * "Still needed before Done" line does not name it (`photoWithStaff`,
 * SCRUM-1053). Once the agreements were ticked the line was empty while Done
 * stayed grey (staging's b1). The line now says the team is checking the
 * photo and there is nothing more for the family to do; when staff decide it
 * clears ("Still matches") or names the photo as before ("Take a new one").
 * The till's own customer half says the same in the same case.
 */

const en = (key: string) => (dictionary as Record<string, Record<string, string>>)[key]?.en ?? key;
const LINE = en('superviseConsent.photoWithTeam');

describe('SCRUM-1059 (7): the line, worked out', () => {
  const none: ConsentMissing[] = [];
  it('only when nothing of the family is missing and the photo is with staff', () => {
    expect(photoWithTeamLine(en, { missing: none, consentRequired: true, photoWithStaff: true })).toBe(LINE);
    expect(photoWithTeamLine(en, { missing: ['confirmations'], consentRequired: true, photoWithStaff: true })).toBeNull();
    expect(photoWithTeamLine(en, { missing: none, consentRequired: true, photoWithStaff: false })).toBeNull();
    expect(photoWithTeamLine(en, { missing: none, consentRequired: false, photoWithStaff: true })).toBeNull();
  });

  it("in each of the form's five languages", () => {
    const entry = (dictionary as Record<string, Record<string, string>>)['superviseConsent.photoWithTeam']!;
    expect(Object.keys(entry).sort()).toEqual(['en', 'fr', 'ru', 'th', 'zh']);
    expect(entry.en).toBe('The team is checking the photo — there is nothing more for you to do.');
    for (const text of Object.values(entry)) expect(text.trim().length).toBeGreaterThan(10);
  });

  it('both forms put it after what the family still has to do', () => {
    const src = (file: string) => readFileSync(new URL(`../src/components/till/${file}`, import.meta.url), 'utf8');
    expect(src('PublicConsentCapture.tsx')).toContain(
      '{teamPhotoLine && <p>{teamPhotoLine}</p>}');
    expect(src('PublicConsentCapture.tsx')).toContain('photoWithStaff: prompt.photoWithStaff === true });');
    const half = src('ConsentCapture.tsx');
    expect(half).toContain('careLine ?? consentMissingLine(t, familyMissing, CHANNEL_LABEL[parentContactMethod]) ?? teamPhotoLine');
    expect(half).toContain('photoWithStaff: !doneReady && rows.some((r) => r.needsConsent && !r.slot.childPhotoUrl && photoAtTillFor.includes(r.slot.id)) });');
  });
});

const SHOTS = process.env.FAMILYFORM_SHOTS;
const { harness, why } = await startFamilyFormHarness();
if (!harness) console.warn(`SCRUM-1059 photo line skipped: no browser to draw the form (${why})`);
afterAll(async () => { await harness?.close(); });

/** Reproduce the first visit through a real display page and the suite's loopback box fixture. */
async function completeGuestAnswers(page: Page) {
  await page.getByTestId('consent-child-name').fill('ZZ TEST Mai');
  await page.getByTestId('consent-guardian').fill('ZZ TEST Guardian');
  await page.getByTestId('public-consent-contact-confirm').click();
  await page.getByRole('button', { name: /^Continue/ }).click();
  await page.getByText('Our team will take your photo at the counter.', { exact: true }).waitFor();
  expect(await page.getByTestId('consent-photo').count()).toBe(0);
  await page.getByRole('button', { name: /^Continue/ }).click();
  await page.getByRole('button', { name: 'Agree to all' }).click();
  await page.getByText(en('superviseConsent.waitForTeam'), { exact: true }).waitFor();
  await expect.poll(() => page.evaluate(() => {
    const prompt = window.__zzBox!.document.prompt as unknown as ConsentPrompt;
    return prompt.slots[0]?.name === 'ZZ TEST Mai' && prompt.consentAcknowledged
      && prompt.confirmations.every(item => !item.required || item.acknowledged);
  })).toBe(true);
}

const doneCount = (page: Page) => page.evaluate(() =>
  window.__zzBox!.heard.filter(intent => intent.type === 'display.consent' && intent.payload.action === 'done').length);

describe.skipIf(!harness)('The guest waits for the counter photo', () => {
  for (const [size, theme] of [[{ width: 600, height: 1024 }, 'dark'], [{ width: 600, height: 1024 }, 'light'], [{ width: 768, height: 1024 }, 'dark']] as const) {
    it(`shows who takes the photo at ${size.width}x${size.height} in ${theme}, then finishes automatically`, async () => {
      const page = await harness!.open(`screen=paired&theme=${theme}`, size);
      await completeGuestAnswers(page);
      expect(await doneCount(page)).toBe(0);
      const line = page.getByText(en('superviseConsent.waitForTeam'), { exact: true });
      const box = (await line.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(size.width);
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `photo-with-team-${size.width}-${theme}.png`) });
      await page.evaluate(() => {
        const box = window.__zzBox!;
        box.document = { ...box.document, sequence: box.document.sequence + 1, prompt: {
          ...box.document.prompt, requestId: 'zz-963-staff-photo-900', staffReady: true, canContinue: true,
        } };
      });
      await expect.poll(() => doneCount(page), { timeout: 5_000 }).toBe(1);
      await page.getByTestId('consent-finished').waitFor();
    }, 60_000);
  }

  it('explains when staff are comparing a previous photo after the family has answered', async () => {
    const page = await harness!.open('screen=paired&photoWithStaff=1', { width: 600, height: 1024 });
    await completeGuestAnswers(page);
    await page.getByText(LINE, { exact: true }).waitFor();
    expect(await doneCount(page)).toBe(0);
  }, 60_000);
});

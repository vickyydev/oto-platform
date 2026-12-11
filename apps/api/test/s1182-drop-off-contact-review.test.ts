import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const till = readFileSync(resolve(import.meta.dirname, '../../pos/src/pages/Till.tsx'), 'utf8');

describe('SCRUM-1182 counter drop-off contact review', () => {
  it('opens the staff editor that updates the number on this form and preserves family acknowledgements', () => {
    expect(till).toMatch(/contactPhoneProblem=\{consentContactProblem\}\s+onEditContact=\{\(\) => setEditDetailsOpen\(true\)\}/);
    const editor = till.split('<Dialog open={step === 7 && editDetailsOpen}')[1]?.split('</Dialog>')[0];
    expect(editor).toContain('<ConsentCapture staffScreen');
    expect(editor).toContain('ticksReadOnly={!staffGivesTicks}');
    expect(till).toContain('const staffGivesTicks = staffTicks && linkedDisplay.connected.length > 0');
    expect(editor).toContain('parentPhone={superParentPhone}');
    expect(editor).toContain('onParentPhoneChange={changeGuardianPhone}');
  });

  it('checks the same number when the family finishes and when the cashier continues', () => {
    expect(till).toContain('const consentContactProblem = messagingPhoneProblem(superParentPhone)');
    expect(till).toMatch(/const familyGateReady = consentStaffReady && consentAgreed\s*&& \(!consentRequired \|\| consentContactProblem === null\)/);
    expect(till).toContain('ready: familyGateReady');
  });
});

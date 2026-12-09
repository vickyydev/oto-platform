import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { additionHandoff } from '@/lib/orderAddition';
import type { ApiSaleDetail } from '@/api/history';

/**
 * SCRUM-1203 x SCRUM-1204 — THE TILL'S RESTING SCREEN AND THE HAND-OVERS INTO
 * THE TILL. The till rests on Park Admission (the Membership Check), with
 * Campaigns and Birthday Sale as buttons at its foot; every hand-over into the
 * till opens where it opened before. Every name here is invented test data.
 */

const source = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');
const till = source('pages/Till.tsx');

describe('the till rests on Park Admission', () => {
  it('opens there on load and after every sale, with no three-door page and no way back to one', () => {
    expect(till).toContain("useState<'admission' | 'campaigns'>('admission')");
    expect(till).toMatch(/setStep\(1\);\n {4}\/\/ SCRUM-1203[^\n]*\n {4}setDoor\('admission'\);\n {4}setCampaign\(null\);/);
    expect(till).not.toContain('ReceptionDoors');
    expect(till).not.toContain("door === 'start'");
    expect(till).not.toContain('back-to-doors');
    expect(till).not.toContain('Back to start');
    // A till locked on the Campaigns list with no sale under way unlocks on Park Admission.
    expect(till).toContain("if (locked && step === 1) setDoor('admission');");
  });

  it('"Start corrected order" and "Add to this order" open at the ticket step, past the phone step', () => {
    expect(till).toMatch(/const correction = takeCorrectedOrder\(\);[\s\S]*?addedSaleLink\.arm\(correction\.addTo\);[\s\S]*?setStep\(3\);\n {2}\}, \[branch\.apiId, addedSaleLink\]\);/);
  });

  it("the Drop-Off board's hand-off opens at the rate step", () => {
    expect(till).toMatch(/const loadDropOffRegistration = async[\s\S]*?setActiveLineId\(dropOffLines\[0\]\.id\);\n {4}setStep\(2\);/);
  });

  it('"Add Drop-Off" opens its form over Park Admission, never over the Campaigns list', () => {
    expect(till).toMatch(/resetSale\(\);\n {4}\/\/ SCRUM-1203 — the Drop-Off form opens over Park Admission, never the Campaigns list\.\n {4}setDoor\('admission'\);\n {4}let guardian: Member \| null = null;/);
  });

  it('a resumed sale opens at payment or its saved step', () => {
    expect(till).toContain('const resumeSale = async (saleId: string, fromHold?: ResumedHold): Promise<boolean> => {');
    expect(till).toMatch(/const resumeSale = async[\s\S]*?setStep\(5\);/);
  });

  it('the Birthday Sale button on the phone step opens the booking flow, as before', () => {
    expect(source('components/till/StepIdentify.tsx')).toContain('<BirthdaySaleDoor />');
    // SCRUM-1200 — the door opens the booking inside the till, the same one from either screen.
    expect(source('components/parties/booking/BirthdaySaleDoor.tsx')).toContain('birthdaySale.open(eventsToday())');
  });
});

describe('"Add to this order" on a campaign sale sold with no phone number', () => {
  const campaignSale = {
    sale: {
      id: '0193f2a0-0000-7000-8000-000000000001',
      branchId: '0193f2a0-0000-7000-8000-0000000000b1',
      receiptNumber: 'T1-000123',
      customerTier: 'tourist',
      memberId: null,
    },
  } as unknown as Pick<ApiSaleDetail, 'sale'>;
  const target = { sourceSaleId: campaignSale.sale.id, receiptNumber: 'T1-000123' };

  it('carries the rate and the order, an empty cart, and no phone or member', () => {
    const handoff = additionHandoff(campaignSale, 'till', target, null);
    expect(handoff).toMatchObject({ kind: 'ticket', tier: 'tourist', lines: [], addTo: target });
    expect(handoff).not.toHaveProperty('customerPhone');
    expect(handoff).not.toHaveProperty('memberId');
    expect(handoff).not.toHaveProperty('member');
  });

  it('goes from its tickets straight to payment, as the campaign sale did: the details step never asks for a number', () => {
    expect(till).toContain(
      'if (addedSaleLink.current() && !customerPhone.trim() && member === null && pendingVerification === null) {\n      setStep(5);',
    );
    // A campaign sale itself, and every Park Admission sale, are routed as before.
    expect(till).toMatch(/if \(campaign\) \{\n {6}setStep\(5\);\n {6}return;\n {4}\}/);
    expect(till).toContain('const route = routeToPayment({');
  });
});

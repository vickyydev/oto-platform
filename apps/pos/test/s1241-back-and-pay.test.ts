import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { routeToPayment, missingContactDetail } from '@/lib/customerContact';
import {
  payPressAt,
  stepBehindPayment,
  PAY_WAITS_FOR_DROP_OFF_SETUP,
  PAY_WAITS_FOR_NAME,
  PAY_WAITS_FOR_NUMBER,
} from '@/lib/payPress';

/**
 * SCRUM-1241 — BACK FROM PAYMENT, THEN PAY (the owner, 11 December).
 *
 * On the Tickets tab: a member gave their number on the customer screen, staff
 * built the order and pressed Pay, then Back on the payment screen. The till
 * showed the customer-details step ("Waiting for the customer…") although the
 * family was known and the order built, and Pay did nothing there; only a
 * second Back, to the tickets, let Pay open the payment screen again.
 *
 * The cause: Back from payment always went to the details step (step 4), and
 * Pay acted only on the steps before it (`step < 4`), so on step 4 it was a
 * press that did nothing.
 *
 * Now Back from payment returns to the order the sale was built on, and Pay
 * moves the sale on from every step that shows it, or says what is missing.
 */

const till = readFileSync(resolve(import.meta.dirname, '../src/pages/Till.tsx'), 'utf8');
const between = (from: string, to: string) => {
  const start = till.indexOf(from);
  expect(start, from).toBeGreaterThan(-1);
  const end = till.indexOf(to, start);
  expect(end, to).toBeGreaterThan(start);
  return till.slice(start, end);
};

/**
 * The ticket till's step machine as Till.tsx wires it (pinned below): Pay asks
 * `payPressAt`, then routes as `proceedToPayment` does (`routeToPayment`);
 * Back from payment goes where `stepBehindPayment` says.
 */
interface TillState {
  step: number;
  member: boolean;
  phone: string;
  nickname: string;
  verificationPending: boolean;
  supervisionResolved: boolean;
  campaign: { mode: 'standard' | 'group'; golden: boolean } | null;
  /** What the order column says beside a held Pay, if anything. */
  payHeld: string | null;
}

const contactOf = (t: TillState) => ({
  hasMember: t.member,
  supervisionResolved: t.supervisionResolved,
  phone: t.phone,
  nickname: t.nickname,
  verificationPending: t.verificationPending,
});

const pressOf = (t: TillState) =>
  payPressAt({
    step: t.step,
    contactMissing: t.step === 4 && !t.campaign ? missingContactDetail(contactOf(t)) : null,
    dropOffSetupMissing: false,
  });

const pay = (t: TillState): TillState => {
  const press = pressOf(t);
  if (press.kind === 'held') return { ...t, payHeld: press.reason };
  if (press.kind === 'on_payment') return t;
  if (t.campaign) return { ...t, step: 5, payHeld: null };
  const route = routeToPayment(contactOf(t));
  return { ...t, step: route === 'details' ? 4 : 5, payHeld: null };
};

const back = (t: TillState): TillState => {
  if (t.step === 5) return { ...t, step: stepBehindPayment(t.campaign) === 'campaigns' ? 1 : 3 };
  if (t.step === 4) return { ...t, step: 3 };
  return t;
};

/** The customer finishes the details step on their screen (Done). */
const customerDone = (t: TillState, phone: string, nickname: string): TillState =>
  t.step === 4 ? { ...t, phone, nickname, step: 5 } : t;

const building = (over: Partial<TillState>): TillState => ({
  step: 3,
  member: false,
  phone: '',
  nickname: '',
  verificationPending: false,
  supervisionResolved: false,
  campaign: null,
  payHeld: null,
  ...over,
});

describe('pay → back → pay on the Tickets tab', () => {
  it('a member: Back from payment is the order, never the details step, and Pay opens payment again', () => {
    let t = building({ member: true, phone: '+66000000000' });
    t = pay(t);
    expect(t.step).toBe(5);
    t = back(t);
    expect(t.step).toBe(3);
    t = pay(t);
    expect(t.step).toBe(5);
    expect(t.payHeld).toBeNull();
    // And again, as many times as staff go back and forth.
    expect(pay(back(t)).step).toBe(5);
  });

  it('a walk-in who gave their number at the start: the same, and the family is not asked again', () => {
    let t = building({ phone: '+66000000000' });
    t = pay(t);
    expect(t.step).toBe(5);
    t = back(t);
    expect(t.step).toBe(3);
    t = pay(t);
    expect(t.step).toBe(5);
  });

  it('a walk-in with no number yet: the details step opens, Back from payment returns to the order once they are in', () => {
    let t = building({});
    t = pay(t);
    expect(t.step).toBe(4);
    // Pay on the details step is held, with what is missing and what to do.
    t = pay(t);
    expect(t.step).toBe(4);
    expect(t.payHeld).toBe(PAY_WAITS_FOR_NUMBER);
    t = customerDone(t, '+66000000000', 'ZZ guest');
    expect(t.step).toBe(5);
    t = back(t);
    expect(t.step).toBe(3);
    t = pay(t);
    expect(t.step).toBe(5);
  });

  it('a rate verified for a walk-in still needs a name: Pay says so on the details step', () => {
    let t = building({ phone: '+66000000000', verificationPending: true });
    t = pay(t);
    expect(t.step).toBe(4);
    t = pay(t);
    expect(t.payHeld).toBe(PAY_WAITS_FOR_NAME);
    // The name typed on the till's own customer half: Pay goes on.
    t = pay({ ...t, nickname: 'ZZ guest' });
    expect(t.step).toBe(5);
  });

  it('after the drop-off form: Back is the order, and Pay goes straight to payment', () => {
    let t = building({ phone: '+66000000000', supervisionResolved: true, step: 5 });
    t = back(t);
    expect(t.step).toBe(3);
    expect(pay(t).step).toBe(5);
  });

  it('a campaign sale: its tickets, or the Campaigns list for a group sale', () => {
    expect(stepBehindPayment({ mode: 'standard', golden: false })).toBe('order');
    expect(stepBehindPayment({ mode: 'group', golden: true })).toBe('order');
    expect(stepBehindPayment({ mode: 'group', golden: false })).toBe('campaigns');
    expect(stepBehindPayment(null)).toBe('order');
    const t = building({ campaign: { mode: 'standard', golden: false } });
    expect(pay(back(pay(t))).step).toBe(5);
  });
});

describe('what Pay does on each step that shows it', () => {
  it('moves the sale on, or is held with a line that says what is missing and what to do', () => {
    for (const step of [1, 2, 3]) {
      expect(payPressAt({ step, contactMissing: null, dropOffSetupMissing: false })).toEqual({ kind: 'go' });
    }
    expect(payPressAt({ step: 4, contactMissing: null, dropOffSetupMissing: false })).toEqual({ kind: 'go' });
    expect(payPressAt({ step: 4, contactMissing: 'phone', dropOffSetupMissing: false })).toEqual({ kind: 'held', reason: PAY_WAITS_FOR_NUMBER });
    expect(payPressAt({ step: 4, contactMissing: 'name', dropOffSetupMissing: false })).toEqual({ kind: 'held', reason: PAY_WAITS_FOR_NAME });
    expect(payPressAt({ step: 3, contactMissing: null, dropOffSetupMissing: true })).toEqual({ kind: 'held', reason: PAY_WAITS_FOR_DROP_OFF_SETUP });
    expect(payPressAt({ step: 5, contactMissing: null, dropOffSetupMissing: false })).toEqual({ kind: 'on_payment' });
    for (const reason of [PAY_WAITS_FOR_NUMBER, PAY_WAITS_FOR_NAME, PAY_WAITS_FOR_DROP_OFF_SETUP]) {
      expect(reason).toMatch(/press/i);
    }
  });

  it('the details step is missing something only when routeToPayment would open it', () => {
    const known = { hasMember: true, supervisionResolved: false, phone: '', nickname: '', verificationPending: false };
    expect(missingContactDetail(known)).toBeNull();
    expect(missingContactDetail({ ...known, hasMember: false, phone: '+66000000000' })).toBeNull();
    expect(missingContactDetail({ ...known, hasMember: false })).toBe('phone');
    expect(missingContactDetail({ ...known, hasMember: false, phone: '+66000000000', verificationPending: true })).toBe('name');
    expect(missingContactDetail({ ...known, hasMember: false, phone: '+66000000000', verificationPending: true, nickname: 'ZZ' })).toBeNull();
  });
});

describe('Till.tsx wires it so', () => {
  it('Back from payment goes to the order (or the Campaigns list), never to the details step', () => {
    const back = between('const handlePaymentBack = async () => {', '// The amount due, as the platform quoted it');
    expect(back).not.toMatch(/setStep\(4\)/);
    expect(back).toMatch(/stepBehindPayment\(campaign\) === 'campaigns'/);
    expect(back).toMatch(/setStep\(3\);\s*\};\s*$/);
  });

  it('Pay asks payPressAt on every step, with the details step\'s missing detail, and opens the gate or payment', () => {
    const handler = between('const handlePay = () => {', 'const proceedToPayment = () => {');
    expect(handler).not.toMatch(/step < 4/);
    expect(handler).toMatch(/if \(payPress\.kind !== 'go'\) return;/);
    expect(handler).toMatch(/if \(!supervisionResolved && evaluateUnaccompanied\(\)\) \{\s*openSupervisionGate\(\);\s*return;\s*\}\s*proceedToPayment\(\);/);
    expect(till).toMatch(/const payPress = payPressAt\(\{\s*step,\s*contactMissing: step === 4 && !campaign \? missingContactDetail\(/);
  });

  it('a held Pay is not lit, and the order column says why, on the rail too', () => {
    expect(till).toMatch(/const canPay =[\s\S]{0,400}payPress\.kind !== 'held'/);
    expect(till).toMatch(/payHeldReason \? \{ payBlockedReason: payHeldReason \}/);
    expect(till).toMatch(/data-testid="pay-held-reason"/);
  });

  it('the details step\'s own Back returns to the order', () => {
    expect(till).toMatch(/<StepAwaitCustomer[\s\S]*?onBack=\{\(\) => setStep\(3\)\}/);
  });

  it('a rate being saved to a profile is saved once, however often staff go back and press Pay', () => {
    const finish = between('const finishCustomerContact = (', 'const handleCustomerDone');
    expect(finish).toMatch(/deferredSaveRef\.current !== saleEpochRef\.current/);
    expect(finish).toMatch(/deferredSaveRef\.current = epoch;/);
  });
});

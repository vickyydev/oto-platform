import * as React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ConsentPromptSchema, type ConsentAction, type ConsentPrompt } from '@oto/shared';
import { ChannelSelector } from '@/components/shared/PhoneInput';
import { DropoffField } from '@/components/till/DropoffField';
import { PublicConsentCapture } from '@/components/till/PublicConsentCapture';
import { takeConsentAction } from '@/lib/consentForm';
import { renderHook } from './support/hooks';

vi.mock('react', async (original) => ({ ...(await original<typeof import('react')>()), ...(await import('./support/hooks')) }));
vi.mock('@/i18n/LanguageContext', () => ({ useLanguage: () => ({ lang: 'en', t: (key: string, vars?: Record<string, string | number>) =>
  vars ? `${key}:${Object.values(vars).join(',')}` : key }) }));
beforeEach(() => vi.stubGlobal('React', React));

/** Returning families review their saved details, then open Agreements.
 * Older tills can lock their saved phone and guardian name on the guest display.
 */

type Element = React.ReactElement<Record<string, unknown>>;
const elements = (node: unknown): Element[] => Array.isArray(node) ? node.flatMap(elements) :
  React.isValidElement<Record<string, unknown>>(node) ? [node, ...elements(node.props.children)] : [];
const words = (node: unknown): string => typeof node === 'string' || typeof node === 'number' ? String(node) :
  Array.isArray(node) ? node.map(words).join('') : React.isValidElement<Record<string, unknown>>(node) ? words(node.props.children) : '';

const PHONE = '+66898020001'; // ZZ TEST number, used only by this fixture.

const promptOf = (extra: Partial<ConsentPrompt> = {}): ConsentPrompt => ({
  kind: 'consent', requestId: 'zz-test-request', visitorId: 'zz-test-visitor',
  slots: [
    { id: 'zz-mai', name: 'ZZ TEST Mai', ageYears: 6, requirement: 'drop_off', saved: true },
    { id: 'zz-ben', name: 'ZZ TEST Ben', ageYears: 3, requirement: 'nanny', saved: true },
  ],
  guardianName: 'ZZ TEST Ploy', guardianPhone: PHONE, contactChannel: 'whatsapp', consentRequired: true,
  consentAcknowledged: false, confirmations: [{ id: 'confirm-15min', text: 'ZZ TEST within 15 minutes', required: true, acknowledged: false }],
  staffReady: true, canContinue: false, completed: false, familyStep: 'children',
  phoneFixed: true, guardianFixed: true, agreementsOnly: true, ...extra,
});

function open(initial: ConsentPrompt, staffEdit?: React.ComponentProps<typeof PublicConsentCapture>['staffEdit']) {
  const sent: ConsentAction[] = [];
  const view = renderHook((prompt: ConsentPrompt) => PublicConsentCapture({ prompt, busy: false,
    ...(staffEdit ? { mirror: { step: prompt.familyStep ?? null }, staffEdit } : {}), onAction: (action) => { sent.push(action); } }), initial);
  const all = () => elements(view.result.current);
  const byTest = (id: string) => all().filter((node) => node.props['data-testid'] === id || node.props.testId === id);
  const press = (label: string) => {
    const button = all().find(node => node.type === 'button' && words(node.props.children).startsWith(label));
    expect(button, label).toBeDefined();
    (button!.props.onClick as () => void)();
  };
  const reviewRow = (label: string) => {
    const row = all().find(node => node.props.className === 'df-review-row' && words(node).startsWith(label));
    expect(row, label).toBeDefined();
    return elements(row);
  };
  const change = (label: string) => {
    const edit = reviewRow(label).find(node => node.type === 'button');
    expect(edit, label).toBeDefined();
    expect(edit!.props.disabled, label).toBe(false);
    (edit!.props.onClick as () => void)();
  };
  return { view, sent, all, byTest, press, reviewRow, change, text: () => words(view.result.current) };
}

describe('the form a returning family is shown', () => {
  it('lets staff change a saved contact without moving the returning guest out of review', () => {
    const prompt = promptOf({ phoneFixed: undefined, guardianFixed: undefined });
    const guest = open(prompt);
    const edits = { guardian: vi.fn(), phone: vi.fn(), child: vi.fn(), lineId: vi.fn(), channel: vi.fn() };
    const staff = open(prompt, edits);
    staff.change('Mobile number');
    const field = staff.all().find(node => node.type === DropoffField)!;
    (field.props.onChange as (value: string) => void)('+66890000001');
    expect(edits.phone).toHaveBeenCalledExactlyOnceWith('+66890000001');
    const updated = { ...prompt, requestId: 'zz-test-request-2', guardianPhone: '+66890000001' };
    guest.view.rerender(updated);
    staff.view.rerender(updated);
    expect(guest.text()).toContain('Welcome back');
    expect(guest.reviewRow('Mobile number').some(node => words(node).includes('+66890000001'))).toBe(true);
    staff.press('Save change');
    expect(staff.text()).toContain('Welcome back');
    expect(staff.sent).toHaveLength(0);
    expect(guest.sent).toHaveLength(0);
    staff.view.unmount();
    guest.view.unmount();
  });
  it('lets the returning guest edit both saved values when the current till sends an editable form', () => {
    const form = open(promptOf({ phoneFixed: undefined, guardianFixed: undefined }));
    form.change('Your name');
    expect(form.byTest('consent-guardian')[0]?.props.value).toBe('ZZ TEST Ploy');
    form.press('Save change');
    form.change('Mobile number');
    expect(form.all().find(node => node.type === DropoffField)?.props.value).toBe(PHONE);
    form.view.unmount();
  });

  it('finishes once within a second only after the photos, phone, consent and ticks are ready', () => {
    vi.useFakeTimers();
    const ready = promptOf({ guardianFixed: undefined, phoneFixed: undefined, familyStep: 'agreements',
      consentAcknowledged: true, confirmations: [], canContinue: true });
    const form = open({ ...ready, canContinue: false, staffReady: false });
    try {
      vi.advanceTimersByTime(1000);
      expect(form.sent.filter(a => a.action === 'done')).toHaveLength(0);
      form.view.rerender(ready);
      vi.advanceTimersByTime(1000);
      expect(form.sent.filter(a => a.action === 'done')).toHaveLength(1);
      vi.advanceTimersByTime(1000);
      expect(form.sent.filter(a => a.action === 'done')).toHaveLength(1);
    } finally { form.view.unmount(); vi.useRealTimers(); }
  });

  it('the new fields are part of the form and travel through the station', () => {
    expect(ConsentPromptSchema.safeParse(promptOf()).success).toBe(true);
    const parsed = ConsentPromptSchema.parse(promptOf());
    expect(parsed).toMatchObject({ phoneFixed: true, guardianFixed: true, agreementsOnly: true });
  });

  it('reviews all saved children before the family opens Agreements', () => {
    const form = open(promptOf());
    expect(form.byTest('consent-steps')).toHaveLength(0);
    expect(form.text()).toContain('ZZ TEST Mai');
    expect(form.text()).toContain('ZZ TEST Ben');
    expect(form.byTest('consent-child-name')).toHaveLength(0);
    expect(form.byTest('public-consent-ack')).toHaveLength(0);
    form.press('All correct');
    expect(form.byTest('public-consent-ack')).toHaveLength(1);
    expect(form.text()).toContain('ZZ TEST within 15 minutes');
    form.view.unmount();
  });

  it('keeps an older till’s fixed number visible while the family can change the messaging app', () => {
    const form = open(promptOf());
    expect(form.reviewRow('Mobile number').some(node => node.type === 'button')).toBe(false);
    expect(form.text()).toContain(PHONE);
    expect(form.byTest('public-consent-contact-confirm')).toHaveLength(0);
    form.change('Contact app');
    const pills = form.all().find(node => node.type === ChannelSelector)!;
    expect(pills.props.channel).toBe('whatsapp');
    (pills.props.onChange as (channel: string) => void)('telegram');
    form.press('Save change');
    expect(form.reviewRow('Contact app').some(node => words(node).includes('Telegram'))).toBe(true);
    form.view.unmount();
  });

  it('shows the saved guardian as read-only when the paired till locks the field', () => {
    const form = open(promptOf());
    expect(form.reviewRow('Your name').some(node => node.type === 'button')).toBe(false);
    expect(form.byTest('consent-guardian')).toHaveLength(0);
    expect(form.text()).toContain('ZZ TEST Ploy');
    form.view.unmount();
  });

  it('shows a missing pick-up photo alongside the saved children', () => {
    const form = open(promptOf({ slots: [
      { id: 'zz-mai', name: 'ZZ TEST Mai', ageYears: 6, requirement: 'drop_off', saved: true, photo: 'needed' },
      { id: 'zz-ben', name: 'ZZ TEST Ben', ageYears: 3, requirement: 'nanny', saved: true },
    ] }));
    expect(form.reviewRow('Pick-up photo').some(node => words(node).includes('Take photo'))).toBe(true);
    expect(form.text()).toContain('ZZ TEST Mai');
    expect(form.text()).toContain('ZZ TEST Ben');
    form.view.unmount();
  });

  it('a first visit keeps the three steps, the name to type, and the number shown', () => {
    const form = open(promptOf({ guardianFixed: undefined, agreementsOnly: undefined, guardianName: '' }));
    expect(form.byTest('consent-steps')).toHaveLength(1);
    expect(form.byTest('consent-child-name')).toHaveLength(2);
    form.view.unmount();
  });

  it('a form from an older till (none of the fields) is the form as it was', () => {
    const form = open(promptOf({ phoneFixed: undefined, guardianFixed: undefined, agreementsOnly: undefined }));
    expect(form.byTest('consent-steps')).toHaveLength(1);
    expect(form.byTest('consent-kept-phone')).toHaveLength(0);
    form.view.unmount();
  });

  it('with no number yet the family gives it once, as before', () => {
    const form = open(promptOf({ guardianPhone: '', agreementsOnly: undefined }));
    expect(form.byTest('consent-kept-phone')).toHaveLength(0);
    form.view.unmount();
  });
});

describe('what the till takes from the family’s steps', () => {
  const fence = { requestId: 'zz-test-request', visitorId: 'zz-test-visitor' };
  const step = (extra: Partial<Extract<ConsentAction, { action: 'fill' }>> = {}): ConsentAction => ({
    ...fence, action: 'fill', slots: [], guardianName: 'ZZ TEST typed', guardianPhone: '+66891112222', contactChannel: 'line',
    consentAcknowledged: true, acknowledgedConfirmationIds: [], ...extra,
  });
  const till = (extra: Record<string, unknown> = {}) => ({
    slots: [], guardianPhone: PHONE, signature: 'form-1', contactChannel: 'whatsapp' as const,
    updateSlot: vi.fn(), setGuardianName: vi.fn(), setGuardianPhone: vi.fn(), setContactChannel: vi.fn(),
    setConsentAcknowledged: vi.fn(), setAcknowledgedConfirmationIds: vi.fn(), setCompletedSignature: vi.fn(),
    askedForHelp: vi.fn(), answered: vi.fn(), ...extra,
  });

  it('the shown number and the profile’s name are the till’s: a step does not change them; the app it chose does', () => {
    const t = till({ phoneFixed: true, nameFixed: true });
    takeConsentAction(step(), t);
    expect(t.setGuardianPhone).not.toHaveBeenCalled();
    expect(t.setGuardianName).not.toHaveBeenCalled();
    expect(t.setContactChannel).toHaveBeenCalledWith('line');
    expect(t.setConsentAcknowledged).toHaveBeenCalledWith(true);
    takeConsentAction({ ...fence, action: 'acknowledge', guardianName: 'ZZ TEST typed', consentAcknowledged: true, acknowledgedConfirmationIds: [] }, t);
    expect(t.setGuardianName).not.toHaveBeenCalled();
  });

  it('a form that asks them takes both, as before', () => {
    const t = till();
    takeConsentAction(step(), t);
    expect(t.setGuardianPhone).toHaveBeenCalledWith('+66891112222');
    expect(t.setGuardianName).toHaveBeenCalledWith('ZZ TEST typed');
  });
});

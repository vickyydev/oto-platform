import * as React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConsentPromptSchema, consentActionAllowed, type ConsentAction, type ConsentPrompt } from '@oto/shared';
import { PublicConsentCapture } from '@/components/till/PublicConsentCapture';
import { tFor } from '@/i18n/LanguageContext';
import { renderHook } from './support/hooks';

vi.mock('react', async (original) => ({ ...(await original<typeof import('react')>()), ...(await import('./support/hooks')) }));
vi.mock('@/i18n/LanguageContext', async (original) => {
  const actual = await original<typeof import('@/i18n/LanguageContext')>();
  return { ...actual, useLanguage: () => ({ lang: 'en', t: actual.tFor('en') }) };
});
beforeEach(() => { vi.stubGlobal('React', React); vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

/**
 * SCRUM-857 / SCRUM-875 — THE FAMILY'S DONE ON THEIR OWN SCREEN.
 *
 * The guest supplies any missing details and agreements. Completion waits for
 * the station, which accepts a single final answer for the current revision.
 * An older station can also require the guest to confirm a contact number.
 */

type Element = React.ReactElement<Record<string, unknown>>;
const elements = (node: unknown): Element[] => Array.isArray(node) ? node.flatMap(elements) :
  React.isValidElement<Record<string, unknown>>(node) ? [node, ...elements(node.props.children)] : [];
const words = (node: unknown): string => typeof node === 'string' || typeof node === 'number' ? String(node) :
  Array.isArray(node) ? node.map(words).join('') : React.isValidElement<Record<string, unknown>>(node) ? words(node.props.children) : '';

const PHONE = '+66898020001'; // ZZ TEST numbers, used only by this fixture.

const promptOf = (extra: Partial<ConsentPrompt> = {}): ConsentPrompt => ({
  kind: 'consent', requestId: 'zz-test-request', visitorId: 'zz-test-visitor',
  slots: [{ id: 'zz-test-child', name: 'ZZ TEST child', ageYears: 6, requirement: 'drop_off' }],
  guardianName: 'ZZ TEST guardian', guardianPhone: PHONE, contactChannel: 'whatsapp', contactConfirmed: true, consentRequired: true,
  consentAcknowledged: true, confirmations: [{ id: 'zz-confirm', text: 'ZZ TEST rule', required: true, acknowledged: true }],
  staffReady: true, canContinue: true, completed: false, ...extra,
});

describe('the paired display', () => {
  const en = tFor('en');

  function open(initial: ConsentPrompt) {
    const sent: ConsentAction[] = [];
    const view = renderHook((prompt: ConsentPrompt) => PublicConsentCapture({ prompt, busy: false, onAction: (action) => { sent.push(action); } }), initial);
    const all = () => elements(view.result.current);
    const button = (label: string) => all().find(node => node.type === 'button' && words(node.props.children).trim().startsWith(label));
    const byTest = (id: string) => all().find(node => node.props['data-testid'] === id);
    return {
      view, sent, button, byTest,
      toAgreements: () => { (button(en('common.continue'))!.props.onClick as () => void)(); (button(en('common.continue'))!.props.onClick as () => void)(); },
      advance: () => (button('Continue')!.props.onClick as () => void)(),
      done: () => sent.filter(action => action.action === 'done'),
      text: () => words(view.result.current),
    };
  }

  it('names the staff correction at Done and after Done until reception corrects the number', () => {
    const initial = promptOf({ guardianPhone: '+668', phoneFixed: true, contactConfirmed: undefined });
    const form = open(initial);
    form.toAgreements();
    expect(form.text()).toContain(en('superviseConsent.checkMobileWithReception'));
    vi.advanceTimersByTime(1);
    expect(form.done()).toHaveLength(1);
    form.view.rerender({ ...initial, completed: true });
    expect(form.byTest('consent-reception-phone')).toBeDefined();
    form.view.rerender({ ...initial, completed: true, guardianPhone: PHONE });
    expect(form.byTest('consent-reception-phone')).toBeUndefined();
    form.view.unmount();
  });

  it('shows a missing number after Done only where the registration requires contact', () => {
    const initial = promptOf({ guardianPhone: '', completed: true, contactConfirmed: undefined });
    const form = open(initial);
    expect(form.byTest('consent-reception-phone')).toBeDefined();
    form.view.rerender({ ...initial, consentRequired: false });
    expect(form.byTest('consent-reception-phone')).toBeUndefined();
    form.view.unmount();
  });

  it('sends the completed form exactly once when the station is ready', () => {
    const initial = promptOf();
    const form = open(initial);
    form.toAgreements();
    vi.advanceTimersByTime(1);
    form.view.rerender({ ...initial });
    vi.advanceTimersByTime(1000);
    expect(form.done()).toEqual([{ action: 'done', requestId: initial.requestId, visitorId: initial.visitorId }]);
    expect(words(form.byTest('consent-finished'))).toContain('Sending your form');
    form.view.unmount();
  });

  it('names the channel and asks for confirmation when a valid number on an older station is still unticked', () => {
    const form = open(promptOf({ contactConfirmed: false, contactChannel: 'telegram' }));
    form.advance();
    expect(words(form.byTest('consent-need-contact'))).toBe(en('dropoffForm.needContactConfirm'));
    expect(form.text()).toContain('Telegram');
    expect(form.byTest('public-consent-contact-confirm')?.props.checked).toBe(false);
    expect(form.done()).toHaveLength(0);
    form.view.unmount();
  });

  it('waits for the team after agreements on a station that takes the photo', () => {
    const form = open(promptOf({ staffReady: false, canContinue: false }));
    form.toAgreements();
    vi.advanceTimersByTime(1000);
    expect(form.done()).toHaveLength(0);
    expect(form.text()).toContain(en('superviseConsent.waitForTeam'));
    form.view.unmount();
  });

  it('points to the missing guardian name first, then counts the required agreements', () => {
    const initial = promptOf({ guardianName: '', consentAcknowledged: false, canContinue: false,
      confirmations: [{ id: 'zz-confirm', text: 'ZZ TEST rule', required: true, acknowledged: false }] });
    const form = open(initial);
    form.advance();
    expect(words(form.byTest('consent-need-guardian'))).toBe('Enter your name.');
    expect(form.done()).toHaveLength(0);
    form.view.rerender({ ...initial, guardianName: 'ZZ TEST guardian', requestId: 'name-received' });
    form.toAgreements();
    expect(form.text()).toContain('2 boxes left');
    expect(form.byTest('public-consent-ack')?.props.checked).toBe(false);
    vi.advanceTimersByTime(1);
    expect(form.done()).toHaveLength(0);
    form.view.unmount();
  });

  it('requires the child age before proceeding to care', () => {
    const form = open(promptOf({ slots: [{ id: 'zz-test-child', name: 'ZZ TEST child', ageYears: null, requirement: 'none' }],
      consentRequired: false, canContinue: false, contactConfirmed: undefined }));
    form.advance();
    expect(form.byTest('consent-need-age')).toBeDefined();
    expect(form.done()).toHaveLength(0);
    form.view.unmount();
  });

  it('shows the sending status while the station saves', () => {
    const finishing = promptOf({ completed: true, finishing: true });
    expect(ConsentPromptSchema.safeParse(finishing).success).toBe(true);
    const form = open(finishing);
    expect(words(form.byTest('consent-finished'))).toContain('Sending your form');
    expect(form.byTest('consent-done-bar')).toBeUndefined();
    form.view.unmount();
  });

  it('confirms the details reached reception after saving', () => {
    const form = open(promptOf({ completed: true }));
    expect(words(form.byTest('consent-finished'))).toContain('Your details have been sent to reception.');
    form.view.unmount();
  });

  it('offers Retry when the station failed to save and resubmits only on request', () => {
    const form = open(promptOf({ notSaved: true }));
    form.toAgreements();
    vi.advanceTimersByTime(1000);
    expect(form.done()).toHaveLength(0);
    expect(form.text()).toContain('Could not submit. Please retry.');
    (form.button('Retry')!.props.onClick as () => void)();
    expect(form.done()).toEqual([{ requestId: 'zz-test-request', visitorId: 'zz-test-visitor', action: 'done' }]);
    form.view.unmount();
  });
});

describe('the wire: a form being saved, and one whose Done was not saved', () => {
  it('only a finished form can be saving, and a form whose Done was not saved is open again', () => {
    expect(ConsentPromptSchema.safeParse(promptOf({ finishing: true })).success).toBe(false);
    expect(ConsentPromptSchema.safeParse(promptOf({ completed: true, notSaved: true })).success).toBe(false);
    expect(ConsentPromptSchema.safeParse(promptOf({ notSaved: true })).success).toBe(true);
  });

  it('a second Done on a form already being saved is refused (a double tap writes one registration)', () => {
    const finishing = ConsentPromptSchema.parse(promptOf({ completed: true, finishing: true }));
    expect(consentActionAllowed(finishing, { requestId: 'zz-test-request', visitorId: 'zz-test-visitor', action: 'done' })).toBe(false);
  });

  it('a Done pressed on an earlier revision of the form, or for another family, is refused', () => {
    const now = ConsentPromptSchema.parse(promptOf({ requestId: 'zz-test-request-2' }));
    expect(consentActionAllowed(now, { requestId: 'zz-test-request', visitorId: 'zz-test-visitor', action: 'done' })).toBe(false);
    expect(consentActionAllowed(now, { requestId: 'zz-test-request-2', visitorId: 'zz-other-visitor', action: 'done' })).toBe(false);
    expect(consentActionAllowed(now, { requestId: 'zz-test-request-2', visitorId: 'zz-test-visitor', action: 'done' })).toBe(true);
  });

  it('a form from an older till, with neither field, reads as it always did', () => {
    const older = promptOf();
    expect(ConsentPromptSchema.parse(older)).not.toHaveProperty('finishing');
    expect(ConsentPromptSchema.parse(older)).not.toHaveProperty('notSaved');
  });
});

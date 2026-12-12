import * as React from 'react';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DISPLAY_PHOTO_COUNTDOWN_S, type ConsentAction, type ConsentPrompt } from '@oto/shared';
import { CameraCapture } from '@/components/shared/CameraCapture';
import { DisplayChildPhoto } from '@/components/till/DisplayChildPhoto';
import { dropoffText } from '@/components/till/dropoffWords';
import { PublicConsentCapture } from '@/components/till/PublicConsentCapture';
import { familyFormNotice } from '@/components/till/FamilyFormNotice';
import { lockedFamilyForm, useLockedFamilyFormWatch } from '@/lib/lockedFamilyForm';
import { DICTIONARY } from '@/i18n/dictionary';
import { renderHook } from './support/hooks';

vi.mock('react', async (original) => ({ ...(await original<typeof import('react')>()), ...(await import('./support/hooks')) }));
vi.mock('@/i18n/LanguageContext', () => ({ tFor: () => (key: string) => key,
  useLanguage: () => ({ lang: 'en', t: (key: string, vars?: Record<string, string | number>) =>
    vars ? `${key}:${Object.values(vars).join(',')}` : key }) }));
beforeEach(() => vi.stubGlobal('React', React));
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

/**
 * SCRUM-1220 — THE DROP-OFF FORM, THE FAMILY'S SIDE (the owner at the park,
 * 10 December, after a drop-off on the counter's till and its customer
 * screen).
 *
 * 1. The family's own trigger for the child's photo on the customer screen:
 *    one press of "Take photo" opens the camera, counts down as the photo
 *    staff ask for does, and takes it; a refused camera leaves a plain line
 *    that the team takes the photo at the counter, never a dead button.
 * 3. The family's Done on the customer screen is always there on the last
 *    step: pressed, it says what is still missing at that field (opening its
 *    step) and does not finish; complete, it goes (once the till has the last
 *    change) and the form says it is with the team. The till publishes only
 *    the family's part as what their Done waits on, keeps a finished form
 *    finished while staff edit it, shows a notice nobody can miss, and the
 *    lock screen says it too when the family finished before the lock.
 */

type Element = React.ReactElement<Record<string, unknown>>;
const elements = (node: unknown): Element[] => Array.isArray(node) ? node.flatMap(elements) :
  React.isValidElement<Record<string, unknown>>(node) ? [node, ...elements(node.props.children)] : [];
const words = (node: unknown): string => typeof node === 'string' || typeof node === 'number' ? String(node) :
  Array.isArray(node) ? node.map(words).join(' ') : React.isValidElement<Record<string, unknown>>(node) ? words(node.props.children) : '';

const FILE_ID = '0190f0a4-7b7e-7c3a-9f1e-1a2b3c4d5e6f';

describe('1. the family takes the child’s photo themselves on the customer screen', () => {
  const block = (props: Partial<Parameters<typeof DisplayChildPhoto>[0]> = {}) => {
    const stored: string[] = [];
    const view = renderHook((extra: Partial<Parameters<typeof DisplayChildPhoto>[0]>) => DisplayChildPhoto({ mark: 'needed',
      presence: 'available', upload: async () => FILE_ID, onStored: (fileId) => { stored.push(fileId); }, ...props, ...extra }), {});
    const all = () => elements(view.result.current);
    return { view, stored, camera: () => all().find((node) => node.type === CameraCapture),
      fallback: () => all().find((node) => node.props['data-testid'] === 'consent-photo-fallback') };
  };

  // SCRUM-1230 — "Take photo" opens the camera; it waits for "Take the photo" (s1230-photo-press.test.ts).
  it('"Take photo" opens the camera with the countdown for their own press; Retake stays theirs', () => {
    const photo = block();
    expect(photo.camera()!.props).toMatchObject({ startLabel: 'camera.take', countdownSeconds: DISPLAY_PHOTO_COUNTDOWN_S });
    // Not the staff's request screen: the family starts it, and may take it again.
    expect(photo.camera()!.props.autoStart).toBeUndefined();
    expect(photo.camera()!.props.retakeAllowed).toBeUndefined();
    // Stored and named to the till as before.
    (photo.camera()!.props.onUploaded as (id: string | null) => void)(FILE_ID);
    expect(photo.stored).toEqual([FILE_ID]);
    expect(photo.fallback()).toBeUndefined();
    photo.view.unmount();
  });

  it('a refused camera leaves a plain line that the team takes the photo at the counter, with no button', () => {
    const photo = block({ trouble: 'refused' });
    expect(photo.camera()).toBeUndefined();
    expect(words(photo.fallback())).toContain('camera.blocked');
    expect(words(photo.fallback())).toContain('superviseConsent.photoByReception');
    photo.view.unmount();
  });

  it('no camera at all says so the same way, and a photo the team holds needs no line', () => {
    expect(words(block({ presence: 'none' }).fallback())).toContain('camera.none');
    expect(block({ presence: 'none', mark: 'taken' }).fallback()).toBeUndefined();
    expect(block({ trouble: 'refused', mark: 'taken' }).fallback()).toBeUndefined();
  });

  it('the camera’s own button reads as the screen asks, and "Start camera" elsewhere', async () => {
    const { renderToStaticMarkup } = await vi.importActual<typeof import('react-dom/server')>('react-dom/server');
    const actualReact = await vi.importActual<typeof import('react')>('react');
    vi.doUnmock('react');
    vi.resetModules();
    const { CameraCapture: Fresh } = await import('@/components/shared/CameraCapture');
    const family = renderToStaticMarkup(actualReact.createElement(Fresh, { onCapture: () => undefined, startLabel: 'ZZ Take photo' }));
    expect(family).toContain('ZZ Take photo');
    expect(family).not.toContain('camera.start');
    const staff = renderToStaticMarkup(actualReact.createElement(Fresh, { onCapture: () => undefined }));
    expect(staff).toContain('camera.start');
  });
});

const PHONE = '+66800000101'; // ZZ TEST number (0800000101), used only by this fixture.
const promptOf = (extra: Partial<ConsentPrompt> = {}): ConsentPrompt => ({
  kind: 'consent', requestId: 'zz-1220-1', visitorId: 'zz-1220-visitor',
  slots: [{ id: 'zz-a', name: 'ZZ TEST child', ageYears: 6, requirement: 'drop_off', dateOfBirth: null, allergiesMedical: '', foodRestrictions: '' }],
  guardianName: 'ZZ TEST guardian', guardianPhone: PHONE, contactChannel: 'whatsapp', phoneFixed: true, consentRequired: true,
  consentAcknowledged: true, confirmations: [{ id: 'zz-rule', text: 'ZZ TEST rule', required: true, acknowledged: true }],
  familyStep: 'agreements', staffReady: true, canContinue: true, completed: false, ...extra,
});

function form(initial: ConsentPrompt, photos = false) {
  const sent: ConsentAction[] = [];
  const view = renderHook((prompt: ConsentPrompt) => PublicConsentCapture({ prompt, busy: false,
    ...(photos ? { sendPhoto: async () => FILE_ID } : {}), onAction: (action) => { sent.push(action); } }), initial);
  const all = () => elements(view.result.current);
  const byTest = (id: string) => all().find((node) => node.props['data-testid'] === id);
  return {
    view, sent, all, byTest,
    button: (label: string) => all().find(node => node.type === 'button' && words(node.props.children).startsWith(label)),
    text: () => words(view.result.current),
    dones: () => sent.filter((action) => action.action === 'done'),
    photo: () => all().find((node) => node.type === CameraCapture),
  };
}

describe('3. the family’s Done checks the form when pressed, and the till cannot miss it', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('finishes the guest screen on the last tick while a slow till still has to accept Done', () => {
    const pending = promptOf({ consentAcknowledged: false, canContinue: false });
    const page = form(pending);
    const acknowledge = page.byTest('public-consent-ack')!;
    (acknowledge.props.onCheckedChange as (checked: boolean) => void)(true);
    expect(words(page.byTest('consent-finished'))).toContain('Sending your form');
    expect(page.dones()).toHaveLength(0);
    page.view.rerender(promptOf({ requestId: 'zz-1220-accepted' }));
    vi.advanceTimersByTime(1);
    expect(page.dones()).toHaveLength(1);
    page.view.unmount();
  });

  it('closes the guest form when Done is sent and allows a retry if reception stays silent', () => {
    const page = form(promptOf());
    vi.advanceTimersByTime(1);
    expect(page.dones()).toHaveLength(1);
    expect(words(page.byTest('consent-finished'))).toContain('Sending your form');
    expect(page.button('Retry')).toBeUndefined();
    vi.advanceTimersByTime(1500);
    expect(page.text()).toContain('Could not submit. Please retry.');
    expect(page.dones()).toHaveLength(1);
    (page.button('Retry')!.props.onClick as () => void)();
    expect(page.dones()).toHaveLength(2);
    expect(page.dones()[1]).toEqual(page.dones()[0]);
    expect(page.button('Retry')).toBeUndefined();
    page.view.rerender(promptOf({ completed: true }));
    vi.advanceTimersByTime(3000);
    expect(page.button('Retry')).toBeUndefined();
    expect(page.dones()).toHaveLength(2);
    page.view.unmount();
  });

  it('a child with no name returns to the field and cannot finish', () => {
    const page = form(promptOf({ slots: [{ ...promptOf().slots[0]!, name: '' }], canContinue: false }));

    expect(page.dones()).toHaveLength(0);
    expect(page.byTest('consent-child')).toBeDefined();
    expect(words(page.byTest('consent-need-name'))).toMatch(/Enter your child.s name/);
    page.view.unmount();
  });

  it('counts the remaining consent and submits once the till has the last tick', () => {
    const page = form(promptOf({ consentAcknowledged: false, canContinue: false }));
    expect(page.text()).toMatch(/1\s+boxes left/);
    (page.byTest('public-consent-ack')!.props.onCheckedChange as (value: boolean) => void)(true);
    expect(page.byTest('consent-need-consent')).toBeUndefined();
    // The change goes first; the Done waits for the till's copy, saying it is sending.
    vi.advanceTimersByTime(1);
    expect(page.sent.at(-1)).toMatchObject({ action: 'fill', consentAcknowledged: true });
    expect(page.dones()).toHaveLength(0);
    expect(words(page.byTest('consent-finished'))).toContain('Sending your form');
    page.view.rerender(promptOf({ requestId: 'zz-1220-2' }));
    vi.advanceTimersByTime(1);
    expect(page.dones()).toEqual([{ requestId: 'zz-1220-2', visitorId: 'zz-1220-visitor', action: 'done' }]);
    page.view.unmount();
  });

  it('a photo this screen can take is asked at the photo; a camera refused leaves it to the team and Done goes', () => {
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: vi.fn(), enumerateDevices: vi.fn(async () => [{ kind: 'videoinput' }]) } });
    const slot = { ...promptOf().slots[0]!, photo: 'needed' as const };
    const page = form(promptOf({ slots: [slot] }), true);
    expect(page.dones()).toHaveLength(0);
    expect(page.byTest('consent-care')).toBeDefined();
    expect(words(page.byTest('consent-need-photo'))).toBe('Take a photo together before continuing.');
    (page.photo()!.props.onCameraTrouble as (trouble: 'refused') => void)('refused');
    expect(page.byTest('consent-need-photo')).toBeUndefined();
    // Back on the last step, and the till's copy has the step: Done goes.
    (page.button('Continue')!.props.onClick as () => void)();
    page.view.rerender(promptOf({ requestId: 'zz-1220-2', slots: [slot], familyStep: 'agreements' }));
    vi.advanceTimersByTime(1);
    expect(page.dones()).toEqual([{ requestId: 'zz-1220-2', visitorId: 'zz-1220-visitor', action: 'done' }]);
    page.view.unmount();
  });

  it('confirms reception received the details in the four redesign languages', () => {
    const page = form(promptOf({ completed: true }));
    const received = 'Your details have been sent to reception.';
    expect(words(page.byTest('consent-finished'))).toContain(received);
    for (const lang of ['th', 'zh', 'ru']) expect(dropoffText(lang, received)).not.toBe(received);
    expect(page.byTest('consent-done')).toBeUndefined();
    page.view.unmount();
    const block = Object.entries(DICTIONARY).filter(([key]) => key.startsWith('dropoffForm.'));
    expect(block.length).toBeGreaterThanOrEqual(9);
    for (const [key, entry] of block) {
      expect(Object.keys(entry).sort(), key).toEqual(['en', 'fr', 'ru', 'th', 'zh']);
      for (const lang of ['zh', 'th', 'ru', 'fr'] as const) expect(entry[lang], `${key} ${lang}`).not.toBe(entry.en);
    }
  });

  it('the till’s notice says what is left for staff, and says it while the Done is saved or could not be', () => {
    const base = { finishing: false, notSaved: null, finished: true, photoStillNeeded: false, numberToCorrect: false };
    expect(familyFormNotice({ ...base, finished: false })).toBeNull();
    expect(familyFormNotice(base)).toMatchObject({ kind: 'finished', title: 'The family has finished the form on the display.' });
    expect(familyFormNotice({ ...base, photoStillNeeded: true, numberToCorrect: true })!.detail)
      .toBe("It is with you now: take each child's photo, correct the parent's number in Edit details, then press Continue.");
    expect(familyFormNotice({ ...base, finishing: true })!.kind).toBe('finishing');
    expect(familyFormNotice({ ...base, finished: false, notSaved: 'ZZ TEST refusal.' })!.detail).toContain('ZZ TEST refusal.');
  });

  it('the lock screen says the family pressed Done when they finished before the lock', () => {
    const watch = renderHook((props: { locked: boolean; formDone: boolean }) => {
      useLockedFamilyFormWatch({ locked: props.locked, formOpen: false, formDone: props.formDone, stationId: 'zz-station' });
      return null;
    }, { locked: false, formDone: true });
    expect(lockedFamilyForm.get()).toBeNull();
    watch.rerender({ locked: true, formDone: true });
    expect(lockedFamilyForm.get()).toBe('done');
    watch.rerender({ locked: false, formDone: true });
    expect(lockedFamilyForm.get()).toBeNull();
    watch.unmount();
  });

  it('the till publishes the family’s part, keeps a finished form finished while staff edit, and draws the notice', () => {
    const till = readFileSync(path.join(import.meta.dirname, '..', 'src', 'pages', 'Till.tsx'), 'utf8');
    expect(till).toContain('staffReady: consentFamilyReady,\n    canContinue: consentFamilyReady && consentAgreed,');
    expect(till).toContain('const familyGateReady = consentStaffReady && consentAgreed');
    expect(till).toContain('completed: consentCompletedScope === reviewScope && consentBase.canContinue };');
    expect(till).toContain('setConsentCompletedScope(signature === null ? null : reviewScope);');
    expect(till).toContain('<FamilyFormNotice notice={familyNoticeKey !== familyNoticeClosed ? familyNotice : null}');
  });
});

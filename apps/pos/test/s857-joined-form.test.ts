import * as React from 'react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConsentPromptSchema, type ConsentAction, type ConsentFormStep, type ConsentPrompt } from '@oto/shared';
import type { DisplayPhotoForm } from '@/api/consentPhoto';
import { CameraCapture } from '@/components/shared/CameraCapture';
import { MirrorChildPhoto } from '@/components/till/DisplayChildPhoto';
import { PHOTO_RESEND_MS, PHOTO_TRIES, PublicConsentCapture, SLOW_SEND_MS } from '@/components/till/PublicConsentCapture';
import { renderHook } from './support/hooks';

vi.mock('react', async (original) => ({ ...(await original<typeof import('react')>()), ...(await import('./support/hooks')) }));
vi.mock('@/i18n/LanguageContext', () => ({ tFor: () => (key: string) => key,
  useLanguage: () => ({ lang: 'en', t: (key: string, vars?: Record<string, string | number>) =>
    vars ? `${key}:${Object.values(vars).join(',')}` : key }) }));
beforeEach(() => { vi.stubGlobal('React', React); vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

/**
 * SCRUM-857 — THE FOUR PARTS OF THE DROP-OFF AND NANNY FORM, TOGETHER.
 *
 * The owner's rulings of 8 and 12 November, joined on one form: the family
 * confirms their messaging number, staff watch the form as it is filled
 * (the family's screen sends it as they type), the family takes each
 * child's photo on their own screen, and their Done moves the sale on once
 * every check passes, saying why when it cannot. These tests pin where the
 * parts meet:
 *
 * - a photo is named to the till only when no other answer of the screen is
 *   out, a live fill included, and named again if the till still shows no
 *   photo for that child a moment later;
 * - the till's copy of the family's screen shows the photo the till holds
 *   where the family has the camera, and never opens a camera;
 * - the line under the form reads the photo marks, and says the screen is
 *   sending when Done waits on the last change for more than a moment;
 * - on the paired display a photo answer does not lock the form, as a fill
 *   does not.
 */

type Element = React.ReactElement<Record<string, unknown>>;
const elements = (node: unknown): Element[] => Array.isArray(node) ? node.flatMap(elements) :
  React.isValidElement<Record<string, unknown>>(node) ? [node, ...elements(node.props.children)] : [];
const words = (node: unknown): string => typeof node === 'string' || typeof node === 'number' ? String(node) :
  Array.isArray(node) ? node.map(words).join('') : React.isValidElement<Record<string, unknown>>(node) ? words(node.props.children) : '';

const START = '+66898020001'; // ZZ TEST number, used only by this fixture.
const FILE_ID = '0190f0a4-7b7e-7c3a-9f1e-1a2b3c4d5e6f';
const OTHER_FILE_ID = '0190f0a4-7b7e-7c3a-9f1e-1a2b3c4d5e70';
const PICTURE = 'data:image/jpeg;base64,/9j/4AAQ';

type Slot = ConsentPrompt['slots'][number];
const child = (id: string, extra: Partial<Slot> = {}): Slot => ({ id, name: 'ZZ TEST Mai', ageYears: 6, requirement: 'drop_off',
  dateOfBirth: null, allergiesMedical: '', foodRestrictions: '', photo: 'needed', ...extra });
/** A form the family has filled in on every count but the photo, on the care step. */
const promptOf = (extra: Partial<ConsentPrompt> = {}): ConsentPrompt => ({
  kind: 'consent', requestId: 'zz-joined-1', visitorId: 'zz-joined-visitor',
  slots: [child('a')],
  guardianName: 'ZZ TEST Ploy', guardianPhone: START, contactChannel: 'whatsapp', contactConfirmed: true, familyStep: 'care',
  consentRequired: true, consentAcknowledged: true,
  confirmations: [{ id: 'pickup', text: 'ZZ TEST pick-up before closing', required: true, acknowledged: true }],
  staffReady: false, canContinue: false, completed: false, ...extra,
});

interface Props {
  prompt: ConsentPrompt;
  busy?: boolean;
  answerPending?: boolean;
  mirror?: { step: ConsentFormStep | null; photos?: Readonly<Record<string, string>> };
  sends?: boolean;
  sendPhoto?: (form: DisplayPhotoForm, image: string) => Promise<string>;
}

function open(initial: Props) {
  const sent: ConsentAction[] = [];
  let props = initial;
  const view = renderHook((p: Props) => PublicConsentCapture({ prompt: p.prompt, busy: p.busy ?? false,
    answerPending: p.answerPending ?? p.busy ?? false, mirror: p.mirror,
    ...(p.sends === false ? {} : { sendPhoto: p.sendPhoto ?? (async (_photo: DisplayPhotoForm, image: string) => image === PICTURE ? FILE_ID : OTHER_FILE_ID) }),
    onAction: (action) => { sent.push(action); } }), initial);
  const all = () => elements(view.result.current);
  const set = (next: Partial<Props>) => { props = { ...props, ...next }; view.rerender(props); };
  return {
    view, sent, all, set,
    photosSent: () => sent.filter((action) => action.action === 'photo'),
    /** The till's newer copy of the form, under a new request. */
    till: (extra: Partial<ConsentPrompt>, request: string) => set({ prompt: { ...props.prompt, ...extra, requestId: request } }),
    storePhoto: (image = PICTURE) => (all().find(node => node.type === CameraCapture)!.props.upload as (image: string) => Promise<string>)(image),
    mirrorPhoto: () => all().find((node) => node.type === MirrorChildPhoto),
    testId: (testId: string) => all().find((node) => node.props['data-testid'] === testId),
    text: () => words(view.result.current),
  };
}
const withCamera = () => vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: vi.fn(),
  enumerateDevices: vi.fn(async () => [{ kind: 'videoinput' }]) } });

describe('the family’s photo and the live form share one answer at a time', () => {
  it('keeps the same upload IDs when a group photo has to retry after the second child fails', async () => {
    withCamera();
    let offline = true;
    const sendPhoto = vi.fn(async (photo: DisplayPhotoForm, _image: string) => {
      if (offline && photo.slotId === 'b') throw new Error('offline');
      return photo.slotId === 'a' ? FILE_ID : OTHER_FILE_ID;
    });
    const form = open({ prompt: promptOf({ slots: [child('a'), child('b')] }), sendPhoto });
    await expect(form.storePhoto()).rejects.toThrow('offline');
    expect(form.photosSent()).toEqual([]);
    offline = false;
    await form.storePhoto();
    expect(sendPhoto.mock.calls.slice(2)).toEqual(sendPhoto.mock.calls.slice(0, 2));
    expect(sendPhoto.mock.calls.every(([, image]) => image === PICTURE)).toBe(true);
    expect(form.photosSent()).toEqual([
      expect.objectContaining({ slotId: 'a', fileId: FILE_ID }),
      expect.objectContaining({ slotId: 'b', fileId: OTHER_FILE_ID }),
    ]);
    form.view.unmount();
  });

  it('lets the guest request help again after the till has acknowledged and returned the form', () => {
    const form = open({ prompt: promptOf() });
    const help = () => form.all().find(node => node.type === 'button' && words(node.props.children) === 'Help')!;
    const requests = () => form.sent.filter(action => action.action === 'staff_help');
    (help().props.onClick as () => void)();
    expect(help().props.disabled).toBe(true);
    expect(requests()).toHaveLength(1);
    form.till({ helpPending: true }, 'help-acknowledged');
    expect(help().props.disabled).toBe(true);
    form.till({ helpPending: undefined }, 'help-returned');
    expect(help().props.disabled).toBe(false);
    expect(form.text()).not.toContain('superviseConsent.teamComing');
    (help().props.onClick as () => void)();
    expect(requests().map(action => action.requestId)).toEqual(['zz-joined-1', 'help-returned']);
    form.view.unmount();
  });

  it('a photo waits while a live fill is out, then goes', async () => {
    withCamera();
    const form = open({ prompt: promptOf(), answerPending: true });
    await form.storePhoto();
    vi.advanceTimersByTime(PHOTO_RESEND_MS * 2);
    expect(form.photosSent()).toHaveLength(0);
    form.set({ answerPending: false });
    expect(form.photosSent()).toEqual([{ action: 'photo', requestId: 'zz-joined-1', visitorId: 'zz-joined-visitor', slotId: 'a', fileId: FILE_ID }]);
    form.view.unmount();
  });

  it('a photo the till still shows as needed a moment later is named again, a few times in all', async () => {
    withCamera();
    const form = open({ prompt: promptOf() });
    await form.storePhoto();
    expect(form.photosSent()).toHaveLength(1);
    // The till took the answer (a new request), but holds no photo yet.
    form.till({}, 'zz-joined-2');
    vi.advanceTimersByTime(PHOTO_RESEND_MS - 1);
    expect(form.photosSent()).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(form.photosSent()).toHaveLength(2);
    expect(form.photosSent()[1]).toMatchObject({ requestId: 'zz-joined-2', fileId: FILE_ID });
    for (let request = 3; request < 10; request += 1) {
      form.till({}, `zz-joined-${request}`);
      vi.advanceTimersByTime(PHOTO_RESEND_MS);
    }
    expect(form.photosSent()).toHaveLength(PHOTO_TRIES);
    expect(new Set(form.photosSent().map((action) => action.action === 'photo' && action.fileId))).toEqual(new Set([FILE_ID]));
    form.view.unmount();
  });

  it('once the till holds the child’s photo, it is not named again', async () => {
    withCamera();
    const form = open({ prompt: promptOf() });
    await form.storePhoto();
    form.till({ slots: [child('a', { photo: 'taken' })], staffReady: true, canContinue: true }, 'zz-joined-2');
    vi.advanceTimersByTime(PHOTO_RESEND_MS * 3);
    expect(form.photosSent()).toHaveLength(1);
    form.view.unmount();
  });

  it('a retake is a new file, named in place of the earlier one', async () => {
    withCamera();
    const form = open({ prompt: promptOf(), answerPending: true });
    await form.storePhoto();
    await form.storePhoto(PICTURE + 'different');
    form.set({ answerPending: false });
    expect(form.photosSent()).toEqual([expect.objectContaining({ fileId: OTHER_FILE_ID })]);
    form.view.unmount();
  });

  it('“Ask the team”, waiting for the same free moment, goes first; the photo follows once it is taken', async () => {
    withCamera();
    const form = open({ prompt: promptOf(), answerPending: true });
    await form.storePhoto();
    const ask = form.all().find((node) => node.type === 'button' && words(node.props.children) === 'Help');
    (ask!.props.onClick as () => void)();
    form.set({ answerPending: false });
    expect(form.sent.map((action) => action.action)).toEqual(['staff_help']);
    form.set({ answerPending: true });
    form.till({}, 'zz-joined-2');
    form.set({ answerPending: false });
    expect(form.sent.map((action) => action.action)).toEqual(['staff_help', 'photo']);
    form.view.unmount();
  });
});

describe('the till’s copy of the family’s screen shows their photo, and never a camera', () => {
  it('shows the photo the till holds where the family has the camera', () => {
    const enumerateDevices = vi.fn(async () => [{ kind: 'videoinput' }]);
    const getUserMedia = vi.fn();
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia, enumerateDevices } });
    const prompt = promptOf({ requestId: 'staff-mirror', slots: [child('a', { photo: 'taken' })], staffReady: true, canContinue: true });
    expect(ConsentPromptSchema.safeParse(prompt).success).toBe(true);
    const form = open({ prompt, mirror: { step: 'care', photos: { a: PICTURE } }, sends: false });
    expect(form.mirrorPhoto()!.props).toEqual({ mark: 'taken', photo: PICTURE });
    expect(form.testId('consent-photo')).toBeUndefined();
    expect(form.text()).not.toContain('superviseConsent.photoAtReception');
    expect(enumerateDevices).not.toHaveBeenCalled();
    expect(getUserMedia).not.toHaveBeenCalled();
    form.view.unmount();
  });

  it('a photo not taken yet reads as none yet, and a form with no marks keeps the reception line', () => {
    const waiting = open({ prompt: promptOf({ requestId: 'staff-mirror' }), mirror: { step: 'care' }, sends: false });
    expect(waiting.mirrorPhoto()!.props).toEqual({ mark: 'needed', photo: undefined });
    waiting.view.unmount();
    const older = open({ prompt: promptOf({ requestId: 'staff-mirror', slots: [child('a', { photo: undefined })] }),
      mirror: { step: 'care' }, sends: false });
    expect(older.mirrorPhoto()).toBeUndefined();
    expect(older.text()).toContain('Our team will take your photo at the counter.');
    older.view.unmount();
  });

  it('the block itself: the family’s wording, the photo or “no photo yet”, and the team’s line once taken', () => {
    const taken = renderHook(() => MirrorChildPhoto({ mark: 'taken', photo: PICTURE }), undefined);
    expect(words(taken.result.current)).toContain('superviseConsent.photoTitle');
    expect(elements(taken.result.current).find((node) => node.type === 'img')!.props.src).toBe(PICTURE);
    expect(words(taken.result.current)).toContain('superviseConsent.photoReceived');
    taken.unmount();
    const none = renderHook(() => MirrorChildPhoto({ mark: 'needed' }), undefined);
    expect(elements(none.result.current).some((node) => node.type === 'img')).toBe(false);
    expect(words(none.result.current)).toContain('camera.noPhoto');
    expect(words(none.result.current)).not.toContain('superviseConsent.photoReceived');
    none.unmount();
  });

  it('shows the unticked agreement read-only on the staff mirror and keeps the Done controls on the guest display', () => {
    const form = open({ prompt: promptOf({ requestId: 'staff-mirror', familyStep: undefined, consentAcknowledged: false }),
      mirror: { step: 'agreements' }, sends: false });
    const fields = form.testId('read-only-guest-fields');
    expect(fields?.props.inert).toBe(true);
    const agreement = elements(fields).find((node) => node.props['data-testid'] === 'public-consent-ack');
    expect(agreement?.props.checked).toBe(false);
    expect(form.testId('consent-missing')).toBeUndefined();
    form.view.unmount();
  });
});

describe('the line under the form: what Done still waits on', () => {
  const agreements = (extra: Partial<ConsentPrompt>) => promptOf({ familyStep: 'agreements', ...extra });

  it('guides the family to an outstanding camera photo and waits for staff at a counter without one', () => {
    withCamera();
    const needed = open({ prompt: agreements({ staffReady: true }) });
    expect(words(needed.testId('consent-need-photo'))).toBe('Take a photo together before continuing.');
    expect(needed.sent.some(action => action.action === 'done')).toBe(false);
    needed.view.unmount();
    const taken = open({ prompt: agreements({ slots: [child('a', { photo: 'taken' })], staffReady: false }) });
    expect(taken.testId('consent-need-photo')).toBeUndefined();
    expect(taken.text()).toContain('superviseConsent.waitForTeam');
    taken.view.unmount();
    const unmarked = open({ prompt: agreements({ slots: [child('a', { photo: undefined })], staffReady: false }) });
    expect(unmarked.text()).toContain('superviseConsent.waitForTeam');
    expect(unmarked.sent.some(action => action.action === 'done')).toBe(false);
    unmarked.view.unmount();
  });

  it('indicates a delayed acknowledgement and automatically sends once the pending answer clears', () => {
    const ready = agreements({ slots: [child('a', { photo: 'taken' })], staffReady: true, canContinue: true });
    const form = open({ prompt: ready, answerPending: true });
    vi.advanceTimersByTime(SLOW_SEND_MS - 1);
    expect(form.text()).not.toContain('display.sending');
    vi.advanceTimersByTime(1);
    expect(form.text()).toContain('display.sending');
    expect(form.sent.some(action => action.action === 'done')).toBe(false);
    form.set({ answerPending: false });
    vi.advanceTimersByTime(1);
    expect(form.text()).not.toContain('display.sending');
    expect(form.sent.filter(action => action.action === 'done')).toHaveLength(1);
    form.view.unmount();
  });
});

describe('the paired display', () => {
  const display = readFileSync(resolve(import.meta.dirname, '../src/pages/Display.tsx'), 'utf8');

  it('does not lock the form for a photo answer, as for a fill, and keeps a refusal of either quiet', () => {
    expect(display).toMatch(/return action === 'fill' \|\| action === 'view' \|\| action === 'photo';/);
    expect(display).toMatch(/pending\.current\.type === 'display\.consent' && isLive\(pending\.current\.payload\)\)\s*&& \(!answer \|\| isLive\(/);
    expect(display).toContain("send('display.consent', action, action.action === 'fill' || action.action === 'view' || action.action === 'photo')");
    expect(display).toContain('sendPhoto={(form, dataUrl) => sendDisplayConsentPhoto(bearerRef.current, form, dataUrl)}');
  });
});

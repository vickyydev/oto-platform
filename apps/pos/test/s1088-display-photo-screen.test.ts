import * as React from 'react';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DisplayPhotoAction, DisplayPhotoDocumentPrompt, StationSessionDocument } from '@oto/shared';
import { CameraCapture } from '@/components/shared/CameraCapture';
import { DisplayPhotoRequest } from '@/components/till/DisplayPhotoRequest';
import { readTicketDisplayView } from '@/lib/displaySession';
import { renderHook } from './support/hooks';

vi.mock('react', async (original) => ({ ...(await original<typeof import('react')>()), ...(await import('./support/hooks')) }));
vi.mock('@/i18n/LanguageContext', () => ({ tFor: () => (key: string) => key,
  useLanguage: () => ({ lang: 'en', t: (key: string) => key }) }));
beforeEach(() => vi.stubGlobal('React', React));
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

/**
 * SCRUM-1088 — THE DISPLAY'S SIDE OF THE PHOTO STAFF ASK IT TO TAKE.
 *
 * The display named by the till's photo request shows whose photo it is (no
 * name), opens its camera by itself, counts down, takes one picture scaled to
 * 720 px, switches the camera off, sends the picture for the request and
 * tells the till, one answer at a time and in order. No camera, a refused or
 * never-allowed camera, a camera that would not start, a picture that could
 * not be sent and Cancel each end
 * it with a plain line and the matching answer. The family has no retake:
 * staff keep or retake it on the till. Synthetic frames only.
 */

type Element = React.ReactElement<Record<string, unknown>>;
const elements = (node: unknown): Element[] => Array.isArray(node) ? node.flatMap(elements) :
  React.isValidElement<Record<string, unknown>>(node) ? [node, ...elements(node.props.children)] : [];
const words = (node: unknown): string => typeof node === 'string' || typeof node === 'number' ? String(node) :
  Array.isArray(node) ? node.map(words).join(' ') : React.isValidElement<Record<string, unknown>>(node) ? words(node.props.children) : '';

const PICTURE = 'data:image/jpeg;base64,/9j/4AAQ';
const PHOTO = '0190a1b2-0000-7000-8000-000000000001';
const DEVICE = '0190a1b2-0000-7000-8000-0000000000d1';
const FILE = '0190a1b2-0000-7000-8000-0000000000f1';
const prompt = (overrides: Partial<DisplayPhotoDocumentPrompt> = {}): DisplayPhotoDocumentPrompt => ({
  kind: 'photo', requestId: 'request-1', photoId: PHOTO, deviceId: DEVICE, subject: 'child_with_guardian',
  countdownSeconds: 3, ...overrides,
});

function fakeCamera(answer: 'ok' | 'NotAllowedError' = 'ok', devices: { kind: string }[] = [{ kind: 'videoinput' }]) {
  const track = { stop: vi.fn() };
  const stream = { getTracks: () => [track] };
  const getUserMedia = vi.fn(() => answer === 'ok' ? Promise.resolve(stream)
    : Promise.reject(Object.assign(new Error(answer), { name: answer })));
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia, enumerateDevices: vi.fn(async () => devices) } });
  const drawn: { width: number; height: number }[] = [];
  vi.stubGlobal('document', { createElement: () => {
    const canvas = { width: 0, height: 0, getContext: () => ({ drawImage: () => { drawn.push({ width: canvas.width, height: canvas.height }); } }),
      toDataURL: () => PICTURE };
    return canvas;
  } });
  return { track, stream, getUserMedia, drawn };
}

describe('the display’s camera for a photo staff asked for', () => {
  it('opens by itself and waits; the family’s press counts down, takes one scaled picture at 0, switches off, and offers no retake', async () => {
    vi.useFakeTimers();
    const camera = fakeCamera();
    const captured: string[] = [];
    const upload = vi.fn(async () => FILE);
    const view = renderHook(() => CameraCapture({ autoStart: true, countdownSeconds: 3, retakeAllowed: false, maxEdge: 720,
      onCapture: (url) => { captured.push(url); }, upload }), {});
    const video = { srcObject: null as unknown, play: vi.fn(async () => undefined), videoWidth: 1280, videoHeight: 960 };
    (elements(view.result.current).find((node) => node.type === 'video')!.props.ref as { current: unknown }).current = video;
    const text = () => words(view.result.current);
    const byTestId = (id: string) => elements(view.result.current).find((node) => node.props['data-testid'] === id);
    expect(camera.getUserMedia).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(0);
    expect(video.srcObject).toBe(camera.stream);
    // SCRUM-1230 — live, and it waits: no countdown, no Start, one large "Take the photo".
    expect(text()).not.toContain('displayPhoto.countdown');
    expect(byTestId('camera-countdown')).toBeUndefined();
    expect(text()).not.toContain('camera.start');
    expect(text()).toContain('camera.takeThePhoto');
    await vi.advanceTimersByTimeAsync(2 * 60_000);
    expect(captured).toEqual([]);
    (byTestId('camera-take-now')!.props.onClick as () => void)();
    await vi.advanceTimersByTimeAsync(0);
    // The press: the countdown, and the button goes.
    expect(text()).toContain('displayPhoto.countdown');
    expect(byTestId('camera-countdown')).toBeTruthy();
    expect(byTestId('camera-take-now')).toBeUndefined();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(captured).toEqual([]);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(captured).toEqual([PICTURE]);
    expect(camera.drawn).toEqual([{ width: 720, height: 540 }]);
    expect(camera.track.stop).toHaveBeenCalled();
    expect(upload).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(captured).toHaveLength(1);
    expect(text()).not.toContain('camera.retake');
    view.unmount();
  });

  it('a refused camera says so and offers no Try again there', async () => {
    fakeCamera('NotAllowedError');
    const trouble: unknown[] = [];
    const view = renderHook(() => CameraCapture({ autoStart: true, countdownSeconds: 3, retakeAllowed: false,
      onCapture: () => undefined, unavailableNote: 'displayPhoto.byTeam', onCameraTrouble: (value) => { trouble.push(value); } }), {});
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(words(view.result.current)).toContain('camera.blocked');
    expect(words(view.result.current)).toContain('displayPhoto.byTeam');
    expect(words(view.result.current)).not.toContain('camera.tryAgain');
    expect(trouble).toEqual(['refused']);
    view.unmount();
  });

  it('only the latest start keeps its camera', async () => {
    const first = { stop: vi.fn() };
    const second = { stop: vi.fn() };
    let calls = 0;
    const getUserMedia = vi.fn(() => Promise.resolve({ getTracks: () => [(calls += 1) === 1 ? first : second] }));
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });
    const view = renderHook(() => CameraCapture({ onCapture: () => undefined }), {});
    const start = elements(view.result.current).find((node) => words(node.props.children).includes('camera.start') && node.props.onClick);
    (start!.props.onClick as () => void)();
    (start!.props.onClick as () => void)();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(first.stop).toHaveBeenCalled();
    expect(second.stop).not.toHaveBeenCalled();
    view.unmount();
    expect(second.stop).toHaveBeenCalled();
  });
});

function screen(options: { devices?: { kind: string }[]; request?: DisplayPhotoDocumentPrompt;
  answer?: (payload: DisplayPhotoAction, actionId: string) => Promise<boolean>;
  sendPhoto?: (form: { id: string; visitorId: string; slotId: string }, dataUrl: string) => Promise<string> } = {}) {
  fakeCamera('ok', options.devices);
  const sent: { payload: DisplayPhotoAction; actionId: string }[] = [];
  const sendAnswer = vi.fn(options.answer ?? (async () => true));
  const sendPhoto = vi.fn(options.sendPhoto ?? (async () => FILE));
  const view = renderHook((props: { request: DisplayPhotoDocumentPrompt }) => DisplayPhotoRequest({ prompt: props.request,
    sendAnswer: async (payload, actionId) => { sent.push({ payload, actionId }); return sendAnswer(payload, actionId); },
    sendPhoto }), { request: options.request ?? prompt() });
  const camera = () => elements(view.result.current).find((node) => node.type === CameraCapture);
  const text = () => words(view.result.current);
  const actions = () => sent.map((item) => item.payload.action);
  return { view, camera, text, sent, actions, sendAnswer, sendPhoto };
}
const flush = async () => { for (let i = 0; i < 5; i += 1) await Promise.resolve(); };

describe('the display’s photo screen', () => {
  it('says whose photo it is, opens the camera with the countdown and no retake, and tells the till it started', async () => {
    const shown = screen();
    await flush();
    expect(shown.text()).toContain('superviseConsent.photoTitle');
    expect(shown.text()).toContain('superviseConsent.photoInstructions');
    expect(shown.camera()?.props).toMatchObject({ autoStart: true, countdownSeconds: 3, retakeAllowed: false, maxEdge: 720 });
    expect(shown.sent).toEqual([{ payload: { requestId: 'request-1', photoId: PHOTO, action: 'started' }, actionId: expect.any(String) }]);
    expect(shown.text()).toContain('displayPhoto.cancel');
    shown.view.unmount();
  });

  it('a collector’s photo says so, and no name is ever on the screen', async () => {
    const shown = screen({ request: prompt({ subject: 'collector' }) });
    await flush();
    expect(shown.text()).toContain('displayPhoto.collectorTitle');
    expect(shown.text()).toContain('displayPhoto.collectorInstructions');
    expect(shown.text()).not.toContain('superviseConsent.photoTitle');
    shown.view.unmount();
  });

  it('sends the picture once for this request, then names the file to the till, in that order', async () => {
    const shown = screen();
    await flush();
    const upload = shown.camera()!.props.upload as (dataUrl: string) => Promise<string>;
    expect(await upload(PICTURE)).toBe(FILE);
    expect(shown.sendPhoto).toHaveBeenCalledTimes(1);
    const [form, dataUrl] = shown.sendPhoto.mock.calls[0]!;
    expect(form).toEqual({ id: expect.any(String), visitorId: PHOTO, slotId: 'child_with_guardian' });
    expect(dataUrl).toBe(PICTURE);
    (shown.camera()!.props.onUploaded as (id: string | null) => void)(FILE);
    await flush();
    expect(shown.sent.map((item) => item.payload)).toEqual([
      { requestId: 'request-1', photoId: PHOTO, action: 'started' },
      { requestId: 'request-1', photoId: PHOTO, action: 'taken', fileId: FILE },
    ]);
    expect(new Set(shown.sent.map((item) => item.actionId)).size).toBe(2);
    expect(shown.text()).toContain('superviseConsent.photoReceived');
    expect(shown.camera()).toBeUndefined();
    expect(shown.text()).not.toContain('displayPhoto.cancel');
    shown.view.unmount();
  });

  it('a picture that would not send is tried twice with the same id, then the till is told and the team takes it', async () => {
    vi.useFakeTimers();
    const shown = screen({ sendPhoto: async () => { throw new Error('offline'); } });
    await vi.advanceTimersByTimeAsync(0);
    const upload = (shown.camera()!.props.upload as (dataUrl: string) => Promise<string>)(PICTURE);
    const settled = upload.catch((failure: unknown) => failure);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(await settled).toBeInstanceOf(Error);
    expect(shown.sendPhoto).toHaveBeenCalledTimes(2);
    expect(shown.sendPhoto.mock.calls[0]![0]).toEqual(shown.sendPhoto.mock.calls[1]![0]);
    (shown.camera()!.props.onUploaded as (id: string | null) => void)(null);
    await vi.advanceTimersByTimeAsync(0);
    expect(shown.actions()).toEqual(['started', 'unavailable']);
    expect(shown.sent.at(-1)!.payload).toMatchObject({ reason: 'not_sent' });
    expect(shown.text()).toContain('camera.saveFailed');
    expect(shown.text()).toContain('displayPhoto.byTeam');
    shown.view.unmount();
  });

  it('a screen with no camera says so without asking, and the till hears it at once', async () => {
    const shown = screen({ devices: [{ kind: 'audioinput' }] });
    await flush();
    expect(shown.camera()).toBeUndefined();
    expect(shown.actions()).toEqual(['unavailable']);
    expect(shown.sent[0]!.payload).toMatchObject({ reason: 'none' });
    expect(shown.text()).toContain('camera.none');
    expect(shown.text()).toContain('displayPhoto.byTeam');
    shown.view.unmount();
  });

  it('a refused camera, or one nobody allowed in time, ends it as refused; a live one is not cut off', async () => {
    const refused = screen();
    await flush();
    (refused.camera()!.props.onCameraTrouble as (value: 'refused' | 'none' | null) => void)('refused');
    await flush();
    expect(refused.actions()).toEqual(['started', 'unavailable']);
    expect(refused.sent.at(-1)!.payload).toMatchObject({ reason: 'refused' });
    expect(refused.text()).toContain('camera.blocked');
    expect(refused.camera()).toBeUndefined();
    refused.view.unmount();

    vi.useFakeTimers();
    const unanswered = screen();
    await vi.advanceTimersByTimeAsync(29_000);
    expect(unanswered.actions()).toEqual(['started']);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(unanswered.actions()).toEqual(['started', 'unavailable']);
    expect(unanswered.camera()).toBeUndefined();
    unanswered.view.unmount();

    const live = screen();
    await vi.advanceTimersByTimeAsync(0);
    (live.camera()!.props.onCameraTrouble as (value: 'refused' | 'none' | null) => void)(null);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(live.actions()).toEqual(['started']);
    expect(live.camera()).toBeTruthy();
    live.view.unmount();
  });

  it('a camera the screen found but that would not start (busy, interrupted) is "failed", never "no camera"', async () => {
    const shown = screen();
    await flush();
    // The camera reports it cannot be used for a reason other than a refusal (NotReadableError, AbortError).
    (shown.camera()!.props.onCameraTrouble as (value: 'refused' | 'none' | null) => void)('none');
    await flush();
    expect(shown.actions()).toEqual(['started', 'unavailable']);
    expect(shown.sent.at(-1)!.payload).toMatchObject({ reason: 'failed' });
    expect(shown.text()).toContain('camera.notStarted');
    expect(shown.text()).not.toContain('camera.none');
    expect(shown.text()).toContain('displayPhoto.byTeam');
    expect(shown.camera()).toBeUndefined();
    shown.view.unmount();
  });

  it('Cancel switches the camera off and tells the till; nothing comes after it', async () => {
    const shown = screen();
    await flush();
    const cancel = elements(shown.view.result.current).find((node) => node.props['data-testid'] === 'display-photo-cancel');
    (cancel!.props.onClick as () => void)();
    await flush();
    expect(shown.camera()).toBeUndefined();
    expect(shown.actions()).toEqual(['started', 'cancelled']);
    shown.view.unmount();
  });

  it('answers go one at a time: the next waits for the box to hold the one before', async () => {
    let release: (value: boolean) => void = () => undefined;
    const shown = screen({ answer: (payload) => payload.action === 'started'
      ? new Promise<boolean>((resolve) => { release = resolve; }) : Promise.resolve(true) });
    await flush();
    (shown.camera()!.props.onUploaded as (id: string | null) => void)(FILE);
    await flush();
    expect(shown.actions()).toEqual(['started']);
    release(true);
    await flush();
    expect(shown.actions()).toEqual(['started', 'taken']);
    shown.view.unmount();
  });

  it('after a reload, a request the box already holds a final answer for shows where it stands, with no camera', async () => {
    const shown = screen({ request: { ...prompt(), answer: { type: 'photo', actionId: 'held',
      payload: { requestId: 'request-1', photoId: PHOTO, action: 'taken', fileId: FILE } } } });
    await flush();
    expect(shown.camera()).toBeUndefined();
    expect(shown.sent).toEqual([]);
    expect(shown.text()).toContain('superviseConsent.photoReceived');
    shown.view.unmount();
  });
});

describe('only the display the request names opens its camera', () => {
  it('a photo request is no sale screen: another display at the station shows its idle screen', () => {
    const document = { stationId: 'station', boxId: 'box', schemaVersion: 1, sequence: 4, stage: 'input', step: null,
      cart: null, member: null, totals: null, payment: null, prompt: prompt(), language: 'en', lease: null,
      takeoverCount: 0, updatedAt: '2026-11-30T03:00:00.000Z' } as StationSessionDocument;
    expect(readTicketDisplayView(document)).toBeNull();
    const page = readFileSync(path.resolve(import.meta.dirname, '..', 'src/pages/Display.tsx'), 'utf8');
    expect(page).toMatch(/photo && photo\.deviceId === session\.device\.id \? <>/);
    expect(page).toMatch(/<DisplayPhotoRequest key=\{photo\.photoId\}/);
  });
});

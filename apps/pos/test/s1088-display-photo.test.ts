import * as React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DisplayPhotoSubject, StationSessionDocument } from '@oto/shared';

vi.mock('react', async (original) => ({ ...(await original<typeof import('react')>()), ...(await import('./support/hooks')) }));
const mock = vi.hoisted(() => ({ lease: vi.fn(), renew: vi.fn(), session: vi.fn(), publish: vi.fn(), release: vi.fn(),
  watch: vi.fn(), get: vi.fn(), collect: vi.fn() }));
const where = vi.hoisted(() => ({ bridge: false, lane: 'platform' }));
vi.mock('@/api/bridge', () => ({ bridgeApi: mock, watchBridgeSnapshots: mock.watch, hasBridgeOrigin: () => where.bridge }));
vi.mock('@/api/client', async () => ({ ...await vi.importActual('@/api/client'), api: { get: mock.get } }));
vi.mock('@/lib/lane', () => ({ currentLane: () => where.lane, isBoxLaneTrigger: () => false, noteLaneFailure: () => undefined }));
vi.mock('@/api/consentPhoto', () => ({ collectDisplayConsentPhoto: mock.collect }));
vi.mock('@/i18n/LanguageContext', () => ({ tFor: () => (key: string) => key,
  useLanguage: () => ({ lang: 'en', t: (key: string) => key }) }));

import { readDisplayAnswer, useStationDisplay, type StationDisplayState } from '@/lib/displaySession';
import {
  DISPLAY_PHOTO_OFFLINE_GRACE_MS, displayPhotoFailureLine, forgetDisplayCameraAnswers, useDisplayPhoto,
  type DisplayPhotoEvent, type DisplayPhotoOffer,
} from '@/lib/displayPhoto';
import { CameraCapture } from '@/components/shared/CameraCapture';
import { DisplayPhotoChoice, DISPLAY_PHOTO_NOT_CONNECTED_LINE, DISPLAY_PHOTO_TAKEN_LINE } from '@/components/shared/DisplayPhotoChoice';
import { renderHook } from './support/hooks';
import { settle } from './support/fixtures';

/**
 * SCRUM-1088 — THE TILL'S BUTTON TAKES THE GUEST PHOTO WITH THE CUSTOMER
 * DISPLAY'S CAMERA (the till's side).
 *
 * The offer appears where it can work (a station, the platform lane, a
 * connected display), one button per display. A press hands the display a
 * photo request through the page's own publisher and hears the display's
 * answers there: asking → started → the picture collected, or a plain reason
 * when it cannot (no camera, refused, not sent, cancelled, no answer in 10 s,
 * no picture in 60 s, offline, not fetched, another photo asked). The
 * display's picture then goes through the place's own hands exactly as a
 * frame from the tablet's camera. Synthetic pictures only.
 */

const PICTURE = 'data:image/jpeg;base64,/9j/4AAQ';
const FILE = '0190a1b2-0000-7000-8000-0000000000f1';
const DISPLAY = '0190a1b2-0000-7000-8000-0000000000d1';
const OTHER = '0190a1b2-0000-7000-8000-0000000000d2';
const welcome: StationDisplayState = { key: 'welcome', supported: false,
  presentation: () => ({ stage: 'welcome', step: null, cart: null, member: null, totals: null, payment: null, prompt: null }) };

let doc: StationSessionDocument;
let stream: { onSnapshot: (document: StationSessionDocument) => void; onState: (value: boolean) => void } | null;
let displays: { id: string; name: string; connected: boolean }[];

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  vi.stubGlobal('React', React);
  forgetDisplayCameraAnswers();
  where.bridge = false;
  where.lane = 'platform';
  stream = null;
  displays = [{ id: DISPLAY, name: 'Customer display', connected: true }];
  doc = { stationId: 'station', boxId: 'box', schemaVersion: 1, sequence: 0, stage: 'identify', language: 'en', lease: null,
    takeoverCount: 0, updatedAt: new Date().toISOString() };
  mock.get.mockImplementation(async () => ({ displays }));
  mock.lease.mockImplementation(async () => ({ lease: { leaseId: 'lease' }, document: doc }));
  mock.session.mockImplementation(async () => ({ document: doc }));
  mock.renew.mockImplementation(async () => ({ document: doc }));
  mock.publish.mockImplementation(async (_station: string, intent: { payload: Record<string, unknown> }) => {
    doc = { ...doc, ...intent.payload, sequence: doc.sequence + 1 } as StationSessionDocument;
    return { document: doc };
  });
  mock.release.mockResolvedValue({ released: true });
  mock.watch.mockImplementation((_station: string, handlers: NonNullable<typeof stream>) => { stream = handlers; return vi.fn(); });
  mock.collect.mockResolvedValue(PICTURE);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

/** A page with a display publisher and the photo offer, as the drop-off board has them. */
function openPage(options: { stationId?: string | null; device?: 'tablet' | 'phone' } = {}) {
  const page = renderHook((props: { active: boolean }) => {
    const display = useStationDisplay(options.stationId === undefined ? 'station' : options.stationId, welcome, props.active);
    return { display, offer: useDisplayPhoto(options.stationId === undefined ? 'station' : options.stationId, display,
      { active: props.active, device: options.device }) };
  }, { active: true });
  return page;
}
async function ready(page: ReturnType<typeof openPage>) {
  await settle();
  await vi.advanceTimersByTimeAsync(100);
  stream?.onState(true);
  expect(page.result.current.offer).toBeDefined();
}
/** The display answers the request on screen, as the box stores it, and the till hears it on its stream. */
async function displayAnswers(payload: Record<string, unknown>) {
  const prompt = doc.prompt as { requestId: string; photoId: string };
  doc = { ...doc, sequence: doc.sequence + 1, prompt: { ...prompt, answer: { type: 'photo', actionId: crypto.randomUUID(),
    payload: { requestId: prompt.requestId, photoId: prompt.photoId, ...payload } }, answeredAt: new Date().toISOString() } };
  stream!.onSnapshot(doc);
  await vi.advanceTimersByTimeAsync(100);
}
function ask(page: ReturnType<typeof openPage>, subject: DisplayPhotoSubject = 'child_with_guardian', displayId = DISPLAY) {
  const events: DisplayPhotoEvent[] = [];
  const end = page.result.current.offer!.ask(subject, displayId, (event) => { events.push(event); });
  return { events, end, states: () => events.map((event) => event.state === 'failed' ? `failed:${event.reason}` : event.state) };
}

describe('readDisplayAnswer — the display’s answer to the photo request', () => {
  const base = { ...({} as StationSessionDocument), stationId: 'station', boxId: 'box', schemaVersion: 1, sequence: 3,
    stage: 'input' as const, language: 'en' as const, lease: null, takeoverCount: 0, updatedAt: '2026-11-30T03:00:00.000Z' };
  const request = { kind: 'photo', requestId: 'request-1', photoId: '0190a1b2-0000-7000-8000-000000000001', deviceId: DISPLAY,
    subject: 'collector', countdownSeconds: 3 };
  const answer = (payload: Record<string, unknown>) => ({ type: 'photo', actionId: 'answer-1',
    payload: { requestId: 'request-1', photoId: request.photoId, action: 'started', ...payload } });

  it('reads it only for the current request and the photo on screen', () => {
    const held = { ...base, prompt: { ...request, answer: answer({}) } };
    expect(readDisplayAnswer(held, 'request-1')).toEqual(answer({}));
    expect(readDisplayAnswer(held, 'request-2')).toBeNull();
    expect(readDisplayAnswer({ ...held, prompt: { ...request, answer: answer({ photoId: '0190a1b2-0000-7000-8000-000000000002' }) } }, 'request-1')).toBeNull();
    expect(readDisplayAnswer({ ...held, stage: 'welcome' }, 'request-1')).toBeNull();
    expect(readDisplayAnswer({ ...base, prompt: request }, 'request-1')).toBeNull();
    expect(readDisplayAnswer({ ...held, prompt: { ...request, name: 'ZZ TEST', answer: answer({}) } }, 'request-1')).toBeNull();
  });
});

describe('where the till offers the customer display’s camera', () => {
  it('with a station, on the platform lane, and a connected display: one button per display, by name', async () => {
    const page = openPage();
    await ready(page);
    expect(page.result.current.offer).toMatchObject({ displays: [{ id: DISPLAY, name: 'Customer display' }], notConnected: false, device: 'tablet' });
    page.unmount();

    displays = [{ id: DISPLAY, name: 'Customer display', connected: true }, { id: OTHER, name: 'Customer display', connected: true }];
    const two = openPage({ device: 'phone' });
    await ready(two);
    expect(two.result.current.offer!.displays.map((item) => item.name)).toEqual(['Customer display 1', 'Customer display 2']);
    expect(two.result.current.offer!.device).toBe('phone');
    two.unmount();
  });

  it('a display paired and not connected: the tablet only, with the line', async () => {
    displays = [{ id: DISPLAY, name: 'Customer display', connected: false }];
    const page = openPage();
    await settle();
    await vi.advanceTimersByTimeAsync(100);
    expect(page.result.current.offer).toMatchObject({ displays: [], notConnected: true });
    page.unmount();
  });

  it('nowhere else: no station, no display paired, a counter box bridge, the box lane', async () => {
    const none = openPage({ stationId: null });
    await settle();
    expect(none.result.current.offer).toBeUndefined();
    none.unmount();
    displays = [];
    const unpaired = openPage();
    await settle();
    await vi.advanceTimersByTimeAsync(100);
    expect(unpaired.result.current.offer).toBeUndefined();
    unpaired.unmount();
    displays = [{ id: DISPLAY, name: 'Customer display', connected: true }];
    where.lane = 'box';
    const box = openPage();
    await settle();
    expect(box.result.current.offer).toBeUndefined();
    box.unmount();
  });
});

describe('the till asks the display for the photo', () => {
  it('publishes a request naming the display and the subject only, and brings back the picture it collects', async () => {
    const page = openPage();
    await ready(page);
    const run = ask(page, 'collector');
    await vi.advanceTimersByTimeAsync(100);
    expect(run.states()).toEqual(['asking']);
    expect(doc.stage).toBe('input');
    expect(doc.prompt).toEqual({ kind: 'photo', requestId: expect.any(String), photoId: expect.any(String), deviceId: DISPLAY,
      subject: 'collector', countdownSeconds: 3 });
    expect([doc.cart, doc.member, doc.totals, doc.payment]).toEqual([null, null, null, null]);
    const photoId = (doc.prompt as { photoId: string }).photoId;
    await displayAnswers({ action: 'started' });
    expect(run.states()).toEqual(['asking', 'started']);
    await displayAnswers({ action: 'taken', fileId: FILE });
    expect(mock.collect).toHaveBeenCalledWith('station', { fileId: FILE, visitorId: photoId, slotId: 'collector' });
    expect(run.states()).toEqual(['asking', 'started', 'collecting', 'taken']);
    expect(run.events.at(-1)).toEqual({ state: 'taken', dataUrl: PICTURE });
    // The display goes back to what the page shows.
    await vi.advanceTimersByTimeAsync(100);
    expect(doc.stage).toBe('welcome');
    expect(doc.prompt).toBeNull();
    page.unmount();
  });

  it('no answer in 10 s, or no picture 60 s after it started, ends it with the plain reason', async () => {
    const page = openPage();
    await ready(page);
    const silent = ask(page);
    await vi.advanceTimersByTimeAsync(9_900);
    expect(silent.states()).toEqual(['asking']);
    await vi.advanceTimersByTimeAsync(200);
    expect(silent.states()).toEqual(['asking', 'failed:no_answer']);
    await vi.advanceTimersByTimeAsync(100);
    expect(doc.stage).toBe('welcome');

    const slow = ask(page);
    await vi.advanceTimersByTimeAsync(100);
    await displayAnswers({ action: 'started' });
    await vi.advanceTimersByTimeAsync(59_000);
    expect(slow.states()).toEqual(['asking', 'started']);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(slow.states()).toEqual(['asking', 'started', 'failed:no_picture']);
    page.unmount();
  });

  it('cancelled, refused or not sent on the display: said, and the display goes back', async () => {
    const page = openPage();
    await ready(page);
    for (const [answer, state] of [[{ action: 'cancelled' }, 'failed:cancelled'],
      [{ action: 'unavailable', reason: 'refused' }, 'failed:refused'],
      [{ action: 'unavailable', reason: 'not_sent' }, 'failed:not_sent']] as const) {
      const run = ask(page);
      await vi.advanceTimersByTimeAsync(100);
      await displayAnswers({ action: 'started' });
      await displayAnswers(answer);
      expect(run.states().at(-1)).toBe(state);
      await vi.advanceTimersByTimeAsync(100);
      expect(doc.prompt).toBeNull();
    }
    // A refused camera leaves the display offered: it can be allowed and tried again.
    expect(page.result.current.offer!.displays).toHaveLength(1);
    page.unmount();
  });

  it('a display with no camera is not offered again for 10 minutes', async () => {
    const page = openPage();
    await ready(page);
    const run = ask(page);
    await vi.advanceTimersByTimeAsync(100);
    await displayAnswers({ action: 'unavailable', reason: 'none' });
    expect(run.states()).toEqual(['asking', 'failed:none']);
    expect(page.result.current.offer).toBeUndefined();
    await vi.advanceTimersByTimeAsync(9 * 60_000);
    expect(page.result.current.offer).toBeUndefined();
    await vi.advanceTimersByTimeAsync(60_000 + 200);
    expect(page.result.current.offer?.displays).toHaveLength(1);
    page.unmount();
  });

  it('the display going offline ends it after a short grace; back in time, it carries on', async () => {
    const page = openPage();
    await ready(page);
    const run = ask(page);
    await vi.advanceTimersByTimeAsync(100);
    await displayAnswers({ action: 'started' });
    displays = [];
    await vi.advanceTimersByTimeAsync(2_000);
    displays = [{ id: DISPLAY, name: 'Customer display', connected: true }];
    await vi.advanceTimersByTimeAsync(DISPLAY_PHOTO_OFFLINE_GRACE_MS);
    expect(run.states()).toEqual(['asking', 'started']);
    displays = [];
    await vi.advanceTimersByTimeAsync(DISPLAY_PHOTO_OFFLINE_GRACE_MS + 2_000);
    expect(run.states()).toEqual(['asking', 'started', 'failed:offline']);
    page.unmount();
  });

  it('a picture that cannot be fetched is tried twice, then said', async () => {
    mock.collect.mockRejectedValue(new Error('offline'));
    const page = openPage();
    await ready(page);
    const run = ask(page);
    await vi.advanceTimersByTimeAsync(100);
    await displayAnswers({ action: 'taken', fileId: FILE });
    await vi.advanceTimersByTimeAsync(1_100);
    expect(mock.collect).toHaveBeenCalledTimes(2);
    expect(run.states()).toEqual(['asking', 'collecting', 'failed:not_fetched']);
    page.unmount();
  });

  it('another press stops the one running; staff’s Cancel and a lock end it at once; a late answer for an old photo is ignored', async () => {
    const page = openPage();
    await ready(page);
    const first = ask(page);
    await vi.advanceTimersByTimeAsync(100);
    const firstPhoto = (doc.prompt as { photoId: string }).photoId;
    const second = ask(page, 'collector');
    await vi.advanceTimersByTimeAsync(100);
    expect(first.states()).toEqual(['asking', 'failed:superseded']);
    expect((doc.prompt as { photoId: string }).photoId).not.toBe(firstPhoto);
    // The display answering for the first photo is not heard.
    await displayAnswers({ action: 'cancelled', photoId: firstPhoto });
    expect(second.states()).toEqual(['asking']);
    // Staff's Cancel: no line, and the display goes back.
    second.end();
    await vi.advanceTimersByTimeAsync(100);
    expect(second.states()).toEqual(['asking']);
    expect(doc.prompt).toBeNull();

    const locked = ask(page);
    await vi.advanceTimersByTimeAsync(100);
    page.rerender({ active: false });
    expect(locked.states()).toEqual(['asking', 'failed:stopped']);
    page.unmount();
  });

  it('the page leaving ends a request still running', async () => {
    const page = openPage();
    await ready(page);
    const run = ask(page);
    await vi.advanceTimersByTimeAsync(100);
    page.unmount();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(run.states()).toEqual(['asking']);
  });
});

describe('the staff wording', () => {
  const offer = (count: number, device: 'tablet' | 'phone' = 'tablet', notConnected = false): DisplayPhotoOffer => ({
    displays: Array.from({ length: count }, (_, index) => ({ id: `display-${index}`, name: `Customer display ${index + 1}` })),
    notConnected, device, ask: vi.fn(() => () => undefined),
  });
  type Element = React.ReactElement<Record<string, unknown>>;
  const elements = (node: unknown): Element[] => Array.isArray(node) ? node.flatMap(elements) :
    React.isValidElement<Record<string, unknown>>(node) ? [node, ...elements(node.props.children)] : [];
  const words = (node: unknown): string => typeof node === 'string' || typeof node === 'number' ? String(node) :
    Array.isArray(node) ? node.map(words).join(' ') : React.isValidElement<Record<string, unknown>>(node) ? words(node.props.children) : '';
  const buttons = (node: unknown) => elements(node).filter((item) => typeof item.props.onClick === 'function').map((item) => words(item.props.children).trim());
  const choice = (props: Partial<Parameters<typeof DisplayPhotoChoice>[0]>) => DisplayPhotoChoice({ offer: offer(1), phase: 'idle',
    taken: false, failure: null, tablet: true, onAsk: vi.fn(), onCancel: vi.fn(), onTablet: vi.fn(), ...props });

  it('names the two cameras, and each display by name when there are more', () => {
    expect(buttons(choice({}))).toEqual(['Take it on the customer display', "Use this tablet's camera"]);
    expect(buttons(choice({ offer: offer(2) }))).toEqual(['Take it on Customer display 1', 'Take it on Customer display 2', "Use this tablet's camera"]);
    expect(buttons(choice({ offer: offer(1, 'phone') }))).toEqual(['Take it on the customer display', "Use this phone's camera"]);
    expect(buttons(choice({ taken: true }))).toEqual(['Take it again on the customer display', "Use this tablet's camera"]);
    expect(words(choice({ taken: true }))).toContain(DISPLAY_PHOTO_TAKEN_LINE);
    expect(words(choice({ offer: offer(0, 'tablet', true) }))).toContain(DISPLAY_PHOTO_NOT_CONNECTED_LINE);
    expect(buttons(choice({ offer: offer(0, 'tablet', true) }))).toEqual(["Use this tablet's camera"]);
  });

  it('says what the display is doing, with one Cancel', () => {
    expect(words(choice({ phase: 'asking' }))).toContain('Asking the customer display…');
    expect(words(choice({ phase: 'started' }))).toContain('The customer display is taking the photo: the camera opens and counts down from 3.');
    expect(words(choice({ phase: 'collecting' }))).toContain('Getting the photo from the customer display…');
    expect(buttons(choice({ phase: 'started' }))).toEqual(['Cancel']);
  });

  it('says plainly why it could not, with the till’s own camera one press away', () => {
    expect(words(choice({ failure: 'none' }))).toContain("The customer display has no camera. Use this tablet's camera.");
    expect(words(choice({ failure: 'refused', offer: offer(1, 'phone') })))
      .toContain("The customer display's camera was not allowed. Use this phone's camera, or allow the camera on the display and try again.");
    expect(buttons(choice({ failure: 'no_answer' }))).toContain("Use this tablet's camera");
    for (const [reason, line] of [['not_sent', 'The photo could not be sent from the customer display. Try again, or use this tablet\'s camera.'],
      ['cancelled', 'Cancelled on the customer display.'],
      ['no_answer', 'The customer display did not answer. Try again, or use this tablet\'s camera.'],
      ['no_picture', 'No photo came from the customer display. Try again, or use this tablet\'s camera.'],
      ['offline', 'The customer display went offline. Use this tablet\'s camera.'],
      ['not_fetched', 'The photo could not be fetched from the customer display. Try again, or use this tablet\'s camera.'],
      ['superseded', 'Stopped: another photo was asked on the customer display.']] as const) {
      expect(displayPhotoFailureLine(reason)).toBe(line);
    }
    expect(displayPhotoFailureLine('stopped')).toBe('');
  });
});

describe('the staff camera with the display offered', () => {
  type Element = React.ReactElement<Record<string, unknown>>;
  const elements = (node: unknown): Element[] => Array.isArray(node) ? node.flatMap(elements) :
    React.isValidElement<Record<string, unknown>>(node) ? [node, ...elements(node.props.children)] : [];
  const words = (node: unknown): string => typeof node === 'string' || typeof node === 'number' ? String(node) :
    Array.isArray(node) ? node.map(words).join(' ') : React.isValidElement<Record<string, unknown>>(node) ? words(node.props.children) : '';

  function staffCamera(offer: DisplayPhotoOffer | undefined) {
    const captured: string[] = [];
    const cleared: number[] = [];
    const uploaded: (string | null)[] = [];
    const upload = vi.fn(async () => FILE);
    const view = renderHook((props: { value?: string }) => CameraCapture({ value: props.value,
      onCapture: (url) => { captured.push(url); }, onClear: () => { cleared.push(1); }, upload, onUploaded: (id) => { uploaded.push(id); },
      display: { offer, subject: 'collector' } }), {});
    const choiceProps = () => elements(view.result.current).find((node) => node.type === DisplayPhotoChoice)?.props as
      Parameters<typeof DisplayPhotoChoice>[0] | undefined;
    return { view, captured, cleared, uploaded, upload, choiceProps, text: () => words(view.result.current) };
  }
  const offerWith = () => {
    let listener: (event: DisplayPhotoEvent) => void = () => undefined;
    const end = vi.fn();
    const offer: DisplayPhotoOffer = { displays: [{ id: DISPLAY, name: 'Customer display' }], notConnected: false, device: 'tablet',
      ask: vi.fn((_subject, _display, heard) => { listener = heard; heard({ state: 'asking' }); return end; }) };
    return { offer, end, say: (event: DisplayPhotoEvent) => listener(event) };
  };

  it('without an offer it is the camera it always was', () => {
    const camera = staffCamera(undefined);
    expect(camera.text()).toContain('camera.start');
    expect(camera.choiceProps()).toBeUndefined();
    camera.view.unmount();
  });

  it('offers both cameras in place of Start camera, and the display’s picture goes through the same hands as a frame', async () => {
    const remote = offerWith();
    const camera = staffCamera(remote.offer);
    expect(camera.text()).not.toContain('camera.start');
    expect(camera.choiceProps()).toMatchObject({ phase: 'idle', tablet: true, taken: false, failure: null });
    camera.choiceProps()!.onAsk(DISPLAY);
    expect(remote.offer.ask).toHaveBeenCalledWith('collector', DISPLAY, expect.any(Function));
    expect(camera.choiceProps()!.phase).toBe('asking');
    expect(elements(camera.view.result.current).some((node) => node.props['data-testid'] === 'camera-display-waiting')).toBe(true);
    remote.say({ state: 'started' });
    expect(camera.choiceProps()!.phase).toBe('started');
    remote.say({ state: 'taken', dataUrl: PICTURE });
    await settle();
    expect(camera.captured).toEqual([PICTURE]);
    expect(camera.upload).toHaveBeenCalledWith(PICTURE);
    expect(camera.uploaded).toEqual([FILE]);
    camera.view.rerender({ value: PICTURE });
    expect(camera.choiceProps()).toMatchObject({ phase: 'idle', taken: true, tablet: true });
    expect(camera.text()).not.toContain('camera.retake');
    expect(elements(camera.view.result.current).find((node) => node.type === 'img')?.props.src).toBe(PICTURE);
    camera.view.unmount();
  });

  it('taking it again withdraws the picture first; the tablet’s camera after it does too', async () => {
    const getUserMedia = vi.fn(() => new Promise(() => undefined));
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });
    const remote = offerWith();
    const camera = staffCamera(remote.offer);
    camera.choiceProps()!.onAsk(DISPLAY);
    remote.say({ state: 'taken', dataUrl: PICTURE });
    await settle();
    camera.view.rerender({ value: PICTURE });
    camera.choiceProps()!.onAsk(DISPLAY);
    expect(camera.cleared).toEqual([1]);
    expect(camera.uploaded).toEqual([FILE, null]);
    expect(remote.offer.ask).toHaveBeenCalledTimes(2);
    remote.say({ state: 'taken', dataUrl: PICTURE });
    await settle();
    camera.view.rerender({ value: PICTURE });
    camera.choiceProps()!.onTablet();
    expect(camera.cleared).toEqual([1, 1]);
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    camera.view.unmount();
  });

  it('a reason is said under the frame; staff’s Cancel and closing the dialog end the request', () => {
    const remote = offerWith();
    const camera = staffCamera(remote.offer);
    camera.choiceProps()!.onAsk(DISPLAY);
    remote.say({ state: 'failed', reason: 'refused' });
    expect(camera.choiceProps()).toMatchObject({ phase: 'idle', failure: 'refused', tablet: true });
    camera.choiceProps()!.onAsk(DISPLAY);
    camera.choiceProps()!.onCancel();
    expect(remote.end).toHaveBeenCalledTimes(1);
    expect(camera.choiceProps()).toMatchObject({ phase: 'idle', failure: null });
    camera.choiceProps()!.onAsk(DISPLAY);
    camera.view.unmount();
    expect(remote.end).toHaveBeenCalledTimes(2);
  });

  it('a tablet photo keeps its Retake, with the display offered beside it', () => {
    const remote = offerWith();
    const camera = staffCamera(remote.offer);
    camera.view.rerender({ value: PICTURE });
    expect(camera.text()).toContain('camera.retake');
    expect(camera.choiceProps()).toMatchObject({ taken: false, tablet: false });
    camera.view.unmount();
  });
});

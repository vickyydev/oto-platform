import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DISPLAY_PHOTO_COUNTDOWN_S, DISPLAY_PHOTO_HEARD_MS, DISPLAY_PHOTO_NO_CAMERA_MS, DISPLAY_PHOTO_TAKEN_MS,
  type DisplayPhotoSubject,
} from '@oto/shared';
import { hasBridgeOrigin } from '@/api/bridge';
import { collectDisplayConsentPhoto } from '@/api/consentPhoto';
import { currentLane } from './lane';
import type { DisplayAnswer, PairedDisplay, StationDisplayHandoff, StationDisplayState } from './displaySession';

/**
 * SCRUM-1088 — THE TILL ASKS THE CUSTOMER DISPLAY TO TAKE THE GUEST'S PHOTO.
 *
 * The owner's request of 30 November: wherever the till takes a guest photo,
 * staff may press a button and the paired customer display's camera takes it.
 * This is the till's side: one request at a time per page. A press puts a
 * photo request on the display through the page's own publisher (its
 * hand-over, as the QR tender does), hears the display's answers there, and
 * collects the picture the display stored on the platform (the SCRUM-857
 * route, the request's photo id standing for the visitor and its subject for
 * the slot). The picture is then the place's own: `CameraCapture` hands it to
 * the place's `onCapture` and upload exactly as a frame from the tablet's own
 * camera, so it is saved, permitted and audited as one.
 *
 * Offered only where it can work: a station chosen, the till publishing to
 * the platform (a counter box has no route for the picture, as for SCRUM-857),
 * and a display connected. Whether that display has a camera is learnt when
 * staff press the button: one that says it has none is not offered again on
 * this till for `DISPLAY_PHOTO_NO_CAMERA_MS` (or until the page reloads). A
 * camera that is there but would not start (`failed`) leaves it offered.
 */

/** Why the display's photo did not come: the staff line for each is `displayPhotoFailureLine`. */
export type DisplayPhotoFailure =
  | 'none' | 'refused' | 'not_sent' | 'failed' | 'cancelled' | 'no_answer' | 'no_picture' | 'offline' | 'not_fetched' | 'superseded'
  /** Ended on the till (locked, or the page left it): nothing to say. */
  | 'stopped';

export type DisplayPhotoEvent =
  | { state: 'asking' }
  | { state: 'started' }
  | { state: 'collecting' }
  | { state: 'taken'; dataUrl: string }
  | { state: 'failed'; reason: DisplayPhotoFailure };

/**
 * The till's staff lines for a photo that did not come (English, staff only),
 * as the plan words them. "tablet" reads "phone" on the phone layout.
 */
export function displayPhotoFailureLine(reason: DisplayPhotoFailure, device: 'tablet' | 'phone' = 'tablet'): string {
  const own = `this ${device}'s camera`;
  switch (reason) {
    case 'none': return `The customer display has no camera. Use ${own}.`;
    case 'refused': return `The customer display's camera was not allowed. Use ${own}, or allow the camera on the display and try again.`;
    case 'not_sent': return `The photo could not be sent from the customer display. Try again, or use ${own}.`;
    case 'failed': return `The customer display's camera could not start. Try again, or use ${own}.`;
    case 'cancelled': return 'Cancelled on the customer display.';
    case 'no_answer': return `The customer display did not answer. Try again, or use ${own}.`;
    case 'no_picture': return `No photo came from the customer display. Try again, or use ${own}.`;
    case 'offline': return `The customer display went offline. Use ${own}.`;
    case 'not_fetched': return `The photo could not be fetched from the customer display. Try again, or use ${own}.`;
    case 'superseded': return 'Stopped: another photo was asked on the customer display.';
    case 'stopped': return '';
  }
}

export interface DisplayPhotoOffer {
  /**
   * The connected displays that may be asked, as the till names them
   * ("Customer display 2"). One that said it has no camera is left out for a
   * while, and the offer stays even when that leaves none: the staff frame
   * still says why (`CameraCapture`).
   */
  displays: readonly { id: string; name: string }[];
  /** A display is paired here but none is connected. */
  notConnected: boolean;
  /** How the till names its own camera: "this tablet's camera", or "this phone's camera" on the phone. */
  device: 'tablet' | 'phone';
  /** Ask a display to take the photo. The returned function ends the request (staff's Cancel). */
  ask: (subject: DisplayPhotoSubject, displayId: string, listener: (event: DisplayPhotoEvent) => void) => () => void;
}

/** What the page's display publisher gives this: its connected and paired displays, and its hand-over. */
export interface DisplayPhotoLink {
  connected: readonly { id: string; name: string }[];
  paired: readonly PairedDisplay[] | null;
  handover: StationDisplayHandoff;
}

/** A display that left the connected list is given this long to come back before the request ends. */
export const DISPLAY_PHOTO_OFFLINE_GRACE_MS = 5_000;
/** The collect of the stored picture: two tries this far apart, within this long altogether. */
export const DISPLAY_PHOTO_COLLECT_TRIES = 2;
export const DISPLAY_PHOTO_COLLECT_RETRY_MS = 1_000;
export const DISPLAY_PHOTO_COLLECT_MS = 30_000;

/** Displays that said they have no camera, until when, on this page load. */
const noCamera = new Map<string, number>();
/** For tests: forget every "no camera" answer. */
export function forgetDisplayCameraAnswers(): void { noCamera.clear(); }

interface Running {
  photoId: string;
  subject: DisplayPhotoSubject;
  displayId: string;
  listener: (event: DisplayPhotoEvent) => void;
  phase: 'asking' | 'started' | 'collecting';
  release: () => void;
  timer?: ReturnType<typeof setTimeout>;
  offline?: ReturnType<typeof setTimeout>;
  done: boolean;
}

const wait = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });

export function useDisplayPhoto(stationId: string | null, display: DisplayPhotoLink,
  options: { active?: boolean; device?: 'tablet' | 'phone' } = {}): DisplayPhotoOffer | undefined {
  const { active = true, device = 'tablet' } = options;
  const link = useRef({ stationId, display });
  link.current = { stationId, display };
  const running = useRef<Running | null>(null);
  const [checked, setChecked] = useState(0);

  const end = useCallback((request: Running, event?: DisplayPhotoEvent) => {
    if (request.done) return;
    request.done = true;
    clearTimeout(request.timer);
    clearTimeout(request.offline);
    if (running.current === request) running.current = null;
    request.release();
    if (event) request.listener(event);
  }, []);

  const collect = useCallback(async (request: Running, fileId: string) => {
    const station = link.current.stationId;
    for (let attempt = 1; station && attempt <= DISPLAY_PHOTO_COLLECT_TRIES; attempt += 1) {
      try {
        const dataUrl = await collectDisplayConsentPhoto(station, { fileId, visitorId: request.photoId, slotId: request.subject });
        end(request, { state: 'taken', dataUrl });
        return;
      } catch {
        if (request.done) return;
        if (attempt < DISPLAY_PHOTO_COLLECT_TRIES) await wait(DISPLAY_PHOTO_COLLECT_RETRY_MS);
      }
    }
    end(request, { state: 'failed', reason: 'not_fetched' });
  }, [end]);

  /** The display's answers, while the request is held: recorded and returned at once; the collect runs beside. */
  const heard = useCallback((request: Running, answer: DisplayAnswer): boolean => {
    if (answer.type !== 'photo' || request.done || answer.payload.photoId !== request.photoId) return true;
    const payload = answer.payload;
    if (payload.action === 'started') {
      if (request.phase !== 'asking') return true;
      request.phase = 'started';
      clearTimeout(request.timer);
      request.timer = setTimeout(() => end(request, { state: 'failed', reason: 'no_picture' }), DISPLAY_PHOTO_TAKEN_MS);
      request.listener({ state: 'started' });
    } else if (payload.action === 'taken') {
      if (request.phase === 'collecting') return true;
      request.phase = 'collecting';
      clearTimeout(request.timer);
      request.timer = setTimeout(() => end(request, { state: 'failed', reason: 'not_fetched' }), DISPLAY_PHOTO_COLLECT_MS);
      request.listener({ state: 'collecting' });
      void collect(request, payload.fileId);
    } else if (payload.action === 'unavailable') {
      if (payload.reason === 'none') {
        noCamera.set(request.displayId, Date.now() + DISPLAY_PHOTO_NO_CAMERA_MS);
        setChecked((value) => value + 1);
      }
      end(request, { state: 'failed', reason: payload.reason });
    } else {
      end(request, { state: 'failed', reason: 'cancelled' });
    }
    return true;
  }, [collect, end]);

  const ask = useCallback((subject: DisplayPhotoSubject, displayId: string, listener: (event: DisplayPhotoEvent) => void) => {
    const previous = running.current;
    if (previous) end(previous, { state: 'failed', reason: 'superseded' });
    const photoId = crypto.randomUUID();
    const request: Running = { photoId, subject, displayId, listener, phase: 'asking', release: () => undefined, done: false };
    running.current = request;
    const state: StationDisplayState = {
      key: `photo:${photoId}`,
      // The display has this moment covered: the till keeps its own layout.
      supported: true,
      presentation: (requestId) => ({ stage: 'input', step: null, cart: null, member: null, totals: null, payment: null,
        prompt: { kind: 'photo', requestId: requestId || 'pending', photoId, deviceId: displayId, subject,
          countdownSeconds: DISPLAY_PHOTO_COUNTDOWN_S } }),
      onAnswer: (answer) => heard(request, answer),
      // A lock takes it off the display before the platform hears of the lock.
      endsOnLock: true,
    };
    request.release = link.current.display.handover(state);
    listener({ state: 'asking' });
    request.timer = setTimeout(() => end(request, { state: 'failed', reason: 'no_answer' }), DISPLAY_PHOTO_HEARD_MS);
    return () => end(request);
  }, [end, heard]);

  // The display that is taking it left the connected list: a short grace, then the request ends.
  const { connected } = display;
  useEffect(() => {
    const request = running.current;
    if (!request || request.done) return;
    if (connected.some((item) => item.id === request.displayId)) {
      clearTimeout(request.offline);
      request.offline = undefined;
      return;
    }
    request.offline ??= setTimeout(() => {
      request.offline = undefined;
      if (!link.current.display.connected.some((item) => item.id === request.displayId)) {
        end(request, { state: 'failed', reason: 'offline' });
      }
    }, DISPLAY_PHOTO_OFFLINE_GRACE_MS);
  }, [connected, end]);

  // A lock, or the page leaving, ends it at once: the display goes back to what the page shows.
  // (Before a lock reaches the platform the publisher has already put the page's own screen back
  // on the display, `displayFarewellsBeforeLock`: a locked session may publish nothing.)
  useEffect(() => {
    if (!active && running.current) end(running.current, { state: 'failed', reason: 'stopped' });
  }, [active, end]);
  useEffect(() => () => { if (running.current) end(running.current); }, [end]);

  // A display that said it has no camera is offered again once that answer runs out.
  useEffect(() => {
    const now = Date.now();
    const next = Math.min(...[...noCamera.values()].filter((until) => until > now));
    if (!Number.isFinite(next)) return;
    const timer = setTimeout(() => setChecked((value) => value + 1), next - now + 50);
    return () => clearTimeout(timer);
  }, [checked]);

  const eligible = !!stationId && !hasBridgeOrigin() && currentLane() !== 'box';
  const now = Date.now();
  const offered = connected.filter((item) => !((noCamera.get(item.id) ?? 0) > now));
  const offeredKey = offered.map((item) => `${item.id}\n${item.name}`).join('\n\n');
  const notConnected = connected.length === 0 && (display.paired?.length ?? 0) > 0;
  // A display that is connected but said it has no camera keeps the offer (with it left out), so
  // the staff frame can still say why; it is offered again once that answer runs out.
  const anyConnected = connected.length > 0;
  return useMemo(() => {
    if (!eligible || (!anyConnected && !notConnected)) return undefined;
    return { displays: offered, notConnected, device, ask };
    // `offered` is read through its key, so a new list with the same displays keeps the same offer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eligible, offeredKey, anyConnected, notConnected, device, ask, checked]);
}

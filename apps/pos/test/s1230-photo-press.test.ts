import * as React from 'react';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DISPLAY_PHOTO_COUNTDOWN_S, DISPLAY_PHOTO_TAKEN_MS } from '@oto/shared';
import { CameraCapture } from '@/components/shared/CameraCapture';
import { FormPhotoControls } from '@/components/till/FormPhotoControls';
import { LastPhotoChoice, type SupervisedSlot } from '@/components/till/SupervisionGate';
import { consentSlotPhoto, photoWithStaffOnly, staffCameraLine } from '@/lib/consentForm';
import { slotPhotoState, type LastPhotoState } from '@/lib/returningFamily';
import { DICTIONARY } from '@/i18n/dictionary';
import { renderHook } from './support/hooks';

vi.mock('react', async (original) => ({ ...(await original<typeof import('react')>()), ...(await import('./support/hooks')) }));
vi.mock('@/i18n/LanguageContext', () => ({ tFor: () => (key: string) => key,
  useLanguage: () => ({ lang: 'en', t: (key: string) => key }) }));
beforeEach(() => vi.stubGlobal('React', React));
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

/**
 * SCRUM-1230 — THE RETURNING FAMILY'S PHOTO, AND A PRESS THAT TAKES IT (the
 * owner at the reception counter, 10 December, Till 1, a returning family on
 * the paired customer screen).
 *
 * 1. The family's screen offers the photo for a returning child too: a saved
 *    child whose last photo staff are comparing is asked of the family as
 *    well; staff's "Still matches" takes the ask away, and a picture the
 *    family takes first is today's photo.
 * 2. The camera opens and waits: a second press, "Take the photo", runs the
 *    3-2-1 and takes it; afterwards "Take again". The till waits three
 *    minutes for a photo it asked the display for, and says the family presses
 *    the button on their screen.
 * 3. The photo controls stand on the till's form while it follows the family's.
 * 4. The till's line gives the true reason, and no longer sends staff to Edit details.
 * Invented names only.
 */

type Element = React.ReactElement<Record<string, unknown>>;
const elements = (node: unknown): Element[] => Array.isArray(node) ? node.flatMap(elements) :
  React.isValidElement<Record<string, unknown>>(node) ? [node, ...elements(node.props.children)] : [];
const words = (node: unknown): string => typeof node === 'string' || typeof node === 'number' ? String(node) :
  Array.isArray(node) ? node.map(words).join(' ') : React.isValidElement<Record<string, unknown>>(node) ? words(node.props.children) : '';

const CHILD_ID = 'zz-1230-saved-child';
const LAST: LastPhotoState = { status: 'found', checkinId: 'zz-1230-checkin', fileId: 'zz-1230-file', takenAt: '2026-11-20T03:00:00.000Z',
  url: 'https://files.example.test/zz-1230-last.jpg' };
const lastPhotos = { [CHILD_ID]: LAST };
const slot = (extra: Partial<SupervisedSlot> = {}): SupervisedSlot => ({
  id: 'zz-slot-a', sourceLineId: 'zz-line', ticketType: { id: 'zz-ticket', name: 'ZZ TEST ticket' } as SupervisedSlot['ticketType'],
  name: 'ZZ TEST Mali', age: '5', waived: false, allergiesMedical: '', foodRestrictions: '', mayOrderFood: false,
  savedChildId: CHILD_ID, ...extra,
});
const PICTURE = 'data:image/jpeg;base64,/9j/zz1230';
const station = { stationId: 'zz-station', throughCounterBox: false };
const askOf = (s: SupervisedSlot, at = station) => consentSlotPhoto({ needsConsent: true, photoState: slotPhotoState(s, lastPhotos),
  hasPhoto: !!s.childPhotoUrl, ...at });

describe('1. the family’s screen offers the photo for a returning child too', () => {
  it('a saved child whose last photo staff are comparing is asked of the family as well', () => {
    const waiting = slot();
    expect(slotPhotoState(waiting, lastPhotos)).toBe('awaits');
    expect(askOf(waiting)).toEqual({ photo: 'needed' });
    // Still looking for the last photo: asked too.
    expect(consentSlotPhoto({ needsConsent: true, photoState: slotPhotoState(waiting, { [CHILD_ID]: { status: 'loading' } }),
      hasPhoto: false, ...station })).toEqual({ photo: 'needed' });
  });

  it('staff’s "Still matches" takes the ask away; their Done no longer waits for that child', () => {
    const reused = slot({ childPhotoUrl: LAST.url, lastPhotoChoice: { childId: CHILD_ID, fromCheckinId: LAST.checkinId, choice: 'matches' } });
    expect(slotPhotoState(reused, lastPhotos)).toBe('reused');
    expect(askOf(reused)).toEqual({});
  });

  it('a picture the family takes first is today’s photo: shown as taken, and staff are no longer asked to compare', () => {
    const family = slot({ childPhotoUrl: PICTURE });
    expect(slotPhotoState(family, lastPhotos)).toBe('today');
    expect(askOf(family)).toEqual({ photo: 'taken' });
    const card = LastPhotoChoice({ slot: family, last: LAST, onChoice: () => undefined });
    expect(words(card)).toContain('A new photo is taken today.');
    expect(words(card)).toContain('Still matches'); // Staff can override a guest’s new photo.
  });

  it('every other rule as it was: a counter-box till, no station, a child not in care', () => {
    expect(askOf(slot(), { stationId: 'zz-station', throughCounterBox: true })).toEqual({});
    expect(askOf(slot(), { stationId: '', throughCounterBox: false })).toEqual({});
    expect(consentSlotPhoto({ needsConsent: false, photoState: 'awaits', hasPhoto: false, ...station })).toEqual({});
    // A caller that does not name the state: as before.
    expect(consentSlotPhoto({ needsConsent: true, hasPhoto: false, ...station })).toEqual({ photo: 'needed' });
  });

  it('the photo is staff’s alone only where the family’s screen cannot take it', () => {
    expect(photoWithStaffOnly([], null)).toBe(false);
    expect(photoWithStaffOnly([{ photoState: 'awaits', familyAsked: true }], null)).toBe(false);
    expect(photoWithStaffOnly([{ photoState: 'awaits', familyAsked: false }], null)).toBe(true);
    expect(photoWithStaffOnly([{ photoState: 'awaits', familyAsked: true }], 'refused')).toBe(true);
    expect(photoWithStaffOnly([{ photoState: 'awaits', familyAsked: true }], 'none')).toBe(true);
    expect(photoWithStaffOnly([{ photoState: 'awaits', familyAsked: false }, { photoState: 'today', familyAsked: false }], null)).toBe(false);
  });

  it('the till asks it in both places and keeps the gate on every photo', () => {
    const till = readFileSync(path.resolve(import.meta.dirname, '..', 'src', 'pages', 'Till.tsx'), 'utf8');
    expect(till).toContain('const consentFamilyReady = consentStaffReady && (!consentRequired || consentContactProblem === null);');
    expect(till).toContain('...familyPhotoOf({ slot, outcome }),');
    // Continue to payment and the family's Done (written through the gate) still need every photo.
    expect(till).toContain('const consentStaffReady = !gateSaving && consentRows.every(row => !row.outcome.needsConsent || !!row.slot.childPhotoUrl);');
    expect(till).toContain('const familyGateReady = consentStaffReady && consentAgreed');
  });
});

function fakeCamera() {
  const track = { stop: vi.fn() };
  const stream = { getTracks: () => [track] };
  const getUserMedia = vi.fn(() => Promise.resolve(stream));
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });
  vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => ({ drawImage: () => undefined }),
    toDataURL: () => PICTURE }) });
  return { getUserMedia, track };
}

describe('2. the camera opens and waits; a press takes the picture', () => {
  it('the family’s own photo: "Take photo" opens it, it waits, "Take the photo" counts down and takes it, then "Take again"', async () => {
    vi.useFakeTimers();
    const camera = fakeCamera();
    const captured: string[] = [];
    const view = renderHook(() => CameraCapture({ startLabel: 'camera.take', countdownSeconds: DISPLAY_PHOTO_COUNTDOWN_S,
      value: captured.at(-1), onCapture: (url) => { captured.push(url); }, onClear: () => { captured.length = 0; } }), {});
    const all = () => elements(view.result.current);
    const byTestId = (id: string) => all().find((node) => node.props['data-testid'] === id);
    const press = (id: string) => (byTestId(id)!.props.onClick as () => void)();
    const video = { srcObject: null as unknown, play: vi.fn(async () => undefined), videoWidth: 640, videoHeight: 480 };
    (all().find((node) => node.type === 'video')!.props.ref as { current: unknown }).current = video;

    // The first press opens the camera, and the live picture stays live.
    press('camera-start');
    await vi.advanceTimersByTimeAsync(0);
    expect(camera.getUserMedia).toHaveBeenCalledTimes(1);
    expect(words(view.result.current)).toContain('camera.takeThePhoto');
    expect(byTestId('camera-countdown')).toBeUndefined();
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(captured).toEqual([]);

    // The second press: 3, 2, 1, then the picture.
    press('camera-take-now');
    await vi.advanceTimersByTimeAsync(0);
    expect(byTestId('camera-countdown')).toBeTruthy();
    expect(byTestId('camera-take-now')).toBeUndefined();
    await vi.advanceTimersByTimeAsync((DISPLAY_PHOTO_COUNTDOWN_S - 1) * 1_000);
    expect(captured).toEqual([]);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(captured).toEqual([PICTURE]);
    expect(camera.track.stop).toHaveBeenCalled();
    view.rerender({});
    expect(words(view.result.current)).toContain('camera.takeAgain');
    expect(words(view.result.current)).not.toContain('camera.retake');

    // "Take again" opens the camera, and it waits for a new press.
    const again = all().find((node) => words(node.props.children).includes('camera.takeAgain') && typeof node.props.onClick === 'function')!;
    (again.props.onClick as () => void)();
    await vi.advanceTimersByTimeAsync(0);
    expect(camera.getUserMedia).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(captured).toEqual([]);
    expect(byTestId('camera-take-now')).toBeTruthy();
    view.unmount();
  });

  it('a staff camera (no countdown) keeps its own Take photo and Retake', () => {
    const view = renderHook(() => CameraCapture({ value: PICTURE, onCapture: () => undefined }), {});
    expect(words(view.result.current)).toContain('camera.retake');
    expect(words(view.result.current)).not.toContain('camera.takeAgain');
    view.unmount();
  });

  it('the new words are in every language the dictionary carries', () => {
    for (const key of ['camera.takeThePhoto', 'camera.takeAgain'] as const) {
      const entry = DICTIONARY[key];
      expect(Object.keys(entry).sort(), key).toEqual(['en', 'fr', 'ru', 'th', 'zh']);
      for (const lang of ['zh', 'th', 'ru', 'fr'] as const) expect(entry[lang], `${key} ${lang}`).not.toBe(entry.en);
    }
    expect(DICTIONARY['camera.takeThePhoto'].en).toBe('Take the photo');
    expect(DICTIONARY['camera.takeAgain'].en).toBe('Take again');
  });

  it('the till waits three minutes for a photo it asked the display for', () => {
    expect(DISPLAY_PHOTO_TAKEN_MS).toBe(3 * 60_000);
  });
});

describe('3. the photo controls stand on the till’s form', () => {
  const controls = (slots: SupervisedSlot[], needsPhoto: string[]) => {
    const updates: [string, Partial<SupervisedSlot>][] = [];
    const choices: [string, string][] = [];
    const tree = FormPhotoControls({ slots, needsPhoto, lastPhotos, onUpdateSlot: (id, patch) => { updates.push([id, patch]); },
      onPhotoChoice: (id, choice) => { choices.push([id, choice]); },
      displayPhoto: { displays: [{ id: 'zz-display', name: 'ZZ display' }], notConnected: false, device: 'tablet', ask: () => () => undefined } });
    const all = elements(tree);
    return { tree, updates, choices, cameras: all.filter((node) => node.type === CameraCapture),
      lastCards: all.filter((node) => node.type === LastPhotoChoice) };
  };

  it('a returning child staff are comparing: the camera (tablet and customer screen) and the last photo with its two answers', () => {
    const shown = controls([slot()], ['zz-slot-a']);
    expect(shown.cameras).toHaveLength(1);
    expect(shown.cameras[0]!.props.value).toBeUndefined();
    expect(shown.cameras[0]!.props.display).toMatchObject({ subject: 'child_with_guardian' });
    (shown.cameras[0]!.props.onCapture as (url: string) => void)(PICTURE);
    expect(shown.updates).toEqual([['zz-slot-a', { childPhotoUrl: PICTURE }]]);
    expect(shown.lastCards).toHaveLength(1);
    (shown.lastCards[0]!.props.onChoice as (choice: 'matches') => void)('matches');
    expect(shown.choices).toEqual([['zz-slot-a', 'matches']]);
    expect(words(LastPhotoChoice({ slot: slot(), last: LAST, onChoice: () => undefined }))).toContain('Still matches');
  });

  it('a reused photo is its card alone; a new child has the camera alone; a child not in care is not shown', () => {
    const reused = slot({ childPhotoUrl: LAST.url, lastPhotoChoice: { childId: CHILD_ID, fromCheckinId: LAST.checkinId, choice: 'matches' } });
    const fresh = slot({ id: 'zz-slot-b', name: 'ZZ TEST Noon', savedChildId: undefined, childPhotoUrl: PICTURE });
    const older = slot({ id: 'zz-slot-c', name: 'ZZ TEST Pim', savedChildId: undefined });
    const shown = controls([reused, fresh, older], ['zz-slot-a', 'zz-slot-b']);
    expect(shown.cameras.map((node) => node.props.value)).toEqual([PICTURE]);
    expect(shown.lastCards).toHaveLength(1);
    expect(words(shown.tree)).not.toContain('ZZ TEST Pim');
    expect(controls([older], []).tree).toBeNull();
  });

  it('the till draws them beside the family’s form, without Edit details', () => {
    const till = readFileSync(path.resolve(import.meta.dirname, '..', 'src', 'pages', 'Till.tsx'), 'utf8');
    const mirror = till.match(/guestForm=\{consentMirror && consent && !staffChecksOpen \? \(([\s\S]*?)\) : undefined\}/)?.[1] ?? '';
    expect(mirror).toContain('<FormPhotoControls slots={superSlots} needsPhoto={formPhotoIds} lastPhotos={lastPhotos}');
    expect(mirror).toContain('onUpdateSlot={handleUpdateSlot} onPhotoChoice={handlePhotoChoice} displayPhoto={displayPhoto} busy={gateSaving}');
    expect(till).toContain('const formPhotoIds = consentRows.filter(row => row.outcome.needsConsent).map(row => row.slot.id);');
  });
});

describe('4. the till’s line gives the true reason', () => {
  it('"not at this station" only for a counter-box till or no station, and no more "in Edit details"', () => {
    expect(staffCameraLine({ photoStillNeeded: true, stationTakesPhotos: false, displayCamera: null }))
      .toBe("The display does not take the photo at this station. Take each child's photo with the family here.");
    // A returning child at a station whose display takes photos: the family is asked, nothing to say.
    expect(staffCameraLine({ photoStillNeeded: true, stationTakesPhotos: true, displayCamera: null })).toBeNull();
    for (const camera of ['none', 'refused'] as const) {
      expect(staffCameraLine({ photoStillNeeded: true, stationTakesPhotos: true, displayCamera: camera })).not.toContain('Edit details');
    }
    const till = readFileSync(path.resolve(import.meta.dirname, '..', 'src', 'pages', 'Till.tsx'), 'utf8');
    expect(till).toContain('stationTakesPhotos: !!station?.stationId && (!hasBridgeOrigin() || consentRows.filter(photoMissing)');
    expect(till).toContain(".every(({ slot }) => slot.lastPhotoChoice?.choice === 'new'))");
  });
});

import { describe, expect, it } from 'vitest';
import {
  DISPLAY_PHOTO_COUNTDOWN_S,
  DisplayPhotoActionSchema,
  DisplayPhotoAnswerSchema,
  DisplayPhotoDocumentPromptSchema,
  DisplayPhotoPromptSchema,
  displayPhotoActionAllowed,
  displayPhotoFinal,
  type DisplayPhotoAction,
} from '../src/index';

/**
 * SCRUM-1088 — THE TILL'S PHOTO TAKEN ON THE CUSTOMER DISPLAY.
 *
 * The request the till publishes names one display and one kind of photo and
 * nothing about the guest; the display's answers name the request and the
 * photo, and come in order: nothing → `started` → one final answer.
 */
const PHOTO = '0190a1b2-0000-7000-8000-000000000001';
const DEVICE = '0190a1b2-0000-7000-8000-0000000000d1';
const FILE = '0190a1b2-0000-7000-8000-0000000000f1';
const prompt = {
  kind: 'photo', requestId: 'request-1', photoId: PHOTO, deviceId: DEVICE,
  subject: 'child_with_guardian', countdownSeconds: DISPLAY_PHOTO_COUNTDOWN_S,
} as const;
const action = (value: Record<string, unknown>): DisplayPhotoAction =>
  DisplayPhotoActionSchema.parse({ requestId: 'request-1', photoId: PHOTO, ...value });

describe('SCRUM-1088 — the photo request', () => {
  it('takes the request as the till builds it, for both subjects', () => {
    expect(DisplayPhotoPromptSchema.parse(prompt)).toEqual(prompt);
    expect(DisplayPhotoPromptSchema.safeParse({ ...prompt, subject: 'collector' }).success).toBe(true);
  });

  it('refuses extra keys (a name above all), another subject, a countdown out of 1–5 and ids that are not uuids', () => {
    expect(DisplayPhotoPromptSchema.safeParse({ ...prompt, name: 'ZZ TEST child' }).success).toBe(false);
    expect(DisplayPhotoPromptSchema.safeParse({ ...prompt, answer: { type: 'photo' } }).success).toBe(false);
    expect(DisplayPhotoPromptSchema.safeParse({ ...prompt, subject: 'member' }).success).toBe(false);
    expect(DisplayPhotoPromptSchema.safeParse({ ...prompt, countdownSeconds: 0 }).success).toBe(false);
    expect(DisplayPhotoPromptSchema.safeParse({ ...prompt, countdownSeconds: 6 }).success).toBe(false);
    expect(DisplayPhotoPromptSchema.safeParse({ ...prompt, countdownSeconds: 2.5 }).success).toBe(false);
    expect(DisplayPhotoPromptSchema.safeParse({ ...prompt, photoId: 'photo-1' }).success).toBe(false);
    expect(DisplayPhotoPromptSchema.safeParse({ ...prompt, deviceId: 'display-1' }).success).toBe(false);
    expect(DisplayPhotoPromptSchema.safeParse({ ...prompt, requestId: '' }).success).toBe(false);
    expect(DisplayPhotoPromptSchema.safeParse({ ...prompt, requestId: 'r'.repeat(65) }).success).toBe(false);
  });

  it('the stored request carries the display’s answer and when it came, and nothing else', () => {
    const answer = { type: 'photo', actionId: 'answer-1', payload: action({ action: 'started' }) };
    expect(DisplayPhotoDocumentPromptSchema.parse({ ...prompt, answer, answeredAt: '2026-11-30T03:00:00.000Z' }).answer).toEqual(answer);
    expect(DisplayPhotoDocumentPromptSchema.safeParse({ ...prompt, answer: { ...answer, extra: 1 } }).success).toBe(false);
    expect(DisplayPhotoDocumentPromptSchema.safeParse({ ...prompt, note: 'staff' }).success).toBe(false);
  });
});

describe('SCRUM-1088 — the display’s answers', () => {
  it('has four shapes, each exact', () => {
    expect(action({ action: 'started' }).action).toBe('started');
    expect(action({ action: 'taken', fileId: FILE })).toMatchObject({ fileId: FILE });
    for (const reason of ['none', 'refused', 'not_sent', 'failed']) expect(action({ action: 'unavailable', reason })).toMatchObject({ reason });
    expect(action({ action: 'cancelled' }).action).toBe('cancelled');
    const refused = (value: Record<string, unknown>) =>
      DisplayPhotoActionSchema.safeParse({ requestId: 'request-1', photoId: PHOTO, ...value }).success;
    expect(refused({ action: 'taken' })).toBe(false);
    expect(refused({ action: 'taken', fileId: 'file-1' })).toBe(false);
    expect(refused({ action: 'unavailable', reason: 'busy' })).toBe(false);
    expect(refused({ action: 'started', fileId: FILE })).toBe(false);
    expect(refused({ action: 'retake' })).toBe(false);
    expect(DisplayPhotoAnswerSchema.safeParse({ type: 'photo', actionId: 'a', payload: action({ action: 'cancelled' }) }).success).toBe(true);
    expect(DisplayPhotoAnswerSchema.safeParse({ type: 'consent', actionId: 'a', payload: action({ action: 'cancelled' }) }).success).toBe(false);
  });

  it('must name the request and the photo on screen', () => {
    const started = action({ action: 'started' });
    expect(displayPhotoActionAllowed(prompt, null, started)).toBe(true);
    expect(displayPhotoActionAllowed({ ...prompt, requestId: 'request-2' }, null, started)).toBe(false);
    expect(displayPhotoActionAllowed({ ...prompt, photoId: '0190a1b2-0000-7000-8000-000000000002' }, null, started)).toBe(false);
  });

  it('comes in order: anything first, a final answer after started, nothing after a final one', () => {
    const answers = [
      action({ action: 'started' }), action({ action: 'taken', fileId: FILE }),
      action({ action: 'unavailable', reason: 'refused' }), action({ action: 'cancelled' }),
    ];
    for (const next of answers) {
      expect(displayPhotoActionAllowed(prompt, undefined, next), `first ${next.action}`).toBe(true);
      expect(displayPhotoActionAllowed(prompt, 'started', next), `after started: ${next.action}`).toBe(next.action !== 'started');
      for (const final of ['taken', 'unavailable', 'cancelled'] as const) {
        expect(displayPhotoActionAllowed(prompt, final, next), `after ${final}: ${next.action}`).toBe(false);
      }
    }
    expect(displayPhotoFinal('started')).toBe(false);
    expect(['taken', 'unavailable', 'cancelled'].every((value) => displayPhotoFinal(value as DisplayPhotoAction['action']))).toBe(true);
  });
});

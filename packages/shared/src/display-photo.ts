import { z } from 'zod';

/**
 * SCRUM-1088 — THE TILL ASKS THE CUSTOMER DISPLAY TO TAKE THE GUEST'S PHOTO.
 *
 * The owner's request of 30 November: staff press a button on the till and
 * the paired customer display's camera takes the photo. The till puts a short
 * photo screen on the display through the station's document (a `photo`
 * prompt, published under its lease); the display it names opens its camera,
 * and once the family presses its button counts down and takes the picture
 * (SCRUM-1230), sends it to the platform by the route its
 * own form photo uses (SCRUM-857, `DisplayConsentPhotoUploadSchema`, with the
 * request's `photoId` as the visitor and its `subject` as the slot), and
 * answers the till with lease-free `display.photo` intents. The till collects
 * the picture and saves it through the place's own photo path, exactly as a
 * photo taken with its own camera.
 *
 * Nothing names the guest on the display: the request carries only which
 * kind of photo it is. Only the named display may answer, and only in order:
 * nothing → `started` → one final answer, or nothing → a final answer.
 */

/** Whose photo it is: the child with their parent or guardian, or the person collecting a child. */
export const DISPLAY_PHOTO_SUBJECTS = ['child_with_guardian', 'collector'] as const;
export type DisplayPhotoSubject = (typeof DISPLAY_PHOTO_SUBJECTS)[number];

/**
 * Why the display could not take it: no camera (its own device check found
 * none), the camera was refused, the picture could not be sent, or a camera is
 * there but would not start (busy, interrupted). Only `none` makes the till
 * stop offering that display for a while; `failed` may be tried again.
 */
export const DISPLAY_PHOTO_UNAVAILABLE_REASONS = ['none', 'refused', 'not_sent', 'failed'] as const;
export type DisplayPhotoUnavailableReason = (typeof DISPLAY_PHOTO_UNAVAILABLE_REASONS)[number];

/**
 * The countdown on the display, in seconds. SCRUM-1230 — it runs when the
 * family presses "Take the photo" on the live picture, never by itself.
 */
export const DISPLAY_PHOTO_COUNTDOWN_S = 3;
/** The till waits this long for the display's first answer. */
export const DISPLAY_PHOTO_HEARD_MS = 10_000;
/**
 * Once the display says it is taking the photo, the till waits this long for
 * the picture. SCRUM-1230 — three minutes: the camera waits for the family's
 * press, so they have time to stand together and get ready.
 */
export const DISPLAY_PHOTO_TAKEN_MS = 3 * 60_000;
/** A camera that never goes live on the display in this long (an unanswered permission prompt) is a refusal. */
export const DISPLAY_PHOTO_CAMERA_MAX_MS = 30_000;
/** The till offers a display that said it has no camera again after this long. */
export const DISPLAY_PHOTO_NO_CAMERA_MS = 10 * 60_000;

const requestId = z.string().min(1).max(64);
const photoId = z.string().uuid();

/** The request, as the till publishes it: no name, no visitor details. */
export const DisplayPhotoPromptSchema = z.object({
  kind: z.literal('photo'),
  requestId,
  /** Minted by the till for each press; a retake is a new one. */
  photoId,
  /** The credential id of the one display that takes it. */
  deviceId: z.string().uuid(),
  subject: z.enum(DISPLAY_PHOTO_SUBJECTS),
  countdownSeconds: z.number().int().min(1).max(5),
}).strict();
export type DisplayPhotoPrompt = z.infer<typeof DisplayPhotoPromptSchema>;

const fence = z.object({ requestId, photoId });
export const DisplayPhotoActionSchema = z.discriminatedUnion('action', [
  /** The photo screen is showing on the display. */
  fence.extend({ action: z.literal('started') }).strict(),
  /** The picture is stored on the platform under this file id. */
  fence.extend({ action: z.literal('taken'), fileId: z.string().uuid() }).strict(),
  fence.extend({ action: z.literal('unavailable'), reason: z.enum(DISPLAY_PHOTO_UNAVAILABLE_REASONS) }).strict(),
  /** The family pressed Cancel on the display. */
  fence.extend({ action: z.literal('cancelled') }).strict(),
]);
export type DisplayPhotoAction = z.infer<typeof DisplayPhotoActionSchema>;

export const DisplayPhotoAnswerSchema = z.object({
  type: z.literal('photo'), actionId: requestId, payload: DisplayPhotoActionSchema,
}).strict();
export type DisplayPhotoAnswer = z.infer<typeof DisplayPhotoAnswerSchema>;

/** The box adds the display's answer; a publisher never supplies one. */
export const DisplayPhotoDocumentPromptSchema = DisplayPhotoPromptSchema.extend({
  answer: DisplayPhotoAnswerSchema.optional(),
  answeredAt: z.string().datetime().optional(),
}).strict();
export type DisplayPhotoDocumentPrompt = z.infer<typeof DisplayPhotoDocumentPromptSchema>;

/** An answer that ends the request: the picture, or why there is none. */
export function displayPhotoFinal(action: DisplayPhotoAction['action']): boolean {
  return action !== 'started';
}

/**
 * Whether the display may give this answer to this request now. It must name
 * the request and the photo on screen; with nothing answered yet any answer
 * may come, after `started` only a final one, and after a final one nothing.
 */
export function displayPhotoActionAllowed(
  prompt: Pick<DisplayPhotoPrompt, 'requestId' | 'photoId'>,
  previous: DisplayPhotoAction['action'] | null | undefined,
  action: DisplayPhotoAction,
): boolean {
  if (action.requestId !== prompt.requestId || action.photoId !== prompt.photoId) return false;
  if (!previous) return true;
  return previous === 'started' && displayPhotoFinal(action.action);
}

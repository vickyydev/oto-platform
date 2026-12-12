import { z } from 'zod';
import { ConfirmationTranslationsSchema } from './supervision';

const id = z.string().min(1).max(200);
const requestId = z.string().min(1).max(64);
const guardianName = z.string().trim().max(100);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const age = z.number().int().min(0).max(17);
/** SCRUM-764 — what the family types about each child on their own screen. */
const allergiesMedical = z.string().max(500);
const foodRestrictions = z.string().max(200);
/** SCRUM-863 — where the check-in confirmation goes: the family chooses it on the form, beside the number. */
const contactChannel = z.enum(['whatsapp', 'telegram', 'line']);
/**
 * SCRUM-857 — the three steps of the form on the family's screen, in order:
 * the children, their care, the agreements.
 */
export const CONSENT_FORM_STEPS = ['children', 'care', 'agreements'] as const;
export type ConsentFormStep = (typeof CONSENT_FORM_STEPS)[number];
const formStep = z.enum(CONSENT_FORM_STEPS);

const fieldIndex = z.number().int().min(0).max(1023);
const formView = z.object({
  step: formStep,
  anchor: fieldIndex.nullable(),
  offset: z.number().int().min(-1000).max(1000),
  progress: z.number().int().min(0).max(1000),
  active: fieldIndex.nullable(),
  warnings: z.boolean().optional(),
  reviewItem: z.string().min(1).max(215).optional(),
  popup: z.enum(['age', 'country', 'camera']).optional(),
}).strict();

const promptObject = z.object({
  kind: z.literal('consent'), requestId, visitorId: id,
  slots: z.array(z.object({ id,
    /**
     * SCRUM-764 — the family types each child's name and age on the customer
     * screen, so a slot may be empty until they do: the drop-off and nanny
     * forms are shown from their first step, not once staff have filled them.
     */
    name: z.string().trim().max(100),
    ageYears: age.nullable(),
    requirement: z.enum(['nanny', 'drop_off', 'none']),
    dateOfBirth: isoDate.nullable().optional(),
    allergiesMedical: allergiesMedical.optional(),
    foodRestrictions: foodRestrictions.optional(),
    /**
     * A child from the family's saved profile: their care notes are not put on
     * the public screen (the profile is the record), and the screen says to
     * tell the team if anything has changed.
     */
    saved: z.boolean().optional(),
    /**
     * SCRUM-1020 — THE FAMILY SEES AND UPDATES A SAVED CHILD'S CARE NOTES (the
     * owner's answer of 19 November: a saved child's allergy and medical notes
     * are shown to the parent on the customer display, and the parent may
     * update them there). Sent with `saved` and the notes the till holds
     * (`allergiesMedical`) for a saved child in care. A note that had text is
     * emptied only with the family's plain "no allergies" (`allergiesNone`).
     * Optional: a till from before it keeps the notes off the screen, and a
     * station from before it drops the field, so the display then says "Saved
     * on your profile" as before and sends nothing new.
     */
    careShown: z.boolean().optional(),
    /** SCRUM-1020 — the till holds the family's word that this child has no allergies or medical needs. */
    allergiesNone: z.boolean().optional(),
    /**
     * SCRUM-1020 fix round — the saved child's medical notes (the record's own
     * field beside the allergy line), sent with `careShown` for the family to
     * see and update, and the medical alert staff set, shown, not changed.
     * Optional for the reason above: a till or station from before them shows
     * the allergy line alone.
     */
    medicalNotes: allergiesMedical.optional(),
    medicalAlert: z.boolean().optional(),
    /**
     * SCRUM-1021 — THE FOOD CREDIT ON THE FORM (the owner's answers of 19
     * November). `includedCreditTHB`: the credit this child's ticket puts on
     * their band (Eat & Play), shown as included with no extra charge.
     * `extraCreditTHB`: the extra prepaid food credit the till holds for the
     * child; sent, it asks the family to choose it on their screen, and their
     * choice comes back with the step. Both optional: a till from before them
     * sends neither, and a station from before them drops both, so the
     * display then shows the form as it was and sends nothing new.
     */
    includedCreditTHB: z.number().int().nonnegative().max(1_000_000).optional(),
    extraCreditTHB: z.number().int().nonnegative().max(100_000).optional(),
    /**
     * SCRUM-1054 — THE PARENT'S TICK FOR THE INCLUDED CREDIT (the owner's
     * answer of 19 November, R3): "may order food with the included credit",
     * as the till holds it. Sent for a child whose ticket includes credit and
     * whose form asks the family's extra credit; the form shows the tick while
     * no extra credit is chosen, and the family's tick comes back with the
     * step. Ticked, the child may order at the food counter without a manager.
     * Optional: a till from before it sends none, and a station from before it
     * drops it, so the display then shows the form as it was.
     */
    orderWithIncludedCredit: z.boolean().optional(),
    /**
     * SCRUM-857 — the family takes the child's photo on their own screen (the
     * owner's ruling of 8 November). Sent by a till that takes a photo from
     * the display, only for a child the photo is asked for: `needed` until
     * the till holds one, `taken` once it does (from the display or from
     * staff). Absent from an older till's form, and dropped by a station from
     * before this field, so the display then shows the form as it was — the
     * photo is taken at reception — and never sends a photo the station or
     * the till could not take.
     */
    photo: z.enum(['needed', 'taken']).optional(),
  })).min(1).max(50),
  guardianName, consentRequired: z.boolean(), consentAcknowledged: z.boolean(),
  confirmations: z.array(z.object({ id, translations: ConfirmationTranslationsSchema.optional(), text: z.string().min(1).max(1_000),
    required: z.boolean(), acknowledged: z.boolean() })).max(50),
  /**
   * SCRUM-863 — the parent's number and channel as the till holds them: the
   * ones given on the first screen to begin with. The form shows both for the
   * family to confirm or change, as the prototype's form does. A till that
   * sends the channel is one that takes both back from a filled step; a form
   * published without it (an older till, or a station that does not know the
   * field yet) is shown as before, the number fixed once one was given.
   */
  guardianPhone: z.string().max(32).optional(),
  guardianLineId: z.string().max(100).optional(),
  guardianKnown: z.boolean().optional(),
  contactChannel: contactChannel.optional(),
  /**
   * SCRUM-857 — whether the family has confirmed that this number is the one
   * for the chosen channel (the owner's ruling of 8 November). Sent by a till
   * that asks for it, as `false` until the family ticks it and `true` after;
   * a form that shows it takes the tick back with every step. Absent from an
   * older till's form, and dropped by a station from before this field, so a
   * form without it is shown as it was and asks for nothing. Deliberately NOT
   * part of `canContinue`: that cross-check is older than this field, and a
   * station that does not know it would refuse a form whose `canContinue`
   * waited on it. The tick gates `done` instead (`consentActionAllowed`).
   *
   * SCRUM-1018 — the counter till no longer sends it (the number is shown,
   * not asked: `phoneFixed`); kept for a till or station from before.
   */
  contactConfirmed: z.boolean().optional(),
  /**
   * SCRUM-1018 — THE NUMBER IS SHOWN, NOT ASKED (the owner's answer of 19
   * November, replacing the tick of SCRUM-863): the form shows the number
   * filled in, the family may still choose the app beside it, and only staff
   * change the number, on the till. A till that sends this takes no number
   * back from the family's steps. Absent from an older till's form, and
   * dropped by a station from before this field, so the display then shows
   * the form as it was.
   */
  phoneFixed: z.boolean().optional(),
  /**
   * SCRUM-1018 — the parent's name comes from the family's profile: shown,
   * not asked; staff correct it on the till. Optional for the reason above.
   */
  guardianFixed: z.boolean().optional(),
  /**
   * SCRUM-1018 — a returning family whose children are all on their saved
   * profile: the form is the agreements alone, with the children listed
   * above them (the owner's answer: a returning family is asked only the
   * three agreement ticks). Optional for the reason above: a display or
   * station from before it shows the three steps as before.
   */
  agreementsOnly: z.boolean().optional(),
  returningReview: z.boolean().optional(),
  /**
   * SCRUM-1053 — every photo the form still needs is one staff are deciding
   * on the till (a returning child's last photo, "Still matches" or "Take a
   * new one"): the family is not asked for it, so their screen's "still
   * needed" line does not name a photo meanwhile. Sent only then. Optional:
   * a till or station from before it leaves the line as it was.
   */
  photoWithStaff: z.literal(true).optional(),
  /**
   * SCRUM-857 — the step the family is on, as the till last heard it from
   * their screen (the owner's ruling of 12 November: staff watch the form as
   * it is filled). Sent by a till that follows the family's step: a form that
   * sees it opens on that step (a display that re-paired mid-form comes back
   * where the family was) and sends its step with every `fill`. Absent from an
   * older till's form, and dropped by a station from before this field, so a
   * form without it sends no step and an older station's strict reading of
   * the `fill` is never tripped.
   */
  familyStep: formStep.optional(),
  familyView: formView.nullable().optional(),
  /**
   * SCRUM-857 — the family's Done moves the sale on by itself (the owner's
   * ruling of 8 November: no staff confirmation once every check passes).
   * `finishing` is sent on the finished form while the till writes the
   * registration and moves to what follows, so the family's screen says so
   * instead of asking them to wait for the team. `notSaved` is sent on the
   * form again when that write was refused or could not be made (a form that
   * changed meanwhile, a child already registered, the connection): the
   * family's screen says the team is checking it with them. Both optional and
   * additive: an older till never sends them, and a station or display from
   * before them reads the form as it always did (the till still moves on).
   */
  finishing: z.boolean().optional(),
  notSaved: z.boolean().optional(),
  /**
   * SCRUM-943 — the till wants to hear when the family's screen cannot take
   * the photo it asks for: it has no camera, or the camera was refused. Sent
   * by a till that tells staff so (the photo is then taken at the till); a
   * form that sees it says which with its `fill` (`camera`). Absent from an
   * older till's form, and dropped by a station from before this field, so a
   * form without it sends nothing new and an older station's strict reading
   * of the `fill` is never tripped.
   */
  reportsCamera: z.boolean().optional(),
  /** What the drop-off service and a nanny cost, from the till's own drop-off pricing, for the requirement notes. */
  fees: z.object({ nannyHourlyTHB: z.number().nonnegative(), dropOffFeeTHB: z.number().nonnegative() }).optional(),
  /** Reception has received this visitor's request on this station. */
  helpPending: z.boolean().optional(),
  staffReady: z.boolean(), canContinue: z.boolean(), completed: z.boolean(),
});

/** Every child named and aged — the form cannot be finished before. */
export function consentSlotsComplete(slots: readonly { name: string; ageYears: number | null }[]): boolean {
  return slots.every(slot => slot.name.trim().length > 0 && slot.ageYears !== null);
}

function validatePrompt(value: z.infer<typeof promptObject>, ctx: z.RefinementCtx): void {
  if (new Set(value.slots.map(slot => slot.id)).size !== value.slots.length
    || new Set(value.confirmations.map(item => item.id)).size !== value.confirmations.length) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Consent rows must have distinct identities' });
  }
  if (!value.consentRequired && value.slots.some(slot => slot.requirement !== 'none')) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['consentRequired'], message: 'Supervised children require guardian consent' });
  }
  const ready = value.staffReady && consentSlotsComplete(value.slots)
    && (!value.consentRequired || !!value.guardianName && value.consentAcknowledged)
    && value.confirmations.every(item => !item.required || item.acknowledged);
  if (value.canContinue !== ready || value.completed && !ready) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['canContinue'], message: 'Consent completion requires the current acknowledgements and staff readiness' });
  }
  // SCRUM-857 — a form the till asks the number confirmation on is never
  // finished without it.
  if (value.completed && value.contactConfirmed === false) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['contactConfirmed'], message: 'Consent completion requires the messaging number to be confirmed' });
  }
  // SCRUM-857 — only a finished form is being saved, and only an unfinished
  // one says its last Done was not saved.
  if (value.finishing && !value.completed) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['finishing'], message: 'Only a finished form can be saving' });
  }
  if (value.notSaved && value.completed) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['notSaved'], message: 'A form whose Done was not saved is open again' });
  }
}

/**
 * The drop-off and nanny forms as the customer screen shows them: each child's
 * name, age and care notes as the family fills them in (SCRUM-764), the
 * guardian's name, their number and channel to confirm (SCRUM-863), the
 * consent and the confirmations. The child's photo, the food choice, waivers
 * and every policy decision stay at the till.
 */
export const ConsentPromptSchema = promptObject.superRefine(validatePrompt);
export type ConsentPrompt = z.infer<typeof ConsentPromptSchema>;

const fence = z.object({ requestId, visitorId: id });
const acknowledgedConfirmationIds = z.array(id).max(50).refine(value => new Set(value).size === value.length);
/** SCRUM-764 — one child as the family filled them in. */
const FilledSlotSchema = z.object({
  id, name: z.string().trim().max(100), dateOfBirth: isoDate.nullable(), ageYears: age.nullable(),
  allergiesMedical, foodRestrictions,
  /**
   * SCRUM-1020 — the family ticked that this saved child has no allergies or
   * medical needs, emptying a note that had text. Sent only for a child whose
   * prompt carries `careShown`, so a station from before it never sees one.
   */
  allergiesNone: z.literal(true).optional(),
  /** SCRUM-1020 fix round — the saved child's medical notes as the family left them; only where the prompt sent them. */
  medicalNotes: allergiesMedical.optional(),
  /**
   * SCRUM-1021 — the extra prepaid food credit the family chose for this
   * child, in whole baht (0 for none). Sent only for a child whose prompt
   * carries `extraCreditTHB`, so a station from before it never sees one.
   */
  extraCreditTHB: z.number().int().nonnegative().max(100_000).optional(),
  /**
   * SCRUM-1054 — the family's tick: may order food with the included credit.
   * Sent only for a child whose prompt carries `orderWithIncludedCredit`, so a
   * station from before it never sees one.
   */
  orderWithIncludedCredit: z.boolean().optional(),
}).strict();
export type FilledConsentSlot = z.infer<typeof FilledSlotSchema>;

export const ConsentActionSchema = z.discriminatedUnion('action', [
  fence.extend({ action: z.literal('acknowledge'), guardianName, consentAcknowledged: z.boolean(),
    acknowledgedConfirmationIds }).strict(),
  /**
   * SCRUM-764 — a step of the form, as the family filled it: the children, the
   * guardian's name, their number and channel, and the ticks, which are theirs
   * alone to give. The till takes each step in as it arrives, so reception
   * follows the form and can help with it.
   *
   * SCRUM-863 — the number and the channel travel with every step from a form
   * that shows them (see the prompt above), so what the family confirmed or
   * changed is what the registration keeps. Both stay optional: an older
   * display sends a number only when none was given at the start, and never a
   * channel, and its steps are taken as they always were.
   *
   * SCRUM-857 — `contactConfirmed` travels with every step from a form whose
   * prompt carried it: the family's tick that this number is the one for the
   * chosen channel, cleared on their screen when either changes. Optional
   * for the same reason as the two above.
   */
  fence.extend({ action: z.literal('fill'), slots: z.array(FilledSlotSchema).max(50)
    .refine(value => new Set(value.map(slot => slot.id)).size === value.length),
  guardianName, guardianLineId: z.string().max(100).optional(), guardianPhone: z.string().trim().max(32).optional(), contactChannel: contactChannel.optional(),
  contactConfirmed: z.boolean().optional(),
  /**
   * SCRUM-857 — the step the family is on, from a form whose prompt carried
   * `familyStep`; optional for the same reason as the fields above. A `fill`
   * now travels as the family types (debounced), not only when a step is
   * finished, so staff watch the form live; a step change alone sends one.
   */
  step: formStep.optional(),
  view: formView.optional(),
  /**
   * SCRUM-943 — the family's screen cannot take the photo: it has no camera
   * (`none`), or the camera was refused (`refused`). Sent only on a form whose
   * prompt carried `reportsCamera`, for the reason above.
   */
  camera: z.enum(['none', 'refused']).optional(),
  consentAcknowledged: z.boolean(), acknowledgedConfirmationIds }).strict(),
  fence.extend({ action: z.literal('view'), view: formView }).strict(),
  fence.extend({ action: z.literal('done') }).strict(),
  fence.extend({ action: z.literal('staff_help') }).strict(),
  /**
   * SCRUM-857 — the family took a child's photo on their screen: the picture
   * went to the platform first (`POST /display/consent-photos`, the display's
   * own credential, refused unless the form on its station asks for that
   * photo), and this names the stored file for the till to collect. Sent only
   * for a slot whose prompt carries `photo`, so a station or till from
   * before it never receives one.
   */
  fence.extend({ action: z.literal('photo'), slotId: id, fileId: z.string().uuid() }).strict(),
]);
export type ConsentAction = z.infer<typeof ConsentActionSchema>;

/** Only declared visitor acknowledgements can cross the public handoff. */
export function consentActionAllowed(prompt: ConsentPrompt, action: ConsentAction): boolean {
  if (action.requestId !== prompt.requestId || action.visitorId !== prompt.visitorId || prompt.completed) return false;
  // SCRUM-857 — a till that asks the family to confirm their messaging number
  // takes no `done` before they have (`contactConfirmed` is `false` until then).
  if (action.action === 'view') return prompt.familyView !== undefined && action.view.step === prompt.familyStep;
  if (action.action === 'done') return prompt.canContinue && prompt.contactConfirmed !== false;
  // SCRUM-857 — a photo only for a child whose form asks the display for one.
  if (action.action === 'photo') return prompt.slots.some(slot => slot.id === action.slotId && slot.photo !== undefined);
  if (action.action === 'acknowledge' || action.action === 'fill') {
    if (action.consentAcknowledged && !action.guardianName.trim() && (action.action === 'fill' || prompt.consentRequired)) {
      return false;
    }
    if (action.action === 'fill' && action.guardianLineId !== undefined && prompt.guardianLineId === undefined) return false;
    if (action.action === 'fill' && action.view && (prompt.familyView === undefined || action.view.step !== action.step)) return false;
    if (action.action === 'fill' && !action.slots.every(slot => prompt.slots.some(item => item.id === slot.id))) return false;
    // SCRUM-1020 — "no allergies" only for a saved child whose care notes the form shows.
    if (action.action === 'fill' && !action.slots.every(slot => !slot.allergiesNone
      || prompt.slots.some(item => item.id === slot.id && item.saved === true && item.careShown === true))) return false;
    // SCRUM-1020 fix round — medical notes likewise, only where the form sent them.
    if (action.action === 'fill' && !action.slots.every(slot => slot.medicalNotes === undefined
      || prompt.slots.some(item => item.id === slot.id && (!item.saved || item.careShown === true) && item.medicalNotes !== undefined))) return false;
    // SCRUM-1021 — extra food credit only for a child whose form asks the family to choose it.
    if (action.action === 'fill' && !action.slots.every(slot => slot.extraCreditTHB === undefined
      || prompt.slots.some(item => item.id === slot.id && item.extraCreditTHB !== undefined))) return false;
    // SCRUM-1054 — the included-credit tick only for a child whose form asks it.
    if (action.action === 'fill' && !action.slots.every(slot => slot.orderWithIncludedCredit === undefined
      || prompt.slots.some(item => item.id === slot.id && item.orderWithIncludedCredit !== undefined))) return false;
    return action.acknowledgedConfirmationIds.every(id => prompt.confirmations.some(item => item.id === id));
  }
  return true;
}

export const ConsentAnswerSchema = z.object({ type: z.literal('consent'), actionId: requestId, payload: ConsentActionSchema });
export type ConsentAnswer = z.infer<typeof ConsentAnswerSchema>;
export const ConsentDocumentPromptSchema = promptObject.extend({
  answer: ConsentAnswerSchema.optional(), answeredAt: z.string().datetime().optional(),
}).superRefine(validatePrompt);

/**
 * SCRUM-857 — THE FAMILY'S PHOTO OF A CHILD, FROM THE PAIRED DISPLAY.
 *
 * The display downscales the picture before it sends it (the longest edge at
 * most `DISPLAY_CONSENT_PHOTO_EDGE` pixels), so a real photo is a few tens of
 * kilobytes; the cap refuses anything that is not one. `id` is minted on the
 * display for each picture taken, so a resend through a dropped connection
 * is the same file and is stored once. The form it belongs to is named by
 * the visitor and the child's slot: the platform takes it only while the
 * form on the display's own station asks for that photo.
 */
export const DISPLAY_CONSENT_PHOTO_EDGE = 720;
export const DISPLAY_CONSENT_PHOTO_MAX_BYTES = 512 * 1024;
export const DISPLAY_CONSENT_PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const DisplayConsentPhotoUploadSchema = z.object({
  id: z.string().uuid(),
  visitorId: id,
  slotId: id,
  contentType: z.enum(DISPLAY_CONSENT_PHOTO_TYPES),
  data: z.string().min(4).max(Math.ceil(DISPLAY_CONSENT_PHOTO_MAX_BYTES / 3) * 4)
    .regex(/^[A-Za-z0-9+/]+={0,2}$/, 'The photo must be base64'),
}).strict();
export type DisplayConsentPhotoUpload = z.infer<typeof DisplayConsentPhotoUploadSchema>;

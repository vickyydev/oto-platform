import { confirmationText } from '@/i18n/confirmationText';
import { PairedSavedPhoto } from './GuestPhotoChoice';
import { dropoffDigitCount } from '@oto/shared';
import { formatStoredPhone, parseInternationalPhone } from '@/lib/phoneUtils';
import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { CONSENT_FORM_STEPS, DISPLAY_CONSENT_PHOTO_EDGE, DISPLAY_PHOTO_COUNTDOWN_S, type ConsentAction, type ConsentFormStep, type ConsentPrompt, type FilledConsentSlot } from '@oto/shared';
import { ClipboardCheck, Baby, HeartPulse, Camera, Phone, Wallet, Minus, Plus } from 'lucide-react';
import { CameraCapture } from '@/components/shared/CameraCapture';
import { surfaceThemeOf } from '@/components/shared/ChildDobPicker';
import { ConsentCheckbox } from './ConsentCheckbox';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { dropoffText } from './dropoffWords';
import wordmark from './dropoff-wordmark.png';
import familyArt from './dropoff-family.svg';
import './dropoff.css';
import { LanguageSwitcher } from '@/components/shared/LanguageSwitcher';
import { ChannelSelector, PhoneInput } from '@/components/shared/PhoneInput';
import { useConsentViewport } from './useConsentViewport';
import { TouchText } from './TouchText';
import { DropoffField } from './DropoffField';
import { DISPLAY_TOUCH } from './consentFormLayout';
import { useLanguage } from '@/i18n/LanguageContext';
import { consentFormPhone, consentPhoneShown, messagingPhoneProblem } from '@/lib/consentForm';
import { clearConsentDraft, keepConsentDraft, readConsentDraft } from '@/lib/consentDraftStore';
import { consentMissing, photoWithTeamLine } from '@/lib/consentFinish';
import { CHANNEL_LABEL } from '@/lib/contactChannel';
import type { DisplayPhotoForm } from '@/api/consentPhoto';
import { MirrorChildPhoto, useCameraPresence } from './DisplayChildPhoto';
import { kioskFlags } from '@/lib/kioskFlags';
import { cn } from '@/lib/utils';

/**
 * SCRUM-764 — THE DROP-OFF AND NANNY FORMS ON THE CUSTOMER SCREEN.
 *
 * Agreed with the park as the original design (Mariia, 30 October; Tony, 4
 * November): the family fills the form on their own screen, in their language,
 * and the till follows it so reception can help. Three steps — the children
 * (name and age, with what each one needs and what it costs), their care notes,
 * and the agreements — each sent to the till as it is finished (`fill`), where
 * the staff gate and "Edit details" show it. Staff may type a child's
 * details on the till when the family asks; those arrive here too, without
 * overwriting anything the family is still typing. The agreement ticks are the
 * family's alone: only this screen gives them.
 *
 * What stays at the till: the photo of child and guardian, the food choice
 * (money), waivers and every policy decision. A child from the family's saved
 * profile keeps their care notes off this public screen.
 *
 * SCRUM-863 — the parent's block asks for the WhatsApp, LINE or Telegram
 * number as the prototype's form does (components/till/ConsentCapture.tsx):
 * it starts from the number and channel given on the first screen, the family
 * confirms or changes them, and both go to the till with every step. Asking
 * the number once (SCRUM-762) is the ordinary sale's rule, not this form's.
 *
 * SCRUM-857 — the family must explicitly confirm that the number is the one
 * for the chosen channel (the owner's ruling of 8 November): a tick-box line
 * under the number that names the channel, cleared when the number or the
 * channel changes, carried to the till with every step, and required before
 * Done. Shown only on a form whose till asks for it (`contactConfirmed` in
 * the prompt): a till from before the tick, or a station between that drops
 * the field, gets a form that asks for nothing and sends nothing new.
 *
 * SCRUM-857 — STAFF WATCH THE FORM AS IT IS FILLED (the owner's ruling of 12
 * November, Tom's point: the form opened and staff just kept waiting). The
 * family's entries travel to the till as they type, not only when a step is
 * finished: a `fill` goes a few hundred milliseconds after they stop typing
 * (at the latest every second while they keep typing), at once for a choice
 * (a tick, the age, the channel, a step), and at once when a box loses focus.
 * One answer is out at a time, and the form never locks for a `fill`: the
 * family keeps typing while the till takes the last one, and what they typed
 * since goes next. The step they are on goes with it (`step`, on a form whose
 * till follows it: `familyStep` in the prompt), so the till's copy of this
 * same form (`mirror`) opens on that step for staff, read-only, and a display
 * that re-pairs mid-form comes back to it with everything the till holds.
 *
 * WHO WINS A FIELD (`mergeConsentDraft`). The station and the till take a
 * `fill` only for the copy of the form it was based on (its request id), so a
 * family fill based on an older copy is never laid over a newer staff edit.
 * When the till's newer copy arrives, each field is settled on its own: the
 * till's value where the family has not changed the field; the family's where
 * the till still holds the value it had, or any value this screen sent on
 * that copy (their newer typing goes next, and an older fill of theirs that
 * the station took late never pulls their text back); and the till's where it
 * changed the field to something else meanwhile. The last change the station
 * accepted wins, so typing that had not reached the till before staff changed
 * the same field gives way to staff's, which the family then sees.
 *
 * SCRUM-857 — the family takes each child's photo here, with the camera
 * button the till's own customer half has (the owner's ruling of 8
 * November). Shown for a child the till marks `photo` (needed or taken) on a
 * screen that can send it (`sendPhoto`); the picture goes to the platform
 * for this form and child, then a `photo` answer names it to the till. With
 * no camera, a refused camera or no mark (an older till or station), the
 * screen says reception will take the photo, and staff take it on the till.
 *
 * SCRUM-857 / SCRUM-875 — the family's Done moves the sale on by itself (no
 * staff confirmation): while the till writes the registration the finished
 * form says so (`finishing`), and if the write could not be made the form
 * opens again and says the team will check it with them (`notSaved`). Until
 * Done can be pressed, a short line under the agreements says what is still
 * missing: each child's details, the name and consent, the confirmations, the
 * number confirmation, a photo of each child.
 *
 * SCRUM-1018 — A RETURNING FAMILY IN THREE STEPS (the owner's answers of 19
 * November). The number is shown, not asked (`phoneFixed`, replacing the
 * tick above): filled in, with the app still to choose, and only staff change
 * it on the till. The parent's name from the family's profile is shown, not
 * asked (`guardianFixed`). A returning family whose children are all on their
 * saved profile is asked only the agreements (`agreementsOnly`): one step,
 * the children listed above the agreement ticks, with a camera only for a
 * child the till still asks the photo of (staff compare the last visit's
 * photo on the till). A form without these fields is the form as it was.
 *
 * SCRUM-1020 — the family sees a saved child's allergy and medical notes and
 * may update them (the owner's answer of 19 November), on a child the till
 * marks `careShown`: in the care step, and on the child's card of the
 * agreements-only form. An emptied note needs their tick that there is none
 * (`carePending`); the till shows the cashier each change. A form without the
 * mark (an older till or station) says "Saved on your profile" as before.
 */

function FormText({ value, onChange, ...props }: React.ComponentProps<typeof TouchText>) {
  return <DropoffField value={value} onChange={onChange}>{(text, change) =>
    <TouchText {...props} value={text} onChange={change} />}</DropoffField>;
}

interface ChildDraft {
  name: string;
  dateOfBirth: string | null;
  ageYears: number | null;
  allergiesMedical: string;
  foodRestrictions: string;
  /** SCRUM-1020 — a saved child whose care notes the form shows: the family's tick that there are none. */
  allergiesNone?: boolean;
  /** SCRUM-1020 fix round — that child's medical notes, where the till sent them. */
  medicalNotes?: string;
  /** SCRUM-1021 — the extra prepaid food credit the family chose, in baht, where the form asks them. */
  extraCreditTHB?: number;
  /** SCRUM-1054 — the family's tick: may order food with the included credit, where the form asks it. */
  orderWithIncludedCredit?: boolean;
}

/** SCRUM-1021 — one press of the extra food credit's − or +, in baht: the step of the till's own credit box. */
export const EXTRA_CREDIT_STEP_THB = 50;
const EXTRA_CREDIT_MAX_THB = 100_000;

type PromptSlot = ConsentPrompt['slots'][number];

/**
 * SCRUM-1020 — A SAVED CHILD'S CARE NOTES, SHOWN TO THE FAMILY TO UPDATE (the
 * owner's answer of 19 November). The till marks each saved child in care
 * whose allergy and medical notes the family may see (`careShown`) and sends
 * the note it holds. The family may change it; an emptied box replaces a note
 * that had text only once they tick that the child has no allergies or
 * medical needs. Until then the box stands empty on their screen, the till
 * keeps the note (this screen sends it the till's note) and Done waits.
 */
const careShown = (slot: PromptSlot): boolean => slot.saved === true && slot.careShown === true;
/** SCRUM-1020 fix round — the medical notes box, emptied where the till holds a note. */
const medicalEmptied = (slot: PromptSlot, child: Pick<ChildDraft, 'medicalNotes'>): boolean =>
  child.medicalNotes !== undefined && !child.medicalNotes.trim() && !!(slot.medicalNotes ?? '').trim();
/**
 * A box is empty where the till holds a note (the allergy line, or the
 * medical notes), or the till holds the family's "none": the tick is asked.
 */
export const careNeedsTick = (slot: PromptSlot, child: Pick<ChildDraft, 'allergiesMedical' | 'medicalNotes'>): boolean =>
  careShown(slot) && ((!child.allergiesMedical.trim() && (!!(slot.allergiesMedical ?? '').trim() || slot.allergiesNone === true))
    || (child.medicalNotes !== undefined && !child.medicalNotes.trim()
      && (!!(slot.medicalNotes ?? '').trim() || slot.allergiesNone === true)));
/** Emptied without the tick: the note is kept, and Done waits. */
export const carePending = (slot: PromptSlot, child: Pick<ChildDraft, 'allergiesMedical' | 'allergiesNone' | 'medicalNotes'>): boolean =>
  careNeedsTick(slot, child) && child.allergiesNone !== true;
interface FormDraft {
  guardianLineId?: string;
  slots: Record<string, ChildDraft>;
  guardianName: string;
  guardianPhone: string;
  /** SCRUM-863 — absent on a form whose till does not take the number and channel back. */
  contactChannel?: NonNullable<ConsentPrompt['contactChannel']>;
  /** SCRUM-857 — the family's tick that the number is the one for the channel; absent on a form whose till does not ask. */
  contactConfirmed?: boolean;
  consentAcknowledged: boolean;
  confirmations: string[];
}

function draftOf(prompt: ConsentPrompt): FormDraft {
  return {
    slots: Object.fromEntries(prompt.slots.map((slot) => [slot.id, {
      name: slot.name, dateOfBirth: slot.dateOfBirth ?? null, ageYears: slot.ageYears,
      allergiesMedical: slot.allergiesMedical ?? '', foodRestrictions: slot.foodRestrictions ?? '',
      ...(careShown(slot) ? { allergiesNone: slot.allergiesNone === true } : {}),
      ...((!slot.saved || careShown(slot)) && slot.medicalNotes !== undefined ? { medicalNotes: slot.medicalNotes } : {}),
      ...(slot.extraCreditTHB !== undefined ? { extraCreditTHB: slot.extraCreditTHB } : {}),
      ...(slot.orderWithIncludedCredit !== undefined ? { orderWithIncludedCredit: slot.orderWithIncludedCredit } : {}),
    }])),
    guardianName: prompt.guardianName,
    guardianPhone: prompt.guardianPhone ?? '',
    ...(prompt.guardianLineId !== undefined ? { guardianLineId: prompt.guardianLineId } : {}),
    ...(prompt.contactChannel ? { contactChannel: prompt.contactChannel } : {}),
    ...(prompt.contactConfirmed !== undefined ? { contactConfirmed: prompt.contactConfirmed } : {}),
    consentAcknowledged: prompt.consentAcknowledged,
    confirmations: prompt.confirmations.filter((item) => item.acknowledged).map((item) => item.id),
  };
}

/**
 * SCRUM-1020 — the draft on this screen with any place the till's copy has
 * and the draft has not yet (a child reception added in "Edit details"),
 * as the till holds it; the draft itself when there is none.
 */
function withArrivedPlaces(local: FormDraft, prompt: ConsentPrompt): FormDraft {
  if (prompt.slots.every((slot) => !!local.slots[slot.id])) return local;
  return { ...local, slots: { ...draftOf(prompt).slots, ...local.slots } };
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
const isText = (value: unknown): value is string => typeof value === 'string';
/** SCRUM-874 — a draft read back from this tab's storage is checked before it is used. */
function isFormDraft(value: unknown): value is FormDraft {
  if (!value || typeof value !== 'object') return false;
  const form = value as Record<string, unknown>;
  const slots = form.slots;
  return !!slots && typeof slots === 'object' && Object.values(slots as Record<string, unknown>).every((entry) => {
    const child = entry as Record<string, unknown> | null;
    return !!child && typeof child === 'object' && isText(child.name) && (child.dateOfBirth === null || isText(child.dateOfBirth))
      && (child.ageYears === null || typeof child.ageYears === 'number') && isText(child.allergiesMedical) && isText(child.foodRestrictions)
      && (child.allergiesNone === undefined || typeof child.allergiesNone === 'boolean')
      && (child.medicalNotes === undefined || isText(child.medicalNotes))
      && (child.extraCreditTHB === undefined || (typeof child.extraCreditTHB === 'number' && Number.isInteger(child.extraCreditTHB)))
      && (child.orderWithIncludedCredit === undefined || typeof child.orderWithIncludedCredit === 'boolean');
  }) && isText(form.guardianName) && isText(form.guardianPhone)
    && (form.guardianLineId === undefined || isText(form.guardianLineId))
    && (form.contactChannel === undefined || form.contactChannel === 'whatsapp' || form.contactChannel === 'telegram' || form.contactChannel === 'line')
    && (form.contactConfirmed === undefined || typeof form.contactConfirmed === 'boolean')
    && typeof form.consentAcknowledged === 'boolean' && Array.isArray(form.confirmations) && form.confirmations.every(isText);
}
/**
 * The form as it is sent and as the till keeps it (`fillOf` below sends
 * exactly this), so what the family typed and the till's copy of it read as
 * the same form: a name with a space still being typed after it, a number
 * typed with its leading zero, a tick the till cannot take yet.
 */
const trimmed = (draft: FormDraft): FormDraft => ({
  ...draft,
  guardianName: draft.guardianName.trim().slice(0, 100),
  // The number as it is sent and as the till keeps it, so a number typed with
  // its leading zero is the same one once the till's copy comes back.
  guardianPhone: consentFormPhone(draft.guardianPhone),
  ...(draft.contactConfirmed !== undefined
    ? { contactConfirmed: draft.contactConfirmed && messagingPhoneProblem(draft.guardianPhone) === null } : {}),
  // A tick without a name is not one the till can take (`fillOf`).
  consentAcknowledged: draft.consentAcknowledged && !!draft.guardianName.trim(),
  confirmations: [...draft.confirmations].sort(),
  slots: Object.fromEntries(Object.entries(draft.slots).map(([id, child]) => [id, { ...child,
    name: child.name.trim().slice(0, 100), allergiesMedical: child.allergiesMedical.slice(0, 500),
    ...(child.medicalNotes !== undefined ? { medicalNotes: (child.medicalNotes ?? '').slice(0, 500) } : {}),
    foodRestrictions: child.foodRestrictions.slice(0, 200) }])),
});

/**
 * The till's newer copy of the form (`next`), laid over what is on this
 * screen (`local`), field by field. `base` is the copy the family last had;
 * `sent` is every form this screen sent on that copy (`trimmed`), oldest
 * first: `next` is the till's answer to one of them (whichever the station
 * took first; a lost reply retried, or one the station still held, may be an
 * older one than the last), or to a staff edit.
 *
 * - The family has not changed the field: the till's value (staff helping, or
 *   the family's own entry coming back).
 * - The till holds a value this screen sent on that copy, or still holds the
 *   value it had: the family's, so what they typed since stays on their
 *   screen and goes next — never a flicker back to their own older text.
 * - The till changed it to something else (staff on the till): the till's. The
 *   station took that change first; the family's typing in that field, not yet
 *   at the till, was done before they could see it, and gives way.
 * - The family's number tick is never settled apart from the number and the
 *   channel it confirms: where the till's number or channel wins, so does the
 *   till's tick (which staff's change cleared).
 */
export function mergeConsentDraft(local: FormDraft, base: FormDraft, next: FormDraft,
  sent: FormDraft | readonly FormDraft[] = []): FormDraft {
  const history: readonly FormDraft[] = Array.isArray(sent) ? sent : [sent as FormDraft];
  const pick = <T,>(mine: T, was: T, theirs: T, sentValues: readonly (T | undefined)[], eq: (a: T, b: T) => boolean = same): T => {
    if (eq(mine, theirs)) return mine;
    if (sentValues.some((value) => value !== undefined && eq(theirs, value))) return mine;
    return eq(theirs, was) ? mine : theirs;
  };
  // A name is the same name with a space still being typed after it.
  const text = (a: string, b: string) => a.trim() === b.trim();
  const slots: Record<string, ChildDraft> = {};
  for (const [id, theirs] of Object.entries(next.slots)) {
    const mine = local.slots[id];
    const was = base.slots[id];
    const gone = history.map((form) => form.slots[id]);
    if (!mine || !was) { slots[id] = theirs; continue; }
    slots[id] = {
      name: pick(mine.name, was.name, theirs.name, gone.map((child) => child?.name), text),
      // The date and the age move together: one picker sets both.
      ...pick({ dateOfBirth: mine.dateOfBirth, ageYears: mine.ageYears }, { dateOfBirth: was.dateOfBirth, ageYears: was.ageYears },
        { dateOfBirth: theirs.dateOfBirth, ageYears: theirs.ageYears },
        gone.map((child) => child ? { dateOfBirth: child.dateOfBirth, ageYears: child.ageYears } : undefined)),
      allergiesMedical: pick(mine.allergiesMedical, was.allergiesMedical, theirs.allergiesMedical, gone.map((child) => child?.allergiesMedical)),
      foodRestrictions: pick(mine.foodRestrictions, was.foodRestrictions, theirs.foodRestrictions, gone.map((child) => child?.foodRestrictions)),
      // SCRUM-1020 — the family's "no allergies", on a child whose care notes the till shows.
      ...(theirs.allergiesNone !== undefined ? { allergiesNone: pick(mine.allergiesNone === true, was.allergiesNone === true,
        theirs.allergiesNone, gone.map((child) => child?.allergiesNone === undefined ? undefined : child.allergiesNone)) } : {}),
      // SCRUM-1020 fix round — the medical notes, on a child whose form shows them.
      ...(theirs.medicalNotes !== undefined ? { medicalNotes: pick(mine.medicalNotes ?? '', was.medicalNotes ?? '',
        theirs.medicalNotes, gone.map((child) => child?.medicalNotes)) } : {}),
      // SCRUM-1021 — the family's extra food credit, on a child whose form asks them.
      ...(theirs.extraCreditTHB !== undefined ? { extraCreditTHB: pick(mine.extraCreditTHB ?? 0, was.extraCreditTHB ?? 0,
        theirs.extraCreditTHB, gone.map((child) => child?.extraCreditTHB)) } : {}),
      // SCRUM-1054 — the family's included-credit tick, on a child whose form asks it.
      ...(theirs.orderWithIncludedCredit !== undefined ? { orderWithIncludedCredit: pick(mine.orderWithIncludedCredit === true,
        was.orderWithIncludedCredit === true, theirs.orderWithIncludedCredit, gone.map((child) => child?.orderWithIncludedCredit)) } : {}),
    };
  }
  // SCRUM-863 — a number is the same number typed with its leading zero or
  // in its stored form.
  const number = (a: string, b: string) => consentFormPhone(a) === consentFormPhone(b);
  const sorted = (ids: string[]) => [...ids].sort();
  const all = <K extends keyof FormDraft>(key: K) => history.map((form) => form[key]);
  const guardianPhone = pick(local.guardianPhone, base.guardianPhone, next.guardianPhone, all('guardianPhone'), number);
  const contactChannel = next.contactChannel
    ? pick(local.contactChannel, base.contactChannel, next.contactChannel, all('contactChannel')) : undefined;
  // SCRUM-857 — the family's tick confirms the number and channel on their
  // own screen, so it is settled with them, never apart: where the till's
  // number or channel wins (staff changed it on the till), the tick is the
  // till's too, which that change cleared. The family's tick is never kept
  // for a number or channel they did not confirm.
  const contactMoved = !number(guardianPhone, local.guardianPhone)
    || (contactChannel !== undefined && contactChannel !== local.contactChannel);
  return {
    slots,
    guardianName: pick(local.guardianName, base.guardianName, next.guardianName, all('guardianName'), text),
    guardianPhone,
    ...(next.guardianLineId !== undefined ? { guardianLineId: pick(local.guardianLineId ?? '', base.guardianLineId ?? '',
      next.guardianLineId, all('guardianLineId')) } : {}),
    ...(contactChannel ? { contactChannel } : {}),
    ...(next.contactConfirmed !== undefined
      ? { contactConfirmed: contactMoved ? next.contactConfirmed
        : pick(local.contactConfirmed, base.contactConfirmed, next.contactConfirmed, all('contactConfirmed')) } : {}),
    consentAcknowledged: pick(local.consentAcknowledged, base.consentAcknowledged, next.consentAcknowledged, all('consentAcknowledged')),
    confirmations: pick(local.confirmations, base.confirmations, next.confirmations, all('confirmations'),
      (a, b) => same(sorted(a), sorted(b))),
  };
}

const STEPS = CONSENT_FORM_STEPS;
type Step = ConsentFormStep;
/** SCRUM-857 — a `fill` goes this long after the family stops typing… */
export const LIVE_FILL_MS = 300;
/** …and at the latest this long after their first unsent change, while they keep typing. */
export const LIVE_FILL_MAX_MS = 1_000;
/**
 * A `fill` the station did not take is tried again after this long, a few
 * times for each copy of the form and each new change the family makes.
 */
const LIVE_RETRY_MS = 1_000;
const LIVE_TRIES = 3;
/**
 * The till took the same form this many times in a row without keeping it
 * (a value it reads differently, such as an age from a date of birth): the
 * form stops sending it until the family changes something or presses on.
 */
const LIVE_IGNORED = 2;
/**
 * SCRUM-857 — a picture named to the till while the till still shows no
 * photo for that child this long after is named again (the answer was lost
 * or refused on its way, or the till could not collect it), up to this many
 * times in all; the till keeps the same file once.
 */
export const PHOTO_RESEND_MS = 5_000;
export const PHOTO_TRIES = 3;
/** SCRUM-875 — Done waits on a change still on its way to the till; past this long, the line under the form says so. */
export const SLOW_SEND_MS = 1_500;

/** The public part of ConsentCapture: the family fills it; the photo and staff decisions remain at the till. */
export function PublicConsentCapture({ prompt, busy, onAction, answerPending = busy, mirror, sendPhoto, displayBearer, staffEdit, localPhoto }: {
  localPhoto?: { capture: (url: string | undefined) => void; picture?: string; saved: (id: string, register: (accept: (() => void) | null) => void) => React.ReactNode };
  staffEdit?: {
    child: (id: string, previous: FilledConsentSlot, next: FilledConsentSlot) => void;
    guardian: (value: string) => void;
    phone: (value: string) => void;
    lineId: (value: string) => void;
    channel: (value: NonNullable<FormDraft['contactChannel']>) => void;
  };
  displayBearer?: string;
  prompt: ConsentPrompt;
  /** The form is locked: the family pressed Done or asked something the till must answer first. */
  busy: boolean;
  onAction: (action: ConsentAction) => void;
  /**
   * SCRUM-857 — an answer from this screen is on its way to the till, or kept
   * by the station until the till takes it. The form stays open (a `fill`
   * never locks it); the next answer waits until this one is taken.
   */
  answerPending?: boolean;
  /**
   * SCRUM-857 — this is the till's own copy of the family's screen, for staff
   * to watch as it is filled: the form as the till holds it (`prompt`), on the
   * step the family is on, read-only. `step` is null when the family's screen
   * does not say (an older display, or a station between that drops it): every
   * step is shown, one under the other. `photos`: the photo the till holds
   * for each child, by slot, shown where the family's screen has its camera.
   */
  mirror?: { step: ConsentFormStep | null; photos?: Readonly<Record<string, string>> };
  /** SCRUM-857 — store the family's picture of a child; answered with the stored file's id. Absent, the photo stays at reception. */
  sendPhoto?: (form: DisplayPhotoForm, dataUrl: string) => Promise<string>;
}) {
  const { t, lang } = useLanguage();
  const label = (english: string) => dropoffText(lang, english);
  const shell = useRef<HTMLDivElement>(null);
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  useEffect(() => {
    const parent = shell.current?.parentElement;
    if (!parent) return;
    const read = () => setTheme(surfaceThemeOf(parent) ?? 'light');
    read();
    const observer = new MutationObserver(read);
    for (let element: HTMLElement | null = parent; element; element = element.parentElement) {
      observer.observe(element, { attributes: true, attributeFilter: ['class'] });
    }
    return () => observer.disconnect();
  }, []);
  const [ageFor, setAgeFor] = useState<string | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [groupPreview, setGroupPreview] = useState<string>();
  const [capturedFrame, setCapturedFrame] = useState<string>();
  const [countryOpen, setCountryOpen] = useState(false);
  const [olderAges, setOlderAges] = useState(false);
  // A newly paired display can resume after the family accepted the review on another screen.
  const [reviewAccepted, setReviewAccepted] = useState(prompt.familyStep === 'agreements');
  const photoMatches = useRef(new Map<string, () => void>());
  const [reviewWaiting, setReviewWaiting] = useState(false);
  const [localReviewEdit, setReviewEdit] = useState<string | null>(null);
  const guardianFieldId = mirror ? 'guardian-' + prompt.requestId : 'public-consent-guardian';
  const staffOnReview = !!mirror && !!staffEdit && (mirror.step === null || mirror.step === 'children')
    && !prompt.familyView?.reviewItem && !prompt.completed;
  const staffReviewEdit = staffOnReview ? localReviewEdit : null;
  const reviewEdit = mirror ? staffReviewEdit ?? prompt.familyView?.reviewItem ?? null : localReviewEdit;
  const guestOwnsReview = !!mirror && !staffOnReview;
  useEffect(() => {
    if (guestOwnsReview) setReviewEdit(null);
  }, [guestOwnsReview]);
  /**
   * SCRUM-874 — a form opening again for the same visitor (the display was
   * paused by a dropped connection, reloaded or paired again) lays the draft
   * it kept over the till's copy, as it would any newer copy, and sends what
   * the till is missing. A finished form keeps nothing.
   */
  const [restored] = useState(() => {
    if (mirror) return null;
    if (prompt.completed) { clearConsentDraft(); return null; }
    const stored = readConsentDraft(prompt.visitorId, isFormDraft);
    return stored ? { local: mergeConsentDraft(stored.local, stored.base, draftOf(prompt), stored.sent), step: stored.step, sent: stored.sent } : null;
  });
  const [localDraft, setDraft] = useState<FormDraft>(() => restored?.local ?? draftOf(prompt));
  const base = useRef<FormDraft>(draftOf(prompt));
  // SCRUM-857 — a display that re-paired mid-form opens where the family was.
  const [localStep, setStep] = useState<Step>(() => restored?.step ?? prompt.familyStep ?? 'children');
  const stepNow = useRef(localStep);
  stepNow.current = localStep;
  // SCRUM-1020 — a child reception adds in "Edit details" arrives as a new
  // place on this same form: until the till's copy is merged in (below), the
  // new place is shown as the till holds it.
  const draft = mirror ? draftOf(prompt) : withArrivedPlaces(localDraft, prompt);
  // SCRUM-1018 — a returning family's form is the agreements alone.
  const agreementsOnly = prompt.agreementsOnly === true || prompt.returningReview === true;
  const step: Step = mirror && !staffReviewEdit ? mirror.step ?? 'children' : localStep;
  const reviewing = agreementsOnly && !reviewAccepted && !reviewEdit && step !== 'agreements';
  const shows = (name: Step) => !reviewing && ((mirror && mirror.step === null && !staffReviewEdit) || step === name);
  // SCRUM-954 — each step opens at its top. The steps share one scrolling
  // part, which kept the last step's place: after a long care step the
  // agreements step opened at the confirmations, with the guardian's name and
  // number above the screen (the counter display, two children).
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (scroller.current) scroller.current.scrollTop = 0;
  }, [step]);
  const [doneTried, setDoneTried] = useState(false);
  const [localHelp, setHelpAsked] = useState(false);
  const helpAsked = localHelp || prompt.helpPending === true;
  const lastRequest = useRef(prompt.requestId);
  /** Every form this screen sent on the copy it has, until the till's next copy arrives (`mergeConsentDraft`). */
  const sent = useRef<FormDraft[]>(restored?.sent ?? []);
  /** SCRUM-874 — the draft as it stands, kept for this visitor. */
  const persist = (local: FormDraft, at: Step) => {
    if (mirror || prompt.completed) return;
    keepConsentDraft({ visitorId: prompt.visitorId, base: base.current, local, sent: sent.current, step: at, savedAt: Date.now() });
  };
  /** Copies in a row in which the till did not keep what was sent (`LIVE_IGNORED`). */
  const ignored = useRef(0);
  /**
   * SCRUM-1041 — a till may have up to three displays, all showing this one
   * form. The step the till's copy says the family is on is settled as a
   * field is (`mergeConsentDraft`): followed here when another display moved
   * the form on, kept when this screen moved since, or sent that step on the
   * copy. One display sends every step itself, so it never follows one.
   */
  const baseStep = useRef<Step | undefined>(prompt.familyStep);
  const sentSteps = useRef<Step[]>([]);
  useEffect(() => {
    if (mirror || lastRequest.current === prompt.requestId) return;
    lastRequest.current = prompt.requestId;
    const next = draftOf(prompt);
    const gone = sent.current;
    const was = base.current;
    sent.current = [];
    const theirStep = prompt.familyStep;
    const wasStep = baseStep.current;
    const goneSteps = sentSteps.current;
    sentSteps.current = [];
    baseStep.current = theirStep;
    if (theirStep !== undefined && theirStep !== stepNow.current && theirStep !== wasStep
      && !goneSteps.includes(theirStep)) setStep(theirStep);
    // The till took a form from here but its copy is the one before, unchanged.
    ignored.current = gone.length > 0 && !gone.some((form) => same(trimmed(next), form))
      && same(trimmed(next), trimmed(was)) ? ignored.current + 1 : 0;
    base.current = next;
    // The copy the merge is laid against is taken now: React may run this
    // update later, when `base` already holds the newer copy.
    setDraft((local) => {
      const merged = mergeConsentDraft(local, was, next, gone);
      if (!prompt.completed) keepConsentDraft({ visitorId: prompt.visitorId, base: next, local: merged, sent: [], step: stepNow.current, savedAt: Date.now() });
      return merged;
    });
  }, [prompt, mirror]);
  // SCRUM-874 — kept as the family types and moves; cleared once the form is finished.
  useEffect(() => {
    if (mirror) return;
    if (prompt.completed) clearConsentDraft();
    else persist(localDraft, localStep);
  }, [localDraft, localStep, prompt.completed, mirror]); // eslint-disable-line react-hooks/exhaustive-deps -- persist reads the refs as they stand

  const fence = { requestId: prompt.requestId, visitorId: prompt.visitorId };
  const locked = busy || prompt.completed;
  /** SCRUM-943 — the till's copy for staff: nothing on it can be pressed, and it looks so. */
  const readOnly = !!mirror && (!staffEdit || step === 'agreements');
  /** SCRUM-954 — the family's own screen: its presses a finger's height; the till's copy keeps its sizes. */
  const touch = mirror ? undefined : DISPLAY_TOUCH;
  // SCRUM-857 — the family's photos: one file id per picture (a resend is the
  // same file), and each stored picture named to the till once the screen is
  // free to answer, the latest picture of a child replacing an earlier one.
  // Free means no answer of this screen's is out at all (`answerPending`), a
  // live `fill` included: the station takes one answer at a time. A picture
  // the till still shows no photo for a moment after it was named is named
  // again (`PHOTO_RESEND_MS`), so a name that was lost on its way between
  // two fills does not leave the child without a photo. The till's own copy
  // of this screen (`mirror`) never opens a camera: it shows the photo the
  // till holds.
  const marked = prompt.slots.some((slot) => slot.photo !== undefined);
  const takesPhotos = !mirror && !!sendPhoto && marked;
  const presence = useCameraPresence(takesPhotos || !!localPhoto && marked);
  /**
   * SCRUM-943 — the till is told when this screen cannot take the photo it
   * asks for (`reportsCamera`): no camera here, or the camera was refused.
   * It goes with the next `fill`, and a change of it sends one by itself.
   */
  const [cameraTrouble, setCameraTrouble] = useState<'refused' | 'none' | null>(null);
  const reportsCamera = takesPhotos && prompt.reportsCamera === true;
  const camera: 'none' | 'refused' | null = !reportsCamera ? null : presence === 'none' ? 'none' : cameraTrouble;
  const cameraSent = useRef<'none' | 'refused' | null>(null);
  const photoIds = useRef(new Map<string, string>());
  const [photosToName, setPhotosToName] = useState<{ slotId: string; fileId: string }[]>([]);
  /** Each child's picture last named to the till, and how many times, until the till shows it holds a photo. */
  const named = useRef(new Map<string, { fileId: string; tries: number }>());
  useEffect(() => {
    // "Ask the team", waiting for the same free moment, goes first.
    if (answerPending || prompt.completed || photosToName.length === 0 || localHelp && !prompt.helpPending && !helpSent.current) return;
    const [first, ...rest] = photosToName;
    setPhotosToName(rest);
    if (prompt.slots.some((slot) => slot.id === first!.slotId && slot.photo !== undefined)) {
      const before = named.current.get(first!.slotId);
      named.current.set(first!.slotId, { fileId: first!.fileId, tries: before?.fileId === first!.fileId ? before.tries + 1 : 1 });
      onAction({ ...fence, action: 'photo', slotId: first!.slotId, fileId: first!.fileId });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the fence and the answer callback follow the prompt and the parent's render
  }, [answerPending, prompt, photosToName, localHelp]);
  useEffect(() => {
    for (const slotId of [...named.current.keys()]) {
      if (!prompt.slots.some((slot) => slot.id === slotId && slot.photo === 'needed')) named.current.delete(slotId);
    }
    if (answerPending || prompt.completed || photosToName.length > 0) return;
    const again = [...named.current].filter(([, item]) => item.tries < PHOTO_TRIES).map(([slotId, item]) => ({ slotId, fileId: item.fileId }));
    if (again.length === 0) return;
    const timer = setTimeout(() => setPhotosToName((queued) => [...queued,
      ...again.filter((item) => !queued.some((other) => other.slotId === item.slotId))]), PHOTO_RESEND_MS);
    return () => clearTimeout(timer);
  }, [answerPending, prompt, photosToName]);
  const uploadFor = (slotId: string) => async (dataUrl: string): Promise<string> => {
    const key = `${slotId}\n${dataUrl}`;
    const id = photoIds.current.get(key) ?? crypto.randomUUID();
    photoIds.current.set(key, id);
    return sendPhoto!({ id, visitorId: prompt.visitorId, slotId }, dataUrl);
  };
  const groupSlots = prompt.slots.filter(slot => slot.photo !== undefined);
  const canOpenCamera = (takesPhotos || !!localPhoto) && groupSlots.length > 0 && presence === 'available' && !cameraTrouble;
  const picture = localPhoto?.picture ?? groupPreview;
  const groupPhoto = mirror && groupSlots.length ? <MirrorChildPhoto
    mark={groupSlots.every(slot => slot.photo === 'taken') ? 'taken' : 'needed'} photo={mirror.photos?.[groupSlots[0]!.id]} /> :
    canOpenCamera && <button type="button" data-testid="consent-photo" className="df-primary df-camera-button"
      onClick={() => { setCapturedFrame(undefined); setCameraOpen(true); }}>
      {label(picture || groupSlots.every(slot => slot.photo === 'taken') ? 'Retake photo' : 'Take photo')}</button>;
  const uploadGroup = async (dataUrl: string) => {
    const stored: { slotId: string; fileId: string }[] = [];
    for (const slot of groupSlots) stored.push({ slotId: slot.id, fileId: await uploadFor(slot.id)(dataUrl) });
    setPhotosToName(queued => [...queued.filter(item => !stored.some(next => next.slotId === item.slotId)), ...stored]);
    setGroupPreview(dataUrl);
    return stored[0]!.fileId;
  };
  const [pendingChoices, setPendingChoices] = useState<string[]>([]);
  const trackPhotoChoice = (id: string, pending: boolean) => setPendingChoices(ids =>
    ids.includes(id) === pending ? ids : pending ? [...ids, id] : ids.filter(value => value !== id));
  const registerMatch = (slotId: string) => (accept: (() => void) | null) => {
    if (accept) photoMatches.current.set(slotId, accept);
    else photoMatches.current.delete(slotId);
  };
  const photoOf = (slot: ConsentPrompt['slots'][number]) => <>
    {localPhoto && slot.saved && localPhoto.saved(slot.id, registerMatch(slot.id))}
    {displayBearer && slot.saved && <PairedSavedPhoto
      bearer={displayBearer} visitorId={prompt.visitorId} slotId={slot.id} revision={prompt.requestId} disabled={locked}
      registerMatch={registerMatch(slot.id)} onPending={pending => trackPhotoChoice(slot.id, pending)} />}

  </>;
  /**
   * SCRUM-1020 — the form as this screen sends it: a saved child's box the
   * family emptied without their tick goes as the note the till holds (kept),
   * and the tick goes only with an empty box that asks for it.
   */
  const outgoing = (form: FormDraft): FormDraft => ({ ...form, slots: Object.fromEntries(Object.entries(form.slots).map(([id, child]) => {
    const slot = prompt.slots.find((item) => item.id === id);
    if (!slot || !careShown(slot)) return [id, child];
    if (carePending(slot, child)) {
      return [id, { ...child, ...(child.allergiesMedical.trim() ? {} : { allergiesMedical: slot.allergiesMedical ?? '' }),
        ...(medicalEmptied(slot, child) ? { medicalNotes: slot.medicalNotes ?? '' } : {}), allergiesNone: false }];
    }
    return [id, { ...child, allergiesNone: careNeedsTick(slot, child) && child.allergiesNone === true }];
  })) });
  const saved = same(trimmed(outgoing(draft)), trimmed(draftOf(prompt)));
  /** SCRUM-1020 — the first saved child whose note the family emptied without the tick: Done waits on it. */
  const pendingCare = prompt.slots.find((slot) => !!draft.slots[slot.id] && carePending(slot, draft.slots[slot.id]!));
  // SCRUM-857 — a till that follows the family's step (`familyStep`) hears
  // every step change; one that does not is sent the form as before.
  const followsStep = !mirror && prompt.familyStep !== undefined;
  const stepSaved = !followsStep || prompt.familyStep === step;
  const unsent = !saved || !stepSaved || camera !== cameraSent.current;
  const sendable = !mirror && !locked && !answerPending;
  // SCRUM-863 — a till that sends the channel takes the number and the channel
  // back with every step, so the form asks for both. One that does not (an
  // older till, or a station that drops the field) would leave a changed
  // number unsaved and this screen waiting, so its form stays as it was: the
  // number fixed once one was given. A group with no child in care is an
  // ordinary sale: its number was asked once on the first screen and is not
  // asked again here (SCRUM-762), as on the till's own customer half, where
  // the parent's block shows only when a child needs consent.
  const takesContact = prompt.contactChannel !== undefined && prompt.consentRequired;
  const phoneKept = !takesContact && !!prompt.guardianPhone?.trim();
  // SCRUM-1018 — the number shown, not asked: only staff change it, on the
  // till; the family may still choose the app. With no number yet the family
  // gives it once, as before.
  const phoneFixed = takesContact && prompt.phoneFixed === true && !!prompt.guardianPhone?.trim();
  // SCRUM-1018 — the parent's name from the family's profile, shown, not asked.
  const nameFixed = prompt.guardianFixed === true && !!prompt.guardianName.trim();
  // SCRUM-857 — a till that sends the tick asks for it: the family confirms
  // the number is the one for the channel, and the step carries the tick
  // back. A form without it (an older till, or a station that drops the
  // field) asks for nothing and sends nothing new, so an older station's
  // strict reading of the step is never tripped.
  const asksConfirm = takesContact && prompt.contactConfirmed !== undefined;
  const editsContact = takesContact && !phoneFixed && prompt.consentRequired;
  const national = parseInternationalPhone(draft.guardianPhone);
  const digitCount = dropoffDigitCount(national.country.dialCode, national.nationalNumber);
  const contactProblem = asksConfirm || editsContact ? (!draft.guardianPhone.trim() ? 'empty'
    : !digitCount.valid ? 'invalid' : messagingPhoneProblem(draft.guardianPhone)) : null;
  const receptionMustCorrectPhone = takesContact && !asksConfirm && (phoneFixed || prompt.completed)
    && messagingPhoneProblem(prompt.guardianPhone ?? '') !== null;
  const contactChannel = draft.contactChannel ?? prompt.contactChannel ?? 'whatsapp';
  const { localView, events: viewportEvents } = useConsentViewport({
    scroller, step, prompt, mirror: !!mirror, warnings: doneTried, reviewItem: localReviewEdit, popup: ageFor ? 'age' : cameraOpen ? 'camera' : countryOpen ? 'country' : undefined,
    canSend: sendable && !unsent && !helpAsked && !prompt.completed,
    onView: view => onAction({ ...fence, action: 'view', view }),
  });
  const fillOf = (form: FormDraft, at: Step = step): ConsentAction => ({
    ...fence,
    action: 'fill',
    slots: prompt.slots.map((slot): FilledConsentSlot => {
      const child = outgoing(form).slots[slot.id]!;
      return {
        id: slot.id, name: child.name.trim().slice(0, 100), dateOfBirth: child.dateOfBirth, ageYears: child.ageYears,
        allergiesMedical: child.allergiesMedical.slice(0, 500), foodRestrictions: child.foodRestrictions.slice(0, 200),
        // SCRUM-1020 — the family's "no allergies", only where the form shows the notes.
        ...(careShown(slot) && child.allergiesNone ? { allergiesNone: true as const } : {}),
        // SCRUM-1020 fix round — the medical notes, only where the form shows them.
        ...((!slot.saved || careShown(slot)) && slot.medicalNotes !== undefined ? { medicalNotes: (child.medicalNotes ?? '').slice(0, 500) } : {}),
        // SCRUM-1021 — the extra food credit, only where the form asks for it.
        ...(slot.extraCreditTHB !== undefined ? { extraCreditTHB: Math.max(0, Math.min(EXTRA_CREDIT_MAX_THB, child.extraCreditTHB ?? 0)) } : {}),
        // SCRUM-1054 — the included-credit tick, only where the form asks it.
        ...(slot.orderWithIncludedCredit !== undefined ? { orderWithIncludedCredit: child.orderWithIncludedCredit === true } : {}),
      };
    }),
    guardianName: form.guardianName.trim().slice(0, 100),
    ...(prompt.guardianLineId !== undefined ? { guardianLineId: (form.guardianLineId ?? '').slice(0, 100) } : {}),
    ...(takesContact
      ? { guardianPhone: consentFormPhone(form.guardianPhone), contactChannel: form.contactChannel ?? prompt.contactChannel }
      : !phoneKept && form.guardianPhone.trim() ? { guardianPhone: form.guardianPhone.trim().slice(0, 32) } : {}),
    // SCRUM-857 — the tick, only on a form that asked for it, and only for a
    // number that can take messages (the till refuses the rest anyway).
    ...(asksConfirm ? { contactConfirmed: form.contactConfirmed === true && messagingPhoneProblem(form.guardianPhone) === null } : {}),
    // A tick without a name is not one the till can take; it is kept here until the name is in.
    consentAcknowledged: form.consentAcknowledged && !!form.guardianName.trim(),
    acknowledgedConfirmationIds: form.confirmations,
    // SCRUM-857 — where the family is, for the till's copy of this screen.
    ...(followsStep ? { step: at } : {}),
    ...(followsStep && localView?.step === at ? { view: localView } : {}),
    // SCRUM-943 — this screen cannot take the photo, on a form whose till asks.
    ...(camera ? { camera } : {}),
  });

  /**
   * SCRUM-857 — THE FORM TRAVELS AS IT IS FILLED. One answer is out at a
   * time: while one is, the next waits (`urgent` sends it the moment the till
   * has taken the last), and the family keeps typing meanwhile.
   */
  const tries = useRef({ requestId: '', count: 0 });
  const dirtySince = useRef<number | null>(null);
  const urgent = useRef(false);
  const send = (form: FormDraft, at: Step) => {
    if (!sendable) { urgent.current = true; return; }
    if (tries.current.requestId !== prompt.requestId) tries.current = { requestId: prompt.requestId, count: 0 };
    tries.current.count += 1;
    urgent.current = false;
    dirtySince.current = null;
    sent.current = [...sent.current, trimmed(outgoing(form))].slice(-20);
    sentSteps.current = [...sentSteps.current, at].slice(-20);
    persist(form, at);
    cameraSent.current = camera;
    onAction(fillOf(form, at));
  };
  const flush = useRef<() => void>(() => undefined);
  flush.current = () => { if (unsent) send(draft, step); };
  useEffect(() => {
    if (!unsent) { dirtySince.current = null; urgent.current = false; return; }
    if (!sendable || ignored.current >= LIVE_IGNORED) return;
    const tried = tries.current.requestId === prompt.requestId ? tries.current.count : 0;
    if (tried >= LIVE_TRIES) return;
    const now = Date.now();
    dirtySince.current ??= now;
    const delay = urgent.current ? 0 : tried > 0 ? LIVE_RETRY_MS
      : Math.min(LIVE_FILL_MS, Math.max(0, dirtySince.current + LIVE_FILL_MAX_MS - now));
    const timer = setTimeout(() => flush.current(), delay);
    return () => clearTimeout(timer);
  }, [draft, step, unsent, sendable, prompt.requestId, camera]);
  /** The family typed: sent a moment after they stop. */
  const editedVisitor = useRef<string | null>(null);
  const edit = (update: (current: FormDraft) => FormDraft) => {
    if (mirror) {
      if (!staffEdit || readOnly || locked) return;
      const next = update(draft);
      const before = fillOf(draft), after = fillOf(next);
      if (before.action !== 'fill' || after.action !== 'fill') return;
      after.slots.forEach((child, index) => {
        const original = before.slots[index]!;
        if (!same(child, original)) staffEdit.child(child.id, original, child);
      });
      if (draft.guardianName !== next.guardianName) staffEdit.guardian(next.guardianName);
      if (draft.guardianPhone !== next.guardianPhone) staffEdit.phone(next.guardianPhone);
      if (next.guardianLineId !== undefined && draft.guardianLineId !== next.guardianLineId) staffEdit.lineId(next.guardianLineId);
      if (next.contactChannel && draft.contactChannel !== next.contactChannel) staffEdit.channel(next.contactChannel);
      return;
    }
    // Something new to send: the tries on this copy start again.
    ignored.current = 0;
    tries.current.count = 0;
    editedVisitor.current = prompt.visitorId;
    // A newer edit made while the previous answer is out can go as soon as staff take it.
    if (!sendable) urgent.current = true;
    setDraft(current => {
      const next = update(current);
      if (current.contactConfirmed && (consentFormPhone(current.guardianPhone) !== consentFormPhone(next.guardianPhone)
        || current.contactChannel !== next.contactChannel)) return { ...next, contactConfirmed: false };
      return next;
    });
  };
  /** The family chose something: sent at once. */
  const choose = (update: (current: FormDraft) => FormDraft) => {
    urgent.current = true;
    edit(update);
  };
  /** The family pressed on (Continue, a step, Back): whatever is unsent goes now, with the step. */
  const goTo = (to: Step) => {
    ignored.current = 0;
    if (!saved || followsStep && prompt.familyStep !== to) send(draft, to);
    setStep(to);
  };
  // "Ask the team" goes as soon as nothing else is out.
  const helpSent = useRef(false);
  useEffect(() => {
    if (prompt.helpPending) {
      // The till owns the request now. Its handback clears the guest's status.
      if (localHelp) setHelpAsked(false);
      helpSent.current = false;
      return;
    }
    if (!localHelp || helpSent.current || !sendable) return;
    helpSent.current = true;
    onAction({ requestId: prompt.requestId, visitorId: prompt.visitorId, action: 'staff_help' });
  }, [prompt.requestId, prompt.visitorId, prompt.helpPending, localHelp, sendable, onAction]);
  /**
   * SCRUM-1220 — THE FAMILY'S DONE CHECKS THE FORM WHEN IT IS PRESSED (the
   * owner, 10 December). Done is always there on the last step. Pressed with
   * something of the family's still missing, it says what at that field, opens
   * the step the field is on, and does not finish. A photo is the family's only
   * where this screen takes it: no camera here, or one refused, leaves it to
   * the team, as does a photo staff are deciding on. A picture taken here counts
   * from the moment it is stored, before the till shows it.
   */
  const familyCamera = (takesPhotos || !!localPhoto && marked) && presence !== 'none' && !cameraTrouble;
  const photoGiven = (slotId: string) => named.current.has(slotId) || photosToName.some((item) => item.slotId === slotId);
  const careStep: Step = 'care';
  /** One field of the form, for the line that says what it still needs. */
  const fieldOf = (kind: string, id: string) => [kind, id].join(':');
  const needs: { step: Step; field: string }[] = [
    ...prompt.slots.flatMap((slot) => [
      ...(!draft.slots[slot.id]?.name.trim() ? [{ step: 'children' as const, field: fieldOf('name', slot.id) }] : []),
      ...((draft.slots[slot.id]?.ageYears ?? null) === null ? [{ step: 'children' as const, field: fieldOf('age', slot.id) }] : []),
      ...(pendingChoices.includes(slot.id) || slot.photo === 'needed' && familyCamera && !photoGiven(slot.id) ? [{ step: careStep, field: fieldOf('photo', slot.id) }] : []),
      ...(draft.slots[slot.id] && carePending(slot, draft.slots[slot.id]!) ? [{ step: careStep, field: fieldOf('care', slot.id) }] : []),
    ]),
    ...(prompt.consentRequired && !nameFixed && !draft.guardianName.trim() ? [{ step: 'children' as const, field: 'guardian' }] : []),
    ...((editsContact && contactProblem !== null || asksConfirm && (contactProblem !== null || draft.contactConfirmed !== true)) ? [{ step: 'children' as const, field: 'contact' }] : []),
    ...(prompt.consentRequired && !draft.consentAcknowledged ? [{ step: 'agreements' as const, field: 'consent' }] : []),
    ...prompt.confirmations.filter((item) => item.required && !draft.confirmations.includes(item.id))
      .map((item) => ({ step: 'agreements' as const, field: fieldOf('confirm', item.id) })),
  ];
  const visibleNeeds = needs.filter(need => need.step === step);
  const remainingFields = JSON.stringify(visibleNeeds.map(need => need.field));
  const previousNeeds = useRef({ step, visitor: prompt.visitorId, fields: remainingFields });
  const guidePending = useRef(false);
  const guideToNext = useCallback(() => {
    const box = scroller.current;
    if (!box || !guidePending.current || mirror || readOnly || locked) return;
    const focused = box.ownerDocument?.activeElement;
    if (focused?.matches('input:not([type="checkbox"]), textarea') && box.contains(focused)) return;
    guidePending.current = false;
    box.querySelector('[data-next-answer]')?.removeAttribute('data-next-answer');
    const next = box.querySelector<HTMLElement>('[data-answer-missing="true"]');
    if (next) {
      next.setAttribute('data-next-answer', '');
      const field = next.getBoundingClientRect();
      const viewport = box.getBoundingClientRect();
      if (field.top < viewport.top || field.bottom > viewport.bottom) {
        next.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
      }
    }
  }, [mirror, readOnly, locked]);
  useEffect(() => {
    const previous = previousNeeds.current;
    previousNeeds.current = { step, visitor: prompt.visitorId, fields: remainingFields };
    if (previous.step !== step || previous.visitor !== prompt.visitorId) {
      guidePending.current = false;
      return;
    }
    const before: string[] = JSON.parse(previous.fields);
    const now: string[] = JSON.parse(remainingFields);
    if (before.some(field => !now.includes(field))) guidePending.current = true;
    guideToNext();
  }, [remainingFields, step, prompt.visitorId, guideToNext]);
  const missingField = (field: string) => visibleNeeds.some(need => need.field === field);

  /** Nothing of the family's is missing, and Done goes once the till's copy of the form can take it. */
  const [doneQueued, setDoneQueued] = useState(false);
  const [needFocus, setNeedFocus] = useState(0);
  const needShown = (field: string) => (mirror ? prompt.familyView?.warnings === true : doneTried) && !prompt.completed && needs.some((need) => need.field === field);
  /** What the family must still do at a field, said there once they pressed Done. */
  const needLine = (field: string, text: string) => needShown(field)
    ? <p data-consent-need="" role="alert" className="mt-2 text-base font-semibold text-(--cd-amber)"
      data-testid={`consent-need-${field.split(':')[0]}`}>{text}</p> : null;
  const doneSendable = !mirror && !locked && saved && !answerPending && prompt.canContinue
    && !(asksConfirm && !prompt.contactConfirmed) && !pendingCare;
  // Acknowledge the last local answer immediately while the station takes the
  // final fill. Only its echoed, complete form may actually send Done.
  const familyFinished = !mirror && !locked && !prompt.notSaved && prompt.staffReady
    && needs.length === 0 && step === 'agreements';
  const autoReady = familyFinished && doneSendable && !unsent && !doneQueued && !(agreementsOnly && !reviewAccepted && !restored);
  const autoSent = useRef<string | null>(null);
  const [submittedVisitor, setSubmittedVisitor] = useState<string | null>(null);
  // The family can leave the form as soon as their last required answer is complete.
  // The live fill stays mounted here until reception acknowledges it and accepts Done.
  useEffect(() => {
    if (!familyFinished || editedVisitor.current !== prompt.visitorId) return;
    editedVisitor.current = null;
    setSubmittedVisitor(prompt.visitorId);
  }, [familyFinished, prompt.visitorId]);
  const submitted = submittedVisitor === prompt.visitorId && prompt.staffReady && !prompt.notSaved && needs.length === 0;
  useEffect(() => {
    if (!submitted || prompt.completed) return;
    const timer = setTimeout(() => setSubmittedVisitor(null), SLOW_SEND_MS);
    return () => clearTimeout(timer);
  }, [submitted, prompt.completed]);
  const sendDone = useRef(() => onAction({ ...fence, action: 'done' }));
  sendDone.current = () => onAction({ ...fence, action: 'done' });
  useEffect(() => {
    if (!autoReady || autoSent.current === prompt.requestId) return;
    const timer = setTimeout(() => {
      if (autoSent.current === prompt.requestId) return;
      autoSent.current = prompt.requestId;
      setSubmittedVisitor(prompt.visitorId);
      sendDone.current();
    }, 0);
    return () => clearTimeout(timer);
  }, [autoReady, prompt.requestId, prompt.visitorId]);
  const pressDone = () => {
    setDoneTried(true);
    ignored.current = 0;
    const first = STEPS.find((name) => needs.some((need) => need.step === name));
    if (first && first !== step) {
      setDoneQueued(false);
      goTo(first);
      setNeedFocus((count) => count + 1);
      return;
    }
    // Whatever is unsent goes now, as when the family presses on (`goTo`).
    if (!saved) send(draft, step);
    if (first) {
      setDoneQueued(false);
      setNeedFocus((count) => count + 1);
      return;
    }
    if (doneSendable) {
      autoSent.current = prompt.requestId;
      setSubmittedVisitor(prompt.visitorId);
      onAction({ ...fence, action: 'done' });
      return;
    }
    // The last change is on its way, or the till's copy has not caught up: Done goes when it has.
    setDoneQueued(true);
  };
  useEffect(() => {
    if (!doneQueued) return;
    if (prompt.completed || needs.length > 0) { setDoneQueued(false); return; }
    if (doneSendable) { setDoneQueued(false); autoSent.current = prompt.requestId; onAction({ ...fence, action: 'done' }); }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the fence and the answer callback follow the prompt and the parent's render
  }, [doneQueued, prompt, needs.length, doneSendable]);
  // The first field still missing is brought into view on its step (after the step opens at its top).
  useEffect(() => {
    if (needFocus === 0) return;
    scroller.current?.querySelector<HTMLElement>('[data-consent-need]')?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
  }, [needFocus, step]);
  // SCRUM-875 — what is still missing before Done, from what the family has
  // entered here. The photos are the till's: each child it asks this screen
  // for is `taken` once it holds one, from the family or from staff (SCRUM-857);
  // a till that marks none says so in `staffReady`.
  // SCRUM-1220 — a photo this screen cannot take is the team's, and one stored here counts.
  const missing = consentMissing({
    children: prompt.slots.map((slot) => ({ name: draft.slots[slot.id]?.name ?? '', ageYears: draft.slots[slot.id]?.ageYears ?? null })),
    consentRequired: prompt.consentRequired,
    guardianName: draft.guardianName,
    consentAcknowledged: draft.consentAcknowledged,
    confirmations: prompt.confirmations.map((item) => ({ required: item.required, acknowledged: draft.confirmations.includes(item.id) })),
    ...(asksConfirm ? { contact: { confirmed: draft.contactConfirmed === true, problem: contactProblem } } : {}),
    // SCRUM-1053 — a photo staff are deciding on the till (the last visit's,
    // compared or reused) is not the family's to give: not named here.
    photosTaken: marked ? prompt.slots.every((slot) => slot.photo !== 'needed' || !familyCamera || photoGiven(slot.id))
      : prompt.staffReady || prompt.photoWithStaff === true,
  });
  // SCRUM-1059 — all of the family's is done and staff are deciding on the photo: say so, not nothing.
  const teamPhotoLine = photoWithTeamLine(t, { missing, consentRequired: prompt.consentRequired, photoWithStaff: prompt.photoWithStaff === true });
  // SCRUM-875 — with nothing missing, Done also waits while this screen's last
  // change is on its way to the till (it is pressed on the till's copy of the
  // form); when that takes more than a moment, the line says it is sending.
  const waitingOnTill = !mirror && saved && answerPending && !locked;
  const [slowSend, setSlowSend] = useState(false);
  useEffect(() => {
    if (!waitingOnTill) { setSlowSend(false); return; }
    const timer = setTimeout(() => setSlowSend(true), SLOW_SEND_MS);
    return () => clearTimeout(timer);
  }, [waitingOnTill]);
  // SCRUM-1020 — a note emptied without the family's "no allergies" comes first: Done waits on it.
  const setChild = (id: string, patch: Partial<ChildDraft>) =>
    edit((current) => ({ ...current, slots: { ...current.slots, [id]: { ...current.slots[id]!, ...patch } } }));
  /**
   * SCRUM-1020 — a saved child's allergy and medical notes from their profile,
   * for the family to update; emptying a note asks for their plain tick.
   */
  const careField = (slot: PromptSlot) => {
    const child = draft.slots[slot.id]!;
    const name = child.name.trim() || t('superviseConsent.thisChild');
    return <div data-answer-missing={missingField(fieldOf('care', slot.id))} data-consent-field="" data-testid="consent-saved-care">
      <label className="df-allergy-label flex items-center gap-2 text-lg text-foreground/70"><HeartPulse className="h-5 w-5" /> {t('superviseConsent.allergiesMedical')}</label>
      <p className="df-profile-note mt-1 text-base text-foreground/50">{t('superviseConsent.careFromProfile')}</p>
      <FormText multiline value={child.allergiesMedical} maxLength={500} disabled={locked} testId="consent-saved-allergies" keyboardLayout="latin-first"
        onChange={(allergiesMedical) => setChild(slot.id, { allergiesMedical, ...(allergiesMedical.trim() ? { allergiesNone: false } : {}) })}
        placeholder={t('superviseConsent.allergiesPlaceholder')}
        className="mt-2 min-h-[88px] border-foreground/10 bg-foreground/5 text-lg text-foreground placeholder:text-foreground/30" />
      {/* SCRUM-1020 fix round — the record's medical notes, and the medical alert staff set (shown, not changed). */}
      {slot.medicalAlert === true && <p className="mt-3 text-base font-semibold text-(--cd-amber)" data-testid="consent-saved-medical-alert">
        {t('superviseConsent.medicalAlertOn')}</p>}
      {child.medicalNotes !== undefined && <>
        <div className="df-saved-medical" data-consent-field=""><label className="mt-4 flex items-center gap-2 text-lg text-foreground/70"><HeartPulse className="h-5 w-5" /> {t('superviseConsent.medicalNotes')}</label>
        <FormText multiline value={child.medicalNotes} maxLength={500} disabled={locked} testId="consent-saved-medical" keyboardLayout="latin-first"
          onChange={(medicalNotes) => setChild(slot.id, { medicalNotes })}
          placeholder={t('superviseConsent.medicalNotesPlaceholder')}
          className="mt-2 min-h-[88px] border-foreground/10 bg-foreground/5 text-lg text-foreground placeholder:text-foreground/30" />
      </div></>}
      {careNeedsTick(slot, child) && <label data-consent-field="" className="mt-3 flex w-full items-start gap-4 rounded-2xl border border-foreground/10 bg-foreground/5 p-4 text-left">
        <ConsentCheckbox checked={child.allergiesNone === true} disabled={locked} data-testid="public-consent-allergies-none"
          onCheckedChange={(value) => choose((current) => ({ ...current,
            slots: { ...current.slots, [slot.id]: { ...current.slots[slot.id]!, allergiesNone: value === true } } }))}
          className="mt-1 h-6 w-6 border-foreground/30 data-[state=checked]:bg-primary" />
        <span className="text-lg leading-snug text-foreground/80">{t('superviseConsent.noAllergiesConfirm', { name })}</span></label>}
    </div>;
  };
  /**
   * SCRUM-1021 — THE FOOD CREDIT ON THE FORM (the owner's answers of 19
   * November): the ticket's own credit, included with no extra charge, and
   * the extra prepaid credit the family chooses here, sent at once so the
   * team sees it on the till before payment. Shown only where the till sends
   * them; a form without them is the form as it was.
   */
  const foodField = (slot: PromptSlot) => {
    const included = slot.includedCreditTHB ?? 0;
    if (included <= 0 && slot.extraCreditTHB === undefined) return null;
    const extra = draft.slots[slot.id]?.extraCreditTHB ?? 0;
    const setExtra = (amount: number) => choose((current) => ({ ...current, slots: { ...current.slots,
      [slot.id]: { ...current.slots[slot.id]!, extraCreditTHB: Math.max(0, Math.min(EXTRA_CREDIT_MAX_THB, amount)) } } }));
    return <div data-consent-field="" data-testid="consent-food-credit" className="space-y-3">
      {included > 0 && <p data-testid="consent-food-included" className="flex items-center gap-2 rounded-2xl border border-primary/30 bg-primary/10 px-4 py-3 text-lg font-semibold text-primary">
        <Wallet className="h-5 w-5 shrink-0" />{t('superviseConsent.foodIncluded', { amount: included })}</p>}
      {slot.extraCreditTHB !== undefined && <div>
        <label className="flex items-center gap-2 text-lg text-foreground/70"><Wallet className="h-5 w-5" /> {t('superviseConsent.extraFoodCredit')}</label>
        <div className="mt-2 flex items-center gap-4">
          <Button type="button" variant="outline" size="icon" disabled={locked || extra <= 0} data-testid="consent-extra-credit-less"
            onClick={() => setExtra(extra - EXTRA_CREDIT_STEP_THB)} className={cn('h-14 w-14 rounded-xl border-foreground/10 bg-foreground/5 text-foreground', touch)}>
            <Minus className="h-5 w-5" /></Button>
          <span className="min-w-[7rem] text-center text-3xl font-black tabular-nums" data-testid="consent-extra-credit">฿{extra}</span>
          <Button type="button" variant="outline" size="icon" disabled={locked || extra >= EXTRA_CREDIT_MAX_THB} data-testid="consent-extra-credit-more"
            onClick={() => setExtra(extra + EXTRA_CREDIT_STEP_THB)} className={cn('h-14 w-14 rounded-xl border-foreground/10 bg-foreground/5 text-foreground', touch)}>
            <Plus className="h-5 w-5" /></Button>
        </div>
        {extra > 0 && <p className="mt-2 text-base font-semibold text-primary">{t('food.creditAdded', { amount: extra })}</p>}
      </div>}
      {/* SCRUM-1054 — no extra food chosen: the parent's one tick for the included credit, under the − and +. */}
      {included > 0 && slot.orderWithIncludedCredit !== undefined && extra === 0 && <label
        className="flex w-full items-start gap-4 rounded-2xl border border-foreground/10 bg-foreground/5 p-4 text-left">
        <ConsentCheckbox checked={draft.slots[slot.id]?.orderWithIncludedCredit === true} disabled={locked} data-testid="public-consent-order-with-included"
          onCheckedChange={(value) => choose((current) => ({ ...current,
            slots: { ...current.slots, [slot.id]: { ...current.slots[slot.id]!, orderWithIncludedCredit: value === true } } }))}
          className="mt-1 h-6 w-6 border-foreground/30 data-[state=checked]:bg-primary" />
        <span className="text-lg leading-snug text-foreground/80">
          {t('superviseConsent.orderWithIncluded', { name: draft.slots[slot.id]?.name.trim() || t('superviseConsent.thisChild') })}</span></label>}
    </div>;
  };

  const index = STEPS.indexOf(step);
  const blocked = needs.find(item => item.step === 'children') ?? needs.find(item => item.step === 'care');
  const navigate = (to: Step) => {
    const first = blocked && STEPS.indexOf(blocked.step) < STEPS.indexOf(to) ? blocked : undefined;
    if (first) {
      setDoneTried(true);
      goTo(first.step);
      setNeedFocus(value => value + 1);
      return;
    }
    goTo(to);
  };
  const blockedStep = blocked?.step;
  useEffect(() => {
    if (!reviewWaiting || blockedStep || mirror) return;
    setReviewWaiting(false);
    setReviewAccepted(true);
    setStep('agreements');
  }, [reviewWaiting, blockedStep, mirror]);
  useEffect(() => {
    if (!mirror && !prompt.completed && step === 'agreements' && blockedStep) {
      setDoneTried(true);
      setStep(blockedStep);
      setNeedFocus(value => value + 1);
    }
  }, [step, blockedStep, mirror, prompt.completed]);
  const openItem = (key: string, at: Step) => {
    setReviewEdit(key);
    if (mirror) setStep(at);
    else goTo(at);
  };
  useEffect(() => {
    if (!reviewEdit || mirror) return;
    const input = reviewEdit === 'contact' ? '[data-review-item] input[type=tel], [data-review-item] button[aria-expanded]'
      : reviewEdit === 'app' ? '[data-review-item] [aria-pressed=true]'
      : '[data-review-item] input, [data-review-item] textarea, [data-review-item] button';
    const fields = scroller.current?.querySelectorAll<HTMLElement>(input);
    const field = Array.from(fields ?? []).find(candidate => candidate.getClientRects().length > 0);
    field?.focus();
    if (field?.matches('textarea,input:not([type=checkbox]),button[aria-expanded=false]')) field.click();
    if (reviewEdit.startsWith('age:')) { setAgeFor(reviewEdit.slice(4)); setOlderAges(false); }
  }, [reviewEdit, mirror]);
  // Camera discovery may finish after the returning family has pressed Change.
  useEffect(() => {
    if (reviewEdit !== 'photo' || mirror || !canOpenCamera) return;
    setCapturedFrame(undefined);
    setCameraOpen(true);
  }, [reviewEdit, mirror, canOpenCamera]);
  const showItem = (key: string) => !reviewEdit || reviewEdit === key;
  const childRows = prompt.slots.map(slot => {
    const child = draft.slots[slot.id]!;
    const nameKey = fieldOf('name', slot.id), ageKey = fieldOf('age', slot.id);
    if (!showItem(nameKey) && !showItem(ageKey)) return null;
    return <div key={slot.id} className="df-child" data-testid="consent-child">
      {prompt.slots.length > 1 && <strong className="df-child-number">{t('superviseConsent.thisChild')} {prompt.slots.indexOf(slot) + 1}</strong>}
      {showItem(nameKey) && <div data-review-item="" data-consent-field="" data-answer-missing={missingField(nameKey)}>
        <label>{label('Child’s name')}</label>
        <FormText ariaLabel={label('Child’s name')} testId="consent-child-name" value={child.name} maxLength={100}
          disabled={locked || readOnly} keyboardLayout="latin-only" placeholder={label('Enter name')}
          onChange={name => setChild(slot.id, { name })} />
        {needLine(nameKey, label('Enter your child’s name.'))}
      </div>}
      {showItem(ageKey) && <div data-review-item="" data-consent-field="" data-answer-missing={missingField(ageKey)}>
        <label>{label('Age')}</label><button type="button" className="df-input" data-testid="consent-age" aria-haspopup="dialog"
          disabled={locked || readOnly} onClick={() => { setAgeFor(slot.id); setOlderAges(false); }}>{child.ageYears ?? label('Select')} ▾</button>
        {needLine(ageKey, label('Choose your child’s age.'))}
      </div>}
    </div>;
  });
  const chooseAll = () => {
    if (mirror || locked) return;
    if (blocked) { navigate('agreements'); return; }
    choose(current => ({ ...current, consentAcknowledged: prompt.consentRequired || current.consentAcknowledged,
      confirmations: [...new Set([...current.confirmations, ...prompt.confirmations.filter(item => item.required).map(item => item.id)])] }));
  };
  const count = prompt.confirmations.filter(item => item.required).length + Number(prompt.consentRequired);
  const left = needs.filter(item => item.step === 'agreements').length;
  const reviewRow = (key: string, caption: string, value: string, at: Step, editable = true) => <div key={key} className="df-review-row">
    <div><small>{caption}</small><strong>{value || '—'}</strong>
      {needs.some(item => item.field === key) && <span className="df-error">{t('dropoffForm.checkMarked')}</span>}</div>
    {editable && <button type="button" disabled={!!mirror && (!staffEdit || key === 'photo') || locked}
      onClick={() => openItem(key, at)}>{label('Change')}</button>}
  </div>;
  const offeredFood = prompt.slots.filter(slot => (slot.includedCreditTHB ?? 0) > 0 || slot.extraCreditTHB !== undefined);
  const foodCard = offeredFood.length > 0 && <section className="df-card"><h2><Wallet />{label('Food credit')}</h2>
    {offeredFood.map(slot => <Fragment key={slot.id}>{prompt.slots.length > 1 && <strong>{draft.slots[slot.id]?.name || slot.name}</strong>}{foodField(slot)}</Fragment>)}</section>;
  const review = <section className="df-card">
    {prompt.slots.flatMap(slot => [
      reviewRow(fieldOf('name', slot.id), label('Child’s name'), draft.slots[slot.id]!.name, 'children'),
      reviewRow(fieldOf('age', slot.id), label('Age'), String(draft.slots[slot.id]!.ageYears ?? ''), 'children'),
    ])}
    {reviewRow('guardian', label('Your name'), draft.guardianName, 'children', !nameFixed)}
    {reviewRow('contact', label('Mobile number'), draft.guardianPhone, 'children', !phoneKept && !phoneFixed)}
    {reviewRow('app', label('Contact app'), CHANNEL_LABEL[contactChannel], 'children')}
    {contactChannel === 'line' && draft.guardianLineId !== undefined && reviewRow('line', 'LINE ID', draft.guardianLineId, 'children')}
    {reviewRow('photo', label('Pick-up photo'), groupSlots.some(slot => slot.photo === 'needed') ? label('Take photo') : label('Saved photo'), 'care')}
    {prompt.slots.map(slot => <Fragment key={slot.id}>{slot.saved && photoOf(slot)}
      {reviewRow(fieldOf('care', slot.id), label('Dietary / Allergic notes') + ' · ' + slot.name, draft.slots[slot.id]!.allergiesMedical, 'care', !slot.saved || careShown(slot))}
      {slot.medicalNotes !== undefined && reviewRow(fieldOf('medical', slot.id), label('Medical / Behavioural notes') + ' · ' + slot.name, draft.slots[slot.id]!.medicalNotes ?? '', 'care', !slot.saved || careShown(slot))}
    </Fragment>)}
  </section>;
  const onContinue = () => {
    if (reviewEdit) {
      if (needs.some(item => item.field === reviewEdit || reviewEdit.startsWith('medical:') && item.field === reviewEdit.replace('medical:', 'care:') || reviewEdit === 'photo' && item.field.startsWith('photo:'))) {
        setDoneTried(true); setNeedFocus(value => value + 1); return;
      }
      setReviewEdit(null); goTo('children'); return;
    }
    if (reviewing) {
      if ((!blocked || blocked.field.startsWith('photo:')) && photoMatches.current.size > 0) {
        for (const accept of photoMatches.current.values()) accept();
        setReviewWaiting(true);
        return;
      }
      if (blocked) { setDoneTried(true); openItem(blocked.field.startsWith('photo:') ? 'photo' : blocked.field, blocked.step); return; }
      setReviewAccepted(true); navigate('agreements'); return;
    }
    navigate(STEPS[Math.min(index + 1, 2)]!);
  };
  const titles = [prompt.slots.length > 1 ? 'Tell us about your children' : 'Tell us about your child', 'Photo and care notes', 'One last step'];
  const title = reviewing ? 'Welcome back' : reviewEdit ? 'Change your details' : titles[index]!;
  const showGuardian = showItem('guardian') && prompt.consentRequired && ((!nameFixed && !prompt.guardianKnown) || reviewEdit === 'guardian' || !!staffEdit && !draft.guardianName.trim());
  const mirrorOnly = !!mirror && !staffEdit;
  const ScrollContents = mirrorOnly ? 'div' : Fragment;
  return <div ref={shell} className={`df-shell ${theme}`} data-testid={mirror ? 'consent-mirror' : 'display-consent'}
    onBlurCapture={mirror ? undefined : () => { urgent.current = true; flush.current(); }}>
    <header className="df-head">
      <div className="df-tools"><img src={wordmark} alt={t('superviseConsent.playingToday')} />
        {!mirror && <div><LanguageSwitcher buttonClassName="min-h-11" /><button type="button" disabled={busy || helpAsked} onClick={() => setHelpAsked(true)}>{label('Help')}</button></div>}
      </div>
      <h1>{label(title)}</h1>
      {!reviewing && !reviewEdit && <nav aria-label={label('Child drop-off')} data-testid="consent-steps">
        {STEPS.map((name, at) => <button type="button" key={name} aria-current={at === index ? 'step' : undefined}
          data-past={at < index} disabled={!!mirror || locked} onClick={() => navigate(name)}>
          <b>{at < index ? '✓' : at + 1}</b>{label(['Details','Photo','Agreements'][at]!)}
          {at < 2 && <span>{label(at ? '& notes' : '& contact')}</span>}</button>)}
      </nav>}
    </header>
    <div ref={scroller} {...viewportEvents} className="df-scroll"
      {...(mirrorOnly ? { role: 'region', 'aria-label': 'Guest form', tabIndex: 0 } : {})}>
      <ScrollContents {...(mirrorOnly ? { inert: true, 'data-testid': 'read-only-guest-fields' } : {})}>
      {helpAsked && !mirror && <p role="status">{t('superviseConsent.teamComing')}</p>}
      {mirror && prompt.familyView?.popup && <p role="status">{prompt.familyView.popup === 'age' ? label('Age in years') :
        prompt.familyView.popup === 'camera' ? label('Pick-up photo') : label('Country code')} · {t('superviseConsent.mirrorFilling')}</p>}
      {staffEdit && prompt.familyView?.active != null && <p role="status">The guest is working in the highlighted field.</p>}
      {!mirror && receptionMustCorrectPhone && (step === 'agreements' || prompt.completed) &&
        <p role="status" data-testid="consent-reception-phone">{t('superviseConsent.checkMobileWithReception')}</p>}
      {prompt.completed || submitted && !prompt.notSaved ? <section className="df-card df-status" role="status" data-testid="consent-finished">
        <h2>{label(prompt.completed && !prompt.finishing ? 'Thank you!' : 'Sending your form')}</h2>
        <p>{label(prompt.completed && !prompt.finishing ? 'Your details have been sent to reception.' : 'Please wait…')}</p></section> : <>
      {reviewing && <>{review}{foodCard}</>}
      {reviewing && reviewWaiting && <p role="status">{t('display.sending')}</p>}
      {shows('children') && <>
        {childRows.some(Boolean) && <section className="df-card"><h2><Baby />{label('Child details')}</h2>{childRows}</section>}
        {(showGuardian || showItem('contact') || showItem('app') || showItem('line')) && <section className="df-card">
          {showGuardian && <div data-review-item="" data-consent-field="" data-answer-missing={missingField('guardian')}>
            <label htmlFor={guardianFieldId}>{label('Your name')}</label>
            <FormText id={guardianFieldId} value={draft.guardianName} maxLength={100} disabled={locked || readOnly}
              onChange={guardianName => edit(current => ({ ...current, guardianName }))} keyboardLayout="latin-only" testId="consent-guardian" />
            {needLine('guardian', label('Enter your name.'))}</div>}
          {showItem('contact') && <div data-review-item="" data-consent-field="" data-answer-missing={missingField('contact')}>
            <h2><Phone />{label('Mobile number')}</h2>
            {phoneKept || phoneFixed && !staffEdit ? <strong>{formatStoredPhone(draft.guardianPhone)}</strong> :
              <DropoffField value={consentPhoneShown(draft.guardianPhone)} onChange={guardianPhone => edit(current => ({ ...current, guardianPhone }))}>
                {(value, change) => <PhoneInput value={value} label="" translate dropoff popupTheme={theme} onCountryOpen={setCountryOpen}
                  disabled={locked || readOnly} onChange={change} showKeypad={kioskFlags.screenKeyboard && !mirror} />}
              </DropoffField>}
            {needLine('contact', contactProblem === 'empty' ? label('Enter your mobile number.') : !digitCount.valid ? label('Mobile number') + ' · ' + digitCount.length + ' / ' + digitCount.target : contactProblem ? t('superviseConsent.phoneInvalid') : t('dropoffForm.needContactConfirm'))}</div>}
          {asksConfirm && <label><ConsentCheckbox data-testid="public-consent-contact-confirm" checked={draft.contactConfirmed === true} disabled={!!mirror || locked || contactProblem !== null}
            onCheckedChange={value => choose(current => ({ ...current, contactConfirmed: value === true }))} /> {t('superviseConsent.confirmContact', { channel: CHANNEL_LABEL[contactChannel] })}</label>}
          {takesContact && showItem('app') && <div data-review-item="" data-consent-field=""><label>{label('Where can we reach you?')}</label>
            <ChannelSelector channel={contactChannel} kiosk={false} pillClassName="df-channel" onChange={value => { if (!locked && !readOnly) choose(current => ({ ...current, contactChannel: value })); }} /></div>}
          {contactChannel === 'line' && draft.guardianLineId !== undefined && showItem('line') && <div data-review-item="" data-consent-field="">
            <label>LINE ID <small>{label('Optional')}</small></label>
            <FormText ariaLabel="LINE ID" value={draft.guardianLineId} maxLength={100} disabled={readOnly || locked}
              onChange={guardianLineId => edit(current => ({ ...current, guardianLineId }))} keyboardLayout="latin-only" /></div>}
        </section>}
      </>}
      {shows('care') && <>
        {showItem('photo') && <section className="df-card" data-review-item="" data-consent-field="">
          <h2><Camera />{label('Pick-up photo')}</h2><div className="df-photo"><img src={picture ?? familyArt} alt={picture ? label('Pick-up photo') : ''} /><div>
          <p>{label(!groupSlots.length || !mirror && !familyCamera ? 'Our team will take your photo at the counter.' :
            prompt.slots.length > 1 ? 'Take one photo with all your children for pick-up verification.' : 'Take a photo with your child for pick-up verification.')}</p>
          {groupPhoto}</div></div>{prompt.slots.map(slot => <Fragment key={slot.id}>{photoOf(slot)}
            {needLine(fieldOf('photo', slot.id), label('Take a photo together before continuing.'))}</Fragment>)}</section>}
        {prompt.slots.map(slot => !showItem(fieldOf('care', slot.id)) && !showItem(fieldOf('medical', slot.id)) ? null : <section key={slot.id} data-review-item="" data-review-field={reviewEdit?.split(':')[0]} className="df-card" data-testid="consent-care">
          <h2><HeartPulse />{label('Care notes')} <small>{draft.slots[slot.id]?.name}</small></h2>
          {slot.saved ? careShown(slot) ? careField(slot) : <p>{t('superviseConsent.savedOnProfile')}</p> : <>
            <label className="df-allergy-label">{label('Dietary / Allergic notes')}</label>
            <FormText placeholder={t('superviseConsent.allergiesPlaceholder')} value={draft.slots[slot.id]!.allergiesMedical} maxLength={500} multiline disabled={locked || readOnly}
              testId="consent-allergies" keyboardLayout="latin-first" onChange={allergiesMedical => setChild(slot.id, { allergiesMedical })} />
            {slot.medicalNotes !== undefined && <><label className="df-medical-label">{label('Medical / Behavioural notes')}</label>
              <FormText value={draft.slots[slot.id]!.medicalNotes ?? ''} maxLength={500} multiline disabled={locked || readOnly}
                testId="consent-medical" keyboardLayout="latin-first" onChange={medicalNotes => setChild(slot.id, { medicalNotes })} /></>}</>}
          {needLine(fieldOf('care', slot.id), t('superviseConsent.careClearedLine', { name: slot.name }))}</section>)}
        {!reviewEdit && foodCard}
      </>}
      {shows('agreements') && !blocked && <section className="df-card df-checks" inert={!!mirror}>
        <h2><ClipboardCheck />{label('Please read and tick each box')} <small>{count - left} / {count}</small></h2>
        <button type="button" className="df-primary df-agree" disabled={locked || !!mirror} onClick={chooseAll}>{label('Agree to all')}</button>
        {prompt.consentRequired && <label data-answer-missing={missingField('consent')}><ConsentCheckbox checked={draft.consentAcknowledged} disabled={locked || !!mirror}
          data-testid="public-consent-ack" onCheckedChange={value => choose(current => ({ ...current, consentAcknowledged: value === true }))} />
          {label('I authorise Oto Play Park staff to supervise my child and use our photo for check-in and pick-up verification.')}</label>}
        {prompt.confirmations.map(item => <label key={item.id} data-answer-missing={missingField(fieldOf('confirm', item.id))}><ConsentCheckbox checked={draft.confirmations.includes(item.id)}
          disabled={locked || !!mirror} onCheckedChange={value => choose(current => ({ ...current, confirmations:
            value === true ? [...new Set([...current.confirmations, item.id])] : current.confirmations.filter(id => id !== item.id) }))} />
          {confirmationText(item, lang)}{!item.required && <small>{label('Optional')}</small>}</label>)}
        {(prompt.notSaved || autoSent.current === prompt.requestId && !submitted && familyFinished) && <p className="df-error" role="alert">{label('Could not submit. Please retry.')}
          <button onClick={pressDone} disabled={busy}>{label('Retry')}</button></p>}
        {left === 0 && !prompt.staffReady && <p role="status">{t('superviseConsent.waitForTeam')}</p>}
        {slowSend && <p role="status">{t('display.sending')}</p>}
        <small>{label('Your form sends automatically when all required boxes are ticked.')}</small>
        {teamPhotoLine && <p>{teamPhotoLine}</p>}
      </section>}
      </>}
      </ScrollContents>
    </div>
    {staffReviewEdit && <footer><button type="button" className="df-primary" onClick={() => setReviewEdit(null)}>{label('Save change')}</button></footer>}
    {!mirror && !prompt.completed && !submitted && <footer data-testid="consent-done-bar">
      {(index > 0 || !!reviewEdit) && <button type="button" onClick={() => {
        if (reviewEdit || agreementsOnly) { setReviewEdit(null); setReviewAccepted(false); goTo('children'); }
        else goTo(STEPS[index - 1]!);
      }}>{label('Back')}</button>}
      {step === 'agreements' && !reviewEdit && <span className="df-remaining">{left} {label('boxes left')}</span>}
      {(step !== 'agreements' || reviewing || !!reviewEdit) && <button type="button" className="df-primary" disabled={locked}
        onClick={onContinue}>{label(reviewEdit ? 'Save change' : reviewing ? 'All correct' : 'Continue')} <span aria-hidden="true">→</span></button>}
    </footer>}
    <Dialog open={cameraOpen && !mirror} onOpenChange={setCameraOpen}>
      <DialogContent className={`df-popup ${theme} w-[94vw] max-w-lg text-foreground`}><DialogTitle>{label('Pick-up photo')}</DialogTitle>
        <p>{label('By taking this photo, I consent to OTO Play Park photographing us for check-in and pick-up verification.')}</p>
        <CameraCapture lang={lang} autoStart countdownSeconds={DISPLAY_PHOTO_COUNTDOWN_S} maxEdge={DISPLAY_CONSENT_PHOTO_EDGE}
          value={capturedFrame} onClear={() => setCapturedFrame(undefined)} onCapture={url => {
            setCapturedFrame(url);
            if (localPhoto) { localPhoto.capture(url); setGroupPreview(url); setCameraOpen(false); }
          }} upload={takesPhotos ? uploadGroup : undefined} onUploaded={id => { if (id) setCameraOpen(false); }}
          unavailableNote={label('Our team will take your photo at the counter.')}
          onCameraTrouble={trouble => { setCameraTrouble(trouble); if (trouble) setCameraOpen(false); }} />
      </DialogContent>
    </Dialog>
    <Dialog open={ageFor !== null} onOpenChange={open => { if (!open) setAgeFor(null); }}>
      <DialogContent className={`df-popup df-age-popup ${theme} max-w-sm text-foreground`}><DialogTitle>{label('Age in years')}</DialogTitle>
        <div className="grid grid-cols-4 gap-2">{Array.from({ length: olderAges ? 18 : 13 }, (_, age) =>
          <Button type="button" key={age} variant="outline" onClick={() => {
            if (!ageFor || locked || readOnly) return;
            const child = draft.slots[ageFor]!;
            setChild(ageFor, { ageYears: age, dateOfBirth: child.ageYears === age ? child.dateOfBirth : null }); setAgeFor(null);
          }}>{age}</Button>)}</div>
        {!olderAges && <Button variant="outline" onClick={() => setOlderAges(true)}>{label('Age')} 13–17</Button>}
      </DialogContent>
    </Dialog>
  </div>;
}

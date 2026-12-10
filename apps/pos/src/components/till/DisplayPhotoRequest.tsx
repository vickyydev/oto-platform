import { useEffect, useRef, useState } from 'react';
import { Camera, CameraOff, CheckCircle2, Loader2, X } from 'lucide-react';
import {
  DISPLAY_CONSENT_PHOTO_EDGE, DISPLAY_PHOTO_CAMERA_MAX_MS,
  type DisplayPhotoAction, type DisplayPhotoDocumentPrompt, type DisplayPhotoUnavailableReason,
} from '@oto/shared';
import { CameraCapture } from '@/components/shared/CameraCapture';
import { Button } from '@/components/ui/button';
import { useLanguage } from '@/i18n/LanguageContext';
import type { DisplayPhotoForm } from '@/api/consentPhoto';
import { useCameraPresence } from './DisplayChildPhoto';

/**
 * SCRUM-1088 — THE PHOTO STAFF ASK THIS DISPLAY TO TAKE.
 *
 * Staff press "Take it on the customer display" on the till; the till puts
 * this screen on the one display it names. The screen says whose photo it is
 * (never a name) and opens the camera by itself; SCRUM-1230 — the live picture
 * waits for the family's press of "Take the photo", which runs the countdown
 * and takes it (the till waits `DISPLAY_PHOTO_TAKEN_MS` for it). It scales it
 * down and sends it to the platform for this
 * request by the route the family's own form photo uses (SCRUM-857), then
 * tells the till which file it is. The family can press Cancel. With no
 * camera, a refused camera, a camera nobody allowed within
 * `DISPLAY_PHOTO_CAMERA_MAX_MS`, a camera that would not start, or a picture
 * that could not be sent, the
 * screen says the team will take the photo at the counter and tells the till,
 * which offers its own camera. Staff keep or retake the picture on the till:
 * the family has no retake here.
 *
 * The answers go to the till one at a time, in order (`started`, then one
 * final answer); a lost reply goes again under the same action id, and a
 * refusal (the till moved on) is let go quietly.
 */

/** Two tries for the picture, this far apart. */
const UPLOAD_TRIES = 2;
const UPLOAD_RETRY_MS = 2_000;

type Phase =
  | { kind: 'opening' }
  | { kind: 'sending' }
  | { kind: 'sent' }
  | { kind: 'unavailable'; reason: DisplayPhotoUnavailableReason }
  | { kind: 'cancelled' };

type PhotoAnswer =
  | { action: 'started' }
  | { action: 'taken'; fileId: string }
  | { action: 'unavailable'; reason: DisplayPhotoUnavailableReason }
  | { action: 'cancelled' };

/** Where a request the box already holds a final answer for stands, after this screen was reloaded. */
function heldPhase(prompt: DisplayPhotoDocumentPrompt): Phase {
  const held = prompt.answer?.payload;
  if (held?.action === 'taken') return { kind: 'sent' };
  if (held?.action === 'unavailable') return { kind: 'unavailable', reason: held.reason };
  if (held?.action === 'cancelled') return { kind: 'cancelled' };
  return { kind: 'opening' };
}

const wait = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });

export function DisplayPhotoRequest({ prompt, sendAnswer, sendPhoto }: {
  prompt: DisplayPhotoDocumentPrompt;
  /** Tell the till: resolved true once the box holds it, false when it was refused or could not be sent. */
  sendAnswer: (payload: DisplayPhotoAction, actionId: string) => Promise<boolean>;
  /** Store the picture on the platform for this request; answered with the stored file's id. */
  sendPhoto: (form: DisplayPhotoForm, dataUrl: string) => Promise<string>;
}) {
  const { t, lang } = useLanguage();
  const presence = useCameraPresence(true);
  const [phase, setPhase] = useState<Phase>(() => heldPhase(prompt));
  const [picture, setPicture] = useState<string | undefined>(undefined);
  const live = useRef(false);
  const ended = useRef(phase.kind !== 'opening');
  const mounted = useRef(true);
  useEffect(() => () => { mounted.current = false; }, []);

  // One answer at a time, in the order given, each under its own action id.
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const answers = useRef({ prompt, sendAnswer });
  answers.current = { prompt, sendAnswer };
  const tell = (answer: PhotoAnswer) => {
    const actionId = crypto.randomUUID();
    const { requestId, photoId } = answers.current.prompt;
    queue.current = queue.current.then(() => answers.current.sendAnswer({ requestId, photoId, ...answer } as DisplayPhotoAction, actionId))
      .catch(() => false);
  };
  const finish = (next: Exclude<Phase, { kind: 'opening' } | { kind: 'sending' }>, answer: PhotoAnswer) => {
    if (ended.current) return;
    ended.current = true;
    setPhase(next);
    tell(answer);
  };

  // Started as soon as the screen knows it has a camera; no camera at all is said without asking for one.
  const began = useRef(ended.current || prompt.answer?.payload.action === 'started');
  useEffect(() => {
    if (ended.current) return;
    if (presence === 'none') finish({ kind: 'unavailable', reason: 'none' }, { action: 'unavailable', reason: 'none' });
    else if (presence === 'available' && !began.current) {
      began.current = true;
      tell({ action: 'started' });
    }
    // `finish` and `tell` read the latest request from refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [presence]);

  // A camera nobody allowed (an unanswered permission prompt) is switched off after a while, as refused.
  useEffect(() => {
    if (ended.current) return;
    const timer = setTimeout(() => {
      if (!live.current) finish({ kind: 'unavailable', reason: 'refused' }, { action: 'unavailable', reason: 'refused' });
    }, DISPLAY_PHOTO_CAMERA_MAX_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The picture's id is minted once, so a resend is the same file.
  const pictureId = useRef(crypto.randomUUID());
  const upload = async (dataUrl: string): Promise<string> => {
    setPhase({ kind: 'sending' });
    const form = { id: pictureId.current, visitorId: prompt.photoId, slotId: prompt.subject };
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await sendPhoto(form, dataUrl);
      } catch (failure) {
        if (attempt >= UPLOAD_TRIES || !mounted.current || ended.current) throw failure;
        await wait(UPLOAD_RETRY_MS);
      }
    }
  };
  const uploaded = (fileId: string | null) => {
    if (fileId) finish({ kind: 'sent' }, { action: 'taken', fileId });
    else finish({ kind: 'unavailable', reason: 'not_sent' }, { action: 'unavailable', reason: 'not_sent' });
  };
  // The camera is only opened once this screen's own device check found one, so
  // a camera that then will not start (busy, interrupted) is `failed`, never
  // `none`: the till keeps offering this display, as it can be tried again.
  const trouble = (value: 'refused' | 'none' | null) => {
    if (value === null) { live.current = true; return; }
    const reason = value === 'refused' ? 'refused' : 'failed';
    finish({ kind: 'unavailable', reason }, { action: 'unavailable', reason });
  };

  const collector = prompt.subject === 'collector';
  const title = collector ? t('displayPhoto.collectorTitle') : t('superviseConsent.photoTitle');
  const instructions = collector ? t('displayPhoto.collectorInstructions') : t('superviseConsent.photoInstructions');
  const camera = presence === 'available' && (phase.kind === 'opening' || phase.kind === 'sending');
  const notice = phase.kind === 'unavailable'
    ? phase.reason === 'refused' ? t('camera.blocked') : phase.reason === 'none' ? t('camera.none')
      : phase.reason === 'failed' ? t('camera.notStarted') : t('camera.saveFailed')
    : null;

  return <main className="flex-1 min-h-0 overflow-y-auto flex flex-col items-center justify-center gap-4 p-6 text-center" data-testid="display-photo-request">
    <h1 className="flex items-center gap-3 text-3xl font-bold"><Camera className="h-8 w-8 shrink-0 text-primary" />{title}</h1>
    <p className="max-w-2xl text-lg text-foreground/70">{instructions}</p>
    <div className="w-full max-w-2xl">
      {camera && <CameraCapture lang={lang} autoStart countdownSeconds={prompt.countdownSeconds} retakeAllowed={false}
        maxEdge={DISPLAY_CONSENT_PHOTO_EDGE} unavailableNote={t('displayPhoto.byTeam')}
        value={picture} onCapture={setPicture} onClear={() => setPicture(undefined)}
        upload={upload} onUploaded={uploaded} onCameraTrouble={trouble} />}
      {presence === 'unknown' && phase.kind === 'opening' && <p role="status" className="flex items-center justify-center gap-2 text-lg">
        <Loader2 className="h-5 w-5 animate-spin" />{t('camera.starting')}</p>}
      {notice && <p role="status" className="flex flex-col items-center gap-2 text-xl" data-testid="display-photo-unavailable">
        <CameraOff className="h-10 w-10" /><span className="font-semibold">{notice}</span><span className="text-lg text-foreground/70">{t('displayPhoto.byTeam')}</span></p>}
      {phase.kind === 'sent' && <p role="status" className="flex items-center justify-center gap-2 text-xl" data-testid="display-photo-sent">
        <CheckCircle2 className="h-6 w-6 shrink-0 text-primary" />{t('superviseConsent.photoReceived')}</p>}
    </div>
    {(phase.kind === 'opening') && <Button size="lg" variant="outline" className="h-14 min-w-48 rounded-2xl text-lg"
      data-testid="display-photo-cancel"
      onClick={() => finish({ kind: 'cancelled' }, { action: 'cancelled' })}>
      <X className="mr-2 h-5 w-5" />{t('displayPhoto.cancel')}
    </Button>}
  </main>;
}

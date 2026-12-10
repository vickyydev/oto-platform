import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Camera, RotateCcw, CameraOff, Loader2, AlertTriangle } from 'lucide-react';
import { tFor } from '@/i18n/LanguageContext';
import type { SupportedLang } from '@/i18n/types';
import type { DisplayPhotoSubject } from '@oto/shared';
import type { DisplayPhotoFailure, DisplayPhotoOffer } from '@/lib/displayPhoto';
import { DisplayPhotoChoice, type DisplayPhotoPhase } from './DisplayPhotoChoice';

type CamState = 'idle' | 'requesting' | 'live' | 'captured' | 'denied' | 'unavailable';

interface CameraCaptureProps {
  // Current captured photo (data URL), if any — lets the parent lift the photo
  // into shared state so both screens stay in sync.
  value?: string;
  onCapture: (dataUrl: string) => void;
  onClear?: () => void;
  className?: string;
  /**
   * S2-13 round 3 — store the photo on the platform once it is taken. Given,
   * the frame is uploaded straight after capture (through the presigned path
   * the caller wraps) and `onUploaded` hears the stored file's id — or null
   * when the photo is retaken or did not save. Absent, nothing leaves the
   * browser and the component behaves exactly as before.
   */
  upload?: (dataUrl: string) => Promise<string>;
  onUploaded?: (fileId: string | null) => void;
  /** The customer's language, on a customer-facing screen. Left out, English. */
  lang?: SupportedLang;
  /**
   * SCRUM-857 — the longest edge of the taken picture, in pixels. Given, the
   * frame is scaled down before it is handed up, so a photo sent from the
   * customer display is small. Left out, the camera's own size as before.
   */
  maxEdge?: number;
  /**
   * SCRUM-857 — what to tell the person when the camera is blocked or absent.
   * Left out, the till's own line (continue without a photo); the customer
   * display says reception will take the photo instead.
   */
  unavailableNote?: string;
  /**
   * SCRUM-943 — the camera here cannot be used: it was refused, or there is
   * none (`null` once it works). The paired display tells the till, so staff
   * know to take the photo there.
   */
  onCameraTrouble?: (trouble: 'refused' | 'none' | null) => void;
  /**
   * SCRUM-1088 — the photo staff ask the paired display to take: the camera
   * opens by itself (no Start button), and the family gets no Retake, Save
   * again or Try again — staff keep or retake it on the till. Left out, the
   * camera is the person's own to start, as before.
   *
   * SCRUM-1230 — THE CAMERA OPENS AND WAITS; A PRESS TAKES THE PICTURE (the
   * owner, 10 December: the screen took the picture after 3 seconds whether
   * the family was ready or not). With `countdownSeconds` the live picture
   * stays live with one large "Take the photo" button; that press runs the
   * countdown and the photo is taken at 0. Nothing is taken without it. The
   * picture then shows with "Take again" (where a retake is allowed).
   */
  autoStart?: boolean;
  countdownSeconds?: number;
  retakeAllowed?: boolean;
  /**
   * SCRUM-1220 — the words on the button that opens the camera. Left out,
   * "Start camera" as before; the family's own photo on the drop-off form says
   * "Take photo" (SCRUM-1230: that press opens the camera and it waits).
   */
  startLabel?: string;
  /**
   * SCRUM-1088 — on a staff screen, the paired customer display can take this
   * photo (`useDisplayPhoto`): staff get "Take it on the customer display"
   * beside "Use this tablet's camera". The display's picture is handed to
   * `onCapture` and `upload` exactly as a frame from this camera. Left out (or
   * no display to ask), the camera is as before.
   */
  display?: { offer: DisplayPhotoOffer | undefined; subject: DisplayPhotoSubject };
  /**
   * SCRUM-1240 — the staff iPad's own drop-off photo: the back camera opens
   * first, and any camera when there is no back one. Left out (the family's
   * screen), the front camera as before.
   */
  preferBackCamera?: boolean;
}

/** SCRUM-1240 — what the camera is asked for: the back one first on a staff tablet, else the front one. */
export const cameraRequest = (preferBackCamera: boolean): MediaStreamConstraints => ({
  video: { facingMode: preferBackCamera ? { ideal: 'environment' } : 'user' },
  audio: false,
});

/** SCRUM-1240 — a back camera refused for its kind, not by the person, is asked again as any camera. */
export const retryAnyCamera = (err: unknown): boolean => {
  const name = (err as DOMException | undefined)?.name;
  return name === 'OverconstrainedError' || name === 'NotFoundError' || name === 'NotReadableError';
};

type SaveState = 'idle' | 'saving' | 'saved' | 'failed';

/**
 * Reusable live-camera photo capture. Uses the REAL getUserMedia stream (front
 * camera), grabs a JPEG frame to a canvas, and hands the data URL up. Degrades
 * gracefully when the camera is blocked or absent so the flow can still proceed
 * with no photo (the caller decides whether a photo is mandatory). Always stops
 * the stream on capture and on unmount so the camera light goes off.
 */
export function CameraCapture({
  value, onCapture, onClear, className, upload, onUploaded, lang, maxEdge, unavailableNote, onCameraTrouble,
  autoStart = false, countdownSeconds, retakeAllowed = true, startLabel, display, preferBackCamera = false,
}: CameraCaptureProps) {
  const t = tFor(lang ?? 'en');
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [state, setState] = useState<CamState>(value ? 'captured' : 'idle');
  const [save, setSave] = useState<SaveState>('idle');
  const [saveError, setSaveError] = useState<string | null>(null);
  // The frame being saved; a retake supersedes it, so a late answer is dropped.
  const pendingRef = useRef<string | null>(null);
  // SCRUM-857 — a camera that answers after the component has gone (the form
  // moved on, the display went back to idle) is switched off at once, so no
  // camera light is left on between customers.
  const mountedRef = useRef(true);

  const store = async (dataUrl: string) => {
    if (!upload) return;
    pendingRef.current = dataUrl;
    setSave('saving');
    setSaveError(null);
    try {
      const fileId = await upload(dataUrl);
      if (pendingRef.current !== dataUrl) return;
      setSave('saved');
      onUploaded?.(fileId);
    } catch (err) {
      if (pendingRef.current !== dataUrl) return;
      setSave('failed');
      setSaveError(err instanceof Error ? err.message : t('camera.saveFailed'));
      onUploaded?.(null);
    }
  };

  const stop = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  };

  // SCRUM-1088 — only the latest start keeps its camera: one that answers after
  // another start (or after the component went) is switched off at once.
  const attemptRef = useRef(0);
  const start = async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setState('unavailable');
      return;
    }
    const attempt = (attemptRef.current += 1);
    setState('requesting');
    try {
      const stream = await navigator.mediaDevices.getUserMedia(cameraRequest(preferBackCamera)).catch((err: unknown) => {
        if (preferBackCamera && retryAnyCamera(err)) return navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        throw err;
      });
      if (!mountedRef.current || attempt !== attemptRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => undefined);
      }
      setState('live');
    } catch (err) {
      if (!mountedRef.current || attempt !== attemptRef.current) return;
      const name = (err as DOMException)?.name;
      setState(name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : 'unavailable');
    }
  };

  // SCRUM-943 — whoever asked hears when the camera cannot be used, and when it can again.
  const troubleHeard = useRef(onCameraTrouble);
  troubleHeard.current = onCameraTrouble;
  useEffect(() => {
    if (state === 'denied') troubleHeard.current?.('refused');
    else if (state === 'unavailable') troubleHeard.current?.('none');
    else if (state === 'live') troubleHeard.current?.(null);
  }, [state]);

  // Stop the stream when the component goes away (camera light off).
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; attemptRef.current += 1; stop(); };
  }, []);

  // SCRUM-1088 — the display's photo screen opens its camera by itself.
  const startNow = useRef(start);
  startNow.current = start;
  useEffect(() => {
    if (autoStart) void startNow.current();
  }, [autoStart]);

  // SCRUM-857 — a photo that arrives from elsewhere (the family took it on
  // their own screen while staff have this one open) is shown here at once,
  // unless the camera here is live or starting, which is someone taking one.
  useEffect(() => {
    if (value) setState((current) => (current === 'live' || current === 'requesting' ? current : 'captured'));
    else setState((current) => (current === 'captured' ? 'idle' : current));
  }, [value]);

  const capture = () => {
    const video = videoRef.current;
    if (!video) return;
    const sourceW = video.videoWidth || 320;
    const sourceH = video.videoHeight || 240;
    const scale = maxEdge ? Math.min(1, maxEdge / Math.max(sourceW, sourceH)) : 1;
    const w = Math.round(sourceW * scale);
    const h = Math.round(sourceH * scale);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, w, h);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.7);
    stop();
    setState('captured');
    onCapture(dataUrl);
    void store(dataUrl);
  };

  // SCRUM-1088 — the countdown, and the photo taken at 0. SCRUM-1230 — it runs
  // only once the person pressed "Take the photo" on the live picture
  // (`counting`); a camera that stops or starts again waits for a new press.
  const [count, setCount] = useState<number | null>(null);
  const [counting, setCounting] = useState(false);
  const captureNow = useRef(capture);
  captureNow.current = capture;
  useEffect(() => {
    if (state !== 'live') setCounting(false);
  }, [state]);
  useEffect(() => {
    if (state !== 'live' || !countdownSeconds || !counting) {
      setCount(null);
      return;
    }
    let left = countdownSeconds;
    setCount(left);
    const timer = setInterval(() => {
      left -= 1;
      if (left > 0) { setCount(left); return; }
      clearInterval(timer);
      setCount(null);
      setCounting(false);
      captureNow.current();
    }, 1_000);
    return () => clearInterval(timer);
  }, [state, countdownSeconds, counting]);

  /** The picture on screen is withdrawn: the caller forgets it and its stored file. */
  const withdraw = () => {
    pendingRef.current = null;
    if (upload) {
      setSave('idle');
      setSaveError(null);
      onUploaded?.(null);
    }
    onClear?.();
  };

  // SCRUM-1088 — the photo the till asks the customer display to take.
  const offer = display?.offer;
  const [remote, setRemote] = useState<{ phase: DisplayPhotoPhase; taken: boolean; failure: DisplayPhotoFailure | null;
    /** The display last asked: a "no camera" line belongs to it. */ displayId?: string }>(
    { phase: 'idle', taken: false, failure: null });
  // The choice stays drawn while it has something to say: a display was asked and answered, even
  // when that answer ("no camera") left no display to offer, so staff read why beside their own camera.
  const choice = !!offer && (offer.displays.length > 0 || offer.notConnected
    || remote.phase !== 'idle' || remote.failure !== null || remote.taken);
  // A display that said it has no camera and is offered again (its ten minutes ran out) starts clean.
  const offeredIds = offer?.displays.map((item) => item.id).join('\n') ?? '';
  useEffect(() => {
    const ids = offeredIds.split('\n');
    setRemote((current) => current.failure === 'none' && current.displayId && ids.includes(current.displayId)
      ? { ...current, failure: null } : current);
  }, [offeredIds]);
  const endRemote = useRef<(() => void) | null>(null);
  // Closing the dialog (this frame going) ends a request still running.
  useEffect(() => () => { endRemote.current?.(); endRemote.current = null; }, []);
  // The display's picture goes through the same hands as this camera's frame, as they are when it arrives.
  const accept = useRef<(dataUrl: string) => void>(() => undefined);
  accept.current = (dataUrl: string) => {
    stop();
    setState('captured');
    onCapture(dataUrl);
    void store(dataUrl);
  };
  const askDisplay = (displayId: string) => {
    if (!display?.offer) return;
    endRemote.current?.();
    endRemote.current = null;
    if (state === 'captured' || value) withdraw();
    stop();
    attemptRef.current += 1;
    setState('idle');
    let mine = true;
    const end = display.offer.ask(display.subject, displayId, (event) => {
      if (!mine || !mountedRef.current) return;
      if (event.state === 'asking' || event.state === 'started' || event.state === 'collecting') {
        setRemote({ phase: event.state, taken: false, failure: null, displayId });
        return;
      }
      mine = false;
      endRemote.current = null;
      if (event.state === 'taken') {
        setRemote({ phase: 'idle', taken: true, failure: null, displayId });
        accept.current(event.dataUrl);
      } else setRemote({ phase: 'idle', taken: false, failure: event.reason === 'stopped' ? null : event.reason, displayId });
    });
    if (mine) endRemote.current = () => { mine = false; end(); };
  };
  const cancelDisplay = () => {
    endRemote.current?.();
    endRemote.current = null;
    setRemote({ phase: 'idle', taken: false, failure: null });
  };
  const remoteRunning = remote.phase !== 'idle';

  const retake = () => {
    cancelDisplay();
    withdraw();
    void start();
  };
  const startHere = () => {
    cancelDisplay();
    void start();
  };

  return (
    <div className={className}>
      <div className="relative aspect-[4/3] w-full overflow-hidden rounded-2xl border border-foreground/10 bg-black/40">
        {/* The video element must stay mounted so the ref is ready before play. */}
        <video
          ref={videoRef}
          playsInline
          muted
          className={`h-full w-full object-cover ${state === 'live' ? '' : 'hidden'}`}
        />

        {(state === 'captured' && value) && (
          <img src={value} alt={t('camera.capturedAlt')} className="h-full w-full object-cover" />
        )}

        {state === 'live' && count !== null && (
          <div className="absolute inset-0 flex items-center justify-center" data-testid="camera-countdown">
            <span className="text-9xl font-black text-white drop-shadow-lg">{count}</span>
          </div>
        )}

        {state === 'captured' && save === 'saving' && (
          <div className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-2 bg-black/60 py-2 text-sm text-white/80">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>{t('camera.saving')}</span>
          </div>
        )}

        {state === 'captured' && save === 'failed' && (
          <div className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-2 bg-black/70 px-3 py-2 text-center text-sm text-amber-300">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{saveError ?? t('camera.saveFailed')}</span>
          </div>
        )}

        {state === 'idle' && !remoteRunning && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-foreground/50">
            <Camera className="h-12 w-12" />
            <span className="text-base">{t('camera.noPhoto')}</span>
          </div>
        )}

        {state === 'idle' && remoteRunning && (
          <div className="absolute inset-0 flex items-center justify-center text-foreground/60" data-testid="camera-display-waiting">
            <Loader2 className="h-10 w-10 animate-spin" />
          </div>
        )}

        {state === 'requesting' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-foreground/60">
            <Loader2 className="h-10 w-10 animate-spin" />
            <span className="text-base">{t('camera.starting')}</span>
          </div>
        )}

        {(state === 'denied' || state === 'unavailable') && (
          // SCRUM-943 — readable on a light screen too (the inks and the veil
          // are the screen's own, `--cd-camera-*`); the dark look is as it was.
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-6 text-center bg-(--cd-camera-veil) text-(--cd-camera-notice)" data-testid="camera-notice">
            <CameraOff className="h-10 w-10" />
            <span className="text-base font-semibold">
              {state === 'denied' ? t('camera.blocked') : t('camera.none')}
            </span>
            <span className="text-sm text-(--cd-camera-note)">
              {unavailableNote ?? t('camera.continueWithout')}
            </span>
          </div>
        )}
      </div>

      {state === 'live' && count !== null && (
        <p role="status" className="mt-3 text-center text-lg font-semibold">{t('displayPhoto.countdown', { seconds: count })}</p>
      )}

      <div className="mt-3 flex gap-3">
        {state === 'idle' && !autoStart && !choice && (
          <Button size="lg" className="h-14 flex-1 rounded-2xl text-lg" onClick={() => void start()} data-testid="camera-start">
            <Camera className="mr-2 h-5 w-5" /> {startLabel ?? t('camera.start')}
          </Button>
        )}
        {state === 'live' && !countdownSeconds && (
          <Button size="lg" className="h-14 flex-1 rounded-2xl text-lg" onClick={capture}>
            <Camera className="mr-2 h-5 w-5" /> {t('camera.take')}
          </Button>
        )}
        {/* SCRUM-1230 — the second press: large and plain, it runs the countdown. */}
        {state === 'live' && !!countdownSeconds && !counting && (
          <Button size="lg" className="h-20 flex-1 rounded-2xl text-2xl font-bold" onClick={() => setCounting(true)}
            data-testid="camera-take-now">
            <Camera className="mr-3 h-7 w-7" /> {t('camera.takeThePhoto')}
          </Button>
        )}
        {state === 'captured' && retakeAllowed && !(choice && remote.taken) && (
          <Button
            size="lg"
            variant="outline"
            className="h-14 flex-1 rounded-2xl border-foreground/20 bg-foreground/5 text-lg text-foreground hover:bg-foreground/10"
            onClick={retake}
          >
            <RotateCcw className="mr-2 h-5 w-5" /> {t(countdownSeconds ? 'camera.takeAgain' : 'camera.retake')}
          </Button>
        )}
        {state === 'captured' && save === 'failed' && value && retakeAllowed && (
          <Button size="lg" className="h-14 flex-1 rounded-2xl text-lg" onClick={() => void store(value)}>
            <RotateCcw className="mr-2 h-5 w-5" /> {t('camera.saveAgain')}
          </Button>
        )}
        {(state === 'denied' || state === 'unavailable') && retakeAllowed && (
          <Button
            size="lg"
            variant="outline"
            className="h-14 flex-1 rounded-2xl border-foreground/20 bg-foreground/5 text-lg text-foreground hover:bg-foreground/10"
            onClick={startHere}
          >
            <RotateCcw className="mr-2 h-5 w-5" /> {t('camera.tryAgain')}
          </Button>
        )}
      </div>

      {choice && offer && state !== 'live' && state !== 'requesting' && (
        <DisplayPhotoChoice offer={offer} phase={remote.phase} taken={state === 'captured' && remote.taken}
          failure={state === 'captured' ? null : remote.failure}
          tablet={state === 'idle' || state === 'captured' && remote.taken}
          onAsk={askDisplay} onCancel={cancelDisplay}
          onTablet={state === 'captured' ? retake : startHere} />
      )}
    </div>
  );
}

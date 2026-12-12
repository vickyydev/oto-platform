import { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, Monitor } from 'lucide-react';
import {
  DisplayPaymentSchema, DisplayPhotoDocumentPromptSchema, DisplayTotalsSchema, StationSessionDocumentSchema,
  IDENTIFY_PROGRESS_INTENT, type IdentifyProgress, validateMessagingPhone, readDisplayFnbCart, readDisplayMerchCart, readDisplayTenderCart, type DisplayPhotoAction, type StationIntent,
  BIRTHDAY_FORM_INTENT, type BirthdayFormEntries,
} from '@oto/shared';
import { TenderCustomerDisplay } from '@/components/shared/TenderCustomerDisplay';
import { BirthdayCustomerDisplay } from '@/components/display/BirthdayCustomerDisplay';
import { readBirthdayDisplay } from '@/components/display/birthdayDisplay';
import { displayApi, DisplayError, newDisplayCredential, newerDisplaySession, readDisplayCredential, rememberDisplayCredential, type DisplaySession } from '@/api/display';
import { displayBridgeApi, watchBridgeSnapshots } from '@/api/bridge';
import { sendDisplayConsentPhoto } from '@/api/consentPhoto';
import { ApiError } from '@/api/client';

/**
 * OD-10 (offline plan Round 3): the display follows its BOX. Once it knows its
 * station it reads the document through the station bridge with its paired
 * credential, so it keeps working while the box works without the platform.
 * Pairing itself still needs the platform. A disconnected display keeps its
 * last screen for fifteen seconds from the last byte it heard, then hides the
 * total behind a paused notice. Only a document it accepts lifts that notice.
 */
const GRACE_MS = 15_000;
/** The box has the guest's answer but the till still hasn't taken it. */
export const TILL_ANSWER_WAIT_MS = 15_000;
/**
 * SCRUM-973 — nothing heard from the box for this long says "Reconnecting".
 * The box sends a heartbeat on the stream every five seconds and a poll answers
 * every second, so this is one heartbeat missed and a little: a line that went
 * silent without the browser knowing (the box or the counter's network gone,
 * the device's own still up) is said within it, not at the stream's twelve-
 * second deadline (`watchBridgeSnapshots`).
 */
export const DISPLAY_SILENCE_MS = 8_000;
/** The gap between polls when no stream is open; a stream replaces polling altogether. */
const POLL_GAP_MS = 1_000;
/** The counter must free the previous guest edit before the display can send the next. */
const FORM_ACK_POLL_MS = 125;
const PAIRING_POLL_GAP_MS = 2_000;
/** SCRUM-943 — a family's fill whose reply was lost goes again after this long, while the box answers. */
export const FILL_RESEND_MS = 3_000;
/**
 * SCRUM-1088 — an answer to the till's photo request is sent this many times
 * at most, under one action id: a lost reply goes again after
 * `PHOTO_ANSWER_RETRY_MS`, a refusal for an older copy of the document goes
 * again at once on the newer one, and any other refusal (the till moved on)
 * is let go.
 */
export const PHOTO_ANSWER_TRIES = 6;
export const PHOTO_ANSWER_RETRY_MS = 2_000;
const PHOTO_ANSWER_INTENT = 'display.photo';
/** The family form's answer kind (`fill`, `done`, …) of an intent or answer payload. */
function actionOf(value: unknown): unknown {
  return (value as { action?: unknown } | null | undefined)?.action;
}
/** SCRUM-1041 — a language this screen can show, as the station names it. */
function isDisplayLanguage(value: string): value is SupportedLang {
  return LANGUAGES.some((option) => option.code === value);
}

function asDisplayError(failure: unknown): unknown {
  if (failure instanceof DisplayError) return failure;
  if (failure instanceof ApiError) return new DisplayError(failure.status, failure.code, failure.message);
  if (failure instanceof DOMException && failure.name === 'AbortError') return failure;
  return new DisplayError(0, 'DISPLAY_UNAVAILABLE', 'Connection interrupted. Please retry when the connection returns.');
}

async function readThroughBox(stationId: string | null, bearer: string, signal: AbortSignal): Promise<DisplaySession> {
  if (!stationId) return displayApi.session(bearer, signal);
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal.addEventListener('abort', abort, { once: true });
  if (signal.aborted) abort();
  const deadline = setTimeout(abort, 5_000);
  try {
    return await displayBridgeApi.session(stationId, bearer, controller.signal);
  } catch (failure) {
    throw asDisplayError(failure);
  } finally {
    clearTimeout(deadline);
    signal.removeEventListener('abort', abort);
  }
}

import { CustomerDisplay } from '@/components/till/CustomerDisplay';
import { Button } from '@/components/ui/button';
import { useLanguage } from '@/i18n/LanguageContext';
import { LANGUAGES, type SupportedLang } from '@/i18n/types';
import type { ContactChannel } from '@/types';
import { readTicketDisplayView } from '@/lib/displaySession';
import { useHeldSaleKey, useLanguageChoice } from '@/lib/languageChoice';
import { useDisplayTheme } from '@/lib/displayTheme';
import { displayErrorText } from '@/lib/customerDisplayCopy';
import { PublicSavedChildrenReview } from '@/components/shared/PublicSavedChildrenReview';
import { FnbCustomerDisplay, type FnbCustomerStage } from '@/components/fnb/FnbCustomerDisplay';
import { PublicMerchCustomerDisplay, type PublicMerchStage } from '@/components/merch/PublicMerchCustomerDisplay';
import { PublicConsentCapture } from '@/components/till/PublicConsentCapture';
import { DisplayPhotoRequest } from '@/components/till/DisplayPhotoRequest';
import { FORM_RECONNECTING_LINE } from '@/components/till/consentFormLayout';
import { clearConsentDraft } from '@/lib/consentDraftStore';
import { goesAgainByItself, sentAgainWhenBack } from '@/lib/displaySendQueue';
import { displayIdleForUpdate, setDisplayIdle } from '@/pwa/displayIdle';

/** Pairing and station polling deliberately live outside every staff provider. */
export default function Display() {
  const { lang, setLang, t } = useLanguage();
  const [connection, setConnection] = useState<'connected' | 'reconnecting' | 'paused'>('connected');
  /** SCRUM-973 — nothing heard from the box for `DISPLAY_SILENCE_MS`: "Reconnecting" is said, the grace untouched. */
  const [silent, setSilent] = useState(false);
  const grace = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const streaming = useRef(false);
  /** The last byte from the box on either path: a stream chunk or a poll reply. */
  const lastHeard = useRef(Date.now());
  const disconnect = useCallback((knownGoodAt = lastHeard.current) => {
    if (grace.current !== undefined) return;
    setConnection('reconnecting');
    grace.current = setTimeout(() => setConnection('paused'), Math.max(0, knownGoodAt + GRACE_MS - Date.now()));
  }, []);
  /** SCRUM-973 — when the browser last said the line went down; null once it says the line is back. */
  const offlineAt = useRef<number | null>(null);
  const recovered = useCallback((askedAt?: number) => {
    // SCRUM-973 — while the browser says the line is down, an answer that was
    // already on its way does not lift "Reconnecting" (Chromium still delivers
    // it, and keeps a stream that was open running). An answer to a read ASKED
    // after the browser said so is another matter: the box is reachable all the
    // same (a display on the box's own machine while the park's network is
    // down), and that answer lifts the word as any answer did before.
    if (typeof navigator !== 'undefined' && navigator.onLine === false
      && !(askedAt !== undefined && askedAt > (offlineAt.current ?? 0))) return;
    clearTimeout(grace.current);
    grace.current = undefined;
    setConnection('connected');
  }, []);
  const [session, setSession] = useState<DisplaySession | null>(null);
  const [pairing, setPairing] = useState<{ pairingCode: string; expiresAt: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [persistent, setPersistent] = useState(true);
  const [busy, setBusy] = useState(false);
  const [phone, setPhone] = useState('');
  const [nickname, setNickname] = useState('');
  const [activeIdentifyField, setActiveIdentifyField] = useState<IdentifyProgress['field']>('phone');
  const [contactChannel, setContactChannel] = useState<ContactChannel>('whatsapp');
  const [restart, setRestart] = useState(0);
  const [languageRetry, setLanguageRetry] = useState(0);
  const [pairingMode, setPairingMode] = useState<'active' | 'expiring' | 'expired' | 'expiry-error'>('active');
  const expiryOperation = useRef<symbol | null>(null);
  const pairingMint = useRef<symbol | null>(null);
  const bearerRef = useRef(readDisplayCredential() ?? newDisplayCredential());
  const sessionRef = useRef(session);
  sessionRef.current = session;
  /** Counts accepted documents, so a read can tell whether one overtook it in flight. */
  const accepted = useRef(0);
  /** A lower number arrived on the stream: it may be late, or the box may have fallen. One read settles it. */
  const askBox = useRef(false);
  /**
   * The one way a document reaches this screen, and the one thing that lifts a
   * pause. A read that nothing overtook is the box's own word, so it is taken
   * even with a lower number: a box restored from an earlier copy would
   * otherwise leave this screen paused until its sequence caught up.
   */
  const adopt = useCallback((incoming: DisplaySession, freshRead = false, askedAt?: number) => {
    if (!freshRead && newerDisplaySession(sessionRef.current, incoming) !== incoming) return false;
    sessionRef.current = incoming;
    accepted.current += 1;
    setSession(incoming);
    recovered(askedAt);
    return true;
  }, [recovered]);
  const pending = useRef<StationIntent | null>(null);
  const inFlight = useRef<symbol | null>(null);
  const generation = useRef(0);
  const followFormAnswer = useRef<((actionId: string) => void) | null>(null);

  useEffect(() => () => { expiryOperation.current = null; }, []);

  useEffect(() => {
    generation.current += 1;
    inFlight.current = null;
    setBusy(false);
    if (pairingMode !== 'active') return;
    const startedGeneration = generation.current;
    const controller = new AbortController();
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let hasCode = false;
    let knownPaired = sessionRef.current !== null;
    const inactive = () => stopped || generation.current !== startedGeneration;
    let reading = false;
    let formAnswer: { id: string; until: number } | null = null;
    const scheduleRead = () => {
      clearTimeout(timer);
      if (inactive() || reading) return;
      const answer = sessionRef.current?.document.prompt?.answer as { actionId?: string } | undefined;
      const waiting = !streaming.current && formAnswer && Date.now() < formAnswer.until && answer?.actionId === formAnswer.id;
      const delay = waiting ? FORM_ACK_POLL_MS : knownPaired ? POLL_GAP_MS : PAIRING_POLL_GAP_MS;
      timer = setTimeout(() => { void tick(); }, delay);
    };
    const tick = async () => {
      reading = true;
      try {
        if (knownPaired && streaming.current && !askBox.current) return;
        const bearer = bearerRef.current;
        setPersistent(rememberDisplayCredential(bearer));
        // Once paired, the protected read is the authority. Revocation must
        // produce a real refused call before returning this browser to setup.
        const paired = knownPaired ? { status: 'paired' as const }
          : await displayApi.pairing(bearer, controller.signal);
        if (inactive()) return;
        if (paired.status === 'paired') {
          const stationId = sessionRef.current?.station.id ?? paired.station?.id ?? null;
          let current: DisplaySession;
          const acceptedBefore = accepted.current;
          const asking = askBox.current;
          askBox.current = false;
          // SCRUM-973 — when this read was asked: an answer to a read asked after the browser said "offline" proves the box is reachable.
          const askedAt = Date.now();
          try {
            current = await readThroughBox(stationId, bearer, controller.signal);
          } catch (failure) {
            askBox.current = askBox.current || asking;
            if (!streaming.current && !(failure instanceof DisplayError && failure.status === 401)) disconnect();
            throw failure;
          }
          if (inactive()) return;
          lastHeard.current = Date.now();
          adopt(current, accepted.current === acceptedBefore, askedAt);
          knownPaired = true;
          setPairing(null);
          const answer = current.document.prompt?.answer as { actionId?: string } | undefined;
          const gesture = pending.current;
          if (gesture && (answer?.actionId === gesture.actionId
            || (gesture.type === 'display.set_language' && current.document.language === gesture.payload.language))) {
            pending.current = null;
            setLanguageRetry(value => value + 1);
          }
          if (!pending.current) setError(null);
        } else {
          setSession(null);
          if (!hasCode || paired.status === 'expired') {
            const mint = Symbol();
            pairingMint.current = mint;
            setPairing(null);
            try {
              if (paired.status === 'expired') bearerRef.current = newDisplayCredential();
              setPersistent(rememberDisplayCredential(bearerRef.current));
              const code = await displayApi.start(bearerRef.current, controller.signal);
              if (inactive()) return;
              setPairing(code);
              hasCode = true;
            } finally {
              if (pairingMint.current === mint) pairingMint.current = null;
            }
          }
          setError(null);
        }
      } catch (failure) {
        if (inactive()) return;
        if (failure instanceof DisplayError && (failure.status === 401 || failure.code === 'DISPLAY_ALREADY_PAIRED')) {
          // The pairing is gone: there is no line to wait for, whatever the browser says of the network.
          recovered(Number.POSITIVE_INFINITY);
          setSession(null);
          setPairing(null);
          pending.current = null;
          hasCode = false;
          knownPaired = false;
          if (failure.code !== 'DISPLAY_ALREADY_PAIRED') bearerRef.current = newDisplayCredential();
        } else if (!streaming.current) setError(failure instanceof Error ? failure.message : 'The display could not connect.');
        formAnswer = null;
      } finally {
        reading = false;
        scheduleRead();
      }
    };
    followFormAnswer.current = id => {
      if (streaming.current || inactive()) return;
      // Only accelerate the read of this accepted fill/view, for at most one second.
      formAnswer = { id, until: Date.now() + POLL_GAP_MS };
      scheduleRead();
    };
    void tick();
    return () => {
      stopped = true; generation.current += 1; followFormAnswer.current = null;
      controller.abort(); clearTimeout(timer);
    };
  }, [restart, pairingMode, disconnect, recovered, adopt]);

  const stationId = session?.station.id;
  useEffect(() => {
    if (!stationId) return;
    // The browser names the moment the line went down, so nothing is estimated from the last byte.
    const offline = () => { offlineAt.current = Date.now(); streaming.current = false; disconnect(Date.now()); };
    window.addEventListener('offline', offline);
    // SCRUM-973 — back online: the box is asked afresh, and its answer lifts "Reconnecting".
    const online = () => { offlineAt.current = null; askBox.current = true; };
    window.addEventListener('online', online);
    // SCRUM-973 — a line gone silent without the browser knowing is said once
    // nothing has been heard for `DISPLAY_SILENCE_MS`, and the box is asked
    // afresh. Only the word: the grace still runs from the last byte, and the
    // next byte heard takes the word away again.
    const silence = setInterval(() => {
      const quiet = Date.now() - lastHeard.current >= DISPLAY_SILENCE_MS;
      if (quiet) askBox.current = true;
      setSilent(quiet);
    }, 1_000);
    const stop = watchBridgeSnapshots(stationId, {
      bearer: bearerRef.current,
      onState: value => {
        if (!value && streaming.current) disconnect();
        streaming.current = value;
      },
      onActivity: () => { lastHeard.current = Date.now(); },
      onSnapshot: document => {
        const held = sessionRef.current;
        if (held && !adopt({ ...held, document })) askBox.current = true;
        const answer = document.prompt?.answer as { actionId?: string } | undefined;
        const gesture = pending.current;
        if (gesture && (answer?.actionId === gesture.actionId
          || gesture.type === 'display.set_language' && document.language === gesture.payload.language)) {
          pending.current = null;
          setLanguageRetry(value => value + 1);
        }
        if (!pending.current) setError(null);
      },
      onFailure: failure => {
        if (failure instanceof ApiError && failure.status === 401) {
          recovered(Number.POSITIVE_INFINITY);
          setSession(null);
          setRestart(value => value + 1);
        }
        // A proxy may reject streaming while polling is healthy. Only a
        // dropped live stream or a failed poll starts the connection grace.
      },
    });
    return () => {
      stop();
      streaming.current = false;
      clearInterval(silence);
      setSilent(false);
      window.removeEventListener('offline', offline);
      window.removeEventListener('online', online);
    };
  }, [stationId, disconnect, recovered, adopt]);
  useEffect(() => () => clearTimeout(grace.current), []);

  const expirePairing = async () => {
    if (sessionRef.current || expiryOperation.current || pairingMint.current) return;
    generation.current += 1;
    const operation = Symbol();
    expiryOperation.current = operation;
    const bearer = bearerRef.current;
    setPairingMode('expiring');
    setPairing(null);
    setError(null);
    try {
      await displayApi.expire(bearer);
      if (expiryOperation.current !== operation || bearerRef.current !== bearer) return;
      setPairingMode('expired');
    } catch (failure) {
      if (expiryOperation.current !== operation || bearerRef.current !== bearer) return;
      if (failure instanceof DisplayError && failure.code === 'DISPLAY_ALREADY_PAIRED') {
        setPairingMode('active');
      } else {
        setPairingMode('expiry-error');
        setError('Code expiry could not be confirmed. Retry to expire it.');
      }
    } finally {
      if (expiryOperation.current === operation) expiryOperation.current = null;
    }
  };

  const newPairing = () => {
    expiryOperation.current = null;
    bearerRef.current = newDisplayCredential();
    setPairing(null);
    setError(null);
    setPairingMode('active');
    setRestart(value => value + 1);
  };

  const requestId = typeof session?.document.prompt?.requestId === 'string' ? session.document.prompt.requestId : '';
  useEffect(() => {
    const prompt = sessionRef.current?.document.prompt;
    setPhone(typeof prompt?.phone === 'string' ? prompt.phone : '');
    setNickname(typeof prompt?.nickname === 'string' ? prompt.nickname : '');
    setActiveIdentifyField('phone');
    const channel = prompt?.contactChannel;
    setContactChannel(channel === 'line' || channel === 'telegram' ? channel : 'whatsapp');
    pending.current = null;
  }, [requestId]);

  /**
   * SCRUM-857 — `quiet`: a refusal is not shown. The drop-off form sends its
   * `fill` as the family types, and the station refuses one that was based on
   * a copy of the form the till has just replaced (staff typing at the same
   * moment); the form sends again on the till's newer copy, so the family is
   * not told about it. A lost reply (no status) still shows Retry.
   */
  const send = useCallback(async (type: string, payload: Record<string, unknown>, quiet = false) => {
    const current = sessionRef.current;
    if (!current || inFlight.current) return;
    if (pending.current && pending.current.type !== type) return;
    const operation = Symbol();
    inFlight.current = operation;
    const startedGeneration = generation.current;
    const bearer = bearerRef.current;
    const active = () => generation.current === startedGeneration && bearerRef.current === bearer;
    setBusy(true);
    const intent = pending.current ?? { type, payload, actionId: crypto.randomUUID(), lastSeenSequence: current.document.sequence };
    // A retry after an unreadable reply retains its action and input. A fresh
    // snapshot supplies the sequence, while the prompt id fences the visitor.
    pending.current = intent;
    try {
      const sendAt = (sequence: number) => displayBridgeApi.intent(current.station.id, bearer,
        { ...intent, lastSeenSequence: sequence }).catch((failure: unknown) => { throw asDisplayError(failure); });
      let result;
      try { result = await sendAt(current.document.sequence); }
      catch (failure) {
        if (!(failure instanceof DisplayError && failure.code === 'STATION_STALE') || !active()) throw failure;
        // A restart can roll the sequence back below the display's last frame.
        // Read the current prompt before retrying this same action once.
        askBox.current = true;
        const before = accepted.current;
        const fresh = await readThroughBox(current.station.id, bearer, new AbortController().signal);
        if (!active() || fresh.device.id !== current.device.id || fresh.station.id !== current.station.id) return;
        adopt(fresh, accepted.current === before);
        const latest = sessionRef.current?.document;
        if (!latest || latest.stage !== current.document.stage || latest.prompt?.requestId !== current.document.prompt?.requestId
          || (latest.prompt?.answer as { actionId?: string } | undefined)?.actionId === intent.actionId) {
          pending.current = null;
          setError(null);
          return;
        }
        result = await sendAt(latest.sequence);
      }
      if (!active()) return;
      const held = sessionRef.current;
      if (held?.device.id === current.device.id && adopt({ ...held, document: result.document })) {
        const answer = result.document.prompt?.answer as { actionId?: string } | undefined;
        if (intent.type === 'display.consent' && (intent.payload.action === 'fill' || intent.payload.action === 'view')
          && typeof intent.actionId === 'string' && answer?.actionId === intent.actionId) followFormAnswer.current?.(intent.actionId);
      }
      pending.current = null;
      setError(null);
    } catch (failure) {
      if (!active()) return;
      if (failure instanceof DisplayError && failure.status !== 0) pending.current = null;
      if (!(quiet && failure instanceof DisplayError && failure.status !== 0 && failure.status !== 401)) {
        setError(failure instanceof Error ? failure.message : 'Please try again.');
      }
      if (failure instanceof DisplayError && failure.status === 401) { setSession(null); setRestart(value => value + 1); }
    } finally {
      if (inFlight.current === operation) inFlight.current = null;
      if (active()) {
        setBusy(false);
        if (intent.type !== 'display.set_language') setLanguageRetry(value => value + 1);
      }
    }
  }, [adopt]);

  /**
   * SCRUM-1088 — THE ANSWERS TO THE TILL'S PHOTO REQUEST go apart from the
   * family's answers above: the photo screen sends them one at a time, in
   * order, and each must arrive (`started`, then the picture or why there is
   * none), so each is sent under its own action id until the box holds it, is
   * refused, or the tries run out. A refusal says nothing on this screen: the
   * till has moved on and the screen follows it.
   */
  const sendPhotoAnswer = useCallback(async (payload: DisplayPhotoAction, actionId: string): Promise<boolean> => {
    const bearer = bearerRef.current;
    const startedGeneration = generation.current;
    const active = () => generation.current === startedGeneration && bearerRef.current === bearer;
    for (let attempt = 0; attempt < PHOTO_ANSWER_TRIES; attempt += 1) {
      const current = sessionRef.current;
      if (!current || !active()) return false;
      try {
        const result = await displayBridgeApi.intent(current.station.id, bearer,
          { type: PHOTO_ANSWER_INTENT, actionId, payload, lastSeenSequence: current.document.sequence });
        if (!active()) return false;
        const held = sessionRef.current;
        if (held?.device.id === current.device.id) adopt({ ...held, document: result.document });
        return true;
      } catch (failure) {
        if (!active()) return false;
        if (failure instanceof ApiError && failure.code === 'STATION_STALE') {
          // The document moved on under this answer: the refusal carries it, and the answer goes again on it.
          const moved = StationSessionDocumentSchema.safeParse((failure.details as { document?: unknown } | undefined)?.document);
          const held = sessionRef.current;
          if (moved.success && held) adopt({ ...held, document: moved.data });
          continue;
        }
        if (failure instanceof ApiError) return false;
        await new Promise<void>((resolve) => { setTimeout(resolve, PHOTO_ANSWER_RETRY_MS); });
      }
    }
    return false;
  }, [adopt]);

  /**
   * SCRUM-1200 — the family's entries on a birthday booking's form, sent as
   * the form's `fill` is: quietly (a refusal means the till published in
   * between, and the form sends again on the newer copy), kept and sent again
   * by itself when a reply is lost (`displaySendQueue`). False when another
   * answer is out, so the form tries again once it is back.
   */
  const sendBirthdayEntries = useCallback((formRequestId: string, entries: BirthdayFormEntries): boolean => {
    if (!sessionRef.current || inFlight.current || (pending.current && pending.current.type !== BIRTHDAY_FORM_INTENT)) return false;
    void send(BIRTHDAY_FORM_INTENT, { requestId: formRequestId, entries }, true);
    return true;
  }, [send]);

  /**
   * SCRUM-874 — a fill the family's form sent while the line was down is
   * kept (its reply never came) and goes again, as it was, the moment the
   * box is heard from again: the form sends the rest once the till has it.
   * SCRUM-963 — and so does a language the family chose while the line was
   * down: this screen took it at once (it is the family's own), and the box
   * is told the moment it is heard from again, under the same action id.
   * SCRUM-975 — and so does every other answer kept while it was out (Done,
   * Ask the team, the first screen's number, the review's answers): the lock
   * stays while it is out, and nobody has to find Retry once the line is back
   * (`lib/displaySendQueue.ts`, `sentAgainWhenBack`). Quietly: a refusal now
   * means the till moved past it, and the screen follows the till.
   */
  useEffect(() => {
    const intent = pending.current;
    if (connection !== 'connected' || !intent || !sentAgainWhenBack(intent)) return;
    void send(intent.type, intent.payload, true);
  }, [connection, send]);

  const pairedDeviceId = session?.device.id;
  /**
   * SCRUM-1041 — ONE LANGUAGE FOR THE SALE, ON EVERY DISPLAY. A till may have
   * up to three displays; the station's document holds the one language of
   * its sale (one sale, one customer). A change another display made there
   * is followed here — the guest chose it on that screen, so the language
   * choice of this sale's first screen is made here too — and is never told
   * back over. Only a change that moved forward is followed: a box that fell
   * back to an earlier copy is told this screen's language, as before. With
   * one display nothing else changes the language, so this screen tells the
   * station its own, exactly as it did.
   */
  const heardLanguage = useRef<{ language: string | null; sequence: number } | null>(null);
  const toldLanguage = useRef<string | null>(null);
  const followChoice = useRef<() => void>(() => undefined);
  const followLanguage = useRef(setLang);
  followLanguage.current = setLang;
  useEffect(() => {
    if (!pairedDeviceId) { heardLanguage.current = null; toldLanguage.current = null; return; }
    if (pending.current) return;
    const held = sessionRef.current?.document;
    const station = held?.language ?? null;
    const before = heardLanguage.current;
    heardLanguage.current = { language: station, sequence: held?.sequence ?? 0 };
    // The language this screen told the station, now held there: its own, not another's.
    const own = station !== null && station === toldLanguage.current;
    if (own) toldLanguage.current = null;
    if (before && station && !own && station !== before.language && station !== lang
      && (held?.sequence ?? 0) >= before.sequence && isDisplayLanguage(station)) {
      toldLanguage.current = null;
      followChoice.current();
      followLanguage.current(station);
      return;
    }
    if (station !== lang) {
      toldLanguage.current = lang;
      void send('display.set_language', { language: lang });
    }
  }, [lang, pairedDeviceId, session?.document.sequence, session?.document.language, languageRetry, send]);

  const document = session?.document;
  const isFnb = document?.cart?.kind === 'fnb';
  const fnbCart = document && isFnb ? readDisplayFnbCart(document.cart, document.stage) : null;
  const fnbTotals = fnbCart?.supported ? DisplayTotalsSchema.safeParse(document?.totals) : null;
  const fnbPayment = fnbCart?.supported ? DisplayPaymentSchema.safeParse(document?.payment) : null;
  const fnb = fnbCart?.supported && (fnbTotals?.success || document?.stage === 'welcome')
    && document?.member === null && document.prompt === null
    && (document.stage !== 'payment' || fnbPayment?.success)
    && (!fnbCart.completion || fnbTotals?.success && fnbCart.completion.total === fnbTotals.data.total)
    ? { cart: fnbCart, totals: fnbTotals?.success ? fnbTotals.data : undefined } : null;
  const isMerch = document?.cart?.kind === 'merch';
  const merchCart = document && isMerch ? readDisplayMerchCart(document.cart, document.stage) : null;
  const merchTotals = merchCart?.supported ? DisplayTotalsSchema.safeParse(document?.totals) : null;
  const merchPayment = merchCart?.supported ? DisplayPaymentSchema.safeParse(document?.payment) : null;
  const merch = merchCart?.supported && (merchTotals?.success || document?.stage === 'welcome')
    && document?.member === null && document.prompt === null
    && (document.stage !== 'payment' || merchPayment?.success)
    && (!merchCart.completion || merchTotals?.success && merchCart.completion.total === merchTotals.data.total)
    ? { cart: merchCart, totals: merchTotals?.success ? merchTotals.data : undefined } : null;
  const isTender = document?.cart?.kind === 'tender';
  const tenderCart = document && isTender ? readDisplayTenderCart(document.cart, document.stage) : null;
  const tenderPayment = tenderCart ? DisplayPaymentSchema.safeParse(document?.payment) : null;
  const tender = tenderCart && tenderPayment?.success && document?.member === null && document.prompt === null && document.totals === null
    ? { cart: tenderCart, payment: tenderPayment.data } : null;
  // SCRUM-1200 — a birthday booking the till is making: only as it parses, and never read as a ticket sale.
  const isBirthday = document?.cart?.kind === 'birthday';
  const birthday = isBirthday ? readBirthdayDisplay(document) : null;
  const view = document && !isFnb && !isMerch && !isTender && !isBirthday ? readTicketDisplayView(document) : null;
  // SCRUM-1088 — the till's photo request: only the display it names opens its camera; any other shows its idle screen.
  const photoRequest = document?.stage === 'input' && document.prompt?.kind === 'photo'
    ? DisplayPhotoDocumentPromptSchema.safeParse(document.prompt) : null;
  const photo = photoRequest?.success ? photoRequest.data : null;
  // SCRUM-874 — the family's form draft goes once this screen has moved on to
  // the first screen, payment or thank-you: the form is over for that family.
  const viewStage = view?.stage;
  useEffect(() => {
    if (viewStage === 'identify' || viewStage === 'payment' || viewStage === 'thankyou') clearConsentDraft();
  }, [viewStage]);
  const answer = document?.prompt?.answer;
  /**
   * SCRUM-857 — the drop-off form never locks for its own `fill`: the family
   * keeps typing while the till takes the last one (the form sends the next
   * when it has). Nor for a `photo`, which only names to the till a picture
   * the family took. It locks, and says to wait, for anything else it sent.
   * SCRUM-963 — nor for a language the family chose (`lib/displaySendQueue`):
   * Done and "Ask the team" still lock it until the till has them.
   */
  const consentAnswerPending = busy || !!answer || !!pending.current;
  const isLive = (value: unknown): boolean => {
    const action = (value as { action?: unknown } | null | undefined)?.action;
    return action === 'fill' || action === 'view' || action === 'photo';
  };
  const awaitingAction = !isLive((answer as { payload?: unknown } | undefined)?.payload)
    ? (answer as { actionId?: string } | undefined)?.actionId : undefined;
  const [overdueAction, setOverdueAction] = useState<string | null>(null);
  useEffect(() => {
    setOverdueAction(null);
    if (!awaitingAction) return;
    const timer = setTimeout(() => setOverdueAction(awaitingAction), TILL_ANSWER_WAIT_MS);
    return () => clearTimeout(timer);
  }, [awaitingAction, requestId]);
  const languageOut = pending.current?.type === 'display.set_language';
  const consentLocked = consentAnswerPending
    && !((!pending.current || languageOut || pending.current.type === 'display.consent' && isLive(pending.current.payload))
      && (!answer || isLive((answer as { payload?: unknown }).payload)));
  /**
   * SCRUM-942 — the family pressed Done and it waits for the till (a till
   * that is locked takes it when staff unlock it): the line says the team
   * will be with them in a moment, not that a change waits to be confirmed.
   */
  const consentDoneWaiting = actionOf((answer as { payload?: unknown } | undefined)?.payload) === 'done'
    || pending.current?.type === 'display.consent' && actionOf(pending.current.payload) === 'done';
  /**
   * SCRUM-1014 — the returning family's review never locks for a new child's
   * name and age, which travel as they are typed: the family keeps typing
   * while the till takes the last one. It locks, as before, for everything
   * else it sent (a confirm, a remove, Done, Ask the team).
   */
  const reviewAnswerPending = busy || !!answer || !!pending.current;
  const isNewChild = (value: unknown): boolean => actionOf(value) === 'new_child';
  const reviewLocked = reviewAnswerPending
    && !((!pending.current || languageOut || pending.current.type === 'display.child_review' && isNewChild(pending.current.payload))
      && (!answer || isNewChild((answer as { payload?: unknown }).payload)));
  /**
   * SCRUM-943 — on the family's form a dropped connection is said in one line
   * laid over the top of the form, so nothing under the family's finger moves
   * as it appears. What they type is kept and sent by itself when the line
   * returns (SCRUM-874), so a fill that could not go asks for no Retry.
   */
  const onConsentForm = !!session && connection !== 'paused' && !!view?.consent;
  // SCRUM-1200 — and so it is on a birthday booking's host form.
  const onBirthdayForm = !!session && connection !== 'paused' && !!birthday?.form;
  // A fill, and since SCRUM-963 a language the family chose, waits as their typing does.
  const goesByItself = goesAgainByItself(pending.current);
  // SCRUM-973 — the line said down, or gone silent past a missed heartbeat.
  const reconnecting = connection === 'reconnecting' || (connection === 'connected' && silent);
  const formReconnecting = onConsentForm && (reconnecting || !!error && goesByItself);
  /**
   * SCRUM-943 — and it does go by itself: a fill whose reply was lost while
   * the box still answers (no reconnect to send it again on, above) is sent
   * again every few seconds until it is taken, where a Retry used to wait.
   * SCRUM-963 — a language whose reply was lost goes again the same way.
   * SCRUM-975 — and every other kept answer (a locked one keeps its lock and
   * its Retry meanwhile): a reply lost while the box still answers, or a
   * message that ran out of its time (`displayBridgeApi.intent`).
   */
  useEffect(() => {
    const intent = pending.current;
    if (connection !== 'connected' || !error || busy || !intent || !sentAgainWhenBack(intent)) return;
    const timer = setTimeout(() => { void send(intent.type, intent.payload, true); }, FILL_RESEND_MS);
    return () => clearTimeout(timer);
  }, [connection, error, busy, send]);
  // SCRUM-762 — on the details screen, a number the till already holds was
  // given on the first screen: it is shown there, not asked for again.
  const keptPhone = view?.stage === 'input' && document?.prompt?.kind === 'contact'
    && typeof document.prompt.phone === 'string' ? document.prompt.phone : undefined;
  // The public response deliberately omits the staff wizard step. Its validated
  // input prompt identifies the review without exposing that staff-only state.
  const childReview = view?.childReview ?? null;
  // SCRUM-763 — the guest's language before the phone number, once per sale.
  // The till names its sale on the first screen's prompt; this screen keeps
  // that name through the later screens, so a cancelled or held sale reads as
  // the next guest even on the first screen, and the phone till's Back to its
  // first screen, or a reconnect, does not. A first screen with no name (an
  // older till or box) falls back to the stage: back at it from any other.
  const firstScreen = view?.stage === 'identify';
  const saleKey = useHeldSaleKey(firstScreen, view?.saleKey);
  const language = useLanguageChoice(firstScreen, saleKey);
  const identifyField = language.open ? 'language' : activeIdentifyField;
  const phoneCheck = validateMessagingPhone(phone);
  const phoneState: IdentifyProgress['phoneState'] = !phone.trim() ? 'empty' : phoneCheck.ok ? 'ready' : 'incomplete';
  const nicknameEntered = !!nickname.trim();
  useEffect(() => {
    if (!firstScreen || !requestId || !pairedDeviceId || busy || answer || connection !== 'connected') return;
    const publish = () => {
      const held = sessionRef.current;
      if (!held || held.device.id !== pairedDeviceId || held.document.prompt?.requestId !== requestId
          || held.document.prompt.answer || pending.current || inFlight.current) return;
      // This optional hint never takes the form's input lock or its offline retry.
      const progress: IdentifyProgress = { field: identifyField, phoneState, nicknameEntered };
      void displayBridgeApi.intent(held.station.id, bearerRef.current, { type: IDENTIFY_PROGRESS_INTENT,
        actionId: crypto.randomUUID(), lastSeenSequence: held.document.sequence, payload: { requestId, progress } }).catch(() => {});
    };
    const timer = setTimeout(publish, 180);
    return () => clearTimeout(timer);
  }, [firstScreen, requestId, pairedDeviceId, busy, answer, connection, identifyField, phoneState, nicknameEntered]);
  // SCRUM-1041 — a language the guest chose on another display is this sale's choice here too.
  followChoice.current = language.choose;
  // SCRUM-929 — the look the till's Display switch last told this screen, kept through a reload.
  const theme = useDisplayTheme(document?.theme);
  // SCRUM-975 — whether a new build may be taken now (`pwa/DisplayUpdater.tsx`): the welcome screen, nobody on it.
  const idleForUpdate = displayIdleForUpdate({
    paired: !!session, connected: connection === 'connected' && !silent, sending: busy || !!pending.current,
    stage: document?.stage ?? null, prompt: document?.prompt ?? null, member: document?.member ?? null,
  });
  useEffect(() => {
    setDisplayIdle(idleForUpdate);
  }, [idleForUpdate]);
  useEffect(() => () => setDisplayIdle(false), []);

  // Food and shop receipts keep the pickup code, items and payment breakdown on screen.
  const paid = document?.stage === 'thankyou' && !isFnb && !isMerch;
  const idle = !document || document.stage === 'welcome' && !document.member && !document.prompt
    && !document.cart;
  const [thankYouUntil, setThankYouUntil] = useState(0);
  const lastPaid = useRef(false);
  useEffect(() => {
    if (paid && !lastPaid.current) setThankYouUntil(Date.now() + 5000);
    if ((!paid && !idle) || connection === 'paused') setThankYouUntil(0);
    lastPaid.current = paid;
  }, [paid, idle, connection, stationId]);
  useEffect(() => {
    if (!thankYouUntil) return;
    const timer = setTimeout(() => setThankYouUntil(0), Math.max(0, thankYouUntil - Date.now()));
    return () => clearTimeout(timer);
  }, [thankYouUntil]);
  const thankYou = (paid || idle) && thankYouUntil > Date.now() && connection !== 'paused';
  const waiting = !photo && !tender && (idle || paid);
  const waitingScreen = <main lang="en" className="flex flex-1 flex-col items-center justify-center gap-4 bg-gradient-to-b from-[#fff9f3] to-[#fceada] p-8 text-center text-[#27201d]"
    data-testid={thankYou ? 'display-thank-you' : 'display-waiting'}>
    <div aria-label="OTO" className="mb-2 text-6xl font-black tracking-tight text-[#eb683a]">O<span className="text-[#239f9c]">t</span>o</div>
    {thankYou ? <h1 className="max-w-md text-4xl font-bold">Thank you, enjoy your visit!</h1>
      : <><h1 className="text-4xl font-bold">Welcome <span className="mt-2 block text-xl font-normal">to OTO Play Park</span></h1>
        <p className="max-w-xs text-xl">Our team will start your order in a moment.</p></>}
  </main>;

  return <div className={`${theme} h-[100dvh] w-full min-w-0 overflow-hidden bg-background text-foreground flex flex-col`} data-testid="separate-display">
    {session && reconnecting && !onConsentForm && !onBirthdayForm && <p role="status" className="shrink-0 px-4 py-2 text-sm">{t('display.reconnecting')}</p>}
    {overdueAction && overdueAction === awaitingAction && connection === 'connected' && <p role="status"
      data-testid="display-waiting-for-till" className="shrink-0 bg-amber-100 px-4 py-3 text-center text-amber-950">
      {t('display.askAtCounter')}
    </p>}
    {error && (!(session && connection !== 'connected') || pending.current) && !((onConsentForm || !!childReview || !!birthday) && goesByItself) && <div role="alert" className="shrink-0 bg-amber-100 px-4 py-3 text-sm text-amber-950 flex items-center justify-between gap-3">
      <span>{session ? displayErrorText(error, lang, t) : error}</span>
      <Button size="sm" onClick={() => { if (pairingMode === 'expiry-error') { void expirePairing(); return; } const intent = pending.current; if (intent) void send(intent.type, intent.payload); else setRestart(value => value + 1); }}>{session ? t('display.retry') : 'Retry'}</Button>
    </div>}
    {!persistent && <p className="shrink-0 px-4 py-2 text-sm">This browser cannot remember the display. Keep this page open or enable site storage.</p>}
    {!session ? <main className="flex-1 flex flex-col items-center justify-center p-8 text-center gap-5">
      <Monitor className="h-14 w-14 text-primary" />
      <h1 className="text-3xl font-bold">Set up this display</h1>
      <p className="max-w-xl text-lg">In the Console, open Devices, choose Pair a display, and enter this code for the station.</p>
      {pairing ? <>
        <div className="font-mono text-6xl font-bold tracking-[0.2em]" aria-label="Pairing code" data-testid="display-pairing-code">{pairing.pairingCode}</div>
        <p className="text-sm text-muted-foreground">This code expires at {new Date(pairing.expiresAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.</p>
        <Button variant="outline" onClick={() => { void expirePairing(); }}>Expire code now</Button>
      </> : pairingMode === 'expired' ? <>
        <p role="status">This code has expired. Create a new code when you are ready to pair this display.</p>
        <Button variant="outline" onClick={newPairing}>New code</Button>
      </> : pairingMode === 'expiry-error' ? <p>Pairing is paused until code expiry is confirmed.</p>
        : <Loader2 className="h-8 w-8 animate-spin" aria-label={pairingMode === 'expiring' ? 'Expiring code' : 'Connecting'} />}
    </main> : connection === 'paused' ? <main className="flex-1 flex items-center justify-center p-8 text-center">
      <h1 role="status" className="text-3xl font-bold">{t('display.connectionPaused')}</h1>
    </main> : waiting ? waitingScreen : photo && photo.deviceId === session.device.id ? <>
      <div className="sr-only" data-testid="display-station">{session.station.name} · {session.device.name}</div>
      <DisplayPhotoRequest key={photo.photoId} prompt={photo} sendAnswer={sendPhotoAnswer}
        sendPhoto={(form, dataUrl) => sendDisplayConsentPhoto(bearerRef.current, form, dataUrl)} />
    </> : tender ? <>
      <div className="sr-only" data-testid="display-station">{session.station.name} · {session.device.name}</div>
      <div className="flex-1 min-h-0"><TenderCustomerDisplay {...tender} /></div>
    </> : birthday && document ? <>
      <div className="sr-only" data-testid="display-station">{session.station.name} · {session.device.name}</div>
      {/* SCRUM-1200 — keyed by the booking: nothing of one booking is held into the next. */}
      <div className="relative flex-1 min-h-0">
        {onBirthdayForm && (reconnecting || !!error && goesByItself) && <p role="status" data-testid="display-form-reconnecting" className={FORM_RECONNECTING_LINE}>
          {t('display.reconnectingSendsItself')}</p>}
        <BirthdayCustomerDisplay key={birthday.cart.bookingKey} view={birthday} sequence={document.sequence}
          sending={busy} sendEntries={sendBirthdayEntries} />
      </div>
    </> : fnb && document ? <>
      <div className="sr-only" data-testid="display-station">{session.station.name} · {session.device.name}</div>
      <div className="flex-1 min-h-0" data-testid="display-fnb">
        <FnbCustomerDisplay stage={document.stage as FnbCustomerStage} presentation={fnb}
          payment={fnbPayment?.success ? fnbPayment.data : undefined} />
      </div>
    </> : childReview ? <>
      <div className="sr-only" data-testid="display-station">{session.station.name} · {session.device.name}</div>
      <div className="flex-1 min-h-0" inert={reviewLocked}>
        <PublicSavedChildrenReview key={childReview.visitorId} prompt={childReview}
          busy={reviewLocked} answerPending={reviewAnswerPending}
          onAction={action => { void send('display.child_review', action, action.action === 'new_child'); }} />
      </div>
      {reviewLocked && (busy || !!answer) && <p role="status" className="shrink-0 text-center py-3">
        {busy ? t('display.sending') : t('display.waitForConfirm')}
      </p>}
    </> : view?.consent ? <>
      <div className="sr-only" data-testid="display-station">{session.station.name} · {session.device.name}</div>
      <div className="relative flex-1 min-h-0" inert={consentLocked}>
        {/* SCRUM-954 — under the language button, its words clear of it. */}
        {formReconnecting && <p role="status" data-testid="display-form-reconnecting" className={FORM_RECONNECTING_LINE}>
          {t('display.reconnectingSendsItself')}</p>}
        <PublicConsentCapture key={view.consent.visitorId} prompt={view.consent} displayBearer={bearerRef.current}
          busy={consentLocked} answerPending={consentAnswerPending}
          onAction={action => { void send('display.consent', action, action.action === 'fill' || action.action === 'view' || action.action === 'photo'); }}
          // SCRUM-857 — the family's photo goes to the platform with this
          // screen's own credential, for this form and child only.
          sendPhoto={(form, dataUrl) => sendDisplayConsentPhoto(bearerRef.current, form, dataUrl)} />
      </div>
      {consentLocked && <p role="status" className="shrink-0 text-center py-3" data-testid="display-consent-wait">
        {busy ? t('display.sending') : consentDoneWaiting ? t('display.teamInAMoment') : t('display.waitForConfirm')}
      </p>}
    </> : merch && document ? <>
      <div className="sr-only" data-testid="display-station">{session.station.name} · {session.device.name}</div>
      <div className="flex-1 min-h-0" data-testid="display-merch">
        <PublicMerchCustomerDisplay stage={document.stage as PublicMerchStage}
          cart={merch.cart} totals={merch.totals} payment={merchPayment?.success ? merchPayment.data : undefined} />
      </div>
    </> : view && document ? <>
      <div className="sr-only" data-testid="display-station">{session.station.name} · {session.device.name}</div>
      <div className="flex-1 min-h-0" inert={busy || !!answer || !!pending.current}
        onFocusCapture={event => {
          if (!firstScreen || !(event.target instanceof HTMLInputElement)) return;
          setActiveIdentifyField(event.target.type === 'tel' ? 'phone' : 'nickname');
        }}>
        <CustomerDisplay stage={view.stage} sale={view.sale} phone={phone}
          nickname={view.stage === 'identify' || view.stage === 'input' ? nickname : view.nickname} member={view.member}
          totals={view.totals} payment={view.payment} lineBreakdowns={view.lineBreakdowns}
          voucherPrize={view.voucherPrize} nothingToPay={view.nothingToPay} showGrantQr={false}
          contactChannel={contactChannel} onPhoneChange={value => { setActiveIdentifyField('phone'); setPhone(value); }}
          onNicknameChange={value => { setActiveIdentifyField('nickname'); setNickname(value); }}
          onContactChannelChange={value => { setActiveIdentifyField('channel'); setContactChannel(value); }}
          onIdentify={() => { void send('display.identify', { requestId, phone, nickname, contactChannel }); }}
          fixedPhone={keptPhone}
          chooseLanguage={language.open} onLanguageChosen={language.choose}
          onCustomerDone={() => { void send('display.contact_done', { requestId, phone, nickname, contactChannel }); }} />
      </div>
      {(busy || !!answer) && <p role="status" className="shrink-0 text-center py-3">{busy ? t('display.sending') : t('display.thankYouWait')}</p>}
    </> : document?.stage === 'input' ? <main className="flex flex-1 items-center justify-center p-8 text-center">
      <h1 className="text-3xl font-bold">{t('till.welcome.staffHelp')}</h1>
    </main> : waitingScreen}
  </div>;
}

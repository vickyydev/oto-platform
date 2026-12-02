import { useEffect, useLayoutEffect, useRef, useState } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { bahtOfSatang } from "@shared/partyDeposit";
import {
  PARTY_SEND_CHANGED_CODE,
  PARTY_SEND_CHANGED_WORDS,
  PartySendPreviewSchema,
  SEND_WINDOW_WORDS as W,
  cancelRequestTitleOf,
  messagePiecesOf,
  recipientWordsOf,
  type PartySendPreview,
} from "@shared/partySendPreview";
import { SEND_WINDOW_CSS } from "./sendWindowStyles";
import { toneClass } from "./recordTones";
import { Chip, Note, NoteIcon } from "./Tone";

/**
 * SCRUM-1116 — NOTHING REACHES A FAMILY ON ONE CLICK: the one window every send to a family in
 * the BEO goes through (the record's Family links and Money, the phone's pages, today's BEO
 * editor's Billing section).
 *
 * It opens on the press of the send's button and reads the preview first (who receives it, the
 * exact words in the language they go in, from the code that sends); Send is the one primary
 * action and the only way the press is made. The press carries the preview's fingerprint: when
 * what it would send changed meanwhile, the server refuses it with the new preview, and the
 * window shows that one with "This changed since you looked. Look again." Escape and Cancel close
 * it; focus stays inside it and goes back to the button that opened it; Send is off while it
 * sends, and a second click or Enter while it sends makes nothing.
 *
 * The press's id is the caller's (`usePressId`): kept while the press may have reached the server
 * without an answer coming back (the window stays open to send again with the same id), spent
 * once the server answered. A refusal closes the window and is said where the button is, as
 * before; an answer that never came stays in the window.
 *
 * Cancel request uses the same window with its own words: "Cancel the request for ฿3,000? The
 * link stops working. Nothing is said to the family."
 */

export interface SendAsk {
  /** The preview to read first (GET, this app's own server). */
  previewPath: string;
  /** The press (POST) and what it carries beside its id and the fingerprint. */
  sendPath: string;
  body?: Record<string, unknown>;
  /** The words when the server refused with none of its own. */
  fallback: string;
}

export type SendOutcome = { ok: true; answer: unknown } | { ok: false; words: string; status: number };

interface Press {
  take: () => string;
  spend: () => void;
}

/** A Cancel request press: `…/deposit-request/:requestId/cancel`. */
const CANCEL_PRESS = /\/deposit-request\/[^/]+\/cancel$/;

/** The server's words on a refusal, or the fallback. */
const wordsOf = (body: unknown, fallback: string): string => {
  const said = body && typeof body === "object" ? (body as { message?: unknown }).message : null;
  return typeof said === "string" && said.trim() ? said.trim() : fallback;
};

async function readJson(res: Response): Promise<unknown> {
  try {
    return await res.json();
  } catch {
    return null;
  }
}

/** An unread preview: the server's refusal (red) or no answer at all (amber, try again). */
type Phase = { kind: "reading" } | { kind: "ready"; preview: PartySendPreview } | { kind: "unread"; words: string; tone: "red" | "amber" };

export function SendToFamilyWindow({
  ask,
  press,
  onClose,
  onAnswered,
}: {
  /** What to preview and send; null while the window is closed. */
  ask: SendAsk | null;
  press: Press;
  onClose: () => void;
  /** The server answered the press: made (the window has closed), or refused in words. */
  onAnswered: (outcome: SendOutcome) => void;
}) {
  const [phase, setPhase] = useState<Phase>({ kind: "reading" });
  const [notice, setNotice] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const sendingNow = useRef(false);
  const opener = useRef<HTMLElement | null>(null);
  const cancelButton = useRef<HTMLButtonElement | null>(null);
  const reads = useRef(0);

  const read = async (current: SendAsk) => {
    const mine = ++reads.current;
    setPhase({ kind: "reading" });
    setFailed(null);
    try {
      const res = await fetch(current.previewPath, { credentials: "include", headers: { accept: "application/json" } });
      const body = await readJson(res);
      if (mine !== reads.current) return;
      if (!res.ok) {
        setPhase({ kind: "unread", words: wordsOf(body, W.unread), tone: res.status >= 500 ? "amber" : "red" });
        return;
      }
      const parsed = PartySendPreviewSchema.safeParse(body);
      setPhase(parsed.success ? { kind: "ready", preview: parsed.data } : { kind: "unread", words: W.unread, tone: "red" });
    } catch {
      if (mine === reads.current) setPhase({ kind: "unread", words: W.noAnswer, tone: "amber" });
    }
  };

  // The button that opened it, taken before the window moves the focus (a layout effect runs
  // before the dialog's own focus effect), so the focus goes back to it on closing.
  const open = ask !== null;
  useLayoutEffect(() => {
    if (open) opener.current = typeof document !== "undefined" && document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }, [open]);

  // A new ask is a new window: the preview is read again only when what is asked changes.
  const askKey = ask ? `${ask.previewPath}\n${ask.sendPath}\n${JSON.stringify(ask.body ?? null)}` : null;
  useEffect(() => {
    if (!ask) return;
    setNotice(null);
    void read(ask);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `read` and `ask` are this render's; askKey is what is asked
  }, [askKey]);

  const close = () => {
    if (sendingNow.current) return;
    reads.current += 1;
    onClose();
  };

  const send = async () => {
    if (!ask || phase.kind !== "ready" || sendingNow.current) return;
    sendingNow.current = true;
    setSending(true);
    setFailed(null);
    const fingerprint = phase.preview.fingerprint;
    try {
      let res: Response;
      try {
        res = await fetch(ask.sendPath, {
          method: "POST",
          credentials: "include",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ actionId: press.take(), previewFingerprint: fingerprint, ...(ask.body ?? {}) }),
        });
      } catch {
        // No answer at all: the press may have landed, so it is kept for the next Send.
        setFailed(W.noAnswer);
        return;
      }
      const body = await readJson(res);
      if (res.ok) {
        press.spend();
        sendingNow.current = false;
        onAnswered({ ok: true, answer: body });
        onClose();
        return;
      }
      if (res.status >= 400 && res.status < 500) {
        press.spend();
        const changed = (body as { code?: unknown; preview?: unknown } | null)?.code === PARTY_SEND_CHANGED_CODE;
        const next = changed ? PartySendPreviewSchema.safeParse((body as { preview?: unknown }).preview) : null;
        if (next?.success) {
          setPhase({ kind: "ready", preview: next.data });
          setNotice(PARTY_SEND_CHANGED_WORDS);
          return;
        }
        if (changed) {
          setNotice(PARTY_SEND_CHANGED_WORDS);
          void read(ask);
          return;
        }
        sendingNow.current = false;
        onAnswered({ ok: false, words: wordsOf(body, ask.fallback), status: res.status });
        onClose();
        return;
      }
      // This app's server could not reach the till (a 5xx): the press may have landed there, so it is kept.
      setFailed(wordsOf(body, ask.fallback));
    } finally {
      sendingNow.current = false;
      setSending(false);
    }
  };

  const preview = phase.kind === "ready" ? phase.preview : null;
  // Cancel request is known from its press before its preview is read (or when the preview is
  // refused), so the window never asks "Send to the family?" over a cancel.
  const cancelling = preview ? preview.action === "deposit_cancel" : CANCEL_PRESS.test(ask?.sendPath ?? "");
  const amount = preview?.amountSatang != null ? bahtOfSatang(preview.amountSatang) : null;
  const title = cancelling ? (amount ? cancelRequestTitleOf(amount) : W.cancelTitle) : W.title;

  return (
    <DialogPrimitive.Root open={ask !== null} onOpenChange={(next) => { if (!next) close(); }}>
      <DialogPrimitive.Portal>
        <style>{SEND_WINDOW_CSS}</style>
        <DialogPrimitive.Overlay className="beo-send-scrim" />
        <DialogPrimitive.Content
          className="beo-send"
          data-testid="beo-send-window"
          data-action={preview?.action ?? ""}
          aria-busy={phase.kind === "reading" || sending}
          onOpenAutoFocus={(e) => {
            // Cancel, not Send, has the focus: a second Enter on the button that opened it sends nothing.
            e.preventDefault();
            cancelButton.current?.focus();
          }}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            if (opener.current && opener.current.isConnected) opener.current.focus();
          }}
          onEscapeKeyDown={(e) => { if (sendingNow.current) e.preventDefault(); }}
          onPointerDownOutside={(e) => { if (sendingNow.current) e.preventDefault(); }}
        >
          <DialogPrimitive.Title className="bsw-title" data-testid="beo-send-window-title">{title}</DialogPrimitive.Title>
          {phase.kind === "reading" ? (
            <DialogPrimitive.Description className="bsw-lead" data-testid="beo-send-window-reading">{W.reading}</DialogPrimitive.Description>
          ) : phase.kind === "unread" ? (
            <DialogPrimitive.Description role="alert" className={`br-note ${toneClass(phase.tone)}`} data-tone={phase.tone} data-testid="beo-send-window-unread">
              <NoteIcon tone={phase.tone} />
              <span>{phase.words}</span>
            </DialogPrimitive.Description>
          ) : cancelling ? (
            <>
              <DialogPrimitive.Description className="bsw-lead" data-testid="beo-send-window-cancel-words">
                {W.cancelLink} {preview!.message ? "" : W.cancelSilent}
              </DialogPrimitive.Description>
              <div className="bsw-row">
                <span className="bsw-label">Chat</span>
                <span className="bsw-value"><span className="bsw-to" data-testid="beo-send-window-to">{recipientWordsOf(preview!.recipient)}</span></span>
              </div>
            </>
          ) : (
            <>
              <DialogPrimitive.Description className="bsw-quiet" style={{ marginTop: 8 }}>{W.posted}</DialogPrimitive.Description>
              <div className="bsw-row">
                <span className="bsw-label">{W.to}</span>
                <span className="bsw-value"><span className="bsw-to" data-testid="beo-send-window-to">{recipientWordsOf(preview!.recipient)}</span></span>
              </div>
              {amount && preview!.action === "deposit_request" ? (
                <div className="bsw-row">
                  <span className="bsw-label">{W.amount}</span>
                  <span className="bsw-value"><Chip tone="amber" amount testId="beo-send-window-amount">{amount}</Chip></span>
                </div>
              ) : null}
              {preview!.message ? (
                <div className="bsw-row">
                  <span className="bsw-label">{W.message}</span>
                  <span style={{ minWidth: 0 }}>
                    <blockquote className="bsw-quote" lang={preview!.message.language} data-testid="beo-send-window-message">
                      {messagePiecesOf(preview!.message).map((piece, i) =>
                        piece.kind === "text" ? (
                          <span key={i}>{piece.text}</span>
                        ) : (
                          <mark key={i} className="bsw-ph" data-placeholder={piece.name} title={W.marked}>{piece.words}</mark>
                        ),
                      )}
                    </blockquote>
                    {preview!.message.placeholders.length > 0 ? <p className="bsw-quiet" style={{ marginTop: 8 }} data-testid="beo-send-window-marked">{W.marked}</p> : null}
                  </span>
                </div>
              ) : null}
            </>
          )}
          {notice ? <Note tone="amber" role="status" testId="beo-send-window-changed">{notice}</Note> : null}
          {failed ? <Note tone="amber" role="alert" testId="beo-send-window-failed">{failed}</Note> : null}
          <div className="bsw-actions">
            <button type="button" ref={cancelButton} className="bsw-qb" onClick={close} disabled={sending} data-testid="beo-send-window-cancel">
              {cancelling ? W.cancelKeep : W.cancel}
            </button>
            {phase.kind === "unread" && ask ? (
              <button type="button" className="bsw-qb" onClick={() => void read(ask)} data-testid="beo-send-window-look-again">{W.lookAgain}</button>
            ) : null}
            <button
              type="button"
              className="bsw-pb"
              onClick={() => void send()}
              disabled={phase.kind !== "ready" || sending}
              data-testid="beo-send-window-send"
            >
              {sending ? (cancelling ? W.cancelling : W.sending) : cancelling ? W.cancelConfirm : W.send}
            </button>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

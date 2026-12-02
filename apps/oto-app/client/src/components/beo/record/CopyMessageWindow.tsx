import { useLayoutEffect, useRef } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { LANGUAGE_NAMES, SUPPORTED_LANGUAGES, type ParentExperienceLanguage } from "@shared/localization";
import { SEND_WINDOW_CSS } from "./sendWindowStyles";
import { toneClass } from "./recordTones";
import { Note, NoteIcon } from "./Tone";

/**
 * SCRUM-1116: "Copy the WhatsApp message" shows the message before it is copied. Nothing is sent:
 * the window says so, holds the language choice, and its one primary action is Copy (the message
 * is logged when it is copied, as today's button logged it). The same look as the send window:
 * "Nothing is sent" on the calm tint with its icon, a problem in a red note (recordTones.ts).
 */
export const COPY_WINDOW_WORDS = {
  title: "Copy the WhatsApp message",
  language: "Language",
  message: "Message",
  nothingSent: "Nothing is sent. Copy it and paste it in the family's chat.",
  copy: "Copy",
  copying: "Copying…",
  close: "Close",
  reading: "Making the message…",
} as const;

export function CopyMessageWindow({
  open,
  language,
  onLanguage,
  message,
  problem,
  copying,
  onCopy,
  onClose,
}: {
  open: boolean;
  language: ParentExperienceLanguage;
  onLanguage: (language: ParentExperienceLanguage) => void;
  /** The message in the chosen language; null while it is being made. */
  message: string | null;
  problem: string | null;
  copying: boolean;
  onCopy: () => void;
  onClose: () => void;
}) {
  const W = COPY_WINDOW_WORDS;
  const opener = useRef<HTMLElement | null>(null);
  const closeButton = useRef<HTMLButtonElement | null>(null);
  useLayoutEffect(() => {
    if (open) opener.current = typeof document !== "undefined" && document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }, [open]);

  return (
    <DialogPrimitive.Root open={open} onOpenChange={(next) => { if (!next && !copying) onClose(); }}>
      <DialogPrimitive.Portal>
        <style>{SEND_WINDOW_CSS}</style>
        <DialogPrimitive.Overlay className="beo-send-scrim" />
        <DialogPrimitive.Content
          className="beo-send"
          data-testid="beo-copy-window"
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            closeButton.current?.focus();
          }}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            if (opener.current && opener.current.isConnected) opener.current.focus();
          }}
        >
          <DialogPrimitive.Title className="bsw-title">{W.title}</DialogPrimitive.Title>
          <DialogPrimitive.Description className={`br-note ${toneClass("neutral")}`} data-tone="neutral" data-testid="beo-copy-window-nothing-sent">
            <NoteIcon tone="neutral" />
            <span>{W.nothingSent}</span>
          </DialogPrimitive.Description>
          <div className="bsw-row">
            <label className="bsw-label" htmlFor="beo-copy-window-language">{W.language}</label>
            <span>
              <select
                id="beo-copy-window-language"
                className="bsw-select"
                value={language}
                onChange={(e) => onLanguage(e.target.value as ParentExperienceLanguage)}
                disabled={copying}
                data-testid="beo-copy-window-language"
              >
                {SUPPORTED_LANGUAGES.map((lang) => (
                  <option key={lang} value={lang}>{LANGUAGE_NAMES[lang]}</option>
                ))}
              </select>
            </span>
          </div>
          <div className="bsw-row">
            <span className="bsw-label">{W.message}</span>
            <span style={{ minWidth: 0 }}>
              {message !== null ? (
                <blockquote className="bsw-quote" lang={language} data-testid="beo-copy-window-message">{message}</blockquote>
              ) : (
                <p className="bsw-said" style={{ marginTop: 3 }}>{problem ? "" : W.reading}</p>
              )}
            </span>
          </div>
          {problem ? <Note tone="red" role="alert" testId="beo-copy-window-problem">{problem}</Note> : null}
          <div className="bsw-actions">
            <button type="button" ref={closeButton} className="bsw-qb" onClick={onClose} disabled={copying} data-testid="beo-copy-window-close">{W.close}</button>
            <button type="button" className="bsw-pb" onClick={onCopy} disabled={copying || message === null} data-testid="beo-copy-window-copy">
              {copying ? W.copying : W.copy}
            </button>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

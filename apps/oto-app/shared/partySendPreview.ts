import { z } from "zod";

/**
 * SCRUM-1116 — NOTHING REACHES A FAMILY ON ONE CLICK.
 *
 * Every press in the BEO that has the assistant post in a family's chat — the
 * parent's menu link, a deposit asked by payment link, the link sent again —
 * and Cancel request (which closes the link) first opens a window: who
 * receives it, the exact words in the language they go in, Send and Cancel.
 *
 * The words are the platform's, answered by the code that sends
 * (`GET /api/events/:eventId/beo/…/preview` here, relayed to the platform's
 * `/otoapp/parties/:eventId/…/preview`). The press carries the preview's
 * FINGERPRINT back; when what it would send changed meanwhile (the chat was
 * linked to another family, the language, the template, the amount) the
 * press is refused with `PARTY_SEND_CHANGED` and the new preview, and the
 * window shows it. A press without one (a page opened before this) is sent
 * as it always was.
 *
 * This file is what the screens and the server share: the preview's shape as
 * this app reads it, and its words.
 */

export const PARTY_SEND_ACTIONS = ["menu_link", "deposit_request", "deposit_resend", "deposit_cancel"] as const;
export type PartySendAction = (typeof PARTY_SEND_ACTIONS)[number];

export const PartySendPreviewSchema = z.object({
  action: z.enum(PARTY_SEND_ACTIONS),
  eventId: z.string(),
  recipient: z.object({
    conversationId: z.string(),
    name: z.string().nullable(),
    channel: z.string(),
    channelName: z.string(),
    /** The last four characters of the chat's handle; never the rest. */
    handleEnding: z.string().nullable(),
  }),
  /** Null when nothing is said to the family (Cancel request). */
  message: z
    .object({
      text: z.string(),
      language: z.string(),
      templateKey: z.string(),
      placeholders: z.array(z.object({ name: z.enum(["link", "validUntil"]), words: z.string() })),
    })
    .nullable(),
  amountSatang: z.number().int().nullable(),
  requestId: z.string().nullable(),
  fingerprint: z.string().min(1).max(64),
});
export type PartySendPreview = z.infer<typeof PartySendPreviewSchema>;

/** The press's fingerprint as the window sends it back. */
export const PreviewFingerprintSchema = z.string().min(1).max(64);

/** The refusal when the press no longer sends what was shown. */
export const PARTY_SEND_CHANGED_CODE = "PARTY_SEND_CHANGED";
export const PARTY_SEND_CHANGED_WORDS = "This changed since you looked. Look again.";

/** The window's own words. */
export const SEND_WINDOW_WORDS = {
  title: "Send to the family?",
  to: "To",
  message: "Message",
  amount: "Amount",
  posted: "The assistant posts this in the family's chat. It shows in the Inbox.",
  marked: "The marked part is made when you press Send.",
  send: "Send",
  sending: "Sending…",
  cancel: "Cancel",
  reading: "Reading the message…",
  lookAgain: "Look again",
  unread: "The message could not be read, so nothing can be sent from here yet.",
  noAnswer: "The server did not answer. Look again in a moment.",
  cancelTitle: "Cancel the request?",
  cancelKeep: "Keep it",
  cancelConfirm: "Cancel the request",
  cancelling: "Cancelling…",
  cancelLink: "The link stops working.",
  cancelSilent: "Nothing is said to the family.",
} as const;

/** "Cancel the request for ฿3,000?" */
export const cancelRequestTitleOf = (amountWords: string): string => `Cancel the request for ${amountWords}?`;

/** "the family's name · WhatsApp · number ending 8201": the "To" line, never more of the handle than its end. */
export function recipientWordsOf(r: PartySendPreview["recipient"]): string {
  const parts = [r.name?.trim() || "The family's chat", r.channelName || r.channel];
  if (r.handleEnding) parts.push(`${r.channel === "whatsapp" ? "number" : "account"} ending ${r.handleEnding}`);
  return parts.join(" · ");
}

/** The message in pieces: words as they go, and each part only the send makes, with what is read in its place. */
export type MessagePiece = { kind: "text"; text: string } | { kind: "placeholder"; name: "link" | "validUntil"; words: string };

export function messagePiecesOf(message: NonNullable<PartySendPreview["message"]>): MessagePiece[] {
  const words = new Map(message.placeholders.map((p) => [p.name, p.words] as const));
  const pieces: MessagePiece[] = [];
  const re = /\{\{(link|validUntil)\}\}/g;
  let at = 0;
  for (let m = re.exec(message.text); m; m = re.exec(message.text)) {
    const name = m[1] as "link" | "validUntil";
    const said = words.get(name);
    if (said === undefined) continue;
    if (m.index > at) pieces.push({ kind: "text", text: message.text.slice(at, m.index) });
    pieces.push({ kind: "placeholder", name, words: said });
    at = m.index + m[0].length;
  }
  if (at < message.text.length) pieces.push({ kind: "text", text: message.text.slice(at) });
  return pieces;
}

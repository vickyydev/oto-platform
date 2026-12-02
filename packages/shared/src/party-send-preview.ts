import { z } from 'zod';
import { PARTY_DEPOSIT_MAX_SATANG } from './party-deposit';

/**
 * SCRUM-1116 — WHAT A SEND TO A FAMILY WILL SAY, AND TO WHOM, BEFORE IT IS SENT.
 *
 * Every press in the BEO that has the assistant post in a family's chat (the
 * parent's menu link, a deposit asked by payment link, the link sent again)
 * and the one that closes a request (Cancel request) first opens a window that
 * shows who receives it and the exact words. The words are the platform's: a
 * preview read beside each send door (`/otoapp/parties/:eventId/…/preview`)
 * answers them from the same template, the same thread and the same variables
 * the send then uses. A preview is a pure read: no link, no token, no row, no
 * message.
 *
 * The answer carries a short FINGERPRINT of the recipient and the words. The
 * OTO App sends it back with the press; when it no longer matches (the chat
 * was linked to another family, the thread's language or the template
 * changed, another amount) the press is refused with `PARTY_SEND_CHANGED` and
 * the window shows the new preview. A press without a fingerprint (a page
 * opened before this) is sent as it always was.
 */

export const PARTY_SEND_ACTIONS = ['menu_link', 'deposit_request', 'deposit_resend', 'deposit_cancel'] as const;
export type PartySendAction = (typeof PARTY_SEND_ACTIONS)[number];

/**
 * The parts of a message only the send makes: the gateway's payment link and
 * the time it runs out. They stand in the preview's text as `{{link}}` and
 * `{{validUntil}}`, each named with the words a person reads in its place.
 */
export const PARTY_SEND_PLACEHOLDERS = ['link', 'validUntil'] as const;
export type PartySendPlaceholder = (typeof PARTY_SEND_PLACEHOLDERS)[number];

/** Who receives it: the chat's shown name, its channel, and the last four characters of its handle (a number on WhatsApp). */
export const PartySendRecipientSchema = z.object({
  conversationId: z.string().uuid(),
  /** The contact's shown name in the Inbox; null when the chat has none (or it was erased). */
  name: z.string().nullable(),
  /** `whatsapp`, `telegram`, `line`, … */
  channel: z.string(),
  /** "WhatsApp", "Telegram", "LINE", … */
  channelName: z.string(),
  /** The handle's last four characters, every other one left out; null when the chat has none. */
  handleEnding: z.string().nullable(),
});
export type PartySendRecipient = z.infer<typeof PartySendRecipientSchema>;

/** The words, in the language they go in. */
export const PartySendMessageSchema = z.object({
  text: z.string(),
  /** The template row's language: `en`, `th`, `ru`. */
  language: z.string(),
  templateKey: z.string(),
  /** Each `{{name}}` left in `text`, with the words shown in its place. */
  placeholders: z.array(z.object({ name: z.enum(PARTY_SEND_PLACEHOLDERS), words: z.string() })),
});
export type PartySendMessage = z.infer<typeof PartySendMessageSchema>;

export const PartySendPreviewSchema = z.object({
  action: z.enum(PARTY_SEND_ACTIONS),
  eventId: z.string().uuid(),
  recipient: PartySendRecipientSchema,
  /** Null when nothing is said to the family (Cancel request). */
  message: PartySendMessageSchema.nullable(),
  /** The deposit asked, resent or cancelled; null for the menu link. */
  amountSatang: z.number().int().nullable(),
  /** The request resent or cancelled; null otherwise. */
  requestId: z.string().uuid().nullable(),
  /** A short digest of the recipient and the words: the press carries it back. */
  fingerprint: z.string(),
});
export type PartySendPreview = z.infer<typeof PartySendPreviewSchema>;

/** `POST /otoapp/parties/:eventId/menu-link/preview` — the link the send would post. */
export const PartyMenuLinkPreviewBodySchema = z.object({ link: z.string().trim().url().max(2000) }).strict();
export type PartyMenuLinkPreviewBody = z.infer<typeof PartyMenuLinkPreviewBodySchema>;

/** `POST /otoapp/parties/:eventId/deposit-request/preview` — the amount and the chat the send would carry. */
export const PartyDepositRequestPreviewBodySchema = z
  .object({
    amountSatang: z.number().int().min(100).max(PARTY_DEPOSIT_MAX_SATANG),
    conversationId: z.string().uuid().optional(),
  })
  .strict();
export type PartyDepositRequestPreviewBody = z.infer<typeof PartyDepositRequestPreviewBodySchema>;

/** The refusal of a press whose fingerprint no longer matches what it would send. */
export const PARTY_SEND_CHANGED = {
  code: 'PARTY_SEND_CHANGED',
  message: 'This changed since you looked. Look again.',
} as const;

/** The channel's name as people say it. */
export const PARTY_SEND_CHANNEL_NAMES: Readonly<Record<string, string>> = {
  whatsapp: 'WhatsApp',
  instagram: 'Instagram',
  facebook: 'Facebook',
  line: 'LINE',
  telegram: 'Telegram',
  webform: 'Web form',
};

/** The last four characters of a handle, nothing else; null for none. */
export function handleEndingOf(handle: string | null | undefined): string | null {
  const h = (handle ?? '').trim();
  if (!h) return null;
  return [...h].slice(-4).join('');
}

/** A run of digits written the ways a phone number is written (spaces, dots, dashes, brackets, a leading +). */
const NUMBER_RUN = /\(?\+?\d[\d\s().-]*\d/g;
/** An address in a name ("someone@mail"): never shown. */
const ADDRESS = /[^\s@]+@[^\s@]+/g;

/**
 * The chat's shown name as the window may print it. An Inbox name is often the
 * number itself (a WhatsApp chat with no profile name, a name staff typed), so
 * a run of seven digits or more is cut to its last four ("…8201") and an
 * address to "…"; a name with no letters left is no name (the "To" line then
 * says "The family's chat", the handle's end beside it).
 */
export function recipientNameOf(name: string | null | undefined): string | null {
  const said = (name ?? '').trim();
  if (!said) return null;
  const shown = said
    .replace(ADDRESS, '…')
    .replace(NUMBER_RUN, (run) => {
      const digits = run.replace(/\D/g, '');
      return digits.length >= 7 ? `…${digits.slice(-4)}` : run;
    })
    .replace(/\s+/g, ' ')
    .trim();
  return /\p{L}/u.test(shown) ? shown : null;
}

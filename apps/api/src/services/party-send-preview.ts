import { createHash } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { channelAccount, contact, conversation, partyDepositRequest, type Db } from '@oto/db';
import {
  PARTY_DEPOSIT_REFUSALS,
  PARTY_SEND_CHANNEL_NAMES,
  PARTY_SEND_PLACEHOLDERS,
  handleEndingOf,
  recipientNameOf,
  type PartySendAction,
  type PartySendMessage,
  type PartySendPreview,
  type PartySendRecipient,
} from '@oto/shared';
import type { Env } from '../env';
import { errors } from '../lib/errors';
import { partyClockWords, partyLineWordsOf, partyMessageLanguageOf } from './inbox/party-messages';
import {
  clockOf,
  conversationOfParty,
  menuLinkVariables,
  partyDepositReturnUrlOf,
  partyOfOperator,
  requestOfParty,
  requestVariables,
} from './party-deposit';
import { gatewayProviderOf } from './payments/gateway';
import type { Exec } from './tx';

/**
 * SCRUM-1116 — THE PREVIEW OF EACH SEND TO A FAMILY, answered by the code that
 * sends, so the words a manager confirms are the words the family receives.
 *
 * Each preview walks its send's own path up to the moment the send would
 * write: the same party read at the operator's parks, the same thread (the one
 * Book Date linked, or the request's own), the same refusals in the same words
 * (`PARTY_DEPOSIT_REFUSALS`), the same template ladder and variables through
 * `partyLineWordsOf`, which `postPartyMessage` itself calls. Then it stops: no
 * gateway page, no request row, no line, no pill, no audit row, no lock.
 *
 * What only the send can know stays a marked placeholder: a new deposit
 * request's payment link (`{{link}}`, minted on Send) and the time it runs out
 * (`{{validUntil}}`, shown as about the link's validity from now). Resend's
 * words are whole: the request's own link and time, as they go again.
 *
 * The fingerprint is a digest of the recipient (the thread, its contact and
 * handle, the channel) and of the words with their placeholders (the template
 * row, the language, the text), the amount and the request's state: a press
 * that carries one is refused when the preview it was made from no longer
 * stands (the OTO App asks again before it forwards the press).
 */

type ConversationRow = typeof conversation.$inferSelect;

const LINK = '{{link}}';
const VALID_UNTIL = '{{validUntil}}';

/** The words a person reads in place of the payment link the send mints. */
export const PAYMENT_LINK_PLACEHOLDER_WORDS = 'Payment link · made when you press Send';

/**
 * The thread's contact as the window names it: shown name (a number or an
 * address in it cut to its end, `recipientNameOf`), channel, the handle's last four.
 */
async function recipientOf(exec: Exec, operatorId: string, conv: ConversationRow): Promise<PartySendRecipient & { contactId: string; handle: string | null }> {
  const [row] = await exec
    .select({
      id: contact.id,
      displayName: contact.displayName,
      handle: contact.externalHandle,
      contactChannel: contact.channel,
      erasedAt: contact.erasedAt,
      accountChannel: channelAccount.channel,
    })
    .from(conversation)
    .innerJoin(contact, and(eq(contact.operatorId, conversation.operatorId), eq(contact.id, conversation.contactId)))
    .leftJoin(channelAccount, and(eq(channelAccount.operatorId, conversation.operatorId), eq(channelAccount.id, conversation.channelAccountId)))
    .where(and(eq(conversation.operatorId, operatorId), eq(conversation.id, conv.id)))
    .limit(1);
  const channel = row?.accountChannel ?? row?.contactChannel ?? 'whatsapp';
  const erased = row?.erasedAt != null;
  const handle = erased ? null : (row?.handle ?? null);
  return {
    conversationId: conv.id,
    name: erased ? null : recipientNameOf(row?.displayName),
    channel,
    channelName: PARTY_SEND_CHANNEL_NAMES[channel] ?? channel,
    handleEnding: handleEndingOf(handle),
    contactId: row?.id ?? '',
    handle,
  };
}

/** A thread by id, as the operator holds it (no lock: a read). */
async function conversationById(exec: Exec, operatorId: string, conversationId: string): Promise<ConversationRow> {
  const [conv] = await exec
    .select()
    .from(conversation)
    .where(and(eq(conversation.operatorId, operatorId), eq(conversation.id, conversationId)))
    .limit(1);
  if (!conv) throw errors.notFound('Conversation not found');
  return conv;
}

/** A short digest of what the press would send and to whom. */
function fingerprintOf(parts: Record<string, unknown>): string {
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 20);
}

interface Built {
  action: PartySendAction;
  eventId: string;
  recipient: Awaited<ReturnType<typeof recipientOf>>;
  message: (PartySendMessage & { templateId: string }) | null;
  amountSatang: number | null;
  requestId: string | null;
  state?: string | null;
}

function answerOf(b: Built): PartySendPreview {
  const { contactId, handle, ...recipient } = b.recipient;
  const fingerprint = fingerprintOf({
    action: b.action,
    eventId: b.eventId,
    conversationId: recipient.conversationId,
    contactId,
    handle,
    channel: recipient.channel,
    templateId: b.message?.templateId ?? null,
    language: b.message?.language ?? null,
    text: b.message?.text ?? null,
    amountSatang: b.amountSatang,
    requestId: b.requestId,
    state: b.state ?? null,
  });
  const message = b.message
    ? { text: b.message.text, language: b.message.language, templateKey: b.message.templateKey, placeholders: b.message.placeholders }
    : null;
  return { action: b.action, eventId: b.eventId, recipient, message, amountSatang: b.amountSatang, requestId: b.requestId, fingerprint };
}

/** The placeholders the words still carry, each with what a person reads in its place. */
function placeholdersIn(text: string, words: Partial<Record<(typeof PARTY_SEND_PLACEHOLDERS)[number], string>>): PartySendMessage['placeholders'] {
  return PARTY_SEND_PLACEHOLDERS.filter((name) => words[name] !== undefined && text.includes(`{{${name}}}`)).map((name) => ({ name, words: words[name]! }));
}

/** `POST /otoapp/parties/:eventId/menu-link/preview` — the parent's menu link line, as `postPartyMenuLink` would post it. */
export async function previewPartyMenuLink(db: Db, q: { operatorId: string; eventId: string; link: string }): Promise<PartySendPreview> {
  const party = await partyOfOperator(db, q.operatorId, q.eventId);
  const conv = await conversationOfParty(db, q.operatorId, party.id);
  if (!conv) throw errors.conflict(PARTY_DEPOSIT_REFUSALS.NO_CONVERSATION.code, PARTY_DEPOSIT_REFUSALS.NO_CONVERSATION.message);
  const words = await partyLineWordsOf(db, q.operatorId, conv, { key: 'party_menu_link', variables: menuLinkVariables(party, conv.language, q.link) });
  return answerOf({
    action: 'menu_link',
    eventId: party.id,
    recipient: await recipientOf(db, q.operatorId, conv),
    message: { text: words.text, language: words.template.language, templateKey: words.template.key, placeholders: [], templateId: words.template.id },
    amountSatang: null,
    requestId: null,
  });
}

/**
 * `POST /otoapp/parties/:eventId/deposit-request/preview` — the request line as
 * `requestPartyDeposit` would post it, with the link and its end marked: the
 * same refusals first (an archived party, a deployment without the return
 * page, no chat, another chat named, a request already open).
 */
export async function previewPartyDepositRequest(
  db: Db,
  env: Env,
  q: { operatorId: string; eventId: string; amountSatang: number; conversationId?: string | null },
  now: Date = new Date(),
): Promise<PartySendPreview> {
  const party = await partyOfOperator(db, q.operatorId, q.eventId);
  if (party.archived) throw errors.conflict('EVENT_ARCHIVED', 'This party has been archived in the OTO App');
  if (!partyDepositReturnUrlOf(env, gatewayProviderOf(env))) {
    throw errors.conflict(PARTY_DEPOSIT_REFUSALS.NOT_CONFIGURED.code, PARTY_DEPOSIT_REFUSALS.NOT_CONFIGURED.message);
  }
  const conv = await conversationOfParty(db, q.operatorId, party.id);
  if (!conv) throw errors.conflict(PARTY_DEPOSIT_REFUSALS.NO_CONVERSATION.code, PARTY_DEPOSIT_REFUSALS.NO_CONVERSATION.message);
  if (q.conversationId && q.conversationId.toLowerCase() !== conv.id.toLowerCase()) {
    throw errors.conflict(PARTY_DEPOSIT_REFUSALS.CONVERSATION_MISMATCH.code, PARTY_DEPOSIT_REFUSALS.CONVERSATION_MISMATCH.message, {
      conversationId: conv.id,
    });
  }
  const [open] = await db
    .select({ id: partyDepositRequest.id, amountSatang: partyDepositRequest.amountSatang })
    .from(partyDepositRequest)
    .where(and(eq(partyDepositRequest.otoappEventId, party.id), eq(partyDepositRequest.state, 'requested')))
    .limit(1);
  if (open) {
    throw errors.conflict(PARTY_DEPOSIT_REFUSALS.REQUEST_OPEN.code, PARTY_DEPOSIT_REFUSALS.REQUEST_OPEN.message, {
      requestId: open.id,
      amountSatang: open.amountSatang,
    });
  }
  const clock = await clockOf(db, q.operatorId, party.branchId);
  const variables = {
    ...requestVariables({ amountSatang: q.amountSatang, paymentLink: null, linkExpiresAt: null }, party, clock, conv.language),
    link: LINK,
    validUntil: VALID_UNTIL,
  };
  const words = await partyLineWordsOf(db, q.operatorId, conv, { key: 'party_deposit_request', variables });
  // The page's end, as the gateway will set it: the deployment's validity from the moment of Send.
  const about = partyClockWords(new Date(now.getTime() + env.PARTY_DEPOSIT_LINK_VALIDITY_MIN * 60_000), clock.timezone, partyMessageLanguageOf(conv.language));
  return answerOf({
    action: 'deposit_request',
    eventId: party.id,
    recipient: await recipientOf(db, q.operatorId, conv),
    message: {
      text: words.text,
      language: words.template.language,
      templateKey: words.template.key,
      placeholders: placeholdersIn(words.text, { link: PAYMENT_LINK_PLACEHOLDER_WORDS, validUntil: about }),
      templateId: words.template.id,
    },
    amountSatang: q.amountSatang,
    requestId: null,
  });
}

/**
 * `GET /otoapp/parties/:eventId/deposit-request/:requestId/resend/preview` — the
 * request line as `resendPartyDeposit` would post it again, whole: the
 * request's own link and time. The same refusals: a chat cleared with Start
 * over, a request no longer open, a link that has run out.
 */
export async function previewPartyDepositResend(
  db: Db,
  q: { operatorId: string; eventId: string; requestId: string },
  now: Date = new Date(),
): Promise<PartySendPreview> {
  const party = await partyOfOperator(db, q.operatorId, q.eventId);
  if (party.archived) throw errors.conflict('EVENT_ARCHIVED', 'This party has been archived in the OTO App');
  const row = await requestOfParty(db, q.operatorId, party.id, q.requestId);
  const conv = await conversationById(db, q.operatorId, row.conversationId);
  if (conv.archivedAt) throw errors.conflict(PARTY_DEPOSIT_REFUSALS.NO_CONVERSATION.code, PARTY_DEPOSIT_REFUSALS.NO_CONVERSATION.message);
  if (row.state !== 'requested' || !row.paymentLink) {
    throw errors.conflict(PARTY_DEPOSIT_REFUSALS.NOT_OPEN.code, PARTY_DEPOSIT_REFUSALS.NOT_OPEN.message, { state: row.state });
  }
  if (row.linkExpiresAt && row.linkExpiresAt.getTime() <= now.getTime()) {
    throw errors.conflict(PARTY_DEPOSIT_REFUSALS.NOT_OPEN.code, 'The payment link has run out. Press Request deposit to send a fresh one.', {
      state: 'expired',
    });
  }
  const clock = await clockOf(db, q.operatorId, row.branchId);
  const words = await partyLineWordsOf(db, q.operatorId, conv, { key: 'party_deposit_request', variables: requestVariables(row, party, clock, conv.language) });
  return answerOf({
    action: 'deposit_resend',
    eventId: party.id,
    recipient: await recipientOf(db, q.operatorId, conv),
    message: { text: words.text, language: words.template.language, templateKey: words.template.key, placeholders: [], templateId: words.template.id },
    amountSatang: row.amountSatang,
    requestId: row.id,
    state: row.state,
  });
}

/**
 * `GET /otoapp/parties/:eventId/deposit-request/:requestId/cancel/preview` —
 * what Cancel request does: the open request closed and its link stopped;
 * nothing is said to the family (`message: null`), as `cancelPartyDeposit`
 * posts nothing. A request that is no longer open is refused by name.
 */
export async function previewPartyDepositCancel(db: Db, q: { operatorId: string; eventId: string; requestId: string }): Promise<PartySendPreview> {
  const party = await partyOfOperator(db, q.operatorId, q.eventId);
  const row = await requestOfParty(db, q.operatorId, party.id, q.requestId);
  if (row.state !== 'requested') {
    throw errors.conflict(PARTY_DEPOSIT_REFUSALS.NOT_OPEN.code, PARTY_DEPOSIT_REFUSALS.NOT_OPEN.message, { state: row.state });
  }
  const conv = await conversationById(db, q.operatorId, row.conversationId);
  return answerOf({
    action: 'deposit_cancel',
    eventId: party.id,
    recipient: await recipientOf(db, q.operatorId, conv),
    message: null,
    amountSatang: row.amountSatang,
    requestId: row.id,
    state: row.state,
  });
}

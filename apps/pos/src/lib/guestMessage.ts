import type { ApiContact } from '@/api/checkin';

/**
 * SCRUM-1207 — what the till may say about a guest message: "sent" only when
 * the text provider accepted it. With guest texts not switched on the
 * platform writes the notice to its log and nothing leaves, so the till says
 * so plainly instead of "Message resent".
 */
export const NOT_SWITCHED_ON = 'Not sent: text messages are not switched on.';

export const guestMessageSent = (contact: Pick<ApiContact, 'delivery'> | null | undefined): boolean =>
  contact?.delivery === 'sent';

export interface GuestMessageToast {
  title: string;
  description: string;
  variant?: 'destructive';
}

/** The toast after the connection check went to the platform: the truth about the text. */
export function connectionCheckToast(
  contact: Pick<ApiContact, 'delivery'> | null | undefined,
  who: { parentName: string; phone: string },
  words: { sent: string; notSent: string } = { sent: 'Message resent', notSent: 'Message not sent' },
  extra: readonly string[] = [],
): GuestMessageToast {
  if (guestMessageSent(contact)) {
    return { title: words.sent, description: [`Connection check sent to ${who.parentName} (${who.phone}).`, ...extra].join(' ') };
  }
  return { title: words.notSent, description: [NOT_SWITCHED_ON, ...extra].join(' '), variant: 'destructive' };
}

import { ApiError } from '@/api/client';
import { inboxApi, inboxLaunchUrl } from '@/api/inbox';
import { toast } from '@/hooks/use-toast';

/**
 * SCRUM-1087 — THE MESSAGES BUTTON OPENS THE INBOX.
 *
 * In a new tab, so the sale on the till stays exactly where it was, signed in
 * as the person at the till through a hand-off minted from this session (no
 * second sign-in; locking or signing out here reaches the Inbox too). The
 * tab is opened inside the press, before the hand-off is asked for, because a
 * browser lets a page open a window only while it is handling a tap.
 *
 * A full-screen till (a counter running the till with no browser around it)
 * has no way back from a new window on a touch screen, so there the button
 * only says where the Inbox is; the badge still counts. Which counters may
 * open it is the owner's to decide (SCRUM-1087 question 7).
 */
export function fullScreenTill(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    && window.matchMedia('(display-mode: fullscreen)').matches;
}

export function inboxFailure(failure: unknown): string {
  if (failure instanceof ApiError && failure.status === 403) return 'This account cannot open the Inbox here. Ask an administrator for access to this conversation at this park.';
  return failure instanceof Error ? failure.message : 'Try again in a moment.';
}

export async function openInbox(conversationId?: string, onError?: (message: string) => void): Promise<void> {
  const report = (message: string) => {
    if (onError) onError(message);
    else toast({ title: 'The Inbox could not be opened', description: message, variant: 'destructive' });
  };
  if (fullScreenTill()) {
    const message = 'This counter shows the count only. Open the Inbox on a phone, an iPad or a computer.';
    if (onError) onError(message);
    else toast({ title: 'Inbox', description: message });
    return;
  }
  const tab = window.open('', '_blank');
  if (!tab) {
    report('Allow this till to open a new tab and tap Open Inbox again.');
    return;
  }
  tab.opener = null;
  try {
    tab.location.replace(inboxLaunchUrl(await inboxApi.handoff(), conversationId));
  } catch (failure) {
    tab.close();
    report(inboxFailure(failure));
  }
}

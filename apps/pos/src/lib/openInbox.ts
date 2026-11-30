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

export async function openInbox(): Promise<void> {
  if (fullScreenTill()) {
    toast({ title: 'Inbox', description: 'This counter shows the count only. Open the Inbox on a phone, an iPad or a computer.' });
    return;
  }
  const tab = window.open('', '_blank');
  try {
    const url = inboxLaunchUrl(await inboxApi.handoff());
    if (tab) {
      tab.opener = null;
      tab.location.replace(url);
    } else {
      window.open(url, '_blank', 'noopener');
    }
  } catch (failure) {
    tab?.close();
    const refused = failure instanceof ApiError && failure.status === 403;
    toast({
      title: 'The Inbox could not be opened',
      description: refused
        ? 'The Inbox is not on your access. A manager can give it in the Console, under Permissions.'
        : failure instanceof Error ? failure.message : 'Try again in a moment.',
      variant: 'destructive',
    });
  }
}

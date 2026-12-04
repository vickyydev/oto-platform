import { useEffect, useRef, useState } from 'react';
import { StationHeader } from '@/components/shared/StationHeader';
import { Button } from '@/components/ui/button';
import { inboxApi, inboxLaunchUrl } from '@/api/inbox';
import { fullScreenTill, inboxFailure } from '@/lib/openInbox';

/** A direct Messages bookmark takes this tab into the signed-in Inbox. */
export function MessagesEntry() {
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const handoff = useRef<ReturnType<typeof inboxApi.handoff> | null>(null);
  const fullscreen = fullScreenTill();
  useEffect(() => {
    if (fullscreen) return;
    let current = true;
    handoff.current ??= inboxApi.handoff();
    void handoff.current.then(issued => {
      if (current) window.location.replace(inboxLaunchUrl(issued));
    }).catch(failure => {
      if (current) setError(inboxFailure(failure));
    });
    return () => { current = false; };
  }, [attempt, fullscreen]);
  return (
    <main className="mx-auto w-full max-w-lg space-y-4 p-6">
      <h1 className="text-xl font-bold">Messages</h1>
      {fullscreen ? <p>Open the Inbox on a phone, an iPad or a computer. This full-screen till shows the unread count.</p>
        : error ? <><p role="alert">{error}</p>
          <Button onClick={() => { handoff.current = null; setError(''); setAttempt(n => n + 1); }}>Try again</Button></>
        : <p role="status">Opening Inbox…</p>}
    </main>
  );
}

export default function Messages() {
  return <><StationHeader active="messages" /><MessagesEntry /></>;
}

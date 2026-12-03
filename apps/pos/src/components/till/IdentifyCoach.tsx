import type { IdentifyProgress } from '@oto/shared';

export function IdentifyCoach({ progress }: { progress: IdentifyProgress | null }) {
  if (!progress) return null;
  const field = { language: 'Choosing a language', phone: 'Entering a phone number',
    nickname: 'Entering an optional nickname', channel: 'Choosing a messaging app' }[progress.field];
  return <div role="status" data-testid="identify-coach" className="rounded-lg border bg-muted/30 px-3 py-2 text-sm">
    <strong>Customer display</strong> <span>{field}</span>
    {progress.field !== 'language' && <div className="text-muted-foreground">
      {progress.phoneState === 'ready' ? 'Phone format looks complete.' : progress.phoneState === 'incomplete'
        ? 'Phone number is incomplete. Check the country and digits with the guest.' : 'Phone number is empty.'}
      {progress.nicknameEntered && ' Nickname entered.'}
    </div>}
  </div>;
}

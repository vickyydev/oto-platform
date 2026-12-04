import { useState, type FormEvent } from 'react';
import { inboxApi, type InboxMe } from '@/api/inbox';
import { Field, InlineError, InlineNote, PageHeader, SectionCard } from './settings-parts';
import { BTN_MAIN, INPUT } from './ui';

export function CustomerSenderSettings({ parks }: { parks: NonNullable<InboxMe['customerSenderParks']> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [connected, setConnected] = useState<Awaited<ReturnType<typeof inboxApi.connectCustomerSender>> | null>(null);
  function clearResult() {
    setError('');
    setConnected(null);
  }
  async function connect(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !event.currentTarget.reportValidity()) return;
    const fields = new FormData(event.currentTarget);
    clearResult();
    setBusy(true);
    try {
      setConnected(await inboxApi.connectCustomerSender({
        branchId: String(fields.get('branchId')),
        displayName: String(fields.get('displayName')).trim(),
        credentialRef: String(fields.get('credentialRef')).trim(),
      }));
    } catch (fault) {
      setError(fault instanceof Error ? fault.message : 'The sender could not be connected. Try again.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="Customer WhatsApp" help="Connect a registered WhatsApp sender to the park that handles its conversations." />
      {parks.length === 0 ? <InlineNote tone="ask">An active park is required to connect a sender.</InlineNote> : (
        <SectionCard title="Park sender">
          <form onSubmit={connect} onChange={clearResult} className="flex flex-col gap-4 p-4">
            <fieldset disabled={busy} className="flex min-w-0 flex-col gap-4">
              <Field label="Park">
                <select required className={INPUT} name="branchId" defaultValue={parks.length === 1 ? parks[0]!.id : ''}>
                  <option value="" disabled>Select a park</option>
                  {parks.map(park => <option key={park.id} value={park.id}>{park.name}</option>)}
                </select>
              </Field>
              <Field label="Sender display name" help="This name appears in Inbox.">
                <input name="displayName" required maxLength={60} pattern=".*\S.*" className={INPUT} />
              </Field>
              <Field label="Credential reference" help="Use the reference configured for this sender, in uppercase letters, numbers or underscores.">
                <input name="credentialRef" required maxLength={64} pattern="[A-Z0-9_]+" autoComplete="off" spellCheck={false} className={INPUT} />
              </Field>
              <button type="submit" className={`${BTN_MAIN} self-start`}>{busy ? 'Connecting…' : 'Connect sender'}</button>
            </fieldset>
            {error && <InlineError text={error} />}
            {connected && <InlineNote>
              Sender connected to {parks.find(park => park.id === connected.branchId)?.name}. Use this webhook path in Twilio.
              <code className="mt-1 block select-all break-all">{connected.webhookPath}</code>
            </InlineNote>}
          </form>
        </SectionCard>
      )}
    </div>
  );
}

import { useEffect, useRef, useState } from 'react';
import { api, idemKey } from '@/api/client';
import { useSession } from '@/auth/SessionContext';
import { Button } from '@/components/ui/button';

interface Access {
  branchName: string;
  closing: boolean;
  waiting: string[];
  setting: { allowed: boolean | null; reason: string | null; changedAt: string | null } | null;
  payments: { id: string; receipt: string | null; method: string; amountSatang: number }[];
}

export function ClosedDayPayments({ branchId, date }: { branchId: string; date: string }) {
  const { has } = useSession();
  const path = `/branches/${encodeURIComponent(branchId)}/end-of-day/${encodeURIComponent(date)}/payment-access`;
  const [answer, setAnswer] = useState<Access | null>(null);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const live = useRef(false);
  useEffect(() => {
    live.current = true;
    return () => { live.current = false; };
  }, []);
  useEffect(() => {
    let current = true;
    setAnswer(null);
    setError('');
    void api.get<Access>(path).then(value => { if (current) setAnswer(value); })
      .catch((failure: Error) => { if (current) setError(failure.message); });
    return () => { current = false; };
  }, [path, refresh]);
  const setting = answer?.setting;
  async function save() {
    if ((!setting && !answer?.closing) || !reason.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      await api.put(path, { allowed: !setting?.allowed, reason: reason.trim() }, { idempotencyKey: idemKey() });
      if (live.current) { setReason(''); setRefresh(value => value + 1); }
    } catch (failure) {
      if (live.current) setError(failure instanceof Error ? failure.message : 'Could not save the setting.');
    } finally { if (live.current) setBusy(false); }
  }
  return <section className="mx-auto max-w-2xl space-y-5 p-5">
    <h1 className="text-2xl font-bold">Payments after close</h1>
    <p>{answer && <strong>{answer.branchName} · </strong>}Trading day {date}</p>
    {error && <p role="alert">{error}</p>}
    {!answer && !error && <p>Loading day…</p>}
    {answer && !setting && !answer.closing && <p>This day has no signed close.</p>}
    {answer?.closing && <p>{answer.waiting.length
      ? 'Connected tills stop taking new payments. An offline till can keep selling until it reconnects and uploads its sales.'
      : 'All tills have confirmed the stop. Review the drawer and press Close Day again at the till.'}</p>}
    {answer && answer.waiting.length > 0 && <p>Waiting for {answer.waiting.join(', ')}</p>}
    {(setting || answer?.closing) && <>
      {setting && <p className="font-semibold">{setting.allowed ? 'Further counter payments are allowed.' : 'Further counter payments are blocked.'}</p>}
      {setting?.reason && <p>Last change · {setting.reason}</p>}
      {has('pos:cash:approve') && <div className="space-y-3">
        <label className="block" htmlFor="late-sale-reason">Reason for changing access</label>
        <textarea id="late-sale-reason" className="w-full rounded border p-2" maxLength={500}
          value={reason} onChange={event => setReason(event.target.value)} />
        <Button disabled={!reason.trim() || busy} onClick={() => void save()}>
          {answer?.closing ? 'Cancel pending close and resume payments' : setting?.allowed ? 'Block further payments' : 'Allow further payments for this day'}
        </Button>
      </div>}
      {setting && <><h2 className="text-lg font-semibold">Payments recorded after close</h2>
      {answer?.payments.length ? <ul>{answer.payments.map(p => <li key={p.id}>
        {p.receipt ?? 'Counter payment'} · {p.method} · ฿{(p.amountSatang / 100).toFixed(2)}
      </li>)}</ul> : <p>No late counter payments recorded.</p>}</>}
    </>}
    <Button variant="outline" disabled={busy} onClick={() => setRefresh(v => v + 1)}>Refresh</Button>
  </section>;
}

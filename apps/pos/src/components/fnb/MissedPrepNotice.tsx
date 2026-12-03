import { useRef, useState } from 'react';
import { missedPrepJobs } from '@oto/shared';
import { newActionId, reprintSale, type ApiSalePrintJob } from '@/api/history';
import { useOperator } from '@/auth/OperatorContext';
import { Button } from '@/components/ui/button';
import { platformPrintOutcome } from '@/lib/salePrinting';

export function MissedPrepNotice({ saleId, jobs, onChange }: { saleId: string; jobs: readonly ApiSalePrintJob[]; onChange?: () => void }) {
  const { can } = useOperator();
  const [copies, setCopies] = useState<ApiSalePrintJob[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const action = useRef<string | null>(null);
  const missing = missedPrepJobs([...jobs, ...copies]);
  async function send() {
    if (busy) return;
    setBusy(true); setMessage('');
    try {
      action.current ??= newActionId();
      const answer = await reprintSale(saleId, 'missed_prep', action.current);
      action.current = null;
      setCopies(previous => [...previous, ...answer.jobs]);
      onChange?.();
      const result = platformPrintOutcome(answer.jobs, answer.notes);
      setMessage([...result.sent.map(row => `${row.label} queued for ${row.device}.`), ...result.notPrinted].join(' '));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not confirm whether the ticket was queued. Check History before retrying.');
    } finally { setBusy(false); }
  }
  if (!missing.length) return message ? <p role="status">{message}</p> : null;
  return <section className="my-3 space-y-2 rounded-lg border border-amber-500/50 bg-amber-500/10 p-3 text-left" aria-label="Missed prep tickets">
    <p className="font-semibold">Prep ticket needs attention</p>
    {platformPrintOutcome(missing).notPrinted.map(note => <p key={note}>{note}</p>)}
    {can('pos:print:reprint') && <>
      <p className="text-sm">Check with the kitchen or bar and restore its printer before sending again.</p>
      <Button variant="outline" disabled={busy} onClick={() => void send()}>Send missed prep tickets</Button>
    </>}
    {message && <p role="status">{message}</p>}
  </section>;
}

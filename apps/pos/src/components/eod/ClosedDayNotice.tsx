import { useEffect, useState } from 'react';
import { useBranch } from '@/branch/BranchContext';
import { useOperator } from '@/auth/OperatorContext';

export function ClosedDayNotice() {
  const { branch } = useBranch();
  const { can } = useOperator();
  const [notice, setNotice] = useState<{ date: string; counters: string[] } | null>(null);
  useEffect(() => {
    setNotice(null);
    const show = (event: Event) => {
      const details = (event as CustomEvent).detail;
      if (details?.branchId === branch.apiId && typeof details.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(details.date)) {
        setNotice({ date: details.date, counters: Array.isArray(details.counters) ? details.counters.filter((value: unknown) => typeof value === 'string') : [] });
      }
    };
    window.addEventListener('oto:trading-day-closed', show);
    const signed = (event: Event) => {
      const details = (event as CustomEvent).detail;
      if (details?.branchId === branch.apiId) setNotice(previous => previous?.date === details.date ? null : previous);
    };
    window.addEventListener('oto:day-signed', signed);
    return () => {
      window.removeEventListener('oto:trading-day-closed', show);
      window.removeEventListener('oto:day-signed', signed);
    };
  }, [branch.apiId]);
  if (!notice || !branch.apiId) return null;
  const { date, counters } = notice;
  const query = new URLSearchParams({ panel: 'closed-day', branch: branch.apiId, date });
  return <aside role="alert" className="fixed bottom-3 left-1/2 z-[100] w-[min(94vw,34rem)] -translate-x-1/2 rounded-xl border bg-card p-4 shadow-lg">
    <strong>Payment settings for {date}</strong>
    {counters.length > 0 && <p className="mt-1 text-sm">Waiting for {counters.join(', ')} to finish syncing and confirm the stop.</p>}
    <p className="mt-1 text-sm">{can('pos:cash:approve') ? 'Review waiting counters or change payment access for this park and trading day.' : `To resume selling, ask a manager or owner to open Admin → Payment settings for ${branch.name} on ${date}.`}</p>
    <div className="mt-3 flex items-center gap-4">
      {can('pos:cash:approve') && <a className="font-semibold underline" href={`/admin?${query}`} target="_blank" rel="noopener noreferrer">Open payment settings in Admin</a>}
      <button type="button" onClick={() => setNotice(null)}>Dismiss</button>
    </div>
  </aside>;
}

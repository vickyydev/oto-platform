import { useEffect, useState } from 'react';
import { useBranch } from '@/branch/BranchContext';

export function ClosedDayNotice() {
  const { branch } = useBranch();
  const [date, setDate] = useState('');
  useEffect(() => {
    setDate('');
    const show = (event: Event) => {
      const details = (event as CustomEvent).detail;
      if (details?.branchId === branch.apiId && typeof details.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(details.date)) {
        setDate(details.date);
      }
    };
    window.addEventListener('oto:trading-day-closed', show);
    return () => window.removeEventListener('oto:trading-day-closed', show);
  }, [branch.apiId]);
  if (!date || !branch.apiId) return null;
  const query = new URLSearchParams({ panel: 'closed-day', branch: branch.apiId, date });
  return <aside role="alert" className="fixed bottom-3 left-1/2 z-[100] w-[min(94vw,34rem)] -translate-x-1/2 rounded-xl border bg-card p-4 shadow-lg">
    <strong>Payments blocked for {date}</strong>
    <p className="mt-1 text-sm">A manager or owner can allow payments for this branch and trading day.</p>
    <div className="mt-3 flex items-center gap-4">
      <a className="font-semibold underline" href={`/admin?${query}`} target="_blank" rel="noopener noreferrer">Open payment settings in Admin</a>
      <button type="button" onClick={() => setDate('')}>Dismiss</button>
    </div>
  </aside>;
}

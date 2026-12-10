import { useEffect, useState } from 'react';
import { listSales, type HistoryTxn } from '@/api/history';
import { useOperator } from '@/auth/OperatorContext';
import { gregorian } from '@/lib/gregorian';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { FoodPickupHandoff } from './FoodPickupHandoff';

const PAGE_SIZE = 25;

export function WaitingFoodPickups({ branchId, timeZone, onOpenSale }: {
  branchId: string; timeZone?: string; onOpenSale: (txn: HistoryTxn) => void;
}) {
  const { can } = useOperator();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [offset, setOffset] = useState(0);
  const [rows, setRows] = useState<HistoryTxn[] | null>(null);
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!open) return;
    let active = true;
    let reading = false;
    async function read() {
      if (reading) return;
      reading = true;
      try {
        const found = await listSales(branchId, { waitingFoodPickup: true, pickupSearch: query.trim(), limit: PAGE_SIZE + 1, offset });
        if (active) { setRows(found); setError(''); }
      } catch {
        if (active) { setRows(null); setError('The pickup queue could not be read.'); }
      } finally { reading = false; }
    }
    setRows(null);
    setError('');
    const first = window.setTimeout(() => void read(), query ? 150 : 0);
    const interval = window.setInterval(() => void read(), 10000);
    return () => { active = false; window.clearTimeout(first); window.clearInterval(interval); };
  }, [open, branchId, query, offset, revision]);
  return <Dialog open={open} onOpenChange={show => { setOpen(show); if (show) { setQuery(''); setOffset(0); } }}>
    <DialogTrigger asChild><Button variant="outline">Waiting for pickup</Button></DialogTrigger>
    <DialogContent className="max-h-[90dvh] max-w-xl overflow-y-auto">
      <DialogHeader>
        <DialogTitle>Waiting for pickup</DialogTitle>
        <DialogDescription>Paid orders for this branch, oldest first. Match the receipt and counter before handing over an order.</DialogDescription>
      </DialogHeader>
      <div className="flex gap-2">
        <Input aria-label="Pickup number or full receipt" placeholder="Pickup number or full receipt" maxLength={80}
          value={query} onChange={event => { setQuery(event.target.value); setOffset(0); }} />
        <Button variant="outline" onClick={() => setRevision(value => value + 1)}>Refresh</Button>
      </div>
      {error ? <p role="alert">{error}</p> : rows === null ? <p role="status">Reading pickup orders…</p>
        : rows.length === 0 ? <p>{query ? 'No waiting orders match this search.' : 'No waiting orders on this page.'}</p>
        : <ul className="divide-y">{rows.slice(0, PAGE_SIZE).map(row => (
          <li key={row.id} className="flex items-center justify-between gap-3 py-3">
            <div className="min-w-0">
              <strong>#{row.ledger.waitingPickupCode}</strong>
              <button type="button" className="ml-3 text-primary underline" onClick={() => { setOpen(false); onOpenSale(row); }}>{row.ledger.receiptNumber}</button>
              <div className="text-sm text-muted-foreground">
                {row.ledger.stationName} · {new Date(row.ledger.finalisedAt ?? row.ledger.occurredAt).toLocaleString(undefined, gregorian({ timeZone, dateStyle: 'short', timeStyle: 'short' }))}
              </div>
            </div>
            {can('pos:sale:update') && <FoodPickupHandoff saleId={row.id} waiting onCollected={() => setRevision(value => value + 1)} />}
          </li>
        ))}</ul>}
      {(offset > 0 || (rows?.length ?? 0) > PAGE_SIZE) && <div className="flex justify-between">
        <Button variant="outline" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}>Previous</Button>
        <Button variant="outline" disabled={(rows?.length ?? 0) <= PAGE_SIZE} onClick={() => setOffset(offset + PAGE_SIZE)}>Next</Button>
      </div>}
    </DialogContent>
  </Dialog>;
}

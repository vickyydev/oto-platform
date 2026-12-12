import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronUp, Users } from 'lucide-react';
import { formatTHB } from '@oto/shared';
import type { HistoryTxn } from '@/api/history';
import { TransactionCard } from './TransactionCard';

export type FamilyFocus = { id: string; saleId: string };

export function familyTotal(rows: readonly HistoryTxn[]): number {
  return rows.reduce((sum, { ledger, badge }) => {
    if (ledger.coveredByTabBill || badge === 'voided' || badge === 'unpaid') return sum;
    const paid = ledger.partPaid?.paidSatang ?? ledger.totals.grossSatang;
    return sum + Math.max(0, paid - ledger.totals.refundedSatang);
  }, 0);
}

function label(rows: readonly HistoryTxn[]) {
  const member = rows.find(row => row.ledger.member)?.ledger.member;
  return member?.nickname || member?.name || rows.find(row => row.customerLabel)?.customerLabel || 'Family visit';
}

function ordered(rows: readonly HistoryTxn[]) {
  return [...rows].sort((left, right) => left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id));
}

export function FamilyHistoryRows({ visible, all, timeZone, openSale, openFamily, filtered }: {
  visible: HistoryTxn[]; all: HistoryTxn[]; timeZone?: string; openSale: (row: HistoryTxn) => void;
  openFamily: (focus: FamilyFocus) => void; filtered: boolean;
}) {
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const groups = new Map<string, HistoryTxn[]>();
  for (const row of all) {
    const id = row.ledger.familyId;
    if (!id) continue;
    const list = groups.get(id);
    if (list) list.push(row); else groups.set(id, [row]);
  }
  const matches = new Set(visible.map(row => row.id));
  const shown = new Set<string>();
  return <>{visible.map(row => {
    const id = row.ledger.familyId;
    if (!id || !groups.has(id)) return <TransactionCard key={row.id} txn={row} badge={row.badge}
      timeZone={timeZone} onClick={() => openSale(row)} />;
    if (shown.has(id)) return null;
    shown.add(id);
    const family = ordered(groups.get(id)!);
    const open = expanded.has(id) || filtered;
    return <section key={id} className="overflow-hidden rounded-xl border bg-card">
      <button type="button" className="flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left"
        aria-expanded={open} onClick={() => {
          if (filtered) { openFamily({ id, saleId: row.id }); return; }
          setExpanded(previous => { const next = new Set(previous); if (next.has(id)) next.delete(id); else next.add(id); return next; });
        }}>
        <Users className="h-5 w-5 shrink-0 text-primary" />
        <span className="min-w-0 flex-1"><b>{label(family)}</b><small className="block text-muted-foreground">{family[0]?.reference}</small></span>
        <span className="text-xs">{family.length} orders</span><strong>{formatTHB(familyTotal(family))}</strong>
        {open ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
      </button>
      {open && <div className="space-y-1 border-t p-2 pl-5">{family.filter(order => !filtered || matches.has(order.id)).map(order =>
        <TransactionCard key={order.id} txn={order} badge={order.badge} timeZone={timeZone}
          onClick={() => openFamily({ id, saleId: order.id })} />)}</div>}
    </section>;
  })}</>;
}

export function FamilyOrders({ rows, focus, timeZone, back, openSale }: {
  rows: HistoryTxn[]; focus: FamilyFocus; timeZone?: string; back: () => void; openSale: (row: HistoryTxn) => void;
}) {
  const target = useRef<HTMLDivElement>(null);
  useEffect(() => { target.current?.scrollIntoView({ block: 'nearest' }); }, [focus.saleId]);
  const family = ordered(rows.filter(row => row.ledger.familyId === focus.id));
  return <div className="h-full min-h-0 overflow-y-auto p-3">
    <button type="button" onClick={back} className="mb-4 flex min-h-11 items-center gap-1"><ChevronLeft size={18} />Back to History</button>
    <header className="mb-5 flex items-baseline justify-between gap-3"><div><h1 className="text-2xl font-bold">{label(family)}</h1>
      <p className="text-sm text-muted-foreground">{family.length} orders</p></div><b>{formatTHB(familyTotal(family))}</b></header>
    {([['ticket', 'Tickets and care'], ['fnb', 'F&B'], ['merch', 'Shop']] as const).map(([kind, heading]) => {
      const orders = family.filter(row => row.kind === kind);
      return orders.length > 0 && <section key={kind} className="mb-4 space-y-2">
        <h2 className="font-semibold">{heading}</h2>
        {orders.map(row => <div key={row.id} ref={row.id === focus.saleId ? target : undefined}
          className={row.id === focus.saleId ? 'rounded-xl ring-2 ring-primary' : undefined}>
          <TransactionCard txn={row} badge={row.badge} timeZone={timeZone} onClick={() => openSale(row)} />
        </div>)}
      </section>;
    })}
  </div>;
}

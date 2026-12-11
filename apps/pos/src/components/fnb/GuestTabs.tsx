import { useEffect, useRef, useState } from 'react';
import { deriveId, newId, parseBandCode, parseBandShortCode, type FnbTabRead, type FnbTabRow } from '@oto/shared';
import {
  cancelFnbTabOrder, collectFnbTab, findFnbTabs, leaveFnbTabUnpaid, readFnbTab,
  releaseFnbTabCollection, reprintFnbTabSlip, sendFnbTabOrder, tabSettings, writeOffFnbTab,
} from '@/api/fnbTabs';
import { useOperator } from '@/auth/OperatorContext';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { toast } from '@/hooks/use-toast';
import { satangText } from '@/lib/bahtText';
import { GuestTabCollection } from './GuestTabCollection';

type Order = { saleId: string | null; amount: number; band?: string; pickup?: string; disabled: boolean; onSent: () => void };
type Props = { park: string | null | undefined; order?: Order; admission?: string; saleId?: string; dayClose?: boolean };
const price = (value: number) => '฿' + satangText(value);
const refOf = (t: FnbTabRow) => `FB-${t.reference}${t.label ? ' · ' + t.label : ''}`;

export function GuestTabs({ park, order, admission, saleId, dayClose }: Props) {
  const { can, locked, offlineUnlock } = useOperator();
  const [enabled, setEnabled] = useState(false);
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<FnbTabRow[]>([]);
  const [detail, setDetail] = useState<FnbTabRead | null>(null);
  const [search, setSearch] = useState('');
  const [name, setName] = useState('');
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [pay, setPay] = useState<string | null>(null);
  const [correction, setCorrection] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [stock, setStock] = useState<'prepared' | 'returned'>('prepared');
  const pending = useRef(false);
  const label = order ? 'Pay later' : dayClose ? 'Outstanding F&B tabs' : 'F&B tabs';
  const scoped = Boolean(admission || saleId || dayClose);
  const addingOrder = Boolean(order);
  const currentBand = order?.band;
  const draftSaleId = order?.saleId;
  useEffect(() => {
    if (!park || locked) return;
    let active = true;
    const refresh = async () => {
      try {
        if (addingOrder && !open) {
          const setting = await tabSettings(park);
          if (active) setEnabled(setting.enabled);
        } else {
          const query = search.trim();
          const typedBand = parseBandCode(query) || parseBandShortCode(query);
          const result = await findFnbTabs(park, { ...(admission ? { admissionSaleId: admission } : {}),
            ...(saleId ? { saleId } : {}), ...(query ? typedBand ? { band: query } : { search: query }
              : currentBand ? { band: currentBand } : draftSaleId ? { draftSaleId } : {}) });
          if (active) { setEnabled(result.enabled); setList(result.tabs); setError(''); }
        }
      } catch (e) { if (active && (open || scoped)) setError(e instanceof Error ? e.message : 'Could not load F&B tabs.'); }
    };
    const timer = window.setTimeout(() => void refresh(), search ? 200 : 0);
    const interval = scoped || open ? window.setInterval(() => void refresh(), 15_000) : null;
    return () => { active = false; window.clearTimeout(timer); if (interval) window.clearInterval(interval); };
  }, [park, open, scoped, admission, saleId, search, currentBand, draftSaleId, addingOrder, locked]);

  const reset = () => { setOpen(false); setDetail(null); setPay(null); setError(''); setSearch(''); setName(''); setCreating(false); setCorrection(null); setReason(''); };
  const act = async (operation: () => Promise<void>) => {
    if (pending.current || locked || offlineUnlock) return;
    pending.current = true; setBusy(true); setError('');
    try { await operation(); } catch (e) { setError(e instanceof Error ? e.message : 'The request did not complete. Check the tab and retry.'); }
    finally { pending.current = false; setBusy(false); }
  };
  const view = async (id: string) => { setCreating(false); setCorrection(null); setDetail(await readFnbTab(park!, id)); };
  const send = async () => {
    if (!park || !order?.saleId || order.disabled || (!creating && !detail)) return;
    const tabId = creating ? deriveId(order.saleId, 'fnb-guest-tab') : detail!.tab.id;
    const result = await sendFnbTabOrder(park, { saleId: order.saleId, tabId, create: creating,
      ...(name.trim() && creating ? { label: name.trim() } : {}), ...(order.band ? { band: order.band } : {}),
      ...(order.pickup ? { pickupCode: order.pickup } : {}) });
    const round = result.orders.find(o => o.saleId === order.saleId)!;
    const missing = round.slips.filter(s => s.status === 'no_printer' || s.status === 'failed').map(s => s.kind === 'bar_ticket' ? 'bar' : 'kitchen');
    toast({ title: `On tab ${refOf(result.tab)} · order ${round.number}`,
      description: `Balance ${price(result.tab.balanceSatang)}.${missing.length ? ' Check the ' + missing.join(' and ') + ' printer in F&B tabs.' : ''}` });
    reset(); order.onSent();
  };
  if (!park || locked || (order ? !enabled : !enabled && list.length === 0 && !error)) return null;
  if (scoped && !dayClose && !list.length && !error) return null;
  const outstanding = list.filter(t => t.state === 'open' || t.state === 'collecting');
  return <div className={scoped ? 'space-y-2 rounded-xl border p-3' : 'inline-block'}>
    {scoped && <p className="text-sm">{saleId && !dayClose ? list.map(t => `${refOf(t)} · ${t.state} · ${price(t.balanceSatang)} due`).join(', ')
      : `${outstanding.length} open F&B tab${outstanding.length === 1 ? '' : 's'} · ${price(outstanding.reduce((n, t) => n + t.balanceSatang, 0))} due`}</p>}
    {dayClose && outstanding.some(t => t.leftAt) && <p className="text-sm font-semibold">Left unpaid · {outstanding.filter(t => t.leftAt).map(refOf).join(', ')}</p>}
    <Button type="button" size="sm" variant="outline" disabled={Boolean(offlineUnlock) || order?.disabled || (order && !order.saleId)}
      onClick={() => { setOpen(true); if (scoped && list.length === 1) void act(() => view(list[0]!.id)); }}>{label}</Button>
    {error && scoped && !open && <p role="alert">{error}</p>}
    <Dialog open={open} onOpenChange={value => { if (!value && !busy) reset(); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl" data-testid="fnb-guest-tabs">
        <DialogHeader><DialogTitle>{detail ? refOf(detail.tab) : label}</DialogTitle>
          <DialogDescription>{pay ? 'Collect the combined balance.' : order ? 'Choose the tab for this order.' : 'Find a tab by number, customer or wristband.'}</DialogDescription></DialogHeader>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {pay && detail ? <GuestTabCollection saleId={pay} total={detail.tab.totalSatang} onBack={() => setPay(null)}
          onPaid={() => { setPay(null); void act(() => view(detail.tab.id)); }} /> : <>
          {!detail && !creating && <><Input aria-label="Find F&B tab" placeholder="Tab number, name, phone or wristband" value={search} onChange={e => setSearch(e.target.value)} />
            {order && <Button onClick={() => setCreating(true)} variant="outline">New tab</Button>}
            {list.length === 0 && <p className="text-sm text-muted-foreground">No matching open tabs.</p>}
            <div className="space-y-2">{list.map(t => <Button key={t.id} className="h-auto w-full justify-between whitespace-normal text-left"
              variant="outline" disabled={busy} onClick={() => void act(() => view(t.id))}><span>{refOf(t)} {t.leftAt && '· Left unpaid'}</span><span>{price(t.balanceSatang)}</span></Button>)}</div>
          </>}
          {creating && <Input aria-label="Optional tab name" placeholder="Customer name (optional)" value={name} maxLength={80} onChange={e => setName(e.target.value)} />}
          {detail && <><div className="divide-y">{detail.orders.map(o => <div key={o.saleId} className="py-2 text-sm">
            <div className="flex justify-between"><strong>Order {o.number}{o.cancelledAt ? ' · Cancelled' : ''}</strong><span>{price(o.amountSatang)}</span></div>
            <p className="text-xs text-muted-foreground">{new Date(o.addedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · {o.station}{o.cashier && ' · ' + o.cashier}</p>
            {o.items.map((l, i) => <div key={i} className="flex justify-between gap-2"><span>{l.quantity} × {l.label}</span><span>{price(l.amountSatang)}</span></div>)}
            {o.slips.map(s => <div key={s.id} className="flex items-center justify-between text-xs"><span>{s.kind === 'bar_ticket' ? 'Bar' : 'Kitchen'} {s.variant === 'void' ? 'cancellation' : 'slip'} · {s.status === 'no_printer' ? 'Needs printer' : s.status}</span>
              {!order && can('pos:print:reprint') && <Button size="sm" variant="ghost" disabled={busy} onClick={() => void act(async () => { setDetail(await reprintFnbTabSlip(park, detail.tab.id, o.saleId, s.id)); })}>Reprint</Button>}</div>)}
            {!order && !o.cancelledAt && detail.tab.state === 'open' && can('pos:cash:approve') &&
              <Button size="sm" variant="ghost" onClick={() => { setCorrection(o.saleId); setReason(''); }}>Cancel order {o.number}</Button>}
          </div>)}</div><strong className="flex justify-between">Balance due <span>{price(detail.tab.balanceSatang)}</span></strong>
          {detail.tab.receipt && <p>Paid receipt {detail.tab.receipt}</p>}{detail.tab.leftAt && <p>Left unpaid · {detail.tab.departureSource === 'exit_gate' ? 'family scanned out' : 'recorded by staff'} · flagged for day close</p>}</>}
          {order && (creating || detail) && <><p>This order {price(order.amount)} · New balance <strong>{price((detail?.tab.balanceSatang ?? 0) + order.amount)}</strong></p>
            <Button disabled={busy || order.disabled || Boolean(detail && (detail.tab.state !== 'open' || detail.tab.leftAt))} onClick={() => void act(send)}>Add to tab &amp; send order</Button></>}
          {!order && detail && (detail.tab.state === 'open' || detail.tab.state === 'collecting') && <>
            <Button disabled={busy} onClick={() => void act(async () => { const result = await collectFnbTab(park, detail.tab.id, detail.tab.totalSatang, newId()); setPay(result.saleId); })}>Settle tab</Button>
            {detail.tab.state === 'collecting' && <Button variant="outline" disabled={busy} onClick={() => void act(async () => setDetail(await releaseFnbTabCollection(park, detail.tab.id)))}>Release unpaid collection</Button>}
            {detail.tab.balanceSatang > 0 && !detail.tab.leftAt && <Button variant="outline" disabled={busy} onClick={() => void act(async () => setDetail(await leaveFnbTabUnpaid(park, detail.tab.id)))}>Left unpaid</Button>}
            {dayClose && can('pos:cash:approve') && <Button variant="ghost" onClick={() => { setCorrection('write-off'); setReason(''); }}>Write off balance</Button>}
          </>}
          {correction && detail && <div className="space-y-2"><Input aria-label="Reason for correction" placeholder="Reason" value={reason} maxLength={240} onChange={e => setReason(e.target.value)} />
            {correction !== 'write-off' && <select aria-label="Stock disposition" value={stock} onChange={e => setStock(e.target.value as typeof stock)}>
              <option value="prepared">Already prepared · keep stock used</option><option value="returned">Returned to stock</option></select>}
            <Button variant="destructive" disabled={!reason.trim() || busy} onClick={() => void act(async () => {
              const updated = correction === 'write-off'
                ? await writeOffFnbTab(park, detail.tab.id, reason)
                : await cancelFnbTabOrder(park, detail.tab.id, correction, reason, stock);
              setDetail(updated);
              setCorrection(null);
            })}>Confirm {correction === 'write-off' ? 'write-off' : 'cancellation'}</Button></div>}
          {(detail || creating) && <Button variant="ghost" disabled={busy} onClick={() => { setDetail(null); setCreating(false); setCorrection(null); }}>Back to tabs</Button>}
        </>}
      </DialogContent>
    </Dialog>
  </div>;
}

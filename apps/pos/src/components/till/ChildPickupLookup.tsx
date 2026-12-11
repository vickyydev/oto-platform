import { useEffect, useState } from 'react';
import { childOnlyAdmission } from '@oto/shared';
import { getSale, readSupervisionAdditions, type ApiSaleBand, type ApiSaleDetail, type ApiSaleLine } from '@/api/history';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';

import { getBranchTimezone } from '@/lib/pricingMode';
import { DropOffPhoto } from './DropOffPhoto';
import { PayLaterOwedPanel } from '@/components/dropoff/PayLaterOwedPanel';

interface Props {
  saleId: string;
  branchId: string;
  timezone?: string;
  onClose: () => void;
}

function VisitTimes({ stay, hours, timezone, now }: {
  stay: NonNullable<ApiSaleLine['pickupStay']>; hours: number | null; timezone: string; now: number;
}) {
  const minutes = stay.bookedMinutes ?? (hours ? hours * 60 : null);
  const entry = stay.checkedInAt ? Date.parse(stay.checkedInAt) : null;
  const end = stay.checkedOutAt ? Date.parse(stay.checkedOutAt) : stay.status === 'in_park' ? now : null;
  const elapsed = entry !== null && end !== null ? Math.max(0, Math.floor((end - entry) / 60_000)) : null;
  const left = elapsed !== null && minutes !== null ? minutes - elapsed : null;
  const remaining = stay.status === 'out' ? 'Visit finished' : stay.status === 'cancelled' ? 'Cancelled'
    : stay.status === 'registered' && entry === null ? 'Starts at entry'
    : left === null ? 'Unavailable' : left < 0 ? `${-left} min overdue` : `${left} min`;
  const clock = (at: number) => new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
  }).format(at);
  const fields = [
    ['Entry time', entry !== null ? clock(entry) : stay.status === 'registered' ? 'Awaiting entrance scan' : 'No entry recorded'],
    ['Booked time', minutes !== null ? `${minutes} min` : 'Not recorded'],
    ['Time in park', elapsed !== null ? `${elapsed} min` : stay.status === 'registered' ? 'Not started' : 'Unavailable'],
    ['Remaining time', remaining],
  ];
  if (entry !== null && minutes !== null) fields.push(['Pickup due', clock(entry + minutes * 60_000)]);
  return <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">{fields.map(([label, value]) =>
    <div key={label}><dt className="text-muted-foreground">{label}</dt><dd className="font-medium">{value}</dd></div>
  )}</dl>;
}

type PickupChild = { line: ApiSaleLine; bands: ApiSaleBand[] };

export async function pickupChildren(detail: ApiSaleDetail, branchId: string): Promise<PickupChild[]> {
  if (detail.sale.branchId !== branchId) return [];
  const childrenOnly = childOnlyAdmission(detail.lines.filter(line => line.ticketPackageId));
  const bands = (detail.bands ?? []).filter(band => band.kind === 'kid' && band.status === 'active');
  const direct = detail.lines.filter(line => (line.kind === 'kids' || line.kind === 'service_fee') && line.quantity > 0 &&
    (line.pickupStay?.service === 'nanny' || (line.pickupStay?.service === 'drop_off' && (childrenOnly || line.kind === 'service_fee'))))
    .map(line => ({ line, bands: bands.filter(band => band.saleLineId === line.id) }));
  // Care added later belongs to the child's existing band and has its own paid receipt.
  if (!detail.lines.some(line => line.kind === 'kids' && line.ticketPackageId && !line.pickupStay)) return direct;
  const links = await readSupervisionAdditions(detail.sale.id);
  const extra = await Promise.all(links.additions.filter(link => link.status === 'applied' && link.service === 'nanny' &&
    bands.some(band => band.id === link.bandId)).map(async link => {
    const charge = await getSale(link.chargeSaleId);
    if (charge.sale.id !== link.chargeSaleId || charge.sale.branchId !== branchId || charge.sale.status !== 'finalised') return [];
    const line = charge.lines.find(line => line.kind === 'service_fee' && line.cartLineId === link.checkinId && line.pickupStay?.service === 'nanny');
    return line ? [{ line, bands: bands.filter(band => band.id === link.bandId) }] : [];
  }));
  return [...direct, ...extra.flat()];
}

export function ChildPickupLookup({ saleId, branchId, timezone = getBranchTimezone(), onClose }: Props) {
  const [lookup, setLookup] = useState<{ detail: ApiSaleDetail; children: PickupChild[] } | null>(null);
  const detail = lookup?.detail;
  const [now, setNow] = useState(Date.now);
  const [message, setMessage] = useState('Looking up the children on this receipt…');

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const result = await getSale(saleId);
        if (!active) return;
        const children = await pickupChildren(result, branchId);
        if (!active) return;
        if (!children.length) {
          setLookup(null);
          setMessage('No registered child pickup was found for this receipt at this branch.');
          return;
        }
        setLookup({ detail: result, children });
        setNow(Date.now());
      } catch {
        if (!active) return;
        setLookup(null);
        setMessage('The pickup record could not be opened. Check the connection and your access, then scan again.');
      } finally {
        if (active) timer = setTimeout(() => void refresh(), 15_000);
      }
    }
    void refresh();
    return () => { active = false; clearTimeout(timer); };
  }, [saleId, branchId]);

  return <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
    <DialogContent className="max-h-[85dvh] overflow-auto" data-testid="child-pickup-lookup">
      <DialogHeader>
        <DialogTitle>Child pickup</DialogTitle>
        <DialogDescription>{detail ? `Receipt ${detail.sale.receiptNumber ?? 'unavailable'}` : message}</DialogDescription>
      </DialogHeader>
      {detail && <>
        {(detail.sale.status === 'refunded' || detail.refundStatus === 'refunded') && <p role="status">This admission was refunded.</p>}
        {/* SCRUM-1223 — Pay later owed on this admission: the amount, who added it, and the payment. */}
        <PayLaterOwedPanel saleId={detail.sale.id} timezone={timezone} />
        <ul className="space-y-3">{lookup.children.map(({ line, bands }) => {
          const stay = line.pickupStay;
          const status = stay && { in_park: 'In park', registered: 'Booked', out: 'Checked out', cancelled: 'Cancelled' }[stay.status];
          return <li key={line.id} className="rounded-lg border p-3">
            <p className="font-semibold">{line.label}</p>
            {Array.from({ length: line.quantity }, (_, index) => {
              const band = bands[index];
              return <p key={band?.id ?? index}>{band?.childName || line.childName || `Child ${index + 1} · name not recorded`}
                {stay && ` · Age ${stay.childAge} · ${status}`}
                {stay?.service === 'drop_off' && ' · Drop-off'}
                {stay?.service === 'nanny' && ` · Nanny${stay.nannyName ? ` ${stay.nannyName}` : ''}`}
                {band?.shortCode ? ` · Band ${band.shortCode}` : ''}</p>;
            })}
            {stay && (stay.photoFileId
              ? <DropOffPhoto key={stay.photoFileId} fileId={stay.photoFileId} name={line.childName || 'this child'} />
              : <p className="text-sm text-muted-foreground">No care photo recorded for this child.</p>)}
            {stay && <VisitTimes stay={stay} hours={line.stayHours} timezone={timezone} now={now} />}
          </li>;
        })}</ul>
        <p className="text-sm text-muted-foreground">A manager verifies the collecting guardian in Check-in → In Park → Check Out.</p>
      </>}
    </DialogContent>
  </Dialog>;
}

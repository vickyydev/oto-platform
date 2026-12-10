import { useEffect, useState } from 'react';
import { childOnlyAdmission } from '@oto/shared';
import { getSale, type ApiSaleDetail, type ApiSaleLine } from '@/api/history';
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

export function ChildPickupLookup({ saleId, branchId, timezone = getBranchTimezone(), onClose }: Props) {
  const [detail, setDetail] = useState<ApiSaleDetail | null>(null);
  const [now, setNow] = useState(Date.now);
  const [message, setMessage] = useState('Looking up the children on this receipt…');

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const result = await getSale(saleId);
        if (!active) return;
        // SCRUM-1204 — a Drop-Off added to a child already inside is its own charge: one fee line naming the stay.
        const added = result.lines.some(line => line.kind === 'service_fee' && line.pickupStay?.service === 'drop_off');
        if (result.sale.branchId !== branchId ||
          (!added && !childOnlyAdmission(result.lines.filter(line => line.ticketPackageId))) ||
          !result.lines.some(line => (line.kind === 'kids' || line.kind === 'service_fee') && line.pickupStay?.service === 'drop_off')) {
          setDetail(null);
          setMessage('No child-only drop-off admission was found for this receipt at this branch.');
          return;
        }
        setDetail(result);
        setNow(Date.now());
      } catch {
        if (!active) return;
        setDetail(null);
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
        <ul className="space-y-3">{detail.lines.filter(line => (line.kind === 'kids' || line.kind === 'service_fee') && line.quantity > 0 && line.pickupStay?.service === 'drop_off').map(line => {
          const bands = (detail.bands ?? []).filter(band => band.kind === 'kid' && band.saleLineId === line.id && band.status === 'active');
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
              : <p className="text-sm text-muted-foreground">No drop-off photo recorded for this child.</p>)}
            {stay && <VisitTimes stay={stay} hours={line.stayHours} timezone={timezone} now={now} />}
          </li>;
        })}</ul>
        <p className="text-sm text-muted-foreground">Verify the collecting guardian through the usual pickup procedure.</p>
      </>}
    </DialogContent>
  </Dialog>;
}

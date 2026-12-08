import { useEffect, useState } from 'react';
import { childOnlyAdmission } from '@oto/shared';
import { getSale, type ApiSaleDetail } from '@/api/history';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';

import { DropOffPhoto } from './DropOffPhoto';

interface Props {
  saleId: string;
  branchId: string;
  onClose: () => void;
}

export function ChildPickupLookup({ saleId, branchId, onClose }: Props) {
  const [detail, setDetail] = useState<ApiSaleDetail | null>(null);
  const [message, setMessage] = useState('Looking up the children on this receipt…');

  useEffect(() => {
    let active = true;
    void getSale(saleId).then(result => {
      if (!active) return;
      if (result.sale.branchId !== branchId || !childOnlyAdmission(result.lines.filter(line => line.ticketPackageId)) ||
        !result.lines.some(line => line.kind === 'kids' && line.pickupStay?.service === 'drop_off')) {
        setMessage('No child-only drop-off admission was found for this receipt at this branch.');
        return;
      }
      setDetail(result);
    }).catch(() => {
      if (active) setMessage('The pickup record could not be opened. Check the connection and your access, then scan again.');
    });
    return () => { active = false; };
  }, [saleId, branchId]);

  return <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
    <DialogContent className="max-h-[85dvh] overflow-auto" data-testid="child-pickup-lookup">
      <DialogHeader>
        <DialogTitle>Child pickup</DialogTitle>
        <DialogDescription>{detail ? `Receipt ${detail.sale.receiptNumber ?? 'unavailable'}` : message}</DialogDescription>
      </DialogHeader>
      {detail && <>
        {(detail.sale.status === 'refunded' || detail.refundStatus === 'refunded') && <p role="status">This admission was refunded.</p>}
        <ul className="space-y-3">{detail.lines.filter(line => line.kind === 'kids' && line.quantity > 0 && line.pickupStay?.service === 'drop_off').map(line => {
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
          </li>;
        })}</ul>
        <p className="text-sm text-muted-foreground">Verify the collecting guardian through the usual pickup procedure.</p>
      </>}
    </DialogContent>
  </Dialog>;
}

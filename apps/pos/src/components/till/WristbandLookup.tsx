import type { ApiResponse } from '@oto/api-types';
import { useEffect, useState } from 'react';
import { api } from '@/api/client';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import type { BandDestination, BandRead } from '@/lib/bandHandoff';
import { AddDropOffChooser } from '@/components/history/SupervisionAdditions';
import type { SupervisionAdditionHandoff } from '@/lib/supervisionAddition';
import { SUPERVISION_ADDITION_REFUSALS } from '@oto/shared';
import { DropOffPhoto } from './DropOffPhoto';

export function WristbandLookup({ scan, branchId, onClose, onOpen, offline = false, onAddDropOff }: {
  scan: BandRead; branchId: string; onClose: () => void; onOpen: (target: BandDestination) => void;
  /** SCRUM-1204 — Add Drop-Off is online only; the till says when it is not. */
  offline?: boolean;
  /** SCRUM-1204 — the till opens the Drop-Off form for the chosen child. */
  onAddDropOff?: (handoff: SupervisionAdditionHandoff) => void;
}) {
  const [holder, setHolder] = useState<ApiResponse<'/sales/band-holder', 'get'> | null>(null);
  const [error, setError] = useState(false);
  const [addingDropOff, setAddingDropOff] = useState(false);
  useEffect(() => {
    let current = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const query = new URLSearchParams({ band: scan.code || scan.key, branchId });
    const refresh = () => api.get<ApiResponse<'/sales/band-holder', 'get'>>(`/sales/band-holder?${query}`).then(result => {
      if (!current) return;
      setHolder(result);
      if (result.found && result.timed && !result.entryAt) timer = setTimeout(refresh, 5000);
    })
      .catch(() => { if (current) { setError(true); timer = setTimeout(refresh, 5000); } });
    void refresh();
    return () => { current = false; clearTimeout(timer); };
  }, [scan, branchId]);
  return <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
    <DialogContent className="max-h-[85dvh] overflow-auto" data-testid="wristband-lookup">
      <DialogHeader><DialogTitle>Wristband {scan.key}</DialogTitle>
        <DialogDescription>{holder?.found ? (holder.kind === 'kid' ? 'Child wristband' : 'Adult wristband') :
          error ? 'Could not look up this wristband. Check the connection and your access, then scan again.' :
            holder ? (holder.ambiguous ? 'Multiple bands match. Scan the printed QR.' : 'No matching wristband at this branch.') :
              'Looking up the wristband...'}</DialogDescription></DialogHeader>
      {holder?.found && <>
        <p className="text-lg font-semibold">{holder.name || 'Holder name not recorded'}</p>
        {holder.status !== 'active' && <p role="status">Wristband status: {holder.status}</p>}
        {holder.photoFileId && <DropOffPhoto key={holder.photoFileId} fileId={holder.photoFileId} name={holder.name || 'this child'} />}
        {holder.timed && <p role="status" className={holder.entryAt ? '' : 'rounded border border-amber-400 p-2'}>
          {holder.entryAt ? `Play started at ${new Date(holder.entryAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
            : 'Awaiting Entrance confirmation from the gate box. The play timer has not started.'}
        </p>}
        <div className="flex flex-wrap gap-2">
          {holder.status === 'active' && <><Button onClick={() => onOpen('/order-station')}>F&amp;B</Button>
            <Button onClick={() => onOpen('/merch-station')}>Shop</Button></>}
          <Button variant="outline" onClick={() => onOpen('/history')}>History</Button>
          {/* SCRUM-1204 — the parent is leaving: a child of this band's sale stays on Drop-Off, same wristband.
              Any active band of the sale opens it; a child's own band is chosen for staff. */}
          {holder.status === 'active' && holder.saleId && onAddDropOff &&
            <Button variant="outline" disabled={offline} title={offline ? SUPERVISION_ADDITION_REFUSALS.offline : undefined}
              onClick={() => setAddingDropOff(true)} data-testid="wristband-add-dropoff">Add Drop-Off</Button>}
        </div>
        {offline && holder.status === 'active' && holder.saleId && onAddDropOff &&
          <p role="status" className="text-sm text-muted-foreground">{SUPERVISION_ADDITION_REFUSALS.offline}</p>}
        {addingDropOff && holder.saleId && <AddDropOffChooser saleId={holder.saleId}
          preselectBandId={holder.kind === 'kid' ? holder.bandId : null}
          offline={offline} onClose={() => setAddingDropOff(false)} {...(onAddDropOff ? { onHandoff: onAddDropOff } : {})} />}
      </>}
    </DialogContent>
  </Dialog>;
}

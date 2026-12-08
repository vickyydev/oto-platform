import { useEffect, useState } from 'react';
import { api } from '@/api/client';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import type { BandDestination, BandRead } from '@/lib/bandHandoff';
import { DropOffPhoto } from './DropOffPhoto';

type Holder = { found: false; ambiguous: boolean } |
  { found: true; name: string | null; kind: 'kid' | 'adult'; status: string; photoFileId: string | null };

export function WristbandLookup({ scan, branchId, onClose, onOpen }: {
  scan: BandRead; branchId: string; onClose: () => void; onOpen: (target: BandDestination) => void;
}) {
  const [holder, setHolder] = useState<Holder | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let current = true;
    const query = new URLSearchParams({ band: scan.code || scan.key, branchId });
    api.get<Holder>(`/sales/band-holder?${query}`).then(result => { if (current) setHolder(result); })
      .catch(() => { if (current) setError(true); });
    return () => { current = false; };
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
        <div className="flex flex-wrap gap-2">
          {holder.status === 'active' && <><Button onClick={() => onOpen('/order-station')}>F&amp;B</Button>
            <Button onClick={() => onOpen('/merch-station')}>Shop</Button></>}
          <Button variant="outline" onClick={() => onOpen('/history')}>History</Button>
        </div>
      </>}
    </DialogContent>
  </Dialog>;
}

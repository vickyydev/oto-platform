import type { StationDisplayHandoff } from '@/lib/displaySession';
import type { ApiResponse } from '@oto/api-types';
import { GuestTabs } from '@/components/fnb/GuestTabs';
import { useEffect, useState } from 'react';
import { api, ApiError, idemKey } from '@/api/client';
import { useOperator } from '@/auth/OperatorContext';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import type { BandDestination, BandRead } from '@/lib/bandHandoff';
import { useSaleExtensions } from '@/components/history/SaleExtensions';
import { AddDropOffChooser } from '@/components/history/SupervisionAdditions';
import { lookupAddDropOffRefusal, type SupervisionAdditionHandoff } from '@/lib/supervisionAddition';
import { readSupervisionAdditions, type SupervisionAdditionsRead } from '@/api/history';
import { SUPERVISION_ADDITION_REFUSALS } from '@oto/shared';
import { DropOffPhoto } from './DropOffPhoto';
import { TouchText } from './TouchText';
import { BandScanDiscard } from './BandScanDiscard';

/**
 * SCRUM-1205 — "Allow exit": staff let this adult band out by the exit gate
 * once within ten minutes, whatever its play time, with a reason. Never the
 * entrance. Shown only to an account holding `pos:gate:allow_exit`.
 */
const clock = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

/** SCRUM-1205 — when the play ends, and what the exit gate does after it. */
function PlayEnd({ validUntil, exitGraceUntil }: { validUntil: string; exitGraceUntil: string }) {
  const now = Date.now();
  if (now <= Date.parse(validUntil)) return <p role="status" data-testid="play-end">Play time ends at {clock(validUntil)}.</p>;
  if (now <= Date.parse(exitGraceUntil)) {
    return <p role="status" className="rounded border border-amber-400 p-2" data-testid="play-end">
      Play time ended at {clock(validUntil)}. The guest can still leave by the exit gate until {clock(exitGraceUntil)}.
    </p>;
  }
  return <p role="status" className="rounded border border-amber-400 p-2" data-testid="play-end">
    Play time ended at {clock(validUntil)}. The exit gate asks for the extra time to be paid, or staff can allow the exit.
  </p>;
}

function AllowExit({ band, branchId }: { band: string; branchId: string }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [key] = useState(() => idemKey());
  if (done) {
    return <p role="status" className="rounded border border-emerald-400 p-2" data-testid="allow-exit-done">
      Exit allowed until {clock(done)}. The guest can scan out once at the exit gate.
    </p>;
  }
  if (!open) {
    return <Button variant="outline" onClick={() => setOpen(true)} data-testid="allow-exit">Allow exit</Button>;
  }
  const submit = async () => {
    setBusy(true);
    setFailed(null);
    try {
      const result = await api.post<ApiResponse<'/sales/band-exit-pass', 'post'>>('/sales/band-exit-pass',
        { branchId, band, reason: reason.trim() }, { idempotencyKey: key });
      setDone(result.validUntil);
    } catch (error) {
      setFailed(error instanceof ApiError && error.status < 500 ? error.message
        : 'Could not allow the exit. Check the connection and try again.');
    } finally {
      setBusy(false);
    }
  };
  return <div className="w-full space-y-2 rounded border border-amber-400 p-2" data-testid="allow-exit-form">
    <p className="text-sm">Let this wristband out by the exit gate once in the next 10 minutes, whatever its play time. It does not open the entrance.</p>
    <TouchText value={reason} onChange={setReason} placeholder="Reason (required)" ariaLabel="Reason for allowing exit"
      maxLength={300} testId="allow-exit-reason" initiallyOpen />
    {failed && <p role="alert" className="text-sm text-destructive">{failed}</p>}
    <div className="flex flex-wrap gap-2">
      <Button disabled={busy || !reason.trim()} onClick={() => void submit()} data-testid="allow-exit-confirm">
        {busy ? 'Allowing...' : 'Allow exit'}
      </Button>
      <Button variant="outline" disabled={busy} onClick={() => { setOpen(false); setReason(''); setFailed(null); }}>Cancel</Button>
    </div>
  </div>;
}

export function useScannedBandHolder(code: string, branchId: string) {
  const [holder, setHolder] = useState<ApiResponse<'/sales/band-holder', 'get'> | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let current = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const query = new URLSearchParams({ band: code, branchId });
    const refresh = () => api.get<ApiResponse<'/sales/band-holder', 'get'>>(`/sales/band-holder?${query}`).then(result => {
      if (!current) return;
      setError(false);
      setHolder(result);
      if (result.found && result.timed && !result.entryAt) timer = setTimeout(refresh, 5000);
    })
      .catch(() => { if (current) { setError(true); timer = setTimeout(refresh, 5000); } });
    setHolder(null);
    setError(false);
    void refresh();
    return () => { current = false; clearTimeout(timer); };
  }, [code, branchId]);
  return { holder, error };
}

type ScannedHolder = ApiResponse<'/sales/band-holder', 'get'>;

export function ScannedBandTime({ holder, offline, lookupFailed, displayHandoff }: {
  holder: ScannedHolder | null; offline: boolean; lookupFailed: boolean; displayHandoff?: StationDisplayHandoff;
}) {
  const refusal = offline ? 'Reconnect to add time.'
    : lookupFailed ? 'Scan the wristband again to check its ticket.'
    : !holder ? 'Reading this wristband…'
    : !holder.found ? 'No ticket was found for this wristband.'
    : holder.status !== 'active' || holder.discarded ? 'This wristband is not active.'
    : holder.kind !== 'kid' || !holder.saleId ? 'Scan the child’s ticket wristband.' : null;
  const extensions = useSaleExtensions({
    saleId: holder?.found ? holder.saleId ?? '' : '', enabled: !refusal,
    eligible: true, offline, fmt: clock, displayHandoff,
    ...(holder?.found ? { scannedBandId: holder.bandId } : {}),
  });
  return <div className="space-y-1" data-testid="scan-add-time">
    {refusal ? <><Button disabled variant="outline">Add time</Button>
      <p role="status" className="text-sm text-muted-foreground">{refusal}</p></> : extensions.button}
    {extensions.card}
    {extensions.dialogs}
  </div>;
}

export function WristbandLookup({ scan, branchId, onClose, onOpen, offline = false, onAddDropOff, displayHandoff }: {
  displayHandoff?: StationDisplayHandoff;
  scan: BandRead; branchId: string; onClose: () => void; onOpen: (target: BandDestination) => void;
  /** SCRUM-1204 — Add Drop-Off is online only; the till says when it is not. */
  offline?: boolean;
  /** SCRUM-1204 — the till opens the Drop-Off form for the chosen child. */
  onAddDropOff?: (handoff: SupervisionAdditionHandoff) => void;
}) {
  const { holder, error } = useScannedBandHolder(scan.code || scan.key, branchId);
  const [addingDropOff, setAddingDropOff] = useState(false);
  // SCRUM-1204 — the sale's child wristbands as History's Add Drop-Off reads them, for the button's rule.
  const [additions, setAdditions] = useState<SupervisionAdditionsRead | null>(null);
  const { can } = useOperator();
  const additionSaleId = holder?.found && holder.status === 'active' && onAddDropOff && !offline ? holder.saleId : null;
  useEffect(() => {
    let current = true;
    setAdditions(null);
    if (!additionSaleId) return;
    readSupervisionAdditions(additionSaleId).then(answer => { if (current) setAdditions(answer); }).catch(() => undefined);
    return () => { current = false; };
  }, [additionSaleId]);
  const dropOffRefusal = holder?.found ? lookupAddDropOffRefusal(additions, holder.kind === 'kid' ? holder.bandId : null, holder.kind !== 'kid') : null;
  return <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
    <DialogContent className="max-h-[85dvh] overflow-auto" data-testid="wristband-lookup">
      <DialogHeader><DialogTitle>Wristband {scan.key}</DialogTitle>
        <DialogDescription>{holder?.found ? (holder.kind === 'kid' ? 'Child wristband' : 'Adult wristband') :
          error ? 'Could not look up this wristband. Check the connection and your access, then scan again.' :
            holder ? (holder.ambiguous ? 'Multiple bands match. Scan the printed QR.' : 'No matching wristband at this branch.') :
              'Looking up the wristband...'}</DialogDescription></DialogHeader>
      <ScannedBandTime holder={holder} lookupFailed={error} offline={offline} displayHandoff={displayHandoff} />
      {holder?.found && <>
        <p className="text-lg font-semibold">{holder.name || 'Holder name not recorded'}</p>
        {holder.status !== 'active' && <p role="status">Wristband status: {holder.status}</p>}
        {holder.photoFileId && <DropOffPhoto key={holder.photoFileId} fileId={holder.photoFileId} name={holder.name || 'this child'} />}
        {holder.timed && <p role="status" className={holder.entryAt ? '' : 'rounded border border-amber-400 p-2'}>
          {holder.entryAt ? `Play started at ${new Date(holder.entryAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
            : 'Awaiting Entrance confirmation from the gate box. The play timer has not started.'}
        </p>}
        {holder.validUntil && holder.exitGraceUntil && <PlayEnd validUntil={holder.validUntil} exitGraceUntil={holder.exitGraceUntil} />}
        <div className="flex flex-wrap gap-2">
          {holder.status === 'active' && <><Button onClick={() => onOpen('/order-station')}>F&amp;B</Button>
            <Button onClick={() => onOpen('/merch-station')}>Shop</Button></>}
          <Button variant="outline" onClick={() => onOpen('/history')}>History</Button>
          {/* SCRUM-1204 — the parent is leaving: a child of this band's sale stays on Drop-Off, same wristband.
              Any active band of the sale opens it; a child's own band is chosen for staff. */}
          {holder.status === 'active' && holder.saleId && onAddDropOff &&
            <Button variant="outline" disabled={offline || dropOffRefusal !== null}
              title={offline ? SUPERVISION_ADDITION_REFUSALS.offline : (dropOffRefusal ?? undefined)}
              onClick={() => setAddingDropOff(true)} data-testid="wristband-add-dropoff">Add Drop-Off</Button>}
        </div>
        {offline && holder.status === 'active' && holder.saleId && onAddDropOff &&
          <p role="status" className="text-sm text-muted-foreground">{SUPERVISION_ADDITION_REFUSALS.offline}</p>}
        {!offline && dropOffRefusal && holder.status === 'active' && holder.saleId && onAddDropOff &&
          <p role="status" className="text-sm text-muted-foreground" data-testid="wristband-add-dropoff-refusal">{dropOffRefusal}</p>}
        {addingDropOff && holder.saleId && <AddDropOffChooser saleId={holder.saleId}
          preselectBandId={holder.kind === 'kid' ? holder.bandId : null}
          offline={offline} onClose={() => setAddingDropOff(false)} {...(onAddDropOff ? { onHandoff: onAddDropOff } : {})} />}
        {/* SCRUM-1200 — a discarded band offers no exit pass. */}
        {!offline && holder.saleId && <GuestTabs park={branchId} admission={holder.saleId} />}
        {!holder.discarded && holder.kind === 'adult' && can('pos:gate:allow_exit') && <AllowExit band={scan.code || scan.key} branchId={branchId} />}
        <BandScanDiscard holder={holder} onDone={onClose} />
      </>}
    </DialogContent>
  </Dialog>;
}

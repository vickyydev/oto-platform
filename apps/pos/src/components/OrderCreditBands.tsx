import { useEffect, useRef, useState } from 'react';
import { formatTHB } from '@oto/shared';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ScanWristband } from '@/components/fnb/ScanWristband';
import type { CreditBandList } from '@/lib/creditBands';
import { lookupWalletOnBox } from '@/api/wallet';
import { laneStation, useLane } from '@/lib/lane';

export function OrderCreditBands({ bands, disabled, onAdded }: {
  bands: CreditBandList; disabled: boolean; onAdded: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lane = useLane();
  const current = useRef({ bands, disabled });
  current.current = { bands, disabled };
  useEffect(() => {
    const station = laneStation();
    if (lane !== 'box' || !station || disabled) return;
    let active = true;
    for (const band of current.current.bands.rows.filter(row => row.playCreditOnly)) {
      void lookupWalletOnBox(station, band.key).then(
        wallet => Math.min(wallet.spendableSatang, wallet.shareableCreditSatang ?? 0),
        () => 0,
      ).then(available => {
        if (active && !current.current.disabled) current.current.bands.setBoxPreview(band, available);
      });
    }
    return () => { active = false; };
  }, [lane, disabled]);
  return <div className="space-y-2" data-testid="order-credit-bands">
    {bands.rows.map((band, index) => <div key={band.id} className="flex items-center gap-2 text-sm">
      <span className="min-w-0 flex-1">{band.label}{band.shortCode && ` · ${band.shortCode}`}</span>
      <span>{formatTHB(band.previewSatang)}</span>
      <Button type="button" variant="ghost" size="sm" disabled={disabled} aria-label={`Remove wristband ${index + 1} from payment`}
        onClick={() => bands.remove(band.id)}>×</Button>
    </div>)}
    <Button type="button" variant="outline" disabled={disabled} onClick={() => { setError(null); setOpen(true); }}>
      {bands.rows.length ? "Add another wristband’s credit" : "Add wristband credit"}
    </Button>
    <Dialog open={open && !disabled} onOpenChange={setOpen}><DialogContent>
      <DialogHeader><DialogTitle>Add wristband credit</DialogTitle></DialogHeader>
      <ScanWristband title="Scan a wristband" subtitle="Add its available play credit to this order." onLoadTab={(wb) => {
        const refusal = bands.add(wb);
        setError(refusal);
        if (!refusal) { onAdded(); setOpen(false); }
      }} />
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </DialogContent></Dialog>
  </div>;
}

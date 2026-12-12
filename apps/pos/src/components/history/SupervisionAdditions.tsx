import { useEffect, useState, type ReactNode } from 'react';
import { Baby, Check } from 'lucide-react';
import { useLocation } from 'wouter';
import {
  getSale,
  readSupervisionAdditions,
  type SupervisionAdditionsRead,
} from '@/api/history';
import { useOperator } from '@/auth/OperatorContext';
import { useStation } from '@/station/StationContext';
import { paymentMethodLabel } from '@/lib/payments';
import { getTillChoice } from '@/lib/tillChoice';
import { getDropOffPricing } from '@/mockApi';
import { NannyHoursSelect } from '@/components/till/NannyHoursSelect';
import { satangText } from '@/lib/bahtText';
import {
  addDropOffBlocked,
  additionBandLine,
  initialAdditionBand,
  setSupervisionAdditionHandoff,
  type SupervisionAdditionHandoff,
} from '@/lib/supervisionAddition';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

/**
 * SCRUM-1204 — choose the child of a paid ticket sale who stays when the
 * parent leaves. The chosen wristband goes to the till, which opens the same
 * Drop-Off form as a fresh sale for that one child and takes the service fee
 * on a separate charge. Shared by History and the wristband scan at the till.
 */
export function AddDropOffChooser({
  saleId,
  preselectBandId,
  offline,
  nanny = false,
  onClose,
  onHandoff,
}: {
  saleId: string;
  preselectBandId?: string | null;
  offline: boolean;
  nanny?: boolean;
  onClose: () => void;
  /** On the till itself: the form opens there and then, no navigation. */
  onHandoff?: (handoff: SupervisionAdditionHandoff) => void;
}) {
  const { can } = useOperator();
  const { active: station } = useStation();
  const [, setLocation] = useLocation();
  const [read, setRead] = useState<SupervisionAdditionsRead | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [opening, setOpening] = useState(false);
  const [nannyHours, setNannyHours] = useState(1);
  const [ageEntry, setAgeEntry] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    readSupervisionAdditions(saleId)
      .then((answer) => {
        if (!current) return;
        setRead(answer);
        setChosen(initialAdditionBand(answer.bands, preselectBandId));
      })
      .catch((err: unknown) => {
        if (current) setError(err instanceof Error ? err.message : 'This sale’s wristbands could not be read.');
      });
    return () => {
      current = false;
    };
  }, [saleId, preselectBandId]);
  const blocked = addDropOffBlocked({ online: !offline, mayCharge: can('pos:sale:create'), hasStation: Boolean(station), read });
  const band = read?.bands.find((row) => row.id === chosen) ?? null;
  const ageText = ageEntry ?? String(band?.childAgeYears ?? '');
  const confirmedAge = /^\d{1,2}$/.test(ageText) && Number(ageText) <= 17 ? Number(ageText) : null;
  const needsAge = nanny && confirmedAge === null;
  const open = async () => {
    if (!band || !band.eligible || blocked || opening || needsAge) return;
    setOpening(true);
    setError(null);
    try {
      const detail = await getSale(saleId);
      const handoff: SupervisionAdditionHandoff = {
        sourceSaleId: saleId,
        receiptNumber: detail.sale.receiptNumber,
        branchId: detail.sale.branchId,
        bandId: band.id,
        bandShortCode: band.shortCode,
        childName: band.childName,
        stayHours: band.stayHours,
        ...(nanny && confirmedAge !== null ? { nannyHours, confirmedAge } : {}),
        tier: detail.sale.customerTier,
        memberId: detail.sale.memberId,
        customerPhone: (detail.sale as { customerPhone?: string | null }).customerPhone ?? null,
      };
      onClose();
      if (onHandoff) {
        onHandoff(handoff);
        return;
      }
      setSupervisionAdditionHandoff(handoff);
      setLocation(getTillChoice() === 'phone' ? '/history/childcare' : '/');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The Drop-Off form could not be opened.');
    } finally {
      setOpening(false);
    }
  };
  return (
    <Dialog open onOpenChange={(next) => { if (!next && !opening) onClose(); }}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto" data-testid="add-dropoff-chooser">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Baby className="w-5 h-5 text-primary" />
            {nanny ? 'Add nanny' : 'Add Drop-Off'}
          </DialogTitle>
          <DialogDescription>
            {nanny ? 'Choose the child and the hours of nanny care to add to this ticket.'
              : 'The parent is leaving. Choose the child who stays.'} The child keeps the same wristband. The care fee is a separate payment.
          </DialogDescription>
        </DialogHeader>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {!read && !error && <p className="text-sm text-muted-foreground">Reading this sale’s wristbands…</p>}
        {read && (
          <div className="space-y-2">
            {read.bands.map((row) => {
              const words = additionBandLine(row);
              return (
                <button
                  key={row.id}
                  type="button"
                  disabled={!row.eligible}
                  onClick={() => { setChosen(row.id); setNannyHours(1); setAgeEntry(null); }}
                  className={`w-full rounded-lg border p-3 text-left transition-colors disabled:opacity-60 ${
                    chosen === row.id && row.eligible ? 'border-primary ring-1 ring-primary bg-primary/5' : 'hover:bg-muted'
                  }`}
                >
                  <span className="block font-semibold">{words.title}</span>
                  {row.ticketLabel && <span className="block text-xs text-muted-foreground">{row.ticketLabel}</span>}
                  {words.note && <span className="block text-xs text-destructive">{words.note}</span>}
                </button>
              );
            })}
          </div>
        )}
        {nanny && band?.eligible && <label className="block space-y-1 text-sm font-semibold">
          Confirm the child’s age in years
          <input className="block h-11 w-full rounded-md border px-3" type="text" inputMode="numeric" maxLength={2}
            value={ageText} onChange={event => setAgeEntry(event.target.value)} />
          {needsAge && <span className="text-xs text-muted-foreground">Enter an age from 0 to 17 to open the form.</span>}
        </label>}
        {nanny && band?.eligible && <NannyHoursSelect ticketHours={band.stayHours}
          fullDayHours={getDropOffPricing().fullDayHours} value={nannyHours} onChange={setNannyHours} />}
        {blocked && read && <p role="status" className="text-sm text-muted-foreground">{blocked}</p>}
        <Button
          className="w-full h-14"
          disabled={Boolean(blocked) || !band?.eligible || opening || needsAge}
          onClick={() => void open()}
          data-testid="add-dropoff-open-form"
        >
          {opening ? 'Opening the form…' : nanny ? 'Continue to nanny details' : 'Open the Drop-Off form'}
        </Button>
      </DialogContent>
    </Dialog>
  );
}

/**
 * History's pieces for a paid ticket sale: the Add Drop-Off button beside Add
 * time, its chooser, and the "Drop-Off added" card listing each linked charge
 * the way "Time added" lists Add time.
 */
export function useSupervisionAdditions({
  saleId,
  enabled,
  hasChildTicket = true,
  offline,
  fmt,
  compact = false,
}: {
  saleId: string;
  enabled: boolean;
  hasChildTicket?: boolean;
  offline: boolean;
  fmt: (iso: string) => string;
  compact?: boolean;
}): { card: ReactNode; button: ReactNode; dialogs: ReactNode; editNanny: { blocked: string | null; needsChild: boolean; open: () => void } | null } {
  const { can } = useOperator();
  const { active: station } = useStation();
  const [read, setRead] = useState<SupervisionAdditionsRead | null>(null);
  const [mode, setMode] = useState<'drop_off' | 'nanny' | null>(null);
  useEffect(() => {
    let current = true;
    setRead(null);
    setMode(null);
    if (!enabled || !hasChildTicket) return;
    readSupervisionAdditions(saleId)
      .then((answer) => { if (current) setRead(answer); })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [saleId, enabled, hasChildTicket]);
  if (!enabled) return { card: null, button: null, dialogs: null, editNanny: null };
  const blocked = addDropOffBlocked({ online: !offline, mayCharge: can('pos:sale:create'), hasStation: Boolean(station), read });
  const card = read && read.additions.length > 0 ? (
    <Card className="p-4 shrink-0 bg-card/50" aria-label="Care added">
      <div className="text-xs font-bold uppercase tracking-wide text-muted-foreground mb-2">Care added</div>
      <div className="space-y-2">
        {read.additions.map((row) => (
          <div key={row.id} className="text-sm border-l-2 border-primary/40 pl-3">
            <div className="flex items-center justify-between">
              <span className="font-semibold flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5 text-primary" />
                {row.service === 'nanny' ? `Nanny · ${row.hours}h` : 'Drop-Off'}{row.childName ? ` · ${row.childName}` : ''}
              </span>
              <span className="font-semibold tabular-nums">฿{satangText(row.amountSatang)}</span>
            </div>
            <div className="text-xs text-muted-foreground">
              {[
                row.receiptNumber ? `Separate charge · Receipt ${row.receiptNumber}` : 'Separate charge',
                ...(row.paymentMethods.length ? [row.paymentMethods.map((method) => paymentMethodLabel(method)).join(' + ')] : []),
                fmt(row.createdAt),
                `by ${row.createdByName ?? 'recorded staff'}`,
              ].join(' · ')}
            </div>
            {row.status !== 'applied' && (
              <div className="text-xs text-muted-foreground">{row.status === 'voided' ? 'Voided' : 'Payment unfinished'}</div>
            )}
          </div>
        ))}
      </div>
    </Card>
  ) : null;
  const button = (
    <Button
      variant="outline"
      // SCRUM-1236 — the design's 44px action, white, in the sale's two-by-two grid.
      className={compact ? 'h-12 gap-2' : 'h-11 rounded-[12px] bg-card text-sm font-semibold gap-2'}
      disabled={Boolean(blocked) || !read?.bands.some((band) => band.eligible)}
      title={blocked ?? undefined}
      onClick={() => setMode('drop_off')}
      data-testid="add-dropoff"
    >
      <Baby className={compact ? 'w-4 h-4' : 'w-5 h-5'} />
      Add Drop-Off
    </Button>
  );
  const dialogs = mode ? <AddDropOffChooser saleId={saleId} offline={offline} nanny={mode === 'nanny'} onClose={() => setMode(null)} /> : null;
  const editNanny = {
    needsChild: !hasChildTicket,
    blocked: blocked ?? (read?.bands.some(band => band.eligible) ? null : read?.bands[0]?.refusal?.message ?? 'No child wristband is eligible for care.'),
    open: () => setMode('nanny'),
  };
  return { card, button, dialogs, editNanny };
}

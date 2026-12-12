import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Baby, ChevronRight, ListPlus, Pencil, Repeat, Trash2 } from 'lucide-react';
import { useLocation } from 'wouter';
import { readSaleAdditions, removeFreeSocks, type ApiSaleDetail, type SaleAdditionsRead } from '@/api/history';
import { membersApi } from '@/api/platform';
import { apiMemberToMember } from '@/api/mappers';
import { scanBand } from '@/api/wallet';
import type { Wristband } from '@/types';
import { useOperator } from '@/auth/OperatorContext';
import { satangText } from '@/lib/bahtText';
import { setCorrectedOrder } from '@/lib/correctedOrder';
import {
  ADD_DESTINATIONS,
  addedItemRows,
  additionBandOf,
  additionHandoff,
  additionTargetOf,
  removeItemNote,
  type AddDestination,
} from '@/lib/orderAddition';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

/** An item of the sale as the item refund lists it (`refundItemOptions`). */
interface EditableItem {
  id: string;
  label: string;
  amountSatang: number;
  /** A shop line of several units: the refund asks how many (`refundItemOptions`). */
  units?: { sold: number; returned: number };
}

type Step = 'menu' | 'remove' | 'replace' | 'add' | 'socks';

/** SCRUM-1222 — the bracelet's credit could not be read: nothing opened, and the press may go again. */
export const ADDITION_BAND_UNREAD =
  'The bracelet’s credit could not be read just now, so the order was not opened. Press again; if it keeps failing, check the connection.';

/**
 * SCRUM-1204 — "EDIT ORDER" on a paid sale in History.
 *
 *   Remove an item   the existing item refund, opened on the chosen item.
 *   Add to this order  the right selling screen with an empty cart and the
 *                    original's customer and rate; the sale paid there is
 *                    linked to this order (`lib/orderAddition.ts`).
 *   Replace an item  the item refund on the chosen item; once it is recorded,
 *                    straight on to Add to this order. A refund that is
 *                    refused or closed changes nothing.
 *
 * Also the "Added to this order" card under the original, and on an added
 * sale the order it belongs to.
 */
export function useOrderEdit({
  saleId,
  detail,
  enabled,
  closed,
  offline,
  refundable,
  mayRefund,
  items,
  openRefund,
  refundOpen,
  justRefundedId,
  onCorrected,
  fmt,
  compact = false,
  scannedBand = null,
  editNanny,
}: {
  saleId: string;
  detail: ApiSaleDetail | null;
  enabled: boolean;
  closed: boolean;
  offline: boolean;
  refundable: boolean;
  mayRefund: boolean;
  items: readonly EditableItem[];
  openRefund: (lineId?: string) => void;
  refundOpen: boolean;
  justRefundedId: string | null;
  onCorrected: () => void;
  fmt: (iso: string) => string;
  compact?: boolean;
  /**
   * SCRUM-1222 — the bracelet staff scanned in History to find this order. Its
   * credit is offered on what is added at the food station or the shop.
   */
  scannedBand?: string | null;
  editNanny: { blocked: string | null; needsChild?: boolean; open: () => void } | null;
}): { card: ReactNode; button: ReactNode; dialogs: ReactNode; addItems: { open: () => void; blocked: string | null } | null } {
  const { can } = useOperator();
  const [, setLocation] = useLocation();
  const [read, setRead] = useState<SaleAdditionsRead | null>(null);
  const [step, setStep] = useState<Step | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [socksLineId, setSocksLineId] = useState<string | null>(null);
  const [returnToStock, setReturnToStock] = useState(false);
  /** Replace: the refund this screen opened, and the refund already on screen when it did. */
  const replacing = useRef<{ before: string | null } | null>(null);
  const activeSale = useRef(saleId);

  useEffect(() => {
    let current = true;
    activeSale.current = saleId;
    setRead(null);
    setStep(null);
    setSocksLineId(null);
    setReturnToStock(false);
    setError(null);
    replacing.current = null;
    if (!enabled) return;
    readSaleAdditions(saleId)
      .then((answer) => { if (current) setRead(answer); })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [saleId, enabled]);

  // Replace: the refund dialog has closed. Recorded → straight on to Add; otherwise nothing changes.
  useEffect(() => {
    if (refundOpen || !replacing.current) return;
    const { before } = replacing.current;
    replacing.current = null;
    if (justRefundedId && justRefundedId !== before) {
      setError(null);
      setStep('add');
    }
  }, [refundOpen, justRefundedId]);

  if (!enabled) return { card: null, button: null, dialogs: null, addItems: null };

  const socksLines = detail?.lines.filter(line => line.removableFreeSocks) ?? [];
  const selectedSocks = socksLines.find(line => line.id === socksLineId);
  const canCorrectSocks = detail?.sale.status === 'finalised' && !offline && mayRefund && socksLines.length > 0;
  const correctSocks = async () => {
    if (!canCorrectSocks || !selectedSocks || busy) return;
    setBusy(true);
    setError(null);
    try {
      await removeFreeSocks(saleId, selectedSocks.id, returnToStock);
      if (activeSale.current === saleId) { setStep(null); onCorrected(); }
    } catch (err) {
      if (activeSale.current === saleId) setError(err instanceof Error ? err.message : 'Could not remove the free socks. Refresh the order and try again.');
    } finally { setBusy(false); }
  };

  const mayAdd = can('pos:sale:create');
  const addBlocked = !closed
    ? 'Only a paid order can be edited.'
    : offline
      ? 'Editing an order is online only.'
      : !mayAdd
        ? 'Adding to an order needs the till’s sale permission.'
        : !detail
          ? 'Reading this sale…'
          : null;
  const refundBlocked = !refundable || items.length === 0
    ? 'Nothing on this sale is left to refund.'
    : !mayRefund
      ? 'Refunding needs the till’s refund permission.'
      : null;

  const chooseItem = (lineId: string, replace: boolean) => {
    replacing.current = replace ? { before: justRefundedId } : null;
    setStep(null);
    openRefund(lineId);
  };

  const addTo = async (destination: AddDestination) => {
    if (!detail || busy) return;
    const path = ADD_DESTINATIONS.find((row) => row.id === destination)!.path;
    setBusy(true);
    setError(null);
    try {
      const target = additionTargetOf(detail, read);
      const member = destination === 'till' && detail.sale.memberId
        ? apiMemberToMember((await membersApi.get(detail.sale.memberId)).member)
        : destination === 'shop' && detail.sale.memberId
          // The shop opened without reading the member before: a member it cannot read
          // still carries over by id, and never stops the addition.
          ? await membersApi.get(detail.sale.memberId).then((r) => apiMemberToMember(r.member), () => null)
          : null;
      // SCRUM-1222 — the bracelet's credit, read as the counter reads a scan, so the added sale offers it.
      const band = additionBandOf(destination, scannedBand, detail);
      let wristband: Wristband | null = null;
      if (band) {
        try {
          wristband = await scanBand(band, detail.sale.branchId);
        } catch {
          if (activeSale.current === saleId) setError(ADDITION_BAND_UNREAD);
          return;
        }
      }
      if (activeSale.current !== saleId) return;
      setCorrectedOrder(additionHandoff(detail, destination, target, member, wristband));
      setLocation(path);
    } catch (err) {
      if (activeSale.current === saleId) setError(err instanceof Error ? err.message : 'The order could not be opened.');
    } finally {
      if (activeSale.current === saleId) setBusy(false);
    }
  };

  const addedTo = read?.addedTo ?? null;
  const added = read?.added ?? [];
  const card = addedTo || added.length > 0 ? (
    <Card className="p-4 shrink-0 bg-card/50" aria-label="Added to this order" data-testid="order-additions">
      {addedTo && (
        <div className="text-sm">
          <span className="text-muted-foreground">Added to order </span>
          <span className="font-semibold">{addedTo.receiptNumber ?? 'without a receipt number'}</span>
          {addedTo.finalisedAt && <span className="text-muted-foreground"> · paid {fmt(addedTo.finalisedAt)}</span>}
        </div>
      )}
      {added.length > 0 && (
        <>
          <div className="text-xs font-bold uppercase tracking-wide text-muted-foreground mb-2">Added to this order</div>
          <div className="space-y-2">
            {added.map((row) => (
              <div key={row.saleId} className="text-sm border-l-2 border-primary/40 pl-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold min-w-0 truncate">
                    {row.items.map((item) => `${item.quantity} × ${item.label}`).join(', ') || 'Added sale'}
                  </span>
                  <span className="font-semibold tabular-nums shrink-0">฿{satangText(row.totalSatang)}</span>
                </div>
                <div className="text-xs text-muted-foreground">
                  {[row.receiptNumber ?? 'No receipt number', ...(row.finalisedAt ? [fmt(row.finalisedAt)] : []),
                    ...(row.status === 'refunded' ? ['Refunded'] : row.refundedSatang > 0 ? [`฿${satangText(row.refundedSatang)} refunded`] : [])].join(' · ')}
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </Card>
  ) : null;

  const button = (
    <Button
      variant="outline"
      // SCRUM-1236 — the design's 44px action, white, in the sale's two-by-two grid.
      className={compact ? 'h-12 gap-2' : 'h-11 rounded-[12px] bg-card text-sm font-semibold gap-2'}
      disabled={!closed || !detail}
      title={!closed ? 'Only a paid order can be edited.' : undefined}
      onClick={() => { setError(null); setStep('menu'); }}
      data-testid="edit-order"
    >
      <Pencil className={compact ? 'w-4 h-4' : 'w-5 h-5'} />
      Edit order
    </Button>
  );

  // SCRUM-1236 — the owner's Edit order window: each choice a white card, its icon on a tinted tile.
  const choice = (props: { icon: ReactNode; title: string; note: string; blocked: string | null; onClick: () => void; testId: string; danger?: boolean }) => (
    <button
      type="button"
      className="w-full min-h-[70px] flex items-center gap-3.5 rounded-[12px] border bg-card px-4 py-3 text-left hover:border-primary/40 disabled:opacity-50 disabled:cursor-not-allowed"
      disabled={Boolean(props.blocked) || busy}
      onClick={props.onClick}
      data-testid={props.testId}
    >
      <span className={`w-10 h-10 rounded-[10px] flex items-center justify-center shrink-0 ${props.danger ? 'bg-rose-500/15' : 'bg-primary/10'}`}>
        {props.icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-bold">{props.title}</span>
        <span className="block text-xs text-muted-foreground">{props.blocked ?? props.note}</span>
      </span>
      <ChevronRight className="w-[18px] h-[18px] text-muted-foreground shrink-0" />
    </button>
  );

  const titles: Record<Step, { title: string; description: string }> = {
    menu: { title: 'Edit order', description: `Order ${detail?.sale.receiptNumber ?? ''}. Choose what to change.` },
    remove: { title: 'Remove an item', description: 'Choose the item. Paid items open the refund form.' },
    socks: { title: 'Remove free socks', description: `Remove ${selectedSocks?.quantity ?? 0} × Free Socks from this order and future receipt reprints. The payment stays the same.` },
    replace: { title: 'Replace an item', description: 'Choose the item to take off. Once its refund is recorded, you go straight on to add the replacement.' },
    add: { title: 'Add to this order', description: 'Choose what to add. The customer and rate of this order are carried over; you take payment as usual.' },
  };

  const itemList = (replace: boolean) => (
    <div className="space-y-2">
      {!replace && canCorrectSocks && socksLines.map(line => choice({
        icon: <Trash2 className="w-5 h-5 text-rose-700 dark:text-rose-400 shrink-0" />,
        danger: true, title: `${line.quantity} × ${line.label}`, note: 'Remove this complimentary add-on · ฿0',
        blocked: null, testId: `edit-order-free-socks-${line.id}`,
        onClick: () => { setSocksLineId(line.id); setReturnToStock(false); setError(null); setStep('socks'); },
      }))}
      {items.map((item) => choice({
        icon: replace ? <Repeat className="w-5 h-5 text-primary shrink-0" /> : <Trash2 className="w-5 h-5 text-rose-700 dark:text-rose-400 shrink-0" />,
        danger: !replace,
        title: item.label,
        note: removeItemNote(item, detail),
        blocked: null,
        onClick: () => chooseItem(item.id, replace),
        testId: `edit-order-item-${item.id}`,
      }))}
      {/* The items added to this order later: on the list, refunded from their own sale. */}
      {!replace && addedItemRows(read).map((row) => (
        <div key={row.key} data-testid="edit-order-added-item">
          {choice({
            icon: <Trash2 className="w-5 h-5 text-rose-700 dark:text-rose-400 shrink-0" />,
            danger: true,
            title: row.title,
            note: '',
            blocked: row.note,
            onClick: () => undefined,
            testId: `edit-order-added-${row.key}`,
          })}
        </div>
      ))}
    </div>
  );

  const dialogs = step ? (
    <Dialog open onOpenChange={(next) => { if (!next && !busy) setStep(null); }}>
      {/* An order's items, one choice each, can be taller than an iPad mini's
          window held sideways: the window scrolls, as Refund and Reprint do. */}
      <DialogContent className="sm:max-w-[560px] max-h-[90vh] p-0 gap-0 flex flex-col overflow-hidden bg-background sm:rounded-[20px]">
        <DialogHeader className="shrink-0 px-[22px] pt-[18px] pb-3 pr-12 bg-card border-b text-left">
          <DialogTitle className="flex items-center gap-2 text-xl font-extrabold">
            <Pencil className="w-[18px] h-[18px] text-primary shrink-0" />
            {titles[step].title}
          </DialogTitle>
          <DialogDescription className="text-[13px]">{titles[step].description}</DialogDescription>
        </DialogHeader>
        <div className="flex-1 min-h-0 overflow-y-auto px-[22px] py-3.5 space-y-2">
        {step === 'menu' && (
          <div className="space-y-2">
            {editNanny && choice({ icon: <Baby className="w-5 h-5 text-primary shrink-0" />, title: 'Add nanny',
              note: editNanny.needsChild ? 'Add a child ticket first' : 'Choose a child and nanny hours on this ticket',
              blocked: addBlocked ?? (editNanny.needsChild ? null : editNanny.blocked),
              onClick: () => { if (editNanny.needsChild) setStep('add'); else { setStep(null); editNanny.open(); } }, testId: 'edit-order-nanny' })}
            {choice({ icon: <Trash2 className="w-5 h-5 text-rose-700 dark:text-rose-400 shrink-0" />, danger: true, title: 'Remove an item',
              note: canCorrectSocks ? 'Choose an item to refund or remove the free socks' : 'Refund one item of this order',
              blocked: canCorrectSocks ? null : refundBlocked, onClick: () => setStep('remove'), testId: 'edit-order-remove' })}
            {choice({ icon: <ListPlus className="w-5 h-5 text-primary shrink-0" />, title: 'Add to this order', note: 'Tickets, people, services, food or shop items',
              blocked: addBlocked, onClick: () => setStep('add'), testId: 'edit-order-add' })}
            {choice({ icon: <Repeat className="w-5 h-5 text-primary shrink-0" />, title: 'Replace an item', note: 'Refund one item, then add what replaces it',
              blocked: refundBlocked ?? addBlocked, onClick: () => setStep('replace'), testId: 'edit-order-replace' })}
          </div>
        )}
        {step === 'remove' && itemList(false)}
        {step === 'socks' && selectedSocks && (
          <div className="space-y-4">
            <label className="flex items-center gap-3 text-sm">
              <input type="checkbox" checked={returnToStock} disabled={busy}
                onChange={event => setReturnToStock(event.target.checked)} />
              Restore stock for these pairs. Select only if they stayed at the counter or were returned.
            </label>
            <Button disabled={busy} onClick={() => void correctSocks()} data-testid="confirm-remove-free-socks">
              {busy ? 'Removing…' : 'Remove free socks'}
            </Button>
          </div>
        )}
        {step === 'replace' && itemList(true)}
        {step === 'add' && (
          <div className="space-y-2">
            {ADD_DESTINATIONS.map((row) => choice({
              icon: <ListPlus className="w-5 h-5 text-primary shrink-0" />,
              title: row.label,
              note: busy ? 'Opening…' : row.note,
              blocked: addBlocked,
              onClick: () => void addTo(row.id),
              testId: `edit-order-add-${row.id}`,
            }))}
          </div>
        )}
        {error && <p className="text-sm text-rose-700 dark:text-rose-400" role="alert">{error}</p>}
        {step !== 'menu' && !busy && (
          <Button variant="ghost" className="w-full h-11" onClick={() => setStep('menu')}>Back</Button>
        )}
        </div>
      </DialogContent>
    </Dialog>
  ) : null;

  return { card, button, dialogs, addItems: { blocked: addBlocked, open: () => setStep('add') } };
}

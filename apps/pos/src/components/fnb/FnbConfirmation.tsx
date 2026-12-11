import type { ReactNode } from 'react';
import type { FnbOrder, WalletEntry } from '@/types';
import { buildPrepTickets, describeModifiers } from '@/lib/fnb';
import { recordedOrderPromoRows } from '@/lib/itemPromo';
import { prepStationsPrinted } from '@/lib/salePrinting';
import { missedPrepJobs } from '@oto/shared';
import { MissedPrepNotice } from './MissedPrepNotice';
import { bahtText } from '@/lib/bahtText';
import type { ApiSalePrintJob } from '@/api/history';
import { getPrintTemplate } from '@/mockApi';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { StaffBenefitBreakdown } from '@/components/fnb/StaffBenefitBreakdown';
import { ChangeToGiveNotice } from '@/components/till/ChangeToGiveNotice';
import type { CashChange } from '@/lib/changeToGive';
import {
  CheckCircle2,
  ChefHat,
  Wine,
  Wallet,
  Banknote,
  CreditCard,
  Plus,
  Hash,
  Printer,
  AlertTriangle,
  ShieldX,
  StickyNote,
  QrCode as QrCodeIcon,
  Gift,
  Tag,
} from 'lucide-react';

interface FnbConfirmationProps {
  order: FnbOrder;
  newBalance: number | null;
  onNewOrder: () => void;
  /**
   * THE RECEIPT NUMBER THE PLATFORM ALLOCATED (S2-09b), when the order reached
   * the ledger. Null on a station with no platform station behind it, where
   * `SaleNotSavedNotice` above says why — so the absence of a number is never
   * silent, and its presence is the proof the order is in the day's takings
   * rather than in this browser.
   */
  receiptNumber?: string | null;
  /**
   * When true (mobile portrait), the whole confirmation flows naturally and the
   * surrounding page scrolls — the items list is NOT trapped in a fixed-height
   * inner ScrollArea (which collapses and overlaps siblings on a short screen).
   * Defaults to the bounded iPad panel layout.
   */
  flowLayout?: boolean;
  /**
   * S2-10b — one line under the order's number, for what the payment also did:
   * the Lucky Wheel voucher it used up and what to hand over for it
   * (`VoucherUsedNote` in components/till/RedeemVoucher).
   */
  note?: ReactNode;
  /**
   * SCRUM-208 — the platform's own print jobs for this closed order, so the
   * confirmation names only the prep stations it actually put on paper: a bar
   * ticket the platform skipped shows no bar card and is not claimed. Null (or
   * omitted) on a deployment whose sale read carries no jobs, where the
   * confirmation falls back to what the order built.
   */
  platformPrintJobs?: readonly ApiSalePrintJob[] | null;
  platformSaleId?: string | null;
  mayReprint?: boolean;
  /**
   * SCRUM-1232 — the change still to hand back from the cash taken
   * (`changeToGive`), shown large under the heading. Null or left out: nothing.
   */
  change?: CashChange | null;
}

/**
 * SCRUM-484 — THE WALLET LEDGER HERE INCLUDES THIS ORDER'S OWN SPEND.
 *
 * Both stations hand this screen the band's tab as it was SCANNED, before the
 * order, with only its balance moved to the platform's figure after the spend
 * (`newBalance`). Its ledger therefore ended one entry short: the credit this
 * order had just spent was in the Wallet view and the platform's ledger, and
 * missing from the list under the balance it explained.
 *
 * The entry added is the one the prototype appended to the band when an order
 * spent its credit (`chargeFnbCredit`, mockApi.ts) and the one the platform
 * writes for it: a `spend` from `fnb_order`, of the credit the platform took
 * (`payment.creditUsed`, read from its settlement), by the member of staff who
 * closed the order. An order that spent no credit adds nothing.
 */
export function confirmationLedger(
  order: Pick<FnbOrder, 'wristband' | 'payment' | 'operatorName' | 'createdAt'>,
): WalletEntry[] {
  const scanned = order.wristband?.ledger ?? [];
  const spent = order.payment.creditUsed;
  if (!(spent > 0)) return scanned;
  return [
    ...scanned,
    {
      kind: 'spend',
      amountTHB: -spent,
      source: 'fnb_order',
      at: order.createdAt,
      ...(order.operatorName ? { by: order.operatorName } : {}),
    },
  ];
}

export function FnbConfirmation({
  order,
  newBalance,
  onNewOrder,
  receiptNumber = null,
  flowLayout = false,
  note,
  platformPrintJobs = null,
  platformSaleId,
  mayReprint = false,
  change = null,
}: FnbConfirmationProps) {
  const { payment } = order;
  const bounded = !flowLayout;
  // Kitchen/bar ticket previews — what each prep station receives.
  const prepTickets = buildPrepTickets(order);
  /**
   * SCRUM-208 — SAY WHAT ACTUALLY PRINTED, not what the order would have sent.
   * With the platform's jobs, show a card only for a prep station it queued or
   * printed; without them, fall back to what the order built. The header line
   * then names those stations, so an order whose bar ticket was skipped reads
   * "Sent to the kitchen" with no bar card.
   */
  const printedStations = platformPrintJobs ? prepStationsPrinted(platformPrintJobs) : null;
  const shownPrepTickets = printedStations
    ? prepTickets.filter((ticket) => printedStations.includes(ticket.station))
    : prepTickets;
  const sentStations = shownPrepTickets.map((ticket) => ticket.station);
  const sentWords =
    sentStations.length >= 2
      ? 'kitchen & bar'
      : sentStations[0] === 'bar'
        ? 'the bar'
        : 'the kitchen';
  // Printout CONTENT follows the active templates (routing is unchanged). With
  // no template configured, default to showing everything.
  const receiptTpl = getPrintTemplate('receipt');
  const showReceiptItems = receiptTpl ? !!receiptTpl.fields.itemizedLines : true;
  const ledger = confirmationLedger(order);

  return (
    <div
      className={`flex flex-col items-center p-6 animate-in zoom-in-95 duration-400 ${
        bounded ? 'h-full overflow-y-auto' : 'min-h-full'
      }`}
    >
      <div className="w-full max-w-xl flex flex-col my-auto">
        <div className="flex flex-col items-center text-center mb-5 shrink-0">
          <div className="w-20 h-20 rounded-full bg-emerald-500/20 text-emerald-500 flex items-center justify-center mb-3">
            <CheckCircle2 className="w-11 h-11" />
          </div>
          <h2 className="text-3xl font-bold tracking-tight">Order Confirmed</h2>
          <ChangeToGiveNotice change={change} className="mt-3 w-full" />
          {/* Said only for the prep stations that actually printed (SCRUM-208).
              An order of nothing the kitchen or bar makes — a Lucky Wheel
              hand-over prize on its own (C2), or one whose only prep ticket the
              platform skipped — sent them nothing, and the line says so. */}
          {shownPrepTickets.length > 0 ? (
            <div className="flex items-center gap-2 text-primary mt-2 text-lg font-medium">
              <ChefHat className="w-5 h-5" />
              Sent to {sentWords}
            </div>
          ) : (
            <div className="flex items-center gap-2 text-muted-foreground mt-2 text-lg font-medium">
              <ChefHat className="w-5 h-5" />
              {platformPrintJobs && missedPrepJobs(platformPrintJobs).length ? 'Original prep ticket was not sent' : 'Nothing for the kitchen or bar'}
            </div>
          )}
          {receiptTpl?.headerText && (
            <p className="text-muted-foreground/80 mt-1 text-sm font-semibold tracking-wide">
              {receiptTpl.headerText}
            </p>
          )}
          <p className="text-muted-foreground mt-1">
            Order #{order.id}
            {order.wristband ? ` • ${order.wristband.customerNickname}` : ' • Guest'}
          </p>
          {receiptNumber && (
            <p className="mt-1 text-sm font-semibold tabular-nums text-foreground/80">
              Receipt {receiptNumber}
            </p>
          )}
          {platformSaleId && platformPrintJobs && <MissedPrepNotice key={platformSaleId} saleId={platformSaleId} jobs={platformPrintJobs} mayReprint={mayReprint} />}
          {note && <div className="mt-2">{note}</div>}
        </div>

        <Card className="p-4 mb-4 shrink-0 flex items-center justify-between bg-primary/5 border-primary/30">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-primary/20 text-primary flex items-center justify-center shrink-0">
              <Hash className="w-6 h-6" />
            </div>
            <div>
              <div className="text-sm text-muted-foreground">Pick-up code</div>
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <Printer className="w-3 h-3" />
                Printed on receipt
              </div>
            </div>
          </div>
          <div className="text-3xl font-bold text-primary tabular-nums tracking-widest">
            {order.takeaway ? `TAKEAWAY - #${order.pickupCode}` : order.pickupCode}
          </div>
        </Card>

        <Card className="p-5 flex flex-col bg-card/50 mb-4">
          <div className="text-xs font-bold uppercase tracking-wide text-muted-foreground mb-3 shrink-0">
            Items
          </div>
          <div className="-mx-2 px-2">
            {showReceiptItems ? (
              <div className="space-y-2">
                {order.lines.map((line) => {
                  const mods = describeModifiers(line.menuItem, line.selectedModifiers);
                  const isPrepaid = !!line.isPrepaid;
                  return (
                    <div key={line.id} className={`flex items-start justify-between gap-3 text-sm ${isPrepaid ? 'rounded-lg bg-violet-500/10 px-2 py-1.5 -mx-2' : ''}`}>
                      <span className="min-w-0">
                        <span className="font-bold tabular-nums">{line.qty}×</span>{' '}
                        {isPrepaid && <Gift className="inline w-3.5 h-3.5 text-violet-400 mr-1 -mt-0.5" />}
                        {/* SCRUM-503: the card's own ink, as the order panel's prepaid line now has it. */}
                        <span className={isPrepaid ? 'text-foreground dark:text-violet-100' : ''}>{line.menuItem.name}</span>
                        {/* SCRUM-503: the badge and the ฿0 as on the order panel — deep violet on light. */}
                        {isPrepaid && (
                          <span className="ml-1.5 rounded px-1.5 py-0.5 bg-violet-500/30 text-violet-800 dark:text-violet-300 text-[10px] font-bold uppercase tracking-wide">
                            Prepaid
                          </span>
                        )}
                        {mods.length > 0 && (
                          <span className="block text-xs text-muted-foreground">{mods.join(', ')}</span>
                        )}
                        {line.note && (
                          <span className="flex items-start gap-1 text-xs text-amber-300">
                            <StickyNote className="w-3 h-3 mt-0.5 shrink-0" />
                            {line.note}
                          </span>
                        )}
                      </span>
                      <span className={`font-bold tabular-nums shrink-0 ${isPrepaid ? 'text-violet-700 dark:text-violet-300' : ''}`}>
                        {isPrepaid ? '฿0' : `฿${bahtText(line.lineTotal)}`}
                      </span>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="text-xs text-muted-foreground italic px-1">
                Itemized lines hidden by the receipt template.
              </div>
            )}
          </div>

          <div className="border-t mt-3 pt-3 space-y-1.5 shrink-0">
            {order.staffBenefit && order.staffBenefit.totalReliefTHB > 0 && (
              <StaffBenefitBreakdown
                data={{
                  scannedOperatorName: order.staffBenefit.scannedOperatorName,
                  compedTHB: order.staffBenefit.compedTHB,
                  freeItemsTHB: order.staffBenefit.freeItemsTHB,
                  creditTHB: order.staffBenefit.creditTHB,
                  discountTHB: order.staffBenefit.discountTHB,
                  totalReliefTHB: order.staffBenefit.totalReliefTHB,
                }}
              />
            )}
            {/* SCRUM-373 — each promo code on the order and what it took off. */}
            {recordedOrderPromoRows(order).map((promo) => (
              <div key={promo.code} className="flex items-center justify-between text-sm text-emerald-500">
                <span className="flex items-center gap-2 min-w-0">
                  <Tag className="w-4 h-4 shrink-0" />
                  <span className="truncate">{promo.label}</span>
                  <span className="text-xs text-emerald-500/70 font-mono">{promo.code}</span>
                </span>
                <span className="tabular-nums shrink-0">-฿{bahtText(promo.amount)}</span>
              </div>
            ))}
            <div className="flex items-center justify-between text-lg font-bold">
              <span>Total</span>
              <span className="tabular-nums">฿{bahtText(order.total)}</span>
            </div>
            {payment.creditUsed > 0 && (
              <PaidRow icon={Wallet} label="F&B credit" amount={payment.creditUsed} />
            )}
            {payment.cash > 0 && <PaidRow icon={Banknote} label="Cash" amount={payment.cash} />}
            {payment.card > 0 && <PaidRow icon={CreditCard} label="Card" amount={payment.card} />}
            {payment.promptpay > 0 && (
              <PaidRow icon={QrCodeIcon} label="Thai QR / PromptPay" amount={payment.promptpay} />
            )}
            {receiptTpl?.footerText && (
              <div className="pt-1 text-center text-xs italic text-muted-foreground/70">
                {receiptTpl.footerText}
              </div>
            )}
          </div>
        </Card>

        {order.orderNote && (
          <Card className="p-3 mb-4 shrink-0 flex items-start gap-2.5 bg-amber-500/10 border-amber-500/40 text-amber-300">
            <StickyNote className="w-5 h-5 shrink-0 mt-0.5" />
            <div className="text-sm min-w-0">
              <span className="font-bold">Order note: </span>
              {order.orderNote}
            </div>
          </Card>
        )}

        {order.foodConsentOverride && (
          <Card className="p-3 mb-4 shrink-0 flex items-center gap-2.5 bg-amber-500/10 border-amber-500/40 text-amber-300">
            <ShieldX className="w-5 h-5 shrink-0" />
            <span className="text-sm">
              Food override by {order.foodConsentOverride.byName} — parent had not authorized food.
            </span>
          </Card>
        )}

        {shownPrepTickets.length > 0 && (
          <div className="shrink-0 mb-4 grid gap-3 sm:grid-cols-2">
            {shownPrepTickets.map((ticket) => {
              // Each prep ticket renders the sections its template enables; with
              // no template, default to showing everything.
              const tpl = getPrintTemplate(
                ticket.station === 'kitchen' ? 'kitchen_ticket' : 'bar_ticket',
              );
              const show = (v?: boolean) => (tpl ? !!v : true);
              const showHolder = show(tpl?.fields.holderName);
              const showAllergy = show(tpl?.fields.allergyLine);
              const showItems = show(tpl?.fields.itemizedLines);
              const showNotes = show(tpl?.fields.orderNotes);
              const showRef = show(tpl?.fields.orderRefTime);
              return (
                <Card
                  key={ticket.station}
                  className="p-4 bg-card/50 border-dashed flex flex-col"
                >
                  <div className="flex items-center gap-2 mb-2 text-sm font-bold">
                    {order.takeaway && <span className="rounded bg-foreground px-2 text-background">TAKEAWAY - #{order.pickupCode}</span>}
                    {ticket.station === 'kitchen' ? (
                      <ChefHat className="w-4 h-4 text-primary" />
                    ) : (
                      <Wine className="w-4 h-4 text-primary" />
                    )}
                    {ticket.title} ticket
                  </div>
                  {showRef && (
                    <div className="text-[11px] text-muted-foreground mb-1.5 tabular-nums">
                      #{order.id} • {order.pickupCode}
                    </div>
                  )}
                  {showHolder && ticket.holderName && (
                    <div className="text-xs text-muted-foreground mb-1.5">For {ticket.holderName}</div>
                  )}
                  {showAllergy && ticket.allergiesMedical && (
                    <div className="mb-2 rounded-lg bg-red-500/15 border border-red-500/40 px-2.5 py-1.5 text-xs font-bold text-red-400 flex items-start gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                      <span>ALLERGY: {ticket.allergiesMedical}</span>
                    </div>
                  )}
                  {showItems && (
                    <ul className="space-y-1 text-sm">
                      {ticket.lines.map((line) => (
                        <li key={line.id} className="tabular-nums">
                          <span className="font-bold">{line.qty}×</span>{' '}
                          {line.menuItem.name}
                          {line.isPrepaid && (
                            <span className="ml-1.5 inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 bg-violet-500/30 text-violet-800 dark:text-violet-300 text-[10px] font-bold uppercase tracking-wide">
                              <Gift className="w-2.5 h-2.5" />
                              Prepaid
                            </span>
                          )}
                          {showNotes && line.note && (
                            <span className="flex items-start gap-1 text-xs text-amber-300 not-italic">
                              <StickyNote className="w-3 h-3 mt-0.5 shrink-0" />
                              {line.note}
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                  {showNotes && ticket.orderNote && (
                    <div className="mt-2 pt-2 border-t border-dashed flex items-start gap-1.5 text-xs text-amber-300">
                      <StickyNote className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                      <span className="min-w-0">{ticket.orderNote}</span>
                    </div>
                  )}
                </Card>
              );
            })}
          </div>
        )}

        {order.wristband && newBalance !== null && (
          <Card className="p-4 mb-4 shrink-0 bg-primary/5 border-primary/30">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-primary/20 text-primary flex items-center justify-center">
                  <Wallet className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-sm text-muted-foreground">Remaining credit</div>
                  <div className="text-xs text-muted-foreground">{order.wristband.customerNickname}</div>
                </div>
              </div>
              <div className="text-2xl font-bold text-primary tabular-nums">฿{bahtText(newBalance)}</div>
            </div>
            {ledger.length > 0 && (
              <div className="border-t border-primary/20 pt-2 space-y-1" data-testid="wallet-ledger">
                <div className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground mb-1">Wallet ledger</div>
                {ledger.slice().reverse().map((entry, i) => (
                  <div key={i} className="flex items-center justify-between text-xs text-muted-foreground">
                    <span className="capitalize">
                      {entry.kind}
                      <span className="opacity-70"> · {entry.source.replace(/_/g, ' ')}</span>
                      {entry.by ? <span className="opacity-60"> · {entry.by}</span> : null}
                    </span>
                    <span className={`tabular-nums font-semibold ${entry.amountTHB < 0 ? 'text-red-400' : 'text-emerald-400'}`}>
                      {entry.amountTHB > 0 ? '+' : ''}฿{bahtText(entry.amountTHB)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </Card>
        )}

        <Button size="lg" className="w-full h-16 text-xl font-bold gap-2 shrink-0" onClick={onNewOrder}>
          <Plus className="w-6 h-6" />
          New Order
        </Button>
      </div>
    </div>
  );
}

function PaidRow({ icon: Icon, label, amount }: { icon: typeof Wallet; label: string; amount: number }) {
  return (
    <div className="flex items-center justify-between text-sm text-muted-foreground">
      <span className="flex items-center gap-2">
        <Icon className="w-4 h-4" />
        {label}
      </span>
      <span className="tabular-nums">฿{bahtText(amount)}</span>
    </div>
  );
}

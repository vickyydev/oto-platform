import { GuestCreditBands } from '@/components/GuestCreditBands';
import { ChargeTarget, FnbOrder, FnbOrderLine, ManualDiscount, Wristband } from '@/types';
import type { DisplayFnbCart, DisplayTotals } from '@oto/shared';
import { breakdownModifiers, describeModifiers } from '@/lib/fnb';
import { resolveRateToday } from '@/lib/pricingMode';
import { perUnitBaht, taxRowsOf, type TaxBreakdownBaht } from '@/lib/cartWire';
import { computeManualDiscount } from '@/lib/manualDiscount';
import { customerDiscountDetail, customerTaxRowLabel } from '@/lib/customerDisplayCopy';
import { PaymentExpiry, PaymentQr } from '@/components/till/PaymentQr';
import { PaymentStageLayout } from '@/components/shared/PaymentStageLayout';
import type { PaymentDisplayState } from '@/lib/usePaymentStage';
import { creditCoversOrder, guestLeftToPaySatang } from '@/lib/guestPayment';
import { LanguageSwitcher } from '@/components/shared/LanguageSwitcher';
import { CodeDiscountRow } from '@/components/shared/CodeDiscountRow';
import { useLanguage } from '@/i18n/LanguageContext';
import { GuestPaymentPause } from '@/components/shared/GuestPaymentPause';
import { resolveName } from '@/i18n/resolveTranslation';
import { bahtText } from '@/lib/bahtText';
import {
  Sparkles,
  Wallet,
  UtensilsCrossed,
  PartyPopper,
  Hash,
  Banknote,
  CreditCard,
  GlassWater,
  BadgePercent,
  QrCode as QrCodeIcon,
  Loader2,
  StickyNote,
} from 'lucide-react';

export type FnbCustomerStage = 'welcome' | 'order' | 'payment' | 'thankyou';

interface FnbCustomerDisplayProps {
  stage: FnbCustomerStage;
  wristband?: Wristband | null;
  lines?: FnbOrderLine[];
  orderNote?: string;
  manualDiscounts?: ManualDiscount[];
  total?: number;
  taxBreakdown?: TaxBreakdownBaht;
  payment?: PaymentDisplayState;
  /** Legacy party display input; it cannot supply a verified payment QR. */
  promptpayAmount?: number | null;
  completedOrder?: FnbOrder | null;
  newBalance?: number | null;
  chargeTarget?: ChargeTarget;
  /** Captured public quote; this path never resolves a local menu or price. */
  presentation?: { cart: DisplayFnbCart; totals?: DisplayTotals };
  /**
   * SCRUM-960 — what the promo codes on the order take off, in baht, as the
   * station's quote has it (`CodeDiscountRow`). Not on the captured frame: an
   * order with a code is never sent to a separate display (`useFnbDisplay`).
   */
  codeDiscount?: number;
}

type PublicDiscount = DisplayFnbCart['manualDiscounts'][number];

function capturedTaxes(totals: DisplayTotals): TaxBreakdownBaht {
  // Only the captured service/tax fields are read by taxRowsOf.
  return { netSubtotal: 0, discountTotal: 0, exclusiveTaxTotal: 0, inclusiveTaxTotal: 0,
    taxTotal: 0, grandTotal: totals.total, serviceChargeTotal: totals.taxBreakdown.serviceChargeTotal,
    categories: totals.taxBreakdown.categories.map(category => ({ ...category, category: 'fnb',
      base: 0, taxPercent: 0, serviceCharge: 0, secondaryTaxPercent: 0, gross: 0 })),
  };
}

function OrderNoteCallout({ note }: { note: string }) {
  const { t } = useLanguage();
  return (
    <div className="flex items-start gap-3 rounded-2xl bg-amber-400/10 border border-amber-400/30 px-5 py-4 text-(--cd-amber)">
      <StickyNote className="w-6 h-6 shrink-0 mt-0.5" />
      <div className="min-w-0">
        <div className="text-sm font-bold uppercase tracking-wide text-(--cd-amber)/80 leading-tight">
          {t('common.note')}
        </div>
        <div className="text-lg leading-snug">{note}</div>
      </div>
    </div>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="h-full w-full bg-[image:var(--cd-gradient)] text-foreground flex flex-col relative">
      <div className="absolute top-4 right-4 z-40">
        <LanguageSwitcher variant="dark" />
      </div>
      {children}
    </div>
  );
}

function ChargeBanner({ target }: { target: ChargeTarget }) {
  const { t } = useLanguage();
  return (
    <div className="shrink-0 flex items-center justify-center gap-3 bg-primary/15 border-b border-primary/30 px-6 py-4 text-primary text-center">
      <PartyPopper className="w-6 h-6 shrink-0" />
      <span className="font-bold text-xl">
        {t('till.order.chargingTo', { title: target.partyTitle })}
        {target.childName ? ` · ${target.childName}` : ''}
      </span>
    </div>
  );
}

function Brand() {
  const { t } = useLanguage();
  return (
    <div className="flex items-center gap-3">
      <div className="w-11 h-11 rounded-2xl bg-primary flex items-center justify-center text-primary-foreground font-black text-2xl">
        O
      </div>
      <span className="text-2xl font-bold tracking-tight">{t('common.brand')}</span>
    </div>
  );
}

function BalanceChip({ wristband }: { wristband: Wristband }) {
  const { t } = useLanguage();
  return (
    <div className="inline-flex items-center gap-3 rounded-2xl bg-foreground/5 border border-foreground/10 px-5 py-3">
      <Wallet className="w-6 h-6 text-primary shrink-0" />
      <div className="text-left">
        <div className="text-sm text-foreground/60 leading-tight">{t('display.credit.of', { name: wristband.customerNickname })}</div>
        <div className="text-2xl font-black text-primary tabular-nums leading-tight">
          ฿{bahtText(wristband.creditBalanceTHB)}
        </div>
      </div>
    </div>
  );
}

function OrderLines({
  lines,
  manualDiscounts,
  manualAmounts,
  capturedLines,
}: {
  lines: FnbOrderLine[];
  manualDiscounts: readonly (ManualDiscount | PublicDiscount)[];
  manualAmounts: Record<string, number>;
  capturedLines?: DisplayFnbCart['lines'];
}) {
  const { lang, t } = useLanguage();
  const rows = capturedLines?.map(line => ({ ...line, displayName: line.translations?.[lang] ?? line.name }))
    ?? lines.map(line => ({ id: line.id, qty: line.qty, displayName: resolveName(line.menuItem, lang),
      basePrice: resolveRateToday(line.menuItem.price), lineTotal: line.lineTotal,
      modifiers: breakdownModifiers(line.menuItem, line.selectedModifiers), note: line.note, variantLabel: line.variantLabel }));
  return (
    <div className="space-y-3">
      {rows.map((line) => {
        const breakdown = line.modifiers;
        const lineDiscounts = manualDiscounts.filter(
          (md) => md.scope === 'line' && md.targetLineId === line.id
        );
        return (
          <div
            key={line.id}
            data-testid="fnb-display-line"
            className="bg-foreground/5 rounded-2xl px-5 py-4 border border-foreground/10 animate-in fade-in slide-in-from-right-2 duration-300"
          >
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-start gap-4 min-w-0">
                <span className="w-10 h-10 rounded-xl bg-primary/15 text-primary font-black text-lg flex items-center justify-center shrink-0 tabular-nums">
                  {line.qty}
                </span>
                <div className="min-w-0">
                  <div className="text-xl font-bold leading-tight">{line.displayName}</div>
                  <div className="text-foreground/40 text-sm tabular-nums">{t('display.price.base', { price: bahtText(line.basePrice) })}</div>
                  {capturedLines && line.variantLabel && <div className="text-foreground/60 text-sm">{line.variantLabel}</div>}
                  {line.qty > 1 && (
                    <div className="text-foreground/40 text-sm tabular-nums">
                      {/*
                        The row's own figure divided by its count, NOT the base
                        price plus the option deltas worked out again here
                        (S2-09b): the total beside it is the platform's, and a
                        second arithmetic on this screen could contradict it in
                        front of the guest it is being read by.
                      */}
                      {t('display.price.eachTimes', { price: bahtText(perUnitBaht(line.lineTotal, line.qty)), qty: line.qty })}
                    </div>
                  )}
                  {breakdown.length > 0 && (
                    <ul className="mt-1.5 space-y-0.5">
                      {breakdown.map((mod, i) => (
                        <li
                          key={`${mod.groupName}-${mod.optionName}-${i}`}
                          className="flex items-baseline gap-2 text-foreground/60 text-sm leading-snug"
                        >
                          <span className="text-primary/60 shrink-0">+</span>
                          <span className="min-w-0 truncate">
                            <span className="text-foreground/40">{mod.groupName}:</span>{' '}
                            <span className="text-foreground/75">{mod.optionName}</span>
                          </span>
                          <span className="ml-auto shrink-0 tabular-nums">
                            {mod.price > 0 ? `฿${bahtText(mod.price)}` : t('display.price.free')}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                  {line.note && (
                    <div className="mt-1.5 flex items-start gap-1.5 text-(--cd-amber) text-sm leading-snug">
                      <StickyNote className="w-4 h-4 shrink-0 mt-px" />
                      <span className="min-w-0">{line.note}</span>
                    </div>
                  )}
                </div>
              </div>
              <div className="text-2xl font-bold tabular-nums shrink-0">฿{bahtText(line.lineTotal)}</div>
            </div>
            {lineDiscounts.map((md) => {
              const amt = manualAmounts[md.id] ?? 0;
              if (amt <= 0) return null;
              return (
                <div
                  key={md.id}
                  className="mt-3 flex items-center justify-between rounded-xl bg-emerald-500/10 px-4 py-2.5 text-(--cd-success)"
                >
                  <span className="flex items-center gap-2.5 text-base font-semibold">
                    <BadgePercent className="w-5 h-5 shrink-0" />
                    {customerDiscountDetail(md, t)}
                  </span>
                  <span className="text-lg font-bold tabular-nums">−฿{bahtText(amt)}</span>
                </div>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}

/**
 * SCRUM-859 — the order's discount amounts, read once for the order and the
 * payment stages: the captured figures on a paired display, the till's own
 * arithmetic on the harness. The payment stage draws the order stage's own
 * header, line cards and footer rows beside its amount (`PaymentStageLayout`),
 * so the family keeps sight of what they are paying for.
 */
function fnbManualAmounts(
  presentation: FnbCustomerDisplayProps['presentation'],
  legacyDiscounts: ManualDiscount[],
  lines: FnbOrderLine[],
): Record<string, number> {
  return presentation ? presentation.totals?.manualAmounts ?? {} : computeManualDiscount(
    legacyDiscounts, lines.reduce((acc, line) => acc + line.lineTotal, 0),
    Object.fromEntries(lines.map(line => [line.id, line.lineTotal]))
  ).amounts;
}

/** The order's header row: the brand and the balance chip, the party, or "Your Order". */
function FnbOrderHeader({ wristband, chargeTarget }: { wristband: Wristband | null; chargeTarget?: ChargeTarget }) {
  const { t } = useLanguage();
  return (
    <div className="py-8 pl-8 pr-36 flex items-center justify-between border-b border-foreground/10 shrink-0">
      <Brand />
      {wristband ? (
        <BalanceChip wristband={wristband} />
      ) : chargeTarget ? (
        <div className="text-right">
          <div className="text-lg font-bold leading-tight">{chargeTarget.parentName}</div>
          {chargeTarget.phone && (
            <div className="text-sm text-foreground/50 font-mono">{chargeTarget.phone}</div>
          )}
        </div>
      ) : (
        <span className="text-lg text-foreground/60">{t('fnb.header.yourOrder')}</span>
      )}
    </div>
  );
}

/** The order's footer rows: order discounts, tax and the total. */
function FnbOrderFooter({
  manualDiscounts,
  manualAmounts,
  codeDiscount,
  taxBreakdown,
  total,
}: {
  manualDiscounts: readonly (ManualDiscount | PublicDiscount)[];
  manualAmounts: Record<string, number>;
  /** SCRUM-960 — the promo codes' discount, in baht (`CodeDiscountRow`). */
  codeDiscount?: number;
  taxBreakdown: TaxBreakdownBaht | undefined;
  total: number;
}) {
  const { t } = useLanguage();
  const orderDiscounts = manualDiscounts.filter((md) => md.scope === 'order');
  return (
    <>
      {orderDiscounts.map((md) => {
        const amt = manualAmounts[md.id] ?? 0;
        if (amt <= 0) return null;
        return (
          <div
            key={md.id}
            className="flex items-center justify-between mb-2 text-(--cd-success)"
          >
            <span className="flex items-center gap-2 text-lg">
              <BadgePercent className="w-5 h-5 shrink-0" />
              {t('common.discount')} · {customerDiscountDetail(md, t)}
            </span>
            <span className="text-lg font-bold tabular-nums">−฿{bahtText(amt)}</span>
          </div>
        );
      })}
      <CodeDiscountRow amount={codeDiscount} />
      {(taxBreakdown ? taxRowsOf(taxBreakdown) : []).map((row) => (
        <div key={row.key} className="flex items-center justify-between mb-2 text-foreground/60">
          <span className="text-lg">{customerTaxRowLabel(row, t)}</span>
          <span className="text-lg tabular-nums">฿{bahtText(row.amount)}</span>
        </div>
      ))}
      <div className="flex items-center justify-between">
        <span className="text-2xl text-foreground/70">{t('common.total')}</span>
        <span className="text-5xl font-black text-primary tabular-nums">฿{bahtText(total)}</span>
      </div>
    </>
  );
}
export function FnbCustomerDisplay({
  stage,
  wristband: legacyWristband = null,
  lines = [],
  orderNote: legacyOrderNote = '',
  manualDiscounts: legacyDiscounts = [],
  total: legacyTotal = 0,
  taxBreakdown: legacyTaxBreakdown,
  payment: suppliedPayment,
  completedOrder = null,
  newBalance = null,
  chargeTarget: legacyChargeTarget,
  presentation,
  codeDiscount: legacyCodeDiscount,
}: FnbCustomerDisplayProps) {
  const { t, lang } = useLanguage();
  const wristband = presentation ? null : legacyWristband;
  const chargeTarget = presentation ? undefined : legacyChargeTarget;
  const orderNote = presentation?.cart.orderNote ?? legacyOrderNote;
  const manualDiscounts = presentation?.cart.manualDiscounts ?? legacyDiscounts;
  const total = presentation?.totals?.total ?? legacyTotal;
  const codeDiscount = presentation ? undefined : legacyCodeDiscount;
  const taxBreakdown = presentation ? presentation.totals ? capturedTaxes(presentation.totals) : undefined : legacyTaxBreakdown;
  const payment = suppliedPayment ?? { saleId: null, amountSatang: Math.round(total * 100), qrPayload: null,
    qrImageUrl: null, expiresAt: null, status: 'idle', offline: false, online: globalThis.navigator?.onLine !== false };
  if (stage === 'welcome') {
    return (
      <Shell>
        <div className="flex-1 flex flex-col items-center justify-center text-center px-10 animate-in fade-in zoom-in-95 duration-500">
          <div className="w-28 h-28 rounded-[2rem] bg-primary flex items-center justify-center text-primary-foreground mb-8 shadow-2xl shadow-primary/30">
            <GlassWater className="w-14 h-14" />
          </div>
          <h1 className="text-6xl font-black tracking-tight mb-4">{t('fnb.welcome.title')}</h1>
          <p className="text-2xl text-foreground/70 max-w-lg">{t('fnb.welcome.subtitle')}</p>
          <div className="flex items-center gap-2 mt-10 text-foreground/50 text-lg">
            <Sparkles className="w-5 h-5" />
            {t('fnb.welcome.staffHelp')}
          </div>
        </div>
      </Shell>
    );
  }

  if (stage === 'order') {
    // Wristband loaded but nothing ordered yet — greet by nickname and show balance.
    if ((presentation?.cart.lines ?? lines).length === 0) {
      return (
        <Shell>
          {chargeTarget && <ChargeBanner target={chargeTarget} />}
          <div className="flex-1 flex flex-col items-center justify-center text-center px-10 animate-in fade-in zoom-in-95 duration-500">
            {wristband ? (
              <>
                <div className="text-2xl text-foreground/70 mb-2">{t('fnb.order.welcomeBack')}</div>
                <h1 className="text-6xl font-black tracking-tight mb-8">{wristband.customerNickname}!</h1>
                <div className="rounded-3xl bg-foreground/5 border border-foreground/10 px-10 py-7">
                  <div className="text-lg text-foreground/60 mb-1">{t('fnb.order.creditBalance')}</div>
                  <div className="text-6xl font-black text-primary tabular-nums">
                    ฿{bahtText(wristband.creditBalanceTHB)}
                  </div>
                </div>
                <p className="text-xl text-foreground/60 mt-8">{t('fnb.order.whatCanWeGet')}</p>
              </>
            ) : chargeTarget ? (
              <>
                <div className="w-24 h-24 rounded-3xl bg-primary/15 text-primary flex items-center justify-center mb-6">
                  <UtensilsCrossed className="w-12 h-12" />
                </div>
                <div className="text-2xl text-foreground/70 mb-2">{t('fnb.order.welcomeBack')}</div>
                <h1 className="text-6xl font-black tracking-tight mb-3">{chargeTarget.parentName}!</h1>
                {chargeTarget.phone && (
                  <p className="text-xl text-foreground/50 font-mono mb-2">{chargeTarget.phone}</p>
                )}
                <p className="text-xl text-foreground/60">{t('fnb.order.staffAdding')}</p>
              </>
            ) : (
              <>
                <div className="w-24 h-24 rounded-3xl bg-primary/15 text-primary flex items-center justify-center mb-6">
                  <UtensilsCrossed className="w-12 h-12" />
                </div>
                <h1 className="text-5xl font-black tracking-tight mb-3">{t('fnb.order.letsOrder')}</h1>
                <p className="text-xl text-foreground/60">{t('fnb.order.staffAdding')}</p>
              </>
            )}
          </div>
        </Shell>
      );
    }

    const manualAmounts = fnbManualAmounts(presentation, legacyDiscounts, lines);
    return (
      <Shell>
        {chargeTarget && <ChargeBanner target={chargeTarget} />}
        <FnbOrderHeader wristband={wristband} chargeTarget={chargeTarget} />
        <div className="flex-1 overflow-y-auto p-8 space-y-4">
          <OrderLines lines={lines} capturedLines={presentation?.cart.lines} manualDiscounts={manualDiscounts} manualAmounts={manualAmounts} />
          {orderNote.trim() && <OrderNoteCallout note={orderNote.trim()} />}
        </div>
        <div className="p-8 border-t border-foreground/10 shrink-0">
          <FnbOrderFooter manualDiscounts={manualDiscounts} manualAmounts={manualAmounts} codeDiscount={codeDiscount} taxBreakdown={taxBreakdown} total={total} />
        </div>
      </Shell>
    );
  }

  if (stage === 'payment') {
    // S2-14a round 2 — the credit the station is really taking (the payment
    // stage's figure, never the band's whole balance): "from your credit" and
    // "left to pay", the prototype's rows.
    const creditUsed = (payment.creditSatang ?? 0) / 100;
    // Staging F2 — left to pay is never more than the order less that credit:
    // a guest whose credit covers the order is not asked to pay it again.
    const orderSatang = presentation?.totals || total > 0 ? Math.round(total * 100) : null;
    const leftToPaySatang = guestLeftToPaySatang(payment, orderSatang);
    const coveredByCredit = creditCoversOrder(payment, orderSatang);
    const amountToPay = leftToPaySatang / 100;
    /**
     * SCRUM-859 — THE WHOLE ORDER BESIDE THE AMOUNT (the owner, 8 and 12
     * November: "the customer-facing payment screen should show the full order
     * details, not just the final amount"). The order stage's own header, line
     * cards, note and footer rows are drawn again here, by the same components
     * and from the same figures, with the amount block — the stage's own
     * figure, never one worked out again here — in the frame's own column. An
     * order with no lines keeps the screen as it was: the block alone.
     */
    const manualAmounts = fnbManualAmounts(presentation, legacyDiscounts, lines);
    const withOrder = (lead: React.ReactNode, aside: React.ReactNode, body: React.ReactNode) =>
      (presentation?.cart.lines ?? lines).length === 0 ? (
        <Shell>
          <div className="flex-1 flex flex-col items-center justify-center text-center px-10 animate-in fade-in zoom-in-95 duration-500">
            {lead}
            {aside}
            {body}
          </div>
        </Shell>
      ) : (
        <Shell>
          {chargeTarget && <ChargeBanner target={chargeTarget} />}
          <PaymentStageLayout
            header={<FnbOrderHeader wristband={wristband} chargeTarget={chargeTarget} />}
            lines={
              <>
                <OrderLines lines={lines} capturedLines={presentation?.cart.lines} manualDiscounts={manualDiscounts} manualAmounts={manualAmounts} />
                {orderNote.trim() && <OrderNoteCallout note={orderNote.trim()} />}
              </>
            }
            summary={<FnbOrderFooter manualDiscounts={manualDiscounts} manualAmounts={manualAmounts} codeDiscount={codeDiscount} taxBreakdown={taxBreakdown} total={total} />}
            lead={lead}
            aside={aside}
          >
            {body}
          </PaymentStageLayout>
        </Shell>
      );

    if (payment.status === 'failed' || payment.status === 'blocked') {
      return withOrder(null, null, <GuestPaymentPause status={payment.status} />);
    }
    if (payment.online && payment.status === 'pending' && (payment.qrPayload || payment.qrImageUrl)) {
      return withOrder(
        <>
          <div className="inline-flex items-center gap-2 text-(--cd-violet) mb-4">
            <QrCodeIcon className="w-6 h-6" />
            <span className="uppercase tracking-widest text-sm font-bold">{t('fnb.payment.thaiQrPromptpay')}</span>
          </div>
          <h2 className="text-4xl font-black mb-6">{t('fnb.payment.scanToPay')}</h2>
        </>,
        <div className="bg-white rounded-3xl p-6 shadow-2xl shadow-violet-500/20">
          <PaymentQr payload={payment.qrPayload} imageUrl={payment.qrImageUrl} className="w-64 h-64" label={t('display.qr.ready')} waitingLabel={t('display.qr.waiting')} />
        </div>,
        <>
          <div className="text-6xl font-black text-(--cd-violet) mt-8 tabular-nums">฿{bahtText(amountToPay)}</div>
          {creditUsed > 0 && (
            <p className="text-lg text-foreground/60 mt-3">
              {t('fnb.payment.paidFromCredit', { amount: bahtText(creditUsed) })}
            </p>
          )}
          <GuestCreditBands rows={payment.creditBands} />
          <PaymentExpiry expiresAt={payment.expiresAt} />
          <p className="text-xl text-foreground/60 mt-4 max-w-md">{t('fnb.payment.openBankingApp')}</p>
          <div className="flex items-center gap-3 mt-6 text-foreground/50 text-lg">
            <Loader2 className="w-5 h-5 animate-spin" />
            {t('fnb.payment.waiting')}
          </div>
        </>,
      );
    }

    return withOrder(
      <>
        <div className="w-24 h-24 rounded-full bg-primary/15 flex items-center justify-center text-primary mb-8">
          <Wallet className="w-12 h-12" />
        </div>
        <p className="text-2xl text-foreground/70 mb-6">{t('fnb.payment.amountToPay')}</p>
      </>,
      null,
      <>
        <div className="w-full max-w-md space-y-3">
          {creditUsed > 0 && (
            <div className="flex items-center justify-between bg-foreground/5 rounded-2xl px-6 py-4 border border-foreground/10">
              <span className="flex items-center gap-3 text-xl text-foreground/80">
                <Wallet className="w-6 h-6 text-primary" />
                {t('fnb.payment.fromCredit')}
              </span>
              <span className="text-2xl font-black text-primary tabular-nums">฿{bahtText(creditUsed)}</span>
            </div>
          )}
          <GuestCreditBands rows={payment?.creditBands} />
          <div className="flex items-center justify-between bg-foreground/5 rounded-2xl px-6 py-4 border border-foreground/10">
            <span className="flex items-center gap-3 text-xl text-foreground/80">
              <Banknote className="w-6 h-6 text-foreground/60" />
              {creditUsed > 0 ? t('fnb.payment.leftToPay') : t('fnb.payment.toPay')}
            </span>
            <span className="text-4xl font-black tabular-nums">฿{bahtText(amountToPay)}</span>
          </div>
        </div>

        <p className="text-xl text-foreground/60 mt-8">{!payment.online ? t('till.payment.reconnect') : payment.offline ? t('till.payment.offlineRecorded') : payment.status === 'pending' ? t('fnb.payment.waiting') : payment.status === 'paid' ? t('till.payment.received') : coveredByCredit ? t('fnb.payment.coveredByCredit') : t('fnb.payment.confirmWithStaff')}</p>
      </>,
    );
  }

  // thankyou
  const order = presentation ? null : completedOrder;
  const completion = presentation?.cart.completion;
  if (!order && !completion) {
    return (
      <Shell>
        <div className="flex-1 flex items-center justify-center text-foreground/50 text-2xl">{t('fnb.thankyou.title')}</div>
      </Shell>
    );
  }

  const paid = completion?.payment ?? order!.payment;
  const paidCash = paid.cash;
  const paidCard = paid.card;
  const paidPromptpay = paid.promptpay;
  const receiptLines = presentation ? presentation.cart.lines.map(line => ({ ...line,
    displayName: line.translations?.[lang] ?? line.name,
    modifierNames: line.modifiers.map(modifier => `${modifier.groupName}: ${modifier.optionName}`),
  })) : order!.lines.map(line => ({ ...line, displayName: line.menuItem.name,
    modifierNames: describeModifiers(line.menuItem, line.selectedModifiers),
  }));
  const receiptNote = presentation?.cart.orderNote ?? order?.orderNote;
  const paidTotal = completion?.total ?? order!.total;

  return (
    <Shell>
      <div className="flex-1 flex flex-col p-8 overflow-y-auto animate-in fade-in zoom-in-95 duration-500">
        <div className="text-center mb-6 shrink-0">
          <div className="w-20 h-20 rounded-full bg-emerald-500/20 flex items-center justify-center text-(--cd-success) mx-auto mb-4">
            <PartyPopper className="w-10 h-10" />
          </div>
          <h2 className="text-5xl font-black">{t('fnb.thankyou.title')}</h2>
          <p className="text-foreground/60 text-xl mt-2">{t('fnb.thankyou.subtitle')}</p>
        </div>

        <div className="mx-auto w-full max-w-xl space-y-4">
          <div className="rounded-3xl bg-primary/10 border border-primary/30 p-6 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <Hash className="w-7 h-7 text-primary" />
              <span className="text-xl text-foreground/80">{t('fnb.thankyou.pickupCode')}</span>
            </div>
            <span className="text-4xl font-black text-primary tabular-nums tracking-widest">
              {completion?.pickupCode ?? order?.pickupCode}
            </span>
          </div>

          <div className="rounded-3xl bg-foreground/5 border border-foreground/10 p-6">
            <div className="text-sm font-bold uppercase tracking-wide text-foreground/50 mb-3">{t('fnb.thankyou.yourOrder')}</div>
            <div className="space-y-2">
              {receiptLines.map((line) => {
                const mods = line.modifierNames;
                return (
                  <div key={line.id} className="flex items-start justify-between text-lg gap-3">
                    <span className="text-foreground/80 min-w-0">
                      <span className="font-bold tabular-nums">{line.qty}×</span> {line.displayName}
                      {mods.length > 0 && (
                        <span className="block text-sm text-foreground/50">{mods.join(', ')}</span>
                      )}
                      {line.note && (
                        <span className="flex items-start gap-1.5 text-sm text-(--cd-amber)">
                          <StickyNote className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                          {line.note}
                        </span>
                      )}
                    </span>
                    <span className="font-bold tabular-nums shrink-0">฿{bahtText(line.lineTotal)}</span>
                  </div>
                );
              })}
            </div>
            {receiptNote && (
              <div className="mt-3 pt-3 border-t border-foreground/10">
                <OrderNoteCallout note={receiptNote} />
              </div>
            )}
            <div className="border-t border-foreground/10 mt-3 pt-3 space-y-1.5">
              <div className="flex items-center justify-between text-xl font-bold">
                <span>{t('common.total')}</span>
                <span className="tabular-nums">฿{bahtText(paidTotal)}</span>
              </div>
              {(order ? order.payment.creditUsed : completion?.payment.credit ?? 0) > 0 && (
                <PaidRow icon={Wallet} label={t('fnb.thankyou.fnbCredit')} amount={order ? order.payment.creditUsed : completion!.payment.credit!} />
              )}
              {paidCash > 0 && <PaidRow icon={Banknote} label={t('common.cash')} amount={paidCash} />}
              {paidCard > 0 && <PaidRow icon={CreditCard} label={t('common.card')} amount={paidCard} />}
              {paidPromptpay > 0 && (
                <PaidRow icon={QrCodeIcon} label={t('common.thaiQrPromptpay')} amount={paidPromptpay} />
              )}
            </div>
          </div>

          {order?.wristband && newBalance !== null && (
            <div className="rounded-3xl bg-primary/10 border border-primary/30 p-6 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <Wallet className="w-7 h-7 text-primary" />
                <div>
                  <div className="text-lg text-foreground/80">{t('fnb.thankyou.remainingCredit')}</div>
                  <div className="text-sm text-foreground/50">{order.wristband.customerNickname}</div>
                </div>
              </div>
              <span className="text-4xl font-black text-primary tabular-nums">฿{bahtText(newBalance)}</span>
            </div>
          )}
        </div>
      </div>
    </Shell>
  );
}

function PaidRow({
  icon: Icon,
  label,
  amount,
}: {
  icon: typeof Wallet;
  label: string;
  amount: number;
}) {
  return (
    <div className="flex items-center justify-between text-base text-foreground/60">
      <span className="flex items-center gap-2">
        <Icon className="w-5 h-5" />
        {label}
      </span>
      <span className="tabular-nums">฿{bahtText(amount)}</span>
    </div>
  );
}

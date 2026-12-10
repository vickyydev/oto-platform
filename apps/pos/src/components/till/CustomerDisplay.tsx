import { formatStoredPhone } from '@/lib/phoneUtils';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Sale, Member, ChargeTarget, ContactChannel, ManualDiscount } from '@/types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { QrCode } from './QrCode';
import { ScreenKeyboard } from './ScreenKeyboard';
import { PaymentExpiry, PaymentQr } from './PaymentQr';
import type { PaymentDisplayState } from '@/lib/usePaymentStage';
import { nameIsPhoneNumber, type DisplayLineBreakdown } from '@oto/shared';
import { PhoneInput } from '@/components/shared/PhoneInput';
import { LanguageSwitcher } from '@/components/shared/LanguageSwitcher';
import { CustomerLanguageChoice } from './CustomerLanguageChoice';
import { useLanguage } from '@/i18n/LanguageContext';
import { GuestPaymentPause } from '@/components/shared/GuestPaymentPause';
import type { SupportedLang } from '@/i18n/types';
import { resolveName } from '@/i18n/resolveTranslation';
import {
  computeLineBreakdown,
  componentKey,
  breakdownComponentKey,
  isAdultRulePriced,
  isTierPriced,
  unpricedCartLines,
  type LineBreakdownKind,
} from '@/lib/pricing';
import { taxRowsOf, ticketTotals, unpricedDropOffLines, type OrderTotals } from '@/lib/cartWire';
import {
  breakdownRowLabel,
  customerDiscountDetail,
  customerDiscountTarget,
  customerGrantLabel,
  customerPaymentMethod,
  customerTaxRowLabel,
  customerUnpricedReason,
} from '@/lib/customerDisplayCopy';
import { paymentMethodKind } from '@/lib/payments';
import { PaymentStageLayout } from '@/components/shared/PaymentStageLayout';
import { tierNeedsProof } from '@/lib/membership';
import { bahtText, satangText } from '@/lib/bahtText';
import { kioskFlags } from '@/lib/kioskFlags';
import { cn } from '@/lib/utils';
import {
  Sparkles,
  Baby,
  User,
  ShoppingBag,
  UtensilsCrossed,
  Wallet,
  PartyPopper,
  Smartphone,
  Footprints,
  BadgePercent,
  QrCode as QrCodeIcon,
  Loader2,
  IdCard,
  BadgeCheck,
  AlertTriangle,
  Gift,
  ShieldCheck,
  type LucideIcon,
} from 'lucide-react';

const BREAKDOWN_ICONS: Record<LineBreakdownKind, LucideIcon> = {
  kids: Baby,
  adults: User,
  socks: Footprints,
  addon: ShoppingBag,
};

function BreakdownRow({
  kind,
  label,
  unitPrice,
  quantity,
  subtotal,
  unpriced,
}: {
  kind: LineBreakdownKind;
  label: string;
  unitPrice: number;
  quantity: number;
  subtotal: number;
  /** No price exists for this row — print a dash, never the ฿0 that stands in for one. */
  unpriced?: boolean;
}) {
  const Icon = BREAKDOWN_ICONS[kind];
  return (
    <div className="flex items-center justify-between py-2.5 border-b border-foreground/5 last:border-b-0">
      <span className="flex items-center gap-3 text-xl text-foreground/70">
        <Icon className="w-6 h-6 text-foreground/50 shrink-0" />
        <span>
          {label}
          <span className="text-foreground/40 text-base ml-2">
            {quantity} × {unpriced ? '—' : `฿${bahtText(unitPrice)}`}
          </span>
        </span>
      </span>
      <span className="text-xl font-bold tabular-nums">{unpriced ? '—' : `฿${bahtText(subtotal)}`}</span>
    </div>
  );
}

export type CustomerStage = 'identify' | 'welcome' | 'order' | 'input' | 'payment' | 'thankyou';

interface CustomerDisplayProps {
  stage: CustomerStage;
  sale: Sale;
  phone: string;
  nickname: string;
  member: Member | null;
  onPhoneChange: (v: string) => void;
  onNicknameChange: (v: string) => void;
  onIdentify: () => void;
  onCustomerDone: () => void;
  /**
   * SCRUM-762 — the number the family gave on the first screen. The details
   * screen then shows it rather than asking for it again, and asks only for
   * the name. Absent or empty: the number was never given, and the details
   * screen asks for it as before.
   */
  fixedPhone?: string;
  /** When the order is billed to a party tab, show which party on the display. */
  chargeTarget?: ChargeTarget;
  /** Channel selector attached to the phone field (both identify + input stages). */
  contactChannel?: ContactChannel;
  onContactChannelChange?: (v: ContactChannel) => void;
  /**
   * The order's figures as the platform quoted them (S2-09a / SCRUM-203).
   * Absent = price it here, which is what the harness and the party-tab callers
   * do. The visitor's screen and the staff panel must never show two different
   * numbers for the same cart, so when the till has a platform quote it hands
   * the same one to both.
   */
  totals?: Pick<
    OrderTotals,
    'manualAmounts' | 'discountAmount' | 'total' | 'taxBreakdown'
  >;
  /**
   * S2-10b — the Lucky Wheel voucher on this cart, by the prize the family won.
   * The code-discount row names it ("150 THB Voucher −฿150", in Thai where the
   * prize has a Thai name) instead of a generic "Discount code": a voucher
   * never rides beside a promo code, so with one on the cart that row is its.
   */
  voucherPrize?: { nameEn: string; nameTh: string | null } | null;
  /**
   * L38 — THE SALE OWES NOTHING, as the staff half's payment step says ("No
   * payment needed", `StepPayment`). The payment stage then asks for nothing: it
   * shows the ฿0, the prize the family won when a voucher is on the sale, and
   * the display's own "Complimentary — enjoy!" rather than "Please pay ฿0 to our
   * staff". Only the ticket till sets it; every other caller keeps the stage.
   */
  nothingToPay?: boolean;
  /**
   * SCRUM-847 — THE VOUCHER PRICE IS NOT BACK, as the staff half's payment step
   * says ("Amount Due —", `StepPayment`). The figure on the sale is this till's
   * own estimate, so the payment stage asks for nothing while this holds: the
   * same frame with "Waiting for the cashier to confirm…" and no amount. Only
   * the ticket till's own customer half is told; a separate display is sent no
   * sale for the wait and shows its "Please follow the staff screen".
   */
  pricePending?: boolean;
  payment?: PaymentDisplayState;
  /** Captured till rows, so a separate display never reads its own catalog. */
  lineBreakdowns?: Record<string, DisplayLineBreakdown>;
  /** Summary-only grants have no redeemable code to render. */
  showGrantQr?: boolean;
  /**
   * SCRUM-763 — the guest's language comes first. While set, the sale's first
   * screen is the language choice instead of the phone number; a press sets the
   * language and calls `onLanguageChosen`, and the caller then clears this so
   * the phone-number step follows in that language. Once per customer: the
   * caller holds it (`useLanguageChoice`). Absent, the first screen is the
   * phone number, as every other caller has it.
   */
  chooseLanguage?: boolean;
  /** SCRUM-1077 — with the language pressed, so the till can save it with the sale. */
  onLanguageChosen?: (lang: SupportedLang) => void;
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

function Shell({
  customerName,
  languageInHeader = false,
  children,
}: {
  customerName?: string;
  /** SCRUM-745 — the screen's header holds the language button, beside its heading rather than over it. */
  languageInHeader?: boolean;
  children: React.ReactNode;
}) {
  const { t } = useLanguage();
  return (
    <div className="h-full w-full bg-[image:var(--cd-gradient)] text-foreground flex flex-col relative">
      {!languageInHeader && (
        <div className="absolute top-4 right-4 z-40">
          <LanguageSwitcher variant="dark" />
        </div>
      )}
      {customerName ? (
        <div className="shrink-0 flex items-center gap-2 px-8 py-3 bg-foreground/5 border-b border-foreground/10">
          <User className="w-4 h-4 text-primary" />
          <span className="text-sm text-foreground/50">{t('common.customer')}</span>
          <span className="text-sm font-semibold">{customerName}</span>
        </div>
      ) : null}
      {children}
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

const NICKNAME_INPUT =
  'h-16 mt-2 text-2xl px-5 bg-foreground/5 border-foreground/10 text-foreground placeholder:text-foreground/30';

/**
 * The nickname box. On a screen with no keyboard of its own (`kioskFlags`, the
 * counter box's touch monitor; SCRUM-711) a touch opens the on-screen keyboard
 * under it and Done puts it away. Everywhere else it is the plain field. The
 * phone number's keypad is PhoneInput's and needs nothing here.
 */
export function NicknameField({
  value,
  onChange,
}: {
  value: string;
  onChange: (next: string) => void;
}) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const holder = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // The field sits low on a screen that scrolls: the keys must not open out of sight.
    if (open) holder.current?.scrollIntoView({ block: 'nearest' });
  }, [open]);

  if (!kioskFlags.screenKeyboard) {
    return (
      <Input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={t('till.identify.nicknamePlaceholder')}
        className={NICKNAME_INPUT}
      />
    );
  }
  return (
    <div ref={holder}>
      {/* A press, not a focus: Done leaves the focus in the field, and the next
          touch must still open the keys. inputMode none keeps the system's own
          keyboard away; autocomplete off keeps the last family's name off the screen. */}
      <Input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onClick={() => setOpen(true)}
        placeholder={t('till.identify.nicknamePlaceholder')}
        // The input's own md:text-sm would draw the name tiny on this wide screen.
        className={cn(NICKNAME_INPUT, 'md:text-2xl')}
        inputMode="none"
        autoComplete="off"
        spellCheck={false}
      />
      {open && (
        <ScreenKeyboard
          value={value}
          onChange={onChange}
          onDone={() => setOpen(false)}
          // SCRUM-954 — the first screen has its own Done below: the keys' button reads Hide.
          doneLabel={t('display.keyboard.hide')}
          spaceLabel={t('display.keyboard.space')}
          backspaceLabel={t('display.keyboard.backspace')}
          // SCRUM-1219 — a name: English letters whatever language the family chose.
          layout="latin-only"
        />
      )}
    </div>
  );
}

/**
 * SCRUM-859 — THE ORDER'S FIGURES, READ ONCE FOR THE ORDER AND PAYMENT STAGES.
 *
 * The owner (8 and 12 November): the payment screen shows the full order, not
 * only the amount. So the order stage's line cards and footer rows are drawn
 * by the three components below, and the payment stage draws the same three
 * beside its amount (`PaymentStageLayout`): one list, one set of wording, and
 * every figure from the same arithmetic on both screens.
 */
interface OrderFigures {
  manualAmounts: Record<string, number>;
  discountAmount: number;
  total: number;
  taxRows: ReturnType<typeof taxRowsOf>;
  orderDiscounts: ManualDiscount[];
  unpriced: ReturnType<typeof unpricedCartLines>;
  awaitingLength: Set<string>;
  unquotable: boolean;
}

function orderFigures(
  sale: Sale,
  totals: CustomerDisplayProps['totals'],
  lineBreakdowns: Record<string, DisplayLineBreakdown> | undefined,
): OrderFigures {
  const { manualAmounts, discountAmount, total, taxBreakdown } =
    totals ??
    ticketTotals(sale.lines, sale.discounts ?? [], sale.manualDiscounts);
  const taxRows = taxRowsOf(taxBreakdown);
  const orderDiscounts = sale.manualDiscounts.filter((md) => md.scope === 'order');
  /**
   * WHAT THIS SCREEN WILL NOT QUOTE A FAMILY (SCRUM-312).
   *
   * A tier nobody priced on a ticket resolves to ฿0 here, because
   * `computeLineBreakdown` and `lineTotal` both go through `priceForTier`,
   * which flattens the missing price to a number so the arithmetic has one.
   * Unguarded, the drop-off line a family watches on this half printed
   * "Kids 1 × ฿0" and a ฿0 total while the staff panel beside it said no
   * price was set — two answers to the same cart, and the wrong one facing
   * the person paying. So this half refuses the same lines the order panel
   * refuses, read from the same helper: a dash where a figure would be, the
   * reason underneath, and no total while any line is unpriced.
   */
  const unpriced = lineBreakdowns ? [] : unpricedCartLines(sale.lines);
  /**
   * THE SECOND WAY THIS SCREEN HAS NOTHING TO QUOTE (SCRUM-350).
   *
   * A drop-off child sits in the cart at `lineTotal: 0` until staff pick the
   * play length (`lib/dropoff.ts`), carrying a placeholder ticket so the line
   * has a type at all. Nothing above read that state, so this half priced the
   * placeholder: the card's own figure came from `lineTotal`, so ฿0, while
   * the Kids row, the VAT row and the total came from the ticket the line is
   * pointing at, so "1 × ฿690", "฿45.14" and "฿690". The family read ฿690 for
   * a length nobody has chosen, at the same moment the staff panel beside
   * them said "—" (SCRUM-334).
   *
   * So this half refuses that line the way it already refuses an unpriced
   * tier (SCRUM-312): a dash on the card, a dash on the row the placeholder
   * priced, and no VAT, no discount amounts and no total while the cart
   * cannot be totalled. Every figure comes back, from the same arithmetic as
   * before, the moment a length is chosen.
   */
  const awaitingLength = new Set(lineBreakdowns
    ? sale.lines.filter(line => !lineBreakdowns[line.id]?.lengthChosen).map(line => line.id)
    : unpricedDropOffLines(sale.lines));
  const unquotable = unpriced.length > 0 || awaitingLength.size > 0
    || !!lineBreakdowns && sale.lines.some(line => !lineBreakdowns[line.id]?.priced);
  return { manualAmounts, discountAmount, total, taxRows, orderDiscounts, unpriced, awaitingLength, unquotable };
}

/** The order's header row: the brand, "Your Order" and the language button. */
function OrderHeader() {
  const { t } = useLanguage();
  return (
    <div className="p-8 flex items-center justify-between border-b border-foreground/10">
      <Brand />
      {/* SCRUM-745 — the language button sits after "Your Order", never over it. */}
      <div className="flex items-center gap-4">
        <span className="text-lg text-foreground/60">{t('till.order.yourOrder')}</span>
        <LanguageSwitcher variant="dark" />
      </div>
    </div>
  );
}

/** The order's line cards: one per line, with its rows and its own discounts. */
function OrderLineCards({
  sale,
  lineBreakdowns,
  figures,
}: {
  sale: Sale;
  lineBreakdowns: Record<string, DisplayLineBreakdown> | undefined;
  figures: OrderFigures;
}) {
  const { t, lang } = useLanguage();
  const { manualAmounts, awaitingLength } = figures;
  return (
    <>
      {sale.lines.map((line) => {
        const lineDiscounts = sale.manualDiscounts.filter(
          (md) =>
            md.scope === 'line' &&
            md.targetLineId === line.id &&
            !md.targetComponent
        );
        // Component-scoped discounts, indexed by their component key so
        // each renders directly beneath its matching breakdown row.
        const componentDiscounts = sale.manualDiscounts.filter(
          (md) =>
            md.scope === 'line' &&
            md.targetLineId === line.id &&
            md.targetComponent
        );
        // SCRUM-1048 — extra food credit for a child on a ticket: its own
        // line, as the order shows it, in the words of the drop-off form.
        if (line.extraCredit) {
          return (
            <div key={line.id} className="bg-foreground/5 rounded-3xl p-6 border border-foreground/10" data-testid="display-extra-credit">
              <div className="flex items-center justify-between">
                <div className="text-2xl font-bold">{t('superviseConsent.extraFoodCredit')}</div>
                <div className="text-2xl font-bold text-primary">฿{bahtText(line.lineTotal)}</div>
              </div>
            </div>
          );
        }
        // promoItem lines are synthetic (free item at ฿0 net); render
        // as a simple grant card rather than a ticket breakdown card.
        if (line.promoItem) {
          return (
            <div key={line.id} className="bg-emerald-500/10 rounded-3xl p-6 border border-emerald-500/20">
              <div className="flex items-center justify-between">
                <div className="text-2xl font-bold text-emerald-300">
                  🎁 {line.promoItem.name}
                </div>
                <div className="text-2xl font-bold text-emerald-300">฿0</div>
              </div>
              <div className="text-sm text-emerald-400/70 mt-1">{t('till.order.complimentary')}</div>
            </div>
          );
        }
        // This line's own missing prices, if any — the line total is a
        // dash while it has one, and each row that lacks a price says so.
        const captured = lineBreakdowns?.[line.id];
        const lineUnpriced = captured ? !captured.priced : unpricedCartLines([line]).length > 0;
        // A drop-off child whose play length is not chosen yet: the same
        // dash, for the ฿0 the line carries until it is.
        const lineAwaitingLength = awaitingLength.has(line.id);
        return (
          <div key={line.id} className="bg-foreground/5 rounded-3xl p-6 border border-foreground/10">
            <div className="flex items-center justify-between mb-2">
              {/* The card's title. While the length is still to be chosen
                  the ticket on the line is the placeholder — the first
                  package in the catalog — so naming it printed "1 Hour
                  Play" at the family for a length nobody had picked,
                  above a card whose every figure was already a dash
                  (SCRUM-355). The line's data is untouched: it is the
                  title that stops naming a length until one exists. */}
              <div className="text-2xl font-bold">
                {lineAwaitingLength
                  ? t('till.order.dropOffChooseLength')
                  : resolveName(line.ticketType, lang)}
              </div>
              <div className="text-2xl font-bold text-primary">
                {lineUnpriced || lineAwaitingLength ? '—' : `฿${bahtText(line.lineTotal)}`}
              </div>
            </div>
            <div className="mt-1">
              {(captured?.rows ?? computeLineBreakdown(line)).map((item) => {
                const key = breakdownComponentKey(item);
                const rowLabel = breakdownRowLabel(item, lang, t);
                const matches = componentDiscounts.filter(
                  (md) => componentKey(md.targetComponent!) === key
                );
                // The two rows a missing price reaches: the ticket row
                // (kids, and a drop-off child's own ticket) and the paid
                // adults row. Socks, add-ons and the drop-off service fee
                // carry their own prices and are shown as they are.
                //
                // The kids row is also the one the placeholder ticket
                // prices on a drop-off child with no length chosen — it
                // is where "1 × ฿690" was printed — so it dashes for that
                // too. The line's adults are 0 while it is unconfigured.
                const rowUnpriced = captured ? 'unpriced' in item && item.unpriced === true : line.recordedBreakdown ? false :
                  item.kind === 'kids'
                    ? lineAwaitingLength || !isTierPriced(line.ticketType, line.tier)
                    : item.key === 'adults'
                      ? !isAdultRulePriced(line.ticketType, line.tier, line.adults)
                      : false;
                return (
                  <div key={item.key}>
                    <BreakdownRow
                      kind={item.kind}
                      label={rowLabel}
                      unitPrice={item.unitPrice}
                      quantity={item.quantity}
                      subtotal={item.subtotal}
                      unpriced={rowUnpriced}
                    />
                    {matches.map((md) => {
                      const amt = manualAmounts[md.id] ?? 0;
                      if (amt <= 0) return null;
                      return (
                        <div
                          key={md.id}
                          className="flex items-center justify-between py-2 pl-9 text-(--cd-success)"
                        >
                          <span className="flex items-center gap-3 text-base font-semibold">
                            <BadgePercent className="w-5 h-5 shrink-0" />
                            {customerDiscountTarget(md, rowLabel, t)} · {customerDiscountDetail(md, t)}
                          </span>
                          <span className="text-lg font-bold tabular-nums">−฿{bahtText(amt)}</span>
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
            {lineDiscounts.map((md) => {
              const amt = manualAmounts[md.id] ?? 0;
              if (amt <= 0) return null;
              return (
                <div
                  key={md.id}
                  className="mt-3 flex items-center justify-between rounded-2xl bg-emerald-500/10 px-4 py-3 text-(--cd-success)"
                >
                  <span className="flex items-center gap-3 text-lg font-semibold">
                    <BadgePercent className="w-6 h-6 shrink-0" />
                    {customerDiscountDetail(md, t)}
                  </span>
                  <span className="text-xl font-bold tabular-nums">−฿{bahtText(amt)}</span>
                </div>
              );
            })}
          </div>
        );
      })}
    </>
  );
}

/** The order's footer rows: order discounts, the code or voucher, the member rate, tax and the total. */
function OrderSummaryRows({
  sale,
  member,
  voucherPrize,
  figures,
}: {
  sale: Sale;
  member: Member | null;
  voucherPrize: CustomerDisplayProps['voucherPrize'];
  figures: OrderFigures;
}) {
  const { t, lang } = useLanguage();
  const { manualAmounts, discountAmount, total, taxRows, orderDiscounts, unpriced, unquotable } = figures;
  return (
    <>
      {/* The discount and tax rows are worked out from a subtotal that is
          missing a figure — the price nobody set, or the length nobody has
          chosen — so while the cart cannot be totalled they would state
          amounts of an order that has no amount. They come back with the
          total, once the figure exists. */}
      {!unquotable && (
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
          {discountAmount > 0 && (
            <div className="flex items-center justify-between mb-2 text-(--cd-success)">
              <span className="text-lg">
                {voucherPrize
                  ? (lang === 'th' && voucherPrize.nameTh) || voucherPrize.nameEn
                  : t('till.order.discountCode')}
              </span>
              <span className="text-lg font-bold tabular-nums">−฿{bahtText(discountAmount)}</span>
            </div>
          )}
        </>
      )}
      {member && tierNeedsProof(sale.tier) && (
        <div className="flex items-center gap-2 mb-3 text-(--cd-success) text-base font-semibold">
          <BadgeCheck className="w-5 h-5 shrink-0" />
          {t('till.welcome.memberRate')}
        </div>
      )}
      {!unquotable &&
        taxRows.map((row) => (
          <div key={row.key} className="flex items-center justify-between mb-2 text-foreground/60">
            <span className="text-lg">{customerTaxRowLabel(row, t)}</span>
            <span className="text-lg tabular-nums">฿{bahtText(row.amount)}</span>
          </div>
        ))}
      {/* The same sentence the staff panel shows, from the same helper, so
          the two halves of the counter say one thing about the same cart. */}
      {unpriced.length > 0 && (
        <div className="mb-3 space-y-1.5 text-foreground/60">
          {unpriced.map((u) => (
            <div
              key={`${u.ticketName}-${u.tier}-${u.what}`}
              className="flex items-center gap-2 text-base"
            >
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <span>{customerUnpricedReason(u, t)}</span>
            </div>
          ))}
        </div>
      )}
      <div className="flex items-center justify-between">
        <span className="text-2xl text-foreground/70">{t('common.total')}</span>
        <span className="text-5xl font-black text-primary">
          {unquotable ? '—' : `฿${bahtText(total)}`}
        </span>
      </div>
    </>
  );
}

export function CustomerDisplay({
  stage,
  sale,
  phone,
  nickname,
  member,
  onPhoneChange,
  onNicknameChange,
  onIdentify,
  onCustomerDone,
  fixedPhone,
  chargeTarget,
  contactChannel,
  onContactChannelChange,
  totals,
  voucherPrize,
  nothingToPay,
  pricePending = false,
  payment,
  lineBreakdowns,
  showGrantQr = true,
  chooseLanguage = false,
  onLanguageChosen,
}: CustomerDisplayProps) {
  const { t, lang } = useLanguage();
  /**
   * SCRUM-1019 R1 — a member still held under their number has no name yet:
   * the header strip names nobody for them through the sale, as it did before
   * such a member was made, so the family's full number is never shown there.
   */
  const displayName =
    nickname.trim() || (member && !nameIsPhoneNumber(member.nickname) ? member.nickname : '');
  if (stage === 'payment' && payment?.status === 'paid') {
    return <Shell customerName={displayName}><div className="flex-1 flex flex-col items-center justify-center text-center px-10" data-testid="customer-payment-paid">
      <BadgeCheck className="w-24 h-24 text-(--cd-success) mb-8" />
      <h2 className="text-5xl font-black">{t('till.thankyou.title')}</h2>
      <p className="text-xl mt-4">{t('till.payment.received')}</p>
    </div></Shell>;
  }
  /**
   * SCRUM-763 — BEFORE THE NUMBER, THE GUEST'S LANGUAGE (agreed 30 October).
   * The choice stands in for the first screen; the language button joins the
   * screens after it, so it is not drawn over the choice itself.
   */
  if (stage === 'identify' && chooseLanguage) {
    return (
      <Shell languageInHeader>
        <CustomerLanguageChoice onChosen={onLanguageChosen} />
      </Shell>
    );
  }
  /**
   * SCRUM-762 — THE NUMBER IS ASKED ONCE, AT THE START, AND IT IS REQUIRED.
   * Agreed by the park on 30 October: no Skip, a line saying why the number is
   * needed, a member recognised from it, and the same number used at payment
   * and on the drop-off and nanny forms. Continue stays off until a number is
   * typed; the station's box refuses an identify answer without one as well.
   */
  if (stage === 'identify') {
    // SCRUM-963 — on a narrow display (the counter's, 600 wide) the part that
    // scrolls starts under the language button (34 pixels at 16 from the top),
    // so the phone number box never slides under it as the keys open and the
    // screen scrolls (pictures 01a, 19a). Wider screens are exactly as before.
    return (
      <Shell>
        <div className="flex-1 flex flex-col p-8 overflow-y-auto animate-in fade-in slide-in-from-bottom-4 duration-300 max-[640px]:mt-13 max-[640px]:pt-1">
          <div className="text-center mb-6">
            <div className="inline-flex items-center gap-2 text-primary mb-2">
              <IdCard className="w-6 h-6" />
              <span className="uppercase tracking-widest text-sm font-bold">{t('till.identify.membersSave')}</span>
            </div>
            <h2 className="text-5xl font-black">{t('till.identify.title')}</h2>
            <p className="text-foreground/60 text-lg mt-2">{t('till.identify.subtitle')}</p>
            <p className="mx-auto mt-4 flex max-w-md items-start justify-center gap-2 text-left text-base text-foreground/75" data-testid="identify-safety">
              <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
              <span>{t('till.identify.safety')}</span>
            </p>
          </div>

          <div className="mx-auto w-full max-w-md space-y-6">
            <PhoneInput
              value={phone}
              onChange={onPhoneChange}
              showKeypad
              channel={contactChannel}
              onChannelChange={onContactChannelChange}
              translate
            />

            <div>
              <label className="text-foreground/70 text-lg">
                {t('till.identify.nickname')}{' '}
                <span className="text-foreground/40 text-base">({t('till.identify.optional')})</span>
              </label>
              <NicknameField value={nickname} onChange={onNicknameChange} />
            </div>
          </div>
        </div>
        <div className="p-8 border-t border-foreground/10">
          <Button
            size="lg"
            className="w-full h-20 text-2xl font-bold rounded-2xl"
            disabled={phone.trim().length === 0}
            onClick={onIdentify}
          >
            {t('common.continue')}
          </Button>
        </div>
      </Shell>
    );
  }

  if (stage === 'welcome') {
    const memberRate = !!member && tierNeedsProof(sale.tier);
    // SCRUM-1019 (R1) — a member still held under their number is not
    // greeted by it ("Welcome back, +66 …"): the screen's greeting without a
    // name, as for a family it has no name for.
    const greetByName = !!member && !nameIsPhoneNumber(member.nickname);
    return (
      <Shell customerName={displayName}>
        <div className="flex-1 flex flex-col items-center justify-center text-center px-10 animate-in fade-in zoom-in-95 duration-500">
          <div className="w-28 h-28 rounded-[2rem] bg-primary flex items-center justify-center text-primary-foreground font-black text-6xl mb-8 shadow-2xl shadow-primary/30">
            O
          </div>
          {member && greetByName ? (
            <>
              <h1 className="text-6xl font-black tracking-tight mb-4">
                {t('till.welcome.backTitle', { name: member.nickname })}
              </h1>
              <p className="text-2xl text-foreground/70 max-w-lg">{t('till.welcome.backSubtitle')}</p>
            </>
          ) : (
            <>
              <h1 className="text-6xl font-black tracking-tight mb-4">{t('till.welcome.title')}</h1>
              <p className="text-2xl text-foreground/70 max-w-lg">{t('till.welcome.subtitle')}</p>
            </>
          )}
          {memberRate && (
            <div className="flex items-center gap-2 mt-8 px-5 py-2.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-(--cd-success) text-lg font-semibold">
              <BadgeCheck className="w-5 h-5" />
              {t('till.welcome.memberRate')}
            </div>
          )}
          <div className="flex items-center gap-2 mt-10 text-foreground/50 text-lg">
            <Sparkles className="w-5 h-5" />
            {t('till.welcome.staffHelp')}
          </div>
        </div>
      </Shell>
    );
  }

  if (stage === 'order') {
    const figures = orderFigures(sale, totals, lineBreakdowns);
    return (
      <Shell customerName={displayName} languageInHeader>
        {chargeTarget && <ChargeBanner target={chargeTarget} />}
        <OrderHeader />
        <div className="flex-1 overflow-y-auto p-8 space-y-4">
          {sale.lines.length === 0 ? (
            <div className="h-full flex items-center justify-center text-foreground/50 text-2xl">
              {t('till.order.building')}
            </div>
          ) : (
            <OrderLineCards sale={sale} lineBreakdowns={lineBreakdowns} figures={figures} />
          )}
        </div>
        <div className="p-8 border-t border-foreground/10">
          <OrderSummaryRows sale={sale} member={member} voucherPrize={voucherPrize} figures={figures} />
        </div>
      </Shell>
    );
  }

  if (stage === 'input') {
    // SCRUM-762 — the number given at the start is shown, never asked again;
    // this screen is then here only for the name the profile needs.
    const keptPhone = fixedPhone?.trim() ?? '';
    return (
      <Shell customerName={displayName}>
        <div className="flex-1 flex flex-col p-8 overflow-y-auto animate-in fade-in slide-in-from-bottom-4 duration-300">
          <div className="text-center mb-6">
            <div className="inline-flex items-center gap-2 text-primary mb-2">
              <Smartphone className="w-6 h-6" />
              <span className="uppercase tracking-widest text-sm font-bold">{t('till.input.yourTurn')}</span>
            </div>
            <h2 className="text-4xl font-black">{t('till.input.enterDetails')}</h2>
            <p className="text-foreground/60 text-lg mt-1">{t('till.input.reach')}</p>
          </div>

          <div className="mx-auto w-full max-w-md space-y-6">
            {keptPhone ? (
              <div data-testid="input-kept-phone">
                <label className="text-foreground/70 text-lg">{t('superviseConsent.phoneNumber')}</label>
                <div className="mt-2 flex h-16 items-center gap-3 rounded-md border border-foreground/10 bg-foreground/5 px-5 text-2xl font-semibold tabular-nums">
                  <Smartphone className="h-6 w-6 shrink-0 text-foreground/50" />
                  {formatStoredPhone(keptPhone)}
                </div>
                <p className="mt-2 text-base text-foreground/50">{t('till.input.phoneKept')}</p>
              </div>
            ) : (
              <PhoneInput
                value={phone}
                onChange={onPhoneChange}
                showKeypad
                channel={contactChannel}
                onChannelChange={onContactChannelChange}
                translate
              />
            )}

            <div>
              <label className="text-foreground/70 text-lg">{t('till.identify.nickname')}</label>
              <NicknameField value={nickname} onChange={onNicknameChange} />
            </div>
          </div>
        </div>
        <div className="p-8 border-t border-foreground/10">
          <Button
            size="lg"
            className="w-full h-20 text-2xl font-bold rounded-2xl"
            // SCRUM-762 — the number is required here too: Done is no way past it.
            disabled={!keptPhone && phone.trim().length === 0}
            onClick={onCustomerDone}
            data-testid="input-done"
          >
            {t('common.done')}
          </Button>
        </div>
      </Shell>
    );
  }

  if (stage === 'payment') {
    /**
     * THE AMOUNT THE FAMILY IS ASKED FOR (SCRUM-316).
     *
     * The order stage stopped quoting a cart it could not price (SCRUM-312);
     * this stage — the one that says "please pay" — went on printing
     * `sale.total`, which is the ฿0 `priceForTier` substitutes for a price
     * nobody set, in seven-rem type. It now reads the same helper the rows and
     * the staff panel read.
     *
     * A SECOND LOCK, NOT THE FIRST. Three routes set the payment step without
     * passing the order panel's Pay button — the supervision gate, the
     * customer-input step's Done, and "Done adding" for a known member — and
     * none of them asks whether the cart is priced. What keeps an unpriced cart
     * off this screen today is further upstream: `TicketCard` does not answer a
     * press for a tier it cannot price, so a line at such a tier never enters
     * the cart (the drop-off path attaches one by name, but its play length is
     * chosen from those same refused cards, so it cannot be configured or
     * advanced past the ticket step either). Driving it in a browser, an
     * unpriced cart could not be walked to this stage at all. So the guard is
     * here because this is where the figure is printed and nothing at this
     * stage checks it — not because a way through is known.
     */
    if (pricePending) {
      // The price is not back (SCRUM-847): the payment frame, and no figure
      // and no request for money until the platform has said what is owed.
      return (
        <Shell customerName={displayName}>
          <div
            className="flex-1 flex flex-col items-center justify-center text-center px-10 animate-in fade-in zoom-in-95 duration-500"
            data-testid="customer-price-pending"
          >
            <div className="w-24 h-24 rounded-full bg-primary/15 flex items-center justify-center text-primary mb-8">
              <Wallet className="w-12 h-12" />
            </div>
            <div className="flex items-center gap-3 text-foreground/70 text-2xl">
              <Loader2 className="w-6 h-6 animate-spin" />
              {t('common.waitingForStaff')}
            </div>
          </div>
        </Shell>
      );
    }
    const unpriced = lineBreakdowns ? sale.lines.filter(line => !lineBreakdowns[line.id]?.priced) : unpricedCartLines(sale.lines);
    /**
     * SCRUM-859 — THE WHOLE ORDER BESIDE THE AMOUNT (the owner, 8 and 12
     * November: "the customer-facing payment screen should show the full order
     * details, not just the final amount"). The order stage's own header, line
     * cards and footer rows are drawn again here, by the same components and
     * from the same figures, with the amount block — the figure the till
     * charges, never one worked out again here — in the frame's own column.
     * A sale with no lines keeps the screen as it was: the block alone.
     */
    const figures = orderFigures(sale, totals, lineBreakdowns);
    const withOrder = (lead: ReactNode, aside: ReactNode, body: ReactNode) =>
      sale.lines.length === 0 ? (
        <Shell customerName={displayName}>
          <div className="flex-1 flex flex-col items-center justify-center text-center px-10 animate-in fade-in zoom-in-95 duration-500">
            {lead}
            {aside}
            {body}
          </div>
        </Shell>
      ) : (
        <Shell customerName={displayName} languageInHeader>
          {chargeTarget && <ChargeBanner target={chargeTarget} />}
          <PaymentStageLayout
            header={<OrderHeader />}
            lines={<OrderLineCards sale={sale} lineBreakdowns={lineBreakdowns} figures={figures} />}
            summary={<OrderSummaryRows sale={sale} member={member} voucherPrize={voucherPrize} figures={figures} />}
            lead={lead}
            aside={aside}
          >
            {body}
          </PaymentStageLayout>
        </Shell>
      );
    if (payment?.status === 'failed' || payment?.status === 'blocked') {
      return withOrder(null, null, <GuestPaymentPause status={payment.status} />);
    }
    if (nothingToPay && unpriced.length === 0 && sale.total === 0) {
      // Nothing to pay (L38): the prize by its name, in Thai where it has one,
      // and no request for money. The success ink the thank-you stage uses.
      const prize = voucherPrize ? (lang === 'th' && voucherPrize.nameTh) || voucherPrize.nameEn : null;
      return withOrder(
        <div className="w-24 h-24 rounded-full bg-emerald-500/15 flex items-center justify-center text-(--cd-success) mb-8">
          <Gift className="w-12 h-12" />
        </div>,
        null,
        <div className="flex flex-col items-center" data-testid="customer-nothing-to-pay">
          {prize && <p className="text-4xl font-black mb-2">{prize}</p>}
          <div className="text-7xl font-black text-(--cd-success) mb-4">฿0</div>
          <p className="text-2xl text-foreground/70">{t('till.order.complimentary')}</p>
        </div>,
      );
    }
    // SCRUM-948 — the prototype writes this figure as `฿{sale.total}`: a
    // whole-baht amount bare ("฿1605", as the staff's Amount Due reads it),
    // and through the one formatter an amount with satang to two places.
    const figure = unpriced.length > 0 ? '—' : `฿${payment ? satangText(payment.amountSatang) : bahtText(sale.total)}`;
    if (payment?.qrPayload || payment?.qrImageUrl || (sale.paymentMethod && paymentMethodKind(sale.paymentMethod) === 'qr')) {
      return withOrder(
        <>
          <div className="inline-flex items-center gap-2 text-(--cd-violet) mb-4">
            <QrCodeIcon className="w-6 h-6" />
            <span className="uppercase tracking-widest text-sm font-bold">{t('till.payment.scanToPay')}</span>
          </div>
          <h2 className="text-4xl font-black mb-6">{t('till.payment.scanToPay')}</h2>
        </>,
        <div className="bg-white rounded-3xl p-6 shadow-2xl shadow-violet-500/20">
          {payment ? <PaymentQr payload={payment.online ? payment.qrPayload : null} imageUrl={payment.online ? payment.qrImageUrl : null} className="w-64 h-64" label={t('display.qr.ready')} waitingLabel={t('display.qr.waiting')} />
            : <QrCode seed={`promptpay-${sale.id}-${sale.total}`} className="w-64 h-64" />}
        </div>,
        <>
          <div className="text-6xl font-black text-(--cd-violet) mt-8">{figure}</div>
          {payment?.expiresAt && <p className="text-lg mt-3">{t('till.payment.timeLeft')} <PaymentExpiry expiresAt={payment.expiresAt} /></p>}
          <p className="text-xl text-foreground/60 mt-4 max-w-md">{t('till.payment.openBankingApp')}</p>
          <div className="flex items-center gap-3 mt-6 text-foreground/50 text-lg">
            <Loader2 className="w-5 h-5 animate-spin" />
            {t(payment?.online === false ? 'till.payment.reconnect' : 'till.payment.waitingConfirmation')}
          </div>
        </>,
      );
    }

    return withOrder(
      <div className="w-24 h-24 rounded-full bg-primary/15 flex items-center justify-center text-primary mb-8">
        <Wallet className="w-12 h-12" />
      </div>,
      null,
      <>
        <p className="text-2xl text-foreground/70 mb-2">{t('common.pleasePay')}</p>
        <div className="text-7xl font-black text-primary mb-4">{figure}</div>
        <p className="text-2xl text-foreground/70">{t('common.toStaff')}</p>
        {sale.paymentMethod && (
          <div className="mt-6 px-5 py-2 rounded-full bg-foreground/5 border border-foreground/10 text-lg text-foreground/80">
            {t('common.payingBy', { method: customerPaymentMethod(sale.paymentMethod, lang, t) })}
          </div>
        )}
      </>,
    );
  }

  // thankyou
  const credits = sale.creditGrants.filter((v) => v.type === 'fnb_credit');
  const items = sale.creditGrants.filter((v) => v.type === 'item');

  return (
    <Shell customerName={displayName}>
      <div className="flex-1 flex flex-col p-8 overflow-y-auto animate-in fade-in zoom-in-95 duration-500">
        <div className="text-center mb-6">
          <div className="w-20 h-20 rounded-full bg-emerald-500/20 flex items-center justify-center text-(--cd-success) mx-auto mb-4">
            <PartyPopper className="w-10 h-10" />
          </div>
          <h2 className="text-5xl font-black">{t('till.thankyou.title')}</h2>
          <p className="text-foreground/60 text-xl mt-2">{t('till.thankyou.subtitle')}</p>
        </div>

        <div className="mx-auto w-full max-w-xl space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div className="bg-foreground/5 rounded-3xl p-6 border border-foreground/10 text-center">
              <Baby className="w-8 h-8 mx-auto text-primary mb-2" />
              <div className="text-4xl font-black">{sale.bracelets.children}</div>
              <div className="text-foreground/60">
                {t(sale.bracelets.children !== 1 ? 'till.thankyou.childBracelets' : 'till.thankyou.childBracelet')}
              </div>
            </div>
            <div className="bg-foreground/5 rounded-3xl p-6 border border-foreground/10 text-center">
              <User className="w-8 h-8 mx-auto text-(--cd-sky) mb-2" />
              <div className="text-4xl font-black">{sale.bracelets.adults}</div>
              <div className="text-foreground/60">
                {t(sale.bracelets.adults !== 1 ? 'till.thankyou.adultBracelets' : 'till.thankyou.adultBracelet')}
              </div>
            </div>
          </div>

          {credits.length > 0 && (
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-foreground/70 text-lg font-semibold">
                <UtensilsCrossed className="w-5 h-5" /> {t('till.thankyou.creditGrants')}
              </div>
              {credits.map((v) => (
                <div
                  key={v.id}
                  className="flex items-center gap-4 bg-foreground/5 rounded-2xl p-4 border border-foreground/10"
                >
                  {/* SCRUM-883 — the wallet's own QR, only for a grant the platform made. */}
                  {showGrantQr && v.qrCode && <QrCode seed={v.qrCode} className="w-16 h-16" />}
                  <div className="flex-1">
                    <div className="text-foreground/60">{customerGrantLabel(v, t)}</div>
                    <div className="text-3xl font-black text-primary">฿{v.valueTHB}</div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {items.length > 0 && (
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-foreground/70 text-lg font-semibold">
                <ShoppingBag className="w-5 h-5" /> {t('till.thankyou.itemsToCollect')}
              </div>
              {items.map((v) => (
                <div
                  key={v.id}
                  className="flex items-center gap-4 bg-foreground/5 rounded-2xl p-4 border border-foreground/10"
                >
                  {showGrantQr && <QrCode seed={v.id} className="w-16 h-16" />}
                  <div className="flex-1">
                    <div className="text-foreground/60">{customerGrantLabel(v, t)}</div>
                    <div className="text-2xl font-black">×{v.quantity}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </Shell>
  );
}

import { useState, type ReactNode } from 'react';
import { CustomerTier, CartLine, Discount, ManualDiscount, ChargeTarget } from '@/types';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Separator } from '@/components/ui/separator';
import { computeNannyGroups, resolveDropOffPricing } from '@/lib/dropoff';
import { taxRowsOf, ticketTotals, unpricedDropOffLines, type OrderTotals } from '@/lib/cartWire';
import { getDropOffPricing } from '@/mockApi';
import {
  adultUnitDisplay,
  componentKey,
  counterSocksPrice,
  isAdultRulePriced,
  lineExtrasCharge,
  lineFreeNotes,
  priceForTier,
  tierPriceTHB,
  unpricedCartLines,
  unpricedLineReason,
} from '@/lib/pricing';
import { formatDiscountDetail, formatDiscountTarget } from '@/lib/manualDiscount';
import {
  EXTRA_CREDIT_MAX_THB,
  EXTRA_CREDIT_STEP_THB,
  extraCreditAmount,
  extraCreditsOf,
  kidLabel,
  takesExtraCredit,
} from '@/lib/extraCredit';
import { Ticket, User, Baby, Trash2, Tag, BadgePercent, Footprints, Minus, Plus, HandHeart, UserCheck, Pencil, AlertTriangle, ShoppingBag, PartyPopper, Gift, Wallet, ChevronRight, ArrowRight, X, type LucideIcon } from 'lucide-react';
import { bahtText } from '@/lib/bahtText';
import { FREE_SOCKS_NONE_IN_STOCK, freeSocksNoneInStock, goldenTicketLineName, isGoldenLine } from '@/lib/campaigns';
import { socksInStock, socksLeftForCart } from '@/lib/stockPrecheck';
import { getAddOns } from '@/store/catalogStore';
import type { OrderColumn } from '@/lib/orderPanelFold';
import {
  DiscountOrVoucherButton,
  DiscountOrVoucherWindow,
  type AppliedDiscount,
} from '@/components/shared/DiscountOrVoucherWindow';
import { OrderRail } from '@/components/shared/OrderRail';
import { HeldSalesButton } from '@/components/till/HeldSalesButton';
import type { HeldSalesState } from '@/lib/heldSales';

/** The Configure panel's words under an add-on the shelf has none of (`AddOnsGrid`). */
const OUT_OF_STOCK = 'Out of stock';

interface OrderSummaryProps {
  tier: CustomerTier | null;
  /**
   * SCRUM-1019 — a member whose valid Expat rate skipped the rate step: the
   * rate stays on the order with a "change" link beside it that opens the
   * rate step (where "Show all rates" for a guest of the member still lives).
   * Absent on every other order, which shows the rate as before.
   */
  onChangeTier?: () => void;
  /** Customer nickname shown atop the panel (moved out of the nav bar). */
  customerName?: string;
  lines: CartLine[];
  activeLineId?: string | null;
  discounts: Discount[];
  manualDiscounts: ManualDiscount[];
  onUpdateLine: (id: string, updates: Partial<Pick<CartLine, 'kids' | 'adults' | 'socks'>>) => void;
  /** Open a drop-off line in its dedicated config view (step 3). */
  onConfigureLine?: (id: string) => void;
  onRemoveLine: (id: string) => void;
  /**
   * SCRUM-1048 — add extra food credit for one child on an ordinary ticket
   * line, as its own line (`lib/extraCredit.ts`). Absent where it is not
   * offered: the phone till, a party tab, and a till on its box's lane.
   */
  onAddExtraCredit?: (ticketLineId: string, kidOrdinal: number, amountTHB: number) => void;
  /** Remove one applied promo code (by code) and its free-item line, if any. */
  onRemoveDiscount: (code: string) => void;
  /** Called when staff enter/scan a promo code and hit Apply. The parent
   *  validates and either calls setDiscount or sets promoError. */
  onApplyPromoCode?: (code: string) => void;
  /** When set, shows a rejection reason beneath the promo code input. */
  promoError?: string;
  onAddManualDiscount: () => void;
  onRemoveManualDiscount: (id: string) => void;
  onPay: () => void;
  onCancel: () => void;
  canPay: boolean;
  /**
   * SCRUM-372 — why Pay is off, in the platform's own sentence, hung on the
   * button as its title the way the counter stations hang `chargeBlockedReason`
   * on Charge (`components/fnb/FnbCart.tsx`). The caller still decides whether
   * Pay is off (`canPay`); this only says why.
   */
  payBlockedReason?: string | null;
  /** When set, this order is being billed to a party tab — shows a banner and
   *  swaps the Pay button for a "charge to party" action. */
  chargeTarget?: ChargeTarget;
  /** Override the primary-action button label (defaults to "Pay ฿{total}"). */
  payLabel?: string;
  /**
   * THE FIGURES TO SHOW, as the platform quoted them (S2-09a / SCRUM-203).
   *
   * Absent means "price it here", which is what every caller did before this
   * ticket and what the callers that are not a till still do — the party tab
   * and the booking screen own their own totals. The Till and the phone till's
   * cart sheet pass the platform's quote, so the number a visitor is charged is the
   * number the platform computed rather than a second implementation of the
   * same rules that happens to agree.
   */
  totals?: Pick<
    OrderTotals,
    'subtotal' | 'scannedDiscounts' | 'manualAmounts' | 'total' | 'taxBreakdown'
  >;
  /** Shown under the total when the figures did NOT come from the platform. */
  priceNote?: ReactNode;
  /**
   * A DISCOUNT THE PLATFORM WOULD NOT HONOUR ON THIS CART, in one sentence for
   * the counter (SCRUM-311).
   *
   * Today there is one: the document check this cart was priced under has
   * already paid for a sale, so the platform priced it at the default rate
   * instead. The till drops its tier to match before it reaches here — this is
   * the sentence that says why the Expat rate the screen was showing has gone,
   * and it sits with the panel's other refusals rather than in a toast that is
   * gone by the time staff look up.
   */
  tierClaimRefusal?: string | null;
  /**
   * S2-10b — THE LUCKY WHEEL VOUCHER, in two places the panel already has.
   *
   * `voucherLine` is the voucher as a line of the order — the item a free-item
   * voucher puts on the bill, or the prize a hand-over voucher is (C2) — drawn
   * with the cart's lines (the prototype's free-item row), so a cart holding
   * only that is not "No items added yet"; `voucher` is the Redeem
   * voucher entry with the held voucher's card and any refusal, drawn under the
   * promo code box. Both come from the till (`components/till/RedeemVoucher`),
   * which owns what they say; absent on every screen that does not redeem
   * vouchers, which is every caller but the ticket till.
   */
  voucherLine?: ReactNode;
  voucher?: ReactNode;
  /**
   * SCRUM-1205 — set when the order already carries its one discount
   * (`oneDiscountHeldWords`): the promo code box and "Add manual discount" are
   * greyed and this says which discount the order has.
   */
  oneDiscountNote?: string | null;
  /**
   * SCRUM-1213 — THE TABLET TILL'S COLUMN (the iPad mini layout). Set, the
   * lines are the only part that scrolls, the promo code, voucher and manual
   * discount controls open behind one "Discount or voucher" button, the totals
   * with Cancel and Pay stay at the foot, and the column folds to a rail.
   * Absent on the phone till and the party tab, which keep their own layout.
   */
  column?: OrderColumn;
  /** Column only — a voucher's refusal: in the window while it is open, else above the totals. */
  voucherNotice?: ReactNode;
  /** Column only — a refusal at the moment of use (Cancel refused), above the totals. */
  notices?: ReactNode;
  /** Column only — drawn after the lines, inside their scroll (the branch's Held sales). */
  belowLines?: ReactNode;
  /**
   * Column only — something drawn in `belowLines` waits on staff (the Golden
   * Ticket's card to ring up): folded, the rail marks it as it marks a refusal.
   */
  belowLinesAttention?: boolean;
  /** Column only — the held voucher as the "Discount or voucher" button names it. */
  appliedVoucher?: AppliedDiscount | null;
  /**
   * SCRUM-1225 — the branch's Held sales: "Held sales · N" at the top of the
   * panel (a tile on the folded rail), opening the list in its window.
   * Absent on every panel but the ticket till's.
   */
  heldSales?: { held: HeldSalesState; onOpen: () => void };
}

function ManualDiscountRow({
  label,
  amount,
  reason,
  appliedBy,
  onRemove,
}: {
  label: string;
  amount: number;
  reason: string;
  appliedBy: string;
  onRemove: () => void;
}) {
  return (
    <div className="flex justify-between items-center text-emerald-500 bg-emerald-500/10 p-3 rounded-lg">
      <div className="flex items-center gap-2 min-w-0">
        <BadgePercent className="w-4 h-4 shrink-0" />
        <div className="min-w-0">
          <div className="font-medium truncate">{label}</div>
          <div className="text-xs text-emerald-500/70 truncate">
            {reason} · {appliedBy}
          </div>
        </div>
      </div>
      <div className="flex items-center gap-3 shrink-0">
        <span className="font-bold">-฿{bahtText(amount)}</span>
        <Button
          variant="ghost"
          size="icon"
          className="h-6 w-6 text-emerald-500 hover:bg-emerald-500/20 hover:text-emerald-600"
          onClick={onRemove}
        >
          <Trash2 className="w-4 h-4" />
        </Button>
      </div>
    </div>
  );
}

function QtyRow({
  icon: Icon,
  label,
  value,
  unitPrice,
  unitNote,
  unitWarning,
  fixed,
  addBlocked,
  onChange,
}: {
  icon: LucideIcon;
  label: string;
  value: number;
  unitPrice?: number;
  /** Appended to the "฿x each" hint, e.g. "1 free" on an adult free allowance. */
  unitNote?: string;
  /** Shown in place of the "฿x each" hint when there is no price to quote. */
  unitWarning?: string;
  /** SCRUM-1203 — set by the ticket (a Golden Ticket's people): "included", no + or -. */
  fixed?: boolean;
  /**
   * Why one more cannot be added (the shelf holds no more): the + is off and
   * these words stand where the "฿x each" hint was, as the Configure panel
   * says them under a card it has shut.
   */
  addBlocked?: string;
  onChange: (next: number) => void;
}) {
  if (fixed) {
    return (
      <div className="flex items-center justify-between gap-2 min-h-[34px]" data-testid={`qty-fixed-${label}`}>
        <span className="flex items-center gap-2 text-foreground min-w-0">
          <Icon className="w-4 h-4 text-muted-foreground shrink-0" />
          <span className="truncate text-[13px] font-semibold">{label}</span>
          <span className="text-xs text-muted-foreground shrink-0">included</span>
        </span>
        <span className="w-7 text-center text-sm font-bold tabular-nums shrink-0">{value}</span>
      </div>
    );
  }
  return (
    <div className="flex items-center justify-between gap-2 min-h-[34px]">
      <span className="flex items-center gap-2 text-foreground min-w-0">
        <Icon className="w-4 h-4 text-muted-foreground shrink-0" />
        <span className="truncate text-[13px] font-semibold">{label}</span>
        {addBlocked ? (
          <span className="text-xs font-medium text-destructive shrink-0" data-testid={`qty-add-blocked-${label}`}>{addBlocked}</span>
        ) : unitPrice !== undefined ? (
          <span className="text-xs text-muted-foreground tabular-nums shrink-0">
            ฿{bahtText(unitPrice)} each{unitNote ? ` · ${unitNote}` : ''}
          </span>
        ) : unitWarning ? (
          <span className="text-xs font-medium text-amber-800 dark:text-amber-300 shrink-0">{unitWarning}</span>
        ) : null}
      </span>
      {/* SCRUM-1236 — the owner's design: round 30px steps, − outlined, + filled. */}
      <div className="flex items-center gap-0.5 shrink-0">
        <button
          type="button"
          aria-label={`Remove one ${label}`}
          disabled={value <= 0}
          onClick={() => onChange(Math.max(0, value - 1))}
          className="w-[30px] h-[30px] rounded-full border bg-card flex items-center justify-center transition-transform hover:bg-muted active:scale-90 disabled:opacity-30 disabled:pointer-events-none"
        >
          <Minus className="w-4 h-4" />
        </button>
        <span className="w-6 text-center text-sm font-bold tabular-nums">{value}</span>
        <button
          type="button"
          aria-label={`Add one ${label}`}
          disabled={Boolean(addBlocked)}
          title={addBlocked}
          onClick={() => { if (!addBlocked) onChange(value + 1); }}
          className="w-[30px] h-[30px] rounded-full bg-primary text-primary-foreground flex items-center justify-center transition-transform hover:bg-primary/90 active:scale-90 disabled:opacity-30 disabled:pointer-events-none"
        >
          <Plus className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}

/**
 * The Adults stepper, priced by the line's own per-tier adult rule
 * (`set_price` / `free_adults` / `same_as_kid`) rather than by the kid price.
 * SCRUM-226: the kid price is what this row used to show, so the staff panel
 * quoted a figure the till never charged on every package this branch sells.
 */
function AdultQtyRow({ line, onChange }: { line: CartLine; onChange: (next: number) => void }) {
  // SCRUM-1203 — a group line's "Adults pay" prices its adults at the ticket's adult price.
  const { unitPrice, note: ruleNote } = adultUnitDisplay(line.ticketType, line.tier, line.adults, undefined, line.groupAdultsPay === true);
  // SCRUM-768 — adults the ticket bundles free count in the same hint.
  const note = lineFreeNotes(line).adults ?? ruleNote;
  // The rule that charges the next adult on this line may have no price behind
  // it (SCRUM-228); "฿0 each" would read as an adult going in free.
  const priced = isAdultRulePriced(line.ticketType, line.tier, Math.max(line.adults, 1));
  return (
    <QtyRow
      icon={User}
      label="Adults"
      value={line.adults}
      unitPrice={priced ? unitPrice : undefined}
      unitNote={note}
      unitWarning="no price set"
      onChange={onChange}
    />
  );
}

/**
 * SCRUM-1048 — "Add food credit" on an ordinary ticket line: which child (when
 * the line has more than one) and how much, in the drop-off form's 50 baht
 * steps. A child who has some already opens on that amount, and adding sets it.
 */
function ExtraCreditAdder({
  line,
  credited,
  onAdd,
}: {
  line: CartLine;
  /** The amount each child on the line already has, by place. */
  credited: ReadonlyMap<number, number>;
  onAdd: (kidOrdinal: number, amountTHB: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const [kid, setKid] = useState(0);
  const [amount, setAmount] = useState(0);
  const choose = (next: number) => {
    setKid(next);
    setAmount(credited.get(next) ?? 0);
  };
  if (!open) {
    return (
      <button
        type="button"
        data-testid="extra-credit-open"
        onClick={() => {
          setOpen(true);
          choose(0);
        }}
        className="flex items-center gap-1 pt-0.5 text-xs font-medium text-muted-foreground underline-offset-4 hover:text-primary hover:underline"
      >
        <Plus className="w-3.5 h-3.5 shrink-0" />
        Add food credit
      </button>
    );
  }
  const had = credited.get(kid) ?? 0;
  return (
    <div className="mt-1 rounded-lg border bg-background/60 p-2.5 space-y-2.5" data-testid="extra-credit-adder">
      <div className="flex items-center gap-2 text-sm font-semibold">
        <Wallet className="w-4 h-4 text-primary shrink-0" />
        Extra food credit
      </div>
      {line.kids > 1 && (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Which child">
          {Array.from({ length: line.kids }, (_, i) => (
            <button
              key={i}
              type="button"
              aria-pressed={kid === i}
              data-testid={`extra-credit-kid-${i + 1}`}
              onClick={() => choose(i)}
              className={`h-8 rounded-md border px-3 text-sm font-medium transition-colors ${
                kid === i ? 'border-primary bg-primary/15 text-primary' : 'bg-background text-foreground hover:bg-muted'
              }`}
            >
              {kidLabel(i)}
            </button>
          ))}
        </div>
      )}
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm text-muted-foreground truncate">
          {line.kids > 1 ? `For ${kidLabel(kid)}` : 'Amount'}
        </span>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            aria-label="Less food credit"
            data-testid="extra-credit-less"
            disabled={amount <= 0}
            onClick={() => setAmount((a) => extraCreditAmount(a - EXTRA_CREDIT_STEP_THB))}
            className="w-8 h-8 rounded-md border bg-background flex items-center justify-center transition-transform hover:bg-muted active:scale-90 disabled:opacity-30 disabled:pointer-events-none"
          >
            <Minus className="w-4 h-4" />
          </button>
          <span className="w-16 text-center font-bold tabular-nums" data-testid="extra-credit-amount">
            ฿{bahtText(amount)}
          </span>
          <button
            type="button"
            aria-label="More food credit"
            data-testid="extra-credit-more"
            disabled={amount >= EXTRA_CREDIT_MAX_THB}
            onClick={() => setAmount((a) => extraCreditAmount(a + EXTRA_CREDIT_STEP_THB))}
            className="w-8 h-8 rounded-md bg-primary text-primary-foreground flex items-center justify-center transition-transform hover:bg-primary/90 active:scale-90 disabled:opacity-30 disabled:pointer-events-none"
          >
            <Plus className="w-4 h-4" />
          </button>
        </div>
      </div>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)}>
          Cancel
        </Button>
        <Button
          type="button"
          size="sm"
          data-testid="extra-credit-add"
          disabled={amount === had || (amount <= 0 && had <= 0)}
          onClick={() => {
            onAdd(kid, amount);
            setOpen(false);
          }}
        >
          {had > 0 ? (amount > 0 ? 'Update' : 'Remove') : 'Add'}
        </Button>
      </div>
    </div>
  );
}

/** SCRUM-1236 — what a line's × names: the remove button's spoken label. */
function lineName(line: CartLine): string {
  if (line.extraCredit) return 'Extra food credit';
  if (line.promoItem) return line.promoItem.name;
  if (line.dropOff) return line.dropOff.childName;
  return line.ticketType.name;
}

export function OrderSummary({ tier, onChangeTier, customerName, lines, activeLineId, discounts, manualDiscounts, onUpdateLine, onConfigureLine, onRemoveLine, onAddExtraCredit, onRemoveDiscount, onApplyPromoCode, promoError, onAddManualDiscount, onRemoveManualDiscount, onPay, onCancel, canPay, payBlockedReason, chargeTarget, payLabel, totals, priceNote, tierClaimRefusal, voucherLine, voucher, oneDiscountNote, column, voucherNotice, notices, belowLines, belowLinesAttention = false, appliedVoucher, heldSales }: OrderSummaryProps) {
  const [promoInput, setPromoInput] = useState('');
  // SCRUM-1213 — the "Discount or voucher" window, in the tablet till's column.
  const [discountOpen, setDiscountOpen] = useState(false);

  const applyPromoInput = () => {
    const code = promoInput.trim();
    if (!code || !onApplyPromoCode) return;
    onApplyPromoCode(code);
  };

  const { subtotal, scannedDiscounts, manualAmounts, total, taxBreakdown } =
    totals ?? ticketTotals(lines, discounts, manualDiscounts);
  const taxRows = taxRowsOf(taxBreakdown);

  // Shared nanny supervision: one row per nanny (fee charged once across the kids
  // she covers), plus a pending row for any nanny line without a nanny yet.
  const nannyGroups = computeNannyGroups(lines, resolveDropOffPricing(getDropOffPricing()));

  // A drop-off child's own extras (socks + add-ons), excluding the service fee.
  // SCRUM-768 — the branch's Regular Socks product prices the counter (฿0 when it sells none).
  const socksPrice = counterSocksPrice();
  const socksOnShelf = socksInStock(getAddOns());
  // The pairs the shelf still holds once this cart's are counted: none left, no + on a socks row.
  const socksAddBlocked = socksLeftForCart(lines, getAddOns()) <= 0 ? OUT_OF_STOCK : undefined;
  // SCRUM-768 — less the socks and add-ons the ticket bundles free.
  const dropOffExtras = (line: CartLine) => lineExtrasCharge(line, socksPrice).total;
  /** SCRUM-768 — what one add-on row on the panel charges, and its "N free" hint. */
  const addOnCharge = (line: CartLine, index: number) => {
    const charge = lineExtrasCharge(line, socksPrice).addOns[index]!;
    return { amount: charge.amount, note: charge.free > 0 ? ` · ${charge.free} free` : '' };
  };

  /**
   * WHAT THIS CART CANNOT BE SOLD AT (SCRUM-228).
   *
   * A line priced at a tier nobody set a price for totals ฿0, and every figure
   * drawn from it — the row, the line total, the amount due on the visitor's
   * screen — reads as a free ticket rather than a missing setting. So the panel
   * quotes nothing it cannot price, says which price is missing, and Pay does
   * not open until it exists.
   */
  const unpriced = unpricedCartLines(lines);
  const lineIsUnpriced = (line: CartLine) => unpricedCartLines([line]).length > 0;
  /**
   * THE SECOND WAY THIS CART HAS NO FIGURES YET (SCRUM-334).
   *
   * A drop-off child sits in the cart at `lineTotal: 0` until staff pick the
   * play length (`lib/dropoff.ts`), and while one does the platform is not
   * asked to quote at all (`unpricedDropOffLines`, `api/sales.ts`). The line's
   * own row has said "—" since that line was added; the three figures at the
   * foot did not, and they came from two different places — a subtotal summed
   * from line totals, so ฿0, beside a VAT and a total worked out from the
   * ticket the line is pointing at, so ฿45.14 and ฿690. "Subtotal ฿0 · Total
   * ฿690" is not a quote in either direction, and ฿690 is the figure staff
   * would read out to the family.
   *
   * So the foot treats it exactly as SCRUM-228's missing price: it quotes
   * nothing it cannot total. Pay was already closed in this state by the till's
   * own `canPay` (every drop-off length chosen); what changes is that the
   * disabled button stops printing a price with it.
   */
  const awaitingLength = unpricedDropOffLines(lines);
  const unquotable = unpriced.length > 0 || awaitingLength.length > 0;
  const ticketPriceText = (line: CartLine) => {
    const price = tierPriceTHB(line.ticketType, line.tier);
    return price === null ? '—' : `฿${bahtText(price)}`;
  };

  // Whole-line discounts (no component target) — shown under the line as before.
  const lineDiscountsFor = (id: string) =>
    manualDiscounts.filter(
      (md) => md.scope === 'line' && md.targetLineId === id && !md.targetComponent,
    );
  // Discounts targeting one component of a line — shown under that component row.
  const componentDiscountsFor = (id: string, key: string) =>
    manualDiscounts.filter(
      (md) =>
        md.scope === 'line' &&
        md.targetLineId === id &&
        md.targetComponent &&
        componentKey(md.targetComponent) === key,
    );
  const renderComponentDiscounts = (id: string, key: string) =>
    componentDiscountsFor(id, key).map((md) => {
      const amt = manualAmounts[md.id] ?? 0;
      if (amt <= 0) return null;
      return (
        <div key={md.id} className="mt-1.5">
          <ManualDiscountRow
            label={`${formatDiscountTarget(md)} — ${formatDiscountDetail(md)}`}
            amount={amt}
            reason={md.reason}
            appliedBy={md.appliedBy}
            onRemove={() => onRemoveManualDiscount(md.id)}
          />
        </div>
      );
    });
  const orderDiscounts = manualDiscounts.filter((md) => md.scope === 'order');
  const tierPill = (
    <span className="inline-flex items-center h-6 px-2.5 rounded-full bg-primary/15 text-primary text-[11px] font-bold uppercase tracking-[0.4px] shrink-0">
      {tier}
    </span>
  );

  const linesBlock = lines.length === 0 && !voucherLine ? (
    <div className="h-full flex flex-col items-center justify-center text-muted-foreground pt-20 [@media(max-height:760px)]:md:pt-4">
      <Ticket className="w-16 h-16 mb-4 opacity-20 [@media(max-height:760px)]:md:w-10 [@media(max-height:760px)]:md:h-10 [@media(max-height:760px)]:md:mb-2" />
      <p>No items added yet</p>
    </div>
  ) : (
    <div className="space-y-2">
      {lines.map((line) => (
        <div
          key={line.id}
          // SCRUM-1236 — the owner's design: a cream card on the white column,
          // its remove an always-visible × at the top right.
          className={`px-3 py-2.5 rounded-[12px] bg-background border group relative transition-all ${
            line.id === activeLineId ? 'border-primary ring-1 ring-primary shadow-md' : ''
          }`}
        >
          {line.extraCredit ? (
            /* SCRUM-1048 — extra food credit for one child on a ticket,
               its own line: charged with the order, loaded on that
               child's band when the sale is paid. */
            <div className="flex justify-between items-center gap-2 pr-7" data-testid="order-extra-credit">
              <div className="flex items-center gap-2 min-w-0">
                <Wallet className="w-4 h-4 text-primary shrink-0" />
                <div className="min-w-0">
                  <div className="font-semibold leading-tight truncate">Extra food credit</div>
                  <div className="text-xs text-muted-foreground truncate">
                    {kidLabel(line.extraCredit.kidOrdinal)} · {line.ticketType.name}
                  </div>
                </div>
              </div>
              <span className="font-bold text-base tabular-nums shrink-0">฿{bahtText(line.lineTotal)}</span>
            </div>
          ) : line.promoItem ? (
            /* Synthetic free-item line: shelf price is in lineTotal; the
               matching discount.value cancels it so grandTotal is unchanged.
               Showing ฿0 to staff mirrors what the customer pays. */
            <div className="flex justify-between items-center pr-7">
              <div className="flex items-center gap-2 min-w-0">
                <Gift className="w-4 h-4 text-emerald-400 shrink-0" />
                <div className="min-w-0">
                  <div className="font-semibold text-emerald-300 leading-tight truncate">
                    {line.promoItem.name}
                  </div>
                  <div className="text-xs text-emerald-400/70 font-mono">
                    {line.id.replace(/^promo-/, '')} · Free item
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="font-bold text-emerald-300">฿0</span>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 text-emerald-400 hover:bg-emerald-500/20 opacity-0 group-hover:opacity-100 transition-opacity"
                  onClick={() => onRemoveDiscount(line.id.replace(/^promo-/, ''))}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </Button>
              </div>
            </div>
          ) : line.dropOff ? (
            <>
              <div className="flex justify-between items-start mb-1.5 pr-7">
                <div className="font-bold text-sm flex items-center gap-2 min-w-0">
                  <HandHeart className="w-4 h-4 text-primary shrink-0" />
                  <span className="truncate">{line.dropOff.childName}</span>
                  {line.id === activeLineId && (
                    <span className="px-2 py-0.5 rounded-full bg-primary/20 text-primary text-[10px] font-bold uppercase tracking-wider shrink-0">
                      Editing
                    </span>
                  )}
                </div>
                {/* Nanny kids show the child's own charge (ticket + extras);
                    the shared nanny fee is its own row below. Plain drop-off
                    shows the full line (ticket + extras + one-time fee). */}
                <div className="font-bold text-sm shrink-0">
                  {!line.dropOff.lengthChosen || lineIsUnpriced(line)
                    ? '—'
                    : `฿${bahtText(line.dropOff.service === 'nanny' ? priceForTier(line.ticketType, line.tier) + dropOffExtras(line) : line.lineTotal)}`}
                </div>
              </div>
              <div className="space-y-1 mt-1 text-sm text-muted-foreground">
                {line.dropOff.lengthChosen ? (
                  <>
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-2 min-w-0">
                        <Ticket className="w-4 h-4 shrink-0" />
                        <span className="truncate">{goldenTicketLineName(line)}</span>
                      </span>
                      <span className="tabular-nums shrink-0">{ticketPriceText(line)}</span>
                    </div>
                    {line.socks > 0 && (
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-2 min-w-0">
                          <Footprints className="w-4 h-4 shrink-0" />
                          <span className="truncate">
                            Regular Socks × {line.socks}
                            {lineFreeNotes(line).socks ? ` · ${lineFreeNotes(line).socks}` : ''}
                          </span>
                        </span>
                        <span className="tabular-nums shrink-0">
                          ฿{bahtText(lineExtrasCharge(line, socksPrice).socks.amount)}
                        </span>
                      </div>
                    )}
                    {freeSocksNoneInStock(line, socksOnShelf) && (
                      <div className="flex items-center gap-2 text-amber-800 dark:text-amber-300" data-testid="free-socks-none-in-stock">
                        <Footprints className="w-4 h-4 shrink-0" />
                        <span className="truncate">{FREE_SOCKS_NONE_IN_STOCK}</span>
                      </div>
                    )}
                    {line.addOns.map((a, i) => (
                      <div key={a.id} className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-2 min-w-0">
                          <ShoppingBag className="w-4 h-4 shrink-0" />
                          <span className="truncate">
                            {a.name}
                            {a.quantity > 1 && ` × ${a.quantity}`}
                            {addOnCharge(line, i).note}
                          </span>
                        </span>
                        <span className="tabular-nums shrink-0">฿{bahtText(addOnCharge(line, i).amount)}</span>
                      </div>
                    ))}
                  </>
                ) : (
                  <div className="flex items-center gap-2 text-amber-800 dark:text-amber-300">
                    <AlertTriangle className="w-4 h-4 shrink-0" /> Choose length
                  </div>
                )}
                <div className="flex items-center justify-between gap-2">
                  {line.dropOff.service === 'nanny' ? (
                    <span className="flex items-center gap-2 min-w-0">
                      <UserCheck className="w-4 h-4 shrink-0" />
                      <span className="truncate">
                        Nanny
                        {line.dropOff.nannyName ? ` · ${line.dropOff.nannyName}` : ''}
                      </span>
                    </span>
                  ) : (
                    <>
                      <span className="flex items-center gap-2 min-w-0">
                        <HandHeart className="w-4 h-4 shrink-0" />
                        <span className="truncate">Drop-off service</span>
                      </span>
                      {line.dropOff.lengthChosen && line.dropOff.serviceFeeTHB > 0 && (
                        <span className="tabular-nums shrink-0">฿{bahtText(line.dropOff.serviceFeeTHB)}</span>
                      )}
                    </>
                  )}
                </div>
                {/* SCRUM-1021 — the child's prepaid food, its own row on the
                    order (the owner's answer of 19 November): what the family
                    chose, charged with this line and loaded on the band. */}
                {line.dropOff.lengthChosen && (line.dropOff.foodProvision?.paidTHB ?? 0) > 0 && (
                  <div className="flex items-center justify-between gap-2" data-testid="order-food-credit">
                    <span className="flex items-center gap-2 min-w-0">
                      <Wallet className="w-4 h-4 shrink-0" />
                      <span className="truncate">
                        {line.dropOff.foodProvision!.mode === 'prepaid_items' ? 'Prepaid food' : 'Extra food credit'}
                      </span>
                    </span>
                    <span className="tabular-nums shrink-0">฿{bahtText(line.dropOff.foodProvision!.paidTHB)}</span>
                  </div>
                )}
                {line.dropOff.service === 'nanny' && !line.dropOff.nannyId && (
                  <div className="flex items-center gap-2 text-amber-800 dark:text-amber-300">
                    <AlertTriangle className="w-4 h-4 shrink-0" /> Assign a nanny
                  </div>
                )}
              </div>
              {onConfigureLine && (
                <Button
                  variant="outline"
                  size="sm"
                  className="mt-2 w-full gap-2"
                  onClick={() => onConfigureLine(line.id)}
                >
                  <Pencil className="w-3.5 h-3.5" />
                  Configure
                </Button>
              )}
            </>
          ) : (
            <>
          <div className="flex justify-between items-start gap-2 pr-7">
            <div className="font-bold text-sm flex items-center gap-2 min-w-0">
              <span className="truncate">{line.ticketType.name}</span>
              {line.id === activeLineId && (
                <span className="px-2 py-0.5 rounded-full bg-primary/20 text-primary text-[10px] font-bold uppercase tracking-wider shrink-0">
                  Editing
                </span>
              )}
            </div>
            <div className="font-bold text-sm shrink-0">
              {lineIsUnpriced(line) ? '—' : `฿${bahtText(line.lineTotal)}`}
            </div>
          </div>
          <div className="mt-0.5">
            <QtyRow
              icon={Baby}
              label="Kids"
              value={line.kids}
              unitPrice={tierPriceTHB(line.ticketType, line.tier) ?? undefined}
              unitNote={lineFreeNotes(line).kids}
              unitWarning="no price set"
              fixed={isGoldenLine(line)}
              onChange={(v) => onUpdateLine(line.id, { kids: v })}
            />
            {renderComponentDiscounts(line.id, 'kids')}
            {/* SCRUM-1203 — a Golden Ticket is one child with one adult, or one child: its people are fixed. */}
            {isGoldenLine(line) ? (
              line.adults > 0 && <QtyRow icon={User} label="Adults" value={line.adults} fixed onChange={() => {}} />
            ) : (
            <AdultQtyRow
              line={line}
              onChange={(v) => onUpdateLine(line.id, { adults: v })}
            />
            )}
            {renderComponentDiscounts(line.id, 'adults')}
            <QtyRow
              icon={Footprints}
              label="Regular Socks"
              value={line.socks}
              unitPrice={socksPrice}
              unitNote={lineFreeNotes(line).socks}
              addBlocked={socksAddBlocked}
              onChange={(v) => onUpdateLine(line.id, { socks: v })}
            />
            {freeSocksNoneInStock(line, socksOnShelf) && (
              <div className="text-xs font-medium text-amber-800 dark:text-amber-300" data-testid="free-socks-none-in-stock">
                {FREE_SOCKS_NONE_IN_STOCK}
              </div>
            )}
            {renderComponentDiscounts(line.id, 'socks')}
            {line.addOns.length > 0 && (
              <div className="pt-1 space-y-1 text-sm text-muted-foreground">
                {line.addOns.map((a, i) => (
                  <div key={a.id}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-2 min-w-0">
                        <ShoppingBag className="w-4 h-4 shrink-0" />
                        <span className="truncate">
                          {a.name}
                          {a.quantity > 1 && ` × ${a.quantity}`}
                          {addOnCharge(line, i).note}
                        </span>
                      </span>
                      <span className="tabular-nums shrink-0">฿{bahtText(addOnCharge(line, i).amount)}</span>
                    </div>
                    {renderComponentDiscounts(line.id, `addon:${a.id}`)}
                  </div>
                ))}
              </div>
            )}
            {onAddExtraCredit && takesExtraCredit(line) && (
              <ExtraCreditAdder
                // A fresh adder when the line's children change.
                key={`${line.id}:${line.kids}`}
                line={line}
                credited={
                  new Map(
                    extraCreditsOf(lines, line.id).map((c) => [c.extraCredit!.kidOrdinal, c.extraCredit!.amountTHB]),
                  )
                }
                onAdd={(kidOrdinal, amountTHB) => onAddExtraCredit(line.id, kidOrdinal, amountTHB)}
              />
            )}
          </div>
            </>
          )}
          {lineDiscountsFor(line.id).map((md) => {
            const amt = manualAmounts[md.id] ?? 0;
            if (amt <= 0) return null;
            return (
              <div key={md.id} className="mt-3">
                <ManualDiscountRow
                  label={formatDiscountDetail(md)}
                  amount={amt}
                  reason={md.reason}
                  appliedBy={md.appliedBy}
                  onRemove={() => onRemoveManualDiscount(md.id)}
                />
              </div>
            );
          })}
          <Button
            variant="ghost"
            size="icon"
            aria-label={`Remove ${lineName(line)}`}
            className="absolute top-2 right-2 h-6 w-6 rounded-md text-muted-foreground/70 hover:bg-destructive/10 hover:text-destructive"
            onClick={() => onRemoveLine(line.id)}
          >
            <X className="w-3.5 h-3.5" />
          </Button>
        </div>
      ))}

      {voucherLine}

      {nannyGroups.length > 0 && (
        <div className="mt-2 pt-3 border-t space-y-2">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            <UserCheck className="w-4 h-4" /> Nanny supervision
          </div>
          {nannyGroups.map((g) => (
            <div
              key={g.key}
              className="flex justify-between items-start gap-2 text-sm bg-card border rounded-lg p-3"
            >
              <div className="min-w-0">
                {g.assigned ? (
                  <>
                    <div className="font-semibold text-foreground truncate">
                      Nanny · {g.nannyName}
                    </div>
                    <div className="text-xs text-muted-foreground truncate">
                      {g.childNames.length > 1
                        ? `Covers ${g.childNames.join(', ')} · ${g.hours}h`
                        : `${g.childNames[0]} · ${g.hours}h`}
                    </div>
                  </>
                ) : (
                  <div className="font-semibold text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    Nanny — assign for {g.childNames[0]}
                  </div>
                )}
              </div>
              <div className="font-bold shrink-0 tabular-nums">฿{bahtText(g.fee)}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );

  // SCRUM-1213 — in the column the window closes first, so the manual discount
  // window opens on the till rather than over this one.
  const addManualDiscount = column
    ? () => {
        setDiscountOpen(false);
        onAddManualDiscount();
      }
    : onAddManualDiscount;

  const discountControls = (
    <>
      {/* Applied percent / fixed promo code badges (one row per code — codes
          stack only when every applied code is marked stackable).
          free_item promos are rendered as a cart-area line above (฿0 item),
          not here, because they are item grants, not bill deductions. */}
      {scannedDiscounts
        .filter((sd) => sd.type !== 'free_item')
        .map((sd) => (
          <div key={sd.code} className="flex justify-between items-center text-emerald-500 bg-emerald-500/10 p-3 rounded-lg">
            <div className="flex items-center gap-2">
              <Tag className="w-4 h-4" />
              <div>
                <div className="font-medium leading-tight">{sd.label}</div>
                <div className="text-xs text-emerald-500/70 font-mono">{sd.code}</div>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <span className="font-bold whitespace-nowrap">-฿{bahtText(sd.amount)}</span>
              <Button variant="ghost" size="icon" className="h-6 w-6 text-emerald-500 hover:bg-emerald-500/20 hover:text-emerald-600" onClick={() => onRemoveDiscount(sd.code)}>
                <Trash2 className="w-4 h-4" />
              </Button>
            </div>
          </div>
        ))}

      {/* Promo code entry — always available so additional stackable codes can
          be added; non-stackable combinations are rejected on apply. */}
      {onApplyPromoCode && (
        <div className="space-y-1.5">
          <div className="flex gap-2">
            <input
              type="text"
              value={promoInput}
              onChange={(e) => setPromoInput(e.target.value.toUpperCase())}
              onKeyDown={(e) => {
                if (e.key === 'Enter') applyPromoInput();
              }}
              placeholder="Promo code…"
              className="flex-1 h-9 rounded-xl border border-foreground/10 bg-black/20 px-3 text-sm font-mono uppercase tracking-wide placeholder:normal-case placeholder:tracking-normal text-foreground placeholder:text-foreground/30 focus:outline-none focus:ring-2 focus:ring-primary/50 transition-colors disabled:opacity-50"
              disabled={lines.length === 0 || !!oneDiscountNote}
            />
            <Button
              size="sm"
              variant="outline"
              className="h-9 px-3 shrink-0"
              disabled={!promoInput.trim() || lines.length === 0 || !!oneDiscountNote}
              onClick={applyPromoInput}
            >
              Apply
            </Button>
          </div>
          {promoError && (
            <p className="text-xs text-rose-400 px-1">{promoError}</p>
          )}
        </div>
      )}
      {/* SCRUM-1205 — one discount per order: which one this order has. */}
      {oneDiscountNote && (
        <p className="text-xs text-foreground/60 px-1" data-testid="one-discount-note">{oneDiscountNote}</p>
      )}

      {voucher}
      {/* SCRUM-1213 — in the column's window, the voucher's refusal stands under the voucher entry, where it stood. */}
      {column && discountOpen && voucherNotice}

      {orderDiscounts.map((md) => {
        const amt = manualAmounts[md.id] ?? 0;
        if (amt <= 0) return null;
        return (
          <ManualDiscountRow
            key={md.id}
            label={`${formatDiscountTarget(md)} · ${formatDiscountDetail(md)}`}
            amount={amt}
            reason={md.reason}
            appliedBy={md.appliedBy}
            onRemove={() => onRemoveManualDiscount(md.id)}
          />
        );
      })}

      <Button
        variant="outline"
        className="w-full gap-2 border-dashed"
        onClick={addManualDiscount}
        disabled={lines.length === 0 || !!oneDiscountNote}
      >
        <BadgePercent className="w-4 h-4" />
        Add manual discount
      </Button>
    </>
  );

  const tierRefusalBox = tierClaimRefusal && (
    <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-amber-800 dark:text-amber-300">
      <div className="flex items-center gap-2 font-semibold text-sm">
        <AlertTriangle className="w-4 h-4 shrink-0" />
        The discounted rate has gone
      </div>
      <p className="mt-1.5 text-xs">{tierClaimRefusal}</p>
    </div>
  );

  const unpricedBox = unpriced.length > 0 && (
    <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-amber-800 dark:text-amber-300">
      <div className="flex items-center gap-2 font-semibold text-sm">
        <AlertTriangle className="w-4 h-4 shrink-0" />
        This tier has no price
      </div>
      <ul className="mt-1.5 space-y-1 text-xs">
        {unpriced.map((u) => (
          <li key={`${u.ticketName}-${u.tier}-${u.what}`}>{unpricedLineReason(u)}</li>
        ))}
      </ul>
    </div>
  );

  const payText = payLabel ?? (unquotable ? 'Pay —' : `Pay ฿${bahtText(total)}`);

  /*
   * SCRUM-1236 — the tablet till's column draws the foot as the owner's
   * design does: a small subtotal and tax, the Total large in the till's
   * colour, then Cancel and Pay at 56px (48px on a small screen, `--btn`),
   * Pay twice as wide with an arrow.
   * The phone till and a party's tickets keep the foot as it was.
   */
  const totalsAndButtons = column ? (
    <>
      <div className="flex flex-col">
        <div className="flex items-center justify-between min-h-6 text-[13px]">
          <span className="text-muted-foreground">Subtotal</span>
          <span className="font-semibold tabular-nums">{unquotable ? '—' : `฿${bahtText(subtotal)}`}</span>
        </div>
        {!unquotable &&
          taxRows.map((row) => (
            <div key={row.key} className="flex items-center justify-between min-h-[22px] text-xs text-muted-foreground">
              <span>{row.label}</span>
              <span className="tabular-nums">฿{bahtText(row.amount)}</span>
            </div>
          ))}
        <div className="flex items-center justify-between min-h-[38px]">
          <span className="text-xl font-bold">Total</span>
          <span className="text-2xl font-extrabold text-primary tabular-nums">{unquotable ? '—' : `฿${bahtText(total)}`}</span>
        </div>
        {priceNote && <div className="space-y-1.5 pt-1">{priceNote}</div>}
      </div>

      <div className="grid grid-cols-3 gap-2.5">
        <Button variant="outline" className="col-span-1 h-(--btn) rounded-[14px] compact:rounded-[12px] bg-card text-[15px] font-semibold" onClick={onCancel}>
          Cancel
        </Button>
        <Button
          className="col-span-2 h-(--btn) rounded-[14px] compact:rounded-[12px] gap-2 text-base font-bold"
          onClick={onPay}
          disabled={!canPay || unquotable}
          title={payBlockedReason ?? undefined}
        >
          {/* A disabled button still reads as a quote: see the phone's foot below. */}
          {payText}
          <ArrowRight className="w-[18px] h-[18px]" />
        </Button>
      </div>
    </>
  ) : (
    <>
      <div className="space-y-2 text-lg">
        {/* The figures at the foot of the panel, dashed while the cart cannot
            be totalled (SCRUM-316, widened by SCRUM-334). The rows above have
            said "—" since SCRUM-228 and the visitor's half since SCRUM-312,
            but these three still printed the ฿0 that `priceForTier`
            substitutes for a missing price — so the person taking the money
            read "Subtotal ฿0 · Total ฿0 · Pay ฿0" directly beneath "This tier
            has no price", and the one figure that looks like an instruction
            said the family owed nothing. The tax rows go with them: they are
            worked out from that same subtotal, so they would state the VAT of
            an order that has no amount. */}
        <div className="flex justify-between text-muted-foreground">
          <span>Subtotal</span>
          <span>{unquotable ? '—' : `฿${bahtText(subtotal)}`}</span>
        </div>
        {!unquotable &&
          taxRows.map((row) => (
            <div key={row.key} className="flex justify-between text-muted-foreground text-sm">
              <span>{row.label}</span>
              <span className="tabular-nums">฿{bahtText(row.amount)}</span>
            </div>
          ))}
        <Separator />
        <div className="flex justify-between font-bold text-2xl pt-2">
          <span>Total</span>
          <span className="text-primary">{unquotable ? '—' : `฿${bahtText(total)}`}</span>
        </div>
        {priceNote}
      </div>

      <div className="grid grid-cols-3 gap-3 pt-2">
        <Button variant="outline" size="lg" className="col-span-1" onClick={onCancel}>
          Cancel
        </Button>
        <Button 
          size="lg" 
          className="col-span-2 text-xl font-bold h-14" 
          onClick={onPay}
          disabled={!canPay || unquotable}
          title={payBlockedReason ?? undefined}
        >
          {/* A disabled button still reads as a quote. "Pay ฿0" on a cart
              nobody has priced — or "Pay ฿690" on one whose subtotal says ฿0
              — is the one figure staff would repeat out loud to the family in
              front of them. */}
          {payText}
        </Button>
      </div>
    </>
  );

  /*
   * SCRUM-1213 — THE TABLET TILL'S COLUMN, top to bottom: the title with its
   * fold button; the member line (the rate and the customer); the lines, the
   * only part that scrolls; one "Discount or voucher" button and any refusal
   * waiting; the totals with Cancel and Pay, which never move. Folded, the
   * column is the rail: the number of items, the total and this panel's Pay.
   */
  if (column) {
    const applied: AppliedDiscount[] = [
      ...scannedDiscounts.map((sd) => ({
        key: `code:${sd.code}`,
        label: `Promo code ${sd.code}`,
        amount: sd.type === 'free_item' ? 'Free item' : `-฿${bahtText(sd.amount)}`,
        onRemove: () => onRemoveDiscount(sd.code),
      })),
      ...(appliedVoucher ? [appliedVoucher] : []),
      ...manualDiscounts.map((md) => {
        const amt = manualAmounts[md.id] ?? 0;
        return {
          key: `manual:${md.id}`,
          label: `Manual discount (${formatDiscountDetail(md)})`,
          amount: amt > 0 ? `-฿${bahtText(amt)}` : null,
          onRemove: () => onRemoveManualDiscount(md.id),
        };
      }),
    ];

    if (column.folded) {
      return (
        <OrderRail
          count={lines.length + (voucherLine ? 1 : 0)}
          total={unquotable ? '—' : `฿${bahtText(total)}`}
          payLabel={payText}
          payDisabled={!canPay || unquotable}
          payTitle={payBlockedReason ?? null}
          onPay={onPay}
          held={payBlockedReason ? { words: 'Pay held', reason: payBlockedReason } : null}
          attention={Boolean(voucherNotice || notices || tierClaimRefusal || unpriced.length > 0 || belowLinesAttention)}
          onOpen={() => column.onFold(false)}
          {...(heldSales ? { extra: <HeldSalesButton rail held={heldSales.held} onOpen={heldSales.onOpen} /> } : {})}
        />
      );
    }

    return (
      <div className="h-full flex flex-col">
        {/* SCRUM-1236 — the title at the owner's design size, with Held sales
            beside it as the design draws it, then the panel's fold. */}
        <div className="flex items-center justify-between gap-2 mb-2 shrink-0">
          <h2 className="text-xl font-bold shrink-0 compact:text-lg">Current Order</h2>
          <div className="flex items-center justify-end gap-1.5 min-w-0">
            {heldSales && <HeldSalesButton compact held={heldSales.held} onOpen={heldSales.onOpen} />}
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="h-9 w-9 shrink-0 rounded-[10px] bg-card"
              aria-label="Fold the order panel"
              aria-expanded
              data-testid="order-fold"
              onClick={() => column.onFold(true)}
            >
              <ChevronRight className="w-5 h-5" />
            </Button>
          </div>
        </div>

        {chargeTarget && (
          <div className="flex items-center gap-2 mb-3 rounded-lg bg-primary/15 border border-primary/30 px-3 py-2 text-primary">
            <PartyPopper className="w-4 h-4 shrink-0" />
            <span className="font-semibold text-sm truncate">
              Charging to {chargeTarget.partyTitle}
              {chargeTarget.childName ? ` · ${chargeTarget.childName}` : ''}
            </span>
          </div>
        )}

        {(tier || customerName) && (
          <div className="flex items-center justify-between gap-2 mb-2 min-h-8 min-w-0 shrink-0" data-testid="order-member-line">
            <span className="flex items-center gap-2 min-w-0">
              {tier && tierPill}
              {customerName && (
                <span className="flex items-center gap-1 min-w-0 text-[13px] font-semibold text-foreground">
                  <User className="w-3.5 h-3.5 text-primary shrink-0" />
                  <span className="truncate">{customerName}</span>
                </span>
              )}
            </span>
            {/* SCRUM-1236 — the design's small "Change" button at the line's end. */}
            {tier && onChangeTier && (
              <button
                type="button"
                data-testid="order-change-tier"
                onClick={onChangeTier}
                className="h-[26px] px-2 rounded-md border bg-background text-[11px] font-semibold text-primary capitalize shrink-0 hover:bg-primary/5"
              >
                change
              </button>
            )}
          </div>
        )}

        <div className="flex-1 min-h-0 overflow-y-auto -mx-5 px-5 pt-1 pb-1 compact:-mx-3.5 compact:px-3.5" data-testid="order-scroll">
          {linesBlock}
          {belowLines && <div className="mt-3">{belowLines}</div>}
        </div>

        <div className="mt-2 space-y-2 shrink-0">
          <DiscountOrVoucherButton applied={applied} onOpen={() => setDiscountOpen(true)} />
          {!discountOpen && voucherNotice}
          {notices}
          {tierRefusalBox}
          {unpricedBox}
        </div>

        <div className="mt-2 pt-1.5 space-y-2.5 border-t shrink-0">
          {totalsAndButtons}
        </div>

        <DiscountOrVoucherWindow open={discountOpen} onOpenChange={setDiscountOpen}>
          <div className="space-y-3">{discountControls}</div>
        </DiscountOrVoucherWindow>
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col">
      <div className="flex items-center justify-between mb-2">
        <h2 className="text-2xl font-bold">Current Order</h2>
        {tier && !onChangeTier && tierPill}
        {tier && onChangeTier && (
          <div className="flex items-center gap-2 shrink-0">
            {tierPill}
            <button
              type="button"
              data-testid="order-change-tier"
              onClick={onChangeTier}
              className="text-sm font-semibold text-primary underline-offset-4 hover:underline"
            >
              change
            </button>
          </div>
        )}
      </div>

      {heldSales && (
        <div className="mb-3">
          <HeldSalesButton held={heldSales.held} onOpen={heldSales.onOpen} />
        </div>
      )}

      {chargeTarget && (
        <div className="flex items-center gap-2 mb-3 rounded-lg bg-primary/15 border border-primary/30 px-3 py-2 text-primary">
          <PartyPopper className="w-4 h-4 shrink-0" />
          <span className="font-semibold text-sm truncate">
            Charging to {chargeTarget.partyTitle}
            {chargeTarget.childName ? ` · ${chargeTarget.childName}` : ''}
          </span>
        </div>
      )}

      {customerName && (
        <div className="flex items-center gap-2 mb-3 text-sm">
          <User className="w-4 h-4 text-primary shrink-0" />
          <span className="font-semibold text-foreground truncate">{customerName}</span>
        </div>
      )}

      {/* `min-h-28`: the list is the only part of this column allowed to shrink,
          so on a short screen the block below (promo, voucher, notices, totals,
          Pay) squeezed it to nothing and then overflowed the column itself.
          With a floor the list stays readable and the column's own scroll
          (the till's panel wrapper) takes the rest.
          On an iPad held sideways (768 to 1279 wide) the lines and the codes
          under them scroll together in their own part, and the totals with
          Cancel and Pay stay at the panel's foot. From 1280, and on a phone,
          the part is `display: contents`: the panel is drawn as before. */}
      <div className="contents md:max-xl:flex md:max-xl:flex-col md:max-xl:flex-1 md:max-xl:min-h-0 md:max-xl:overflow-y-auto md:max-xl:-mx-6 md:max-xl:px-6" data-testid="order-scroll">
      <ScrollArea className="flex-1 min-h-28 -mx-6 px-6 md:max-xl:shrink-0 md:max-xl:basis-auto">
        {linesBlock}
      </ScrollArea>

      <div className="mt-4 space-y-3 pt-4 border-t">
        {discountControls}

        {tierRefusalBox}

        {unpricedBox}
      </div>
      </div>

      {/* The panel's foot: the totals, Cancel and Pay (`mt-3`: the gap the
          rows above kept to them). */}
      <div className="mt-3 space-y-3 md:max-xl:shrink-0">
        {totalsAndButtons}
      </div>
    </div>
  );
}

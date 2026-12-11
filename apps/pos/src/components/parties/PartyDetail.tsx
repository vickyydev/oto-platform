import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  PARTY_BOOKING_LABEL_WORDS,
  PARTY_DEPOSIT_CARRY,
  PARTY_DEPOSIT_EDIT_PERMISSION,
  PARTY_DEPOSIT_RULE_QUESTION,
  PARTY_DEPOSIT_RULE_WORDS,
  newId,
  type PartyKitchenChange,
  type PartyKitchenChoicesAnswer,
} from '@oto/shared';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ScrollArea } from '@/components/ui/scroll-area';
import { PartyBooking, PartyPaymentMethod } from '@/types';
import {
  computePartyOutstanding,
  partyExtraChargesTotal,
  partyLineItemsTotal,
  PARTY_STATUS_LABELS,
} from '@/lib/party';
import {
  PARTY_CANNOT_SETTLE_YET,
  PARTY_DEPOSIT_NEEDS_PRICE,
  PARTY_NO_PRICE_YET,
  partyBillNoQuote,
  partyBillShown,
  partyBillUnpriced,
  partySettledBill,
  partySettlementLine,
  partySettlementRefundLine,
  partySettlementRefundNotes,
  plannedQuoteOf,
  usePartySettlementSale,
  usePlannedSettleQuote,
} from '@/lib/partySettlementBill';
import { useOperator } from '@/auth/OperatorContext';
import { useStation } from '@/station/StationContext';
import { apiBranchIdForSlug } from '@/api/catalogBridge';
import {
  PARTY_CHARGE_NOT_CONFIRMED,
  PARTY_DEPOSIT_NOT_CONFIRMED,
  PARTY_PAYMENT_NOT_CONFIRMED,
  cancelPartyOnPlatform,
  cancelSettlementOnPlatform,
  chargePartyOnPlatform,
  editPartyKitchenOnPlatform,
  partyChargeConfirmationOf,
  partyChargePress,
  partyDepositPress,
  partyEditOf,
  partyPaymentConfirmationOf,
  partyPaymentPress,
  partyWriteBlocker,
  payPartyOnPlatform,
  printPartyDepositSlipAgain,
  readPartyKitchenChoicesOnPlatform,
  takePartyDepositOnPlatform,
  updatePartyOnPlatform,
  type PartyChargeConfirmation,
  type PartyChargeLine,
  type PartyPaymentConfirmation,
  type PartySlip,
  type PartyTenderPress,
  type PartyWriteIds,
  type PartyWriteOutcome,
} from '@/api/parties';
import { toast } from '@/hooks/use-toast';
import { usePartyPlanReadState } from '@/hooks/usePartyPlanRead';
import { partyAdultsFoodOf, partyBarLineLabel, partyCakeLabel, partyCakeOf, partyMenuLineLabel } from '@/lib/partyKitchen';
import { kitchenReadAgainSaid } from '@/lib/partyKitchenEdit';
import { partyProgrammeLinesOf, partyProgrammeWords } from '@/lib/partyProgramme';
import { PartyBalanceModal } from './PartyBalanceModal';
import { PartyDepositModal, type PartyDepositConfirmation } from './PartyDepositModal';
import { useTenderDisplay } from '@/lib/tenderDisplay';
import { PartyFnbModal } from './PartyFnbModal';
import { CustomPartyLinesSummary, CustomPartyLinesWindow } from './CustomPartyLinesWindow';
import { PartyGuestOrders } from './PartyGuestOrders';
import { PartyTicketModal } from './PartyTicketModal';
import { PartySettleModal } from './PartySettleModal';
import { PartyEditForm, type PartyEditPatch } from './PartyEditForm';
import { PartySlipsCard } from './PartySlipsCard';
import { BookingConfirmationCard } from './booking/BookingConfirmationCard';
import { PARTY_ACTION, PARTY_ACTIONS_ROW, PARTY_CARD, PARTY_MAIN_ACTION } from './partyLayout';
import { MessagingPanel, type MessagingContext } from '@/components/shared/MessagingPanel';
import {
  ArrowLeft,
  Ban,
  Pencil,
  Wallet,
  GlassWater,
  Ticket,
  CalendarDays,
  Clock,
  MapPin,
  Users,
  Cake,
  UtensilsCrossed,
  Phone,
  ListChecks,
  Sparkles,
  Mic2,
  ReceiptText,
  MessageCircle,
  CheckCircle2,
  PiggyBank,
  Printer,
  ListPlus,
  Loader2,
} from 'lucide-react';
import { paymentMethodLabel, paymentMethodIcon, paymentMethodKind } from '@/lib/payments';
import { bahtText, satangText } from '@/lib/bahtText';
import { PartyArrivals } from './PartyArrivals';
import { PartyTabAfterRefund } from './PartyTabAfterRefund';
import {
  PartyCancelBookingDialog,
  PartyCancellationCard,
  partyCancelApprovalLabel,
  type PartyCancelPress,
} from './PartyCancelBooking';
import { ApprovalRequestDialog } from '@/components/approvals/ApprovalRequestDialog';

interface PartyDetailProps {
  party: PartyBooking;
  surface: 'till' | 'fnb';
  onBack: () => void;
  onChanged: () => void;
  /** SCRUM-1200 — "Take deposit now" after a booking: open the deposit window once it can be taken. */
  startWithDeposit?: boolean;
  /** Told once the deposit window was opened for `startWithDeposit`. */
  onDepositStarted?: () => void;
}

/** SCRUM-1200 — the derived booking label: amber while no deposit is paid. */
const BOOKING_LABEL_STYLE = {
  pending_deposit: 'bg-amber-500/15 text-amber-500',
  confirmed: 'bg-emerald-500/15 text-emerald-500',
} as const;

const STATUS_STYLE: Record<PartyBooking['status'], string> = {
  upcoming: 'bg-sky-500/15 text-sky-400',
  in_progress: 'bg-emerald-500/15 text-emerald-400',
  completed: 'bg-muted text-muted-foreground',
  cancelled: 'bg-destructive/15 text-destructive',
};

const fmtDate = (iso: string) =>
  new Date(iso + 'T00:00:00').toLocaleDateString('en-GB', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });

const fmtTimestamp = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });

function SectionCard({
  icon: Icon,
  title,
  children,
}: {
  icon: typeof Wallet;
  title: string;
  children: ReactNode;
}) {
  return (
    <Card className={PARTY_CARD}>
      <div className="flex items-center gap-2 mb-2.5 text-sm font-bold">
        <Icon className="w-4 h-4 text-primary" />
        {title}
      </div>
      {children}
    </Card>
  );
}

/**
 * SCRUM-1236 — a row of a party card as the design page draws it: 13px, the
 * label muted at the left, the value at the right, at least 24px tall. The
 * row's icon is the design's to leave out; the words are the till's.
 */
function InfoRow({ label, value }: { icon?: typeof Wallet; label: string; value: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2 min-h-6 py-0.5 text-[13px]">
      <span className="text-muted-foreground min-w-0">{label}</span>
      <span className="text-right font-semibold min-w-0">{value}</span>
    </div>
  );
}

/** SCRUM-1200 — what a cancelled party's page says in place of Take balance. */
const PARTY_CANCELLED_NOTE = 'This party is cancelled, so no balance is taken and it is not settled. Its deposits stay listed as paid.';

/** S2-20 E4 — the party writes a till keeps ids for; SCRUM-907 the kitchen plan's; SCRUM-1100 a deposit's. */
type WriteKey = 'payment' | 'fnb' | 'ticket' | 'edit' | 'kitchen' | 'deposit' | 'cancel';

/** "a", "a and b", "a, b and c" — for naming what the OTO App keeps. */
const listOf = (items: string[]) =>
  items.length <= 1 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;

export function PartyDetail({ party: shown, surface, onBack, onChanged, startWithDeposit, onDepositStarted }: PartyDetailProps) {
  const { operator, locked: operatorLocked, can } = useOperator();
  const { station } = useStation();
  const linkedDisplay = useTenderDisplay(station?.stationId ?? null, !operatorLocked);
  // S2-20 E4 — the party as the platform last answered a write with it, until
  // the host's re-read of the day brings the same party back.
  const [fresh, setFresh] = useState<PartyBooking | null>(null);
  useEffect(() => setFresh(null), [shown]);
  const party = fresh ?? shown;
  const [showBalance, setShowBalance] = useState(false);
  // SCRUM-1100 (H1) — "Take a deposit", before the party is settled.
  const [showDeposit, setShowDeposit] = useState(false);
  const [showFnb, setShowFnb] = useState(false);
  // SCRUM-1200 — "Change lines" on a Custom Party, until its bill is settled.
  const [showCustomLines, setShowCustomLines] = useState(false);
  const [showTickets, setShowTickets] = useState(false);
  const [showMessage, setShowMessage] = useState(false);
  const [editing, setEditingNow] = useState(false);
  // SCRUM-804 — the plan the OTO App published for this party, and the Settle form.
  const [planNonce, setPlanNonce] = useState(0);
  const [showSettle, setShowSettle] = useState(false);
  // SCRUM-876 — Cancel settlement: the reason being typed, and whether the void is out.
  const [cancelling, setCancelling] = useState<{ reason: string; busy: boolean } | null>(null);
  // SCRUM-1200 — Cancel booking: the window, whether the press is out, and why it was refused.
  const [cancelBooking, setCancelBooking] = useState<{ busy: boolean; error: string | null } | null>(null);
  // SCRUM-1200 — staff without the permission: the amount proposed, asked of a manager; and the approval once given.
  const [cancelAsk, setCancelAsk] = useState<PartyCancelPress | null>(null);
  const [cancelApproved, setCancelApproved] = useState<{ press: string; id: string } | null>(null);

  const messageCtx: MessagingContext = {
    kind: 'party', branchId: apiBranchIdForSlug(party.branchId), recordId: party.id, name: party.parentName,
  };

  // SCRUM-906 — read on opening, and again on focus and every minute while the page is open,
  // held still while a settlement or an edit is in progress.
  // SCRUM-936 — the one read feeds the kitchen sections and the bill: undefined
  // until it answers, null when it answered with nothing.
  const planRead = usePartyPlanReadState(party, { paused: showSettle || editing, nonce: planNonce, stationId: station?.stationId ?? null });
  // SCRUM-967 — the read the BEO moved past (a kitchen write landed, or the OTO App said "read the
  // party again"), set by `markPlanStale`: while it is still the page's read, nothing is priced on it.
  const [planBehind, setPlanBehind] = useState<{ read: typeof planRead } | null>(null);
  const planIsBehind = planBehind !== null && planBehind.read === planRead;
  const plan = planRead?.plan ?? null;
  // SCRUM-906 — the whole kitchen plan, with or without a package; a platform before it gives the plan's own.
  const kitchenPlan = planRead?.kitchenPlan ?? plan;
  // SCRUM-1100 (H3, R7) — the programme rows the BEO's view publishes, where the Activities box was.
  const programme = partyProgrammeLinesOf(planRead?.programme);
  const settlement = party.settlement ?? null;
  const settlementLine = partySettlementLine(settlement);

  const outstanding = computePartyOutstanding(party);
  const extras = partyExtraChargesTotal(party);
  const lineItemsTotal = partyLineItemsTotal(party);
  // SCRUM-916 — the bill as shown: an open settlement's own total, deposit
  // and balance beside the tab's, never "Fully paid" while it is owed.
  // SCRUM-936 — before a settlement, the package the plan owes, priced by
  // the platform as Settle party will price it.
  // A party the platform settles on its tab (walk-ups, money taken there)
  // reads the tab's bill, and Take balance takes it there.
  // SCRUM-967 — a plan read the BEO has moved past is priced as one still being read: the bill
  // and Take balance wait for the newer read, so the button never names a figure Settle party
  // (which prices the BEO it reads itself) would not take.
  const plannedQuote = usePlannedSettleQuote(party, planIsBehind ? undefined : planRead, station?.stationId ?? null);
  const planned = plannedQuoteOf(party, plannedQuote);
  // Its package owed but not priced yet: a dash, never "Fully paid".
  const unpriced = partyBillUnpriced(party, plannedQuote);
  // SCRUM-1139 — the platform gives no price for it (no package, or a guest the package does not
  // price): "No price yet" and the platform's reason, never ฿0, green or "Fully paid".
  const noQuote = partyBillNoQuote(party, plannedQuote);
  const dashed = unpriced !== null || noQuote !== null;
  const bill = partyBillShown(party, planned);
  const takesSettlement = bill.settlementOwed > 0;
  // SCRUM-967 — the plan moved (a kitchen change) and its price is being read
  // again: Take balance waits for the new figure, never pressed at the old one.
  const requoting = plannedQuote.state === 'reading' && plan !== null;
  // SCRUM-1200 — the bill is on its way from the platform: the page says so, never a bare dash.
  const readingBill = plannedQuote.state === 'reading' && (unpriced !== null || requoting);
  const READING_BILL = 'Reading the bill…';
  // SCRUM-1139 — a settled party's own figures, from its sale (the tab's bill, which Take balance
  // takes, zeroes the package and the deposit); a refunded settlement's refund and kept deposit.
  const settlementSale = usePartySettlementSale(settlement);
  const settledBill = partySettledBill(party, settlementSale);
  const refundedLine = partySettlementRefundLine(settlement);
  const refundNotes = partySettlementRefundNotes(settlement, settlementSale);

  /**
   * S2-20 E4 — THE PARTY TAB IS THE PLATFORM'S. What the till can know is
   * asked before a modal opens (no settlement screen thanks a guest for a
   * payment nothing recorded): a till not linked to the platform, one with no
   * connection, and — for money — a device that is not a till.
   */
  const blockerOf = (needsStation = false) =>
    partyWriteBlocker({ branchSlug: party.branchId, stationId: station?.stationId, needsStation });
  const openUnlessBlocked = (open: () => void, needsStation = false) => {
    const blocked = blockerOf(needsStation);
    if (blocked) toast(blocked);
    else open();
  };

  /**
   * The ids of each write, minted when it is first sent and kept for a retry
   * of the same press — so a press whose answer was lost is one charge, one
   * payment, one edit. A definite answer, either way, clears them. A payment
   * names its press (amount, tender, the balance shown), and a charge its
   * order (the party, the lines, the total): another press is another write,
   * under ids of its own.
   */
  const ids = useRef<Partial<Record<WriteKey, { ids: PartyWriteIds; press: string }>>>({});
  const idsFor = (key: WriteKey, press = ''): PartyWriteIds => {
    const held = ids.current[key];
    if (held && held.press === press) return held.ids;
    const minted = { ids: { id: newId(), actionId: newId() }, press };
    ids.current[key] = minted;
    return minted.ids;
  };
  /**
   * What came of a write: true when the platform recorded it. Says why when it
   * did not — and, when nothing answered (`unconfirmed`), that it may have
   * landed and the same press confirms it, never that it did not.
   */
  const settled = (
    key: WriteKey,
    outcome: PartyWriteOutcome,
    failure: string,
    unconfirmed?: { title: string; description: string; variant?: 'destructive' },
  ) => {
    if (outcome.ok || !outcome.retryable) ids.current[key] = undefined;
    if (!outcome.ok) {
      toast(
        outcome.retryable && unconfirmed
          ? unconfirmed
          : { title: failure, description: outcome.message, variant: 'destructive' },
      );
      // The bill may have moved under the till (another till, a charge): read it again.
      onChanged();
      return false;
    }
    setFresh(outcome.party);
    onChanged();
    return true;
  };

  /**
   * "Payment received": the amount, the tender and the balance as the modal
   * froze them when staff left the bill — never the balance as it reads now,
   * so a retry of the press is the same request and a balance that moved is
   * always refused, never recorded short.
   */
  const handleTakePayment = async (
    amount: number,
    method: PartyPaymentMethod,
    shownOutstanding: number,
    // SCRUM-732 — a routed tender that has answered names the ids it was opened under.
    tender?: PartyTenderPress,
    additionalBillId?: string,
  ): Promise<PartyPaymentConfirmation> => {
    const blocked = blockerOf(true);
    if (!operator || blocked || !station) {
      if (blocked) toast(blocked);
      // Nothing was sent: the same press may go again.
      return { recorded: false, retry: true };
    }
    const outcome = await payPartyOnPlatform({
      party,
      amount,
      method,
      outstanding: shownOutstanding,
      additionalBillId,
      stationId: station.stationId,
      ids: tender?.ids ?? idsFor('payment', `${additionalBillId ?? 'tab'}:${partyPaymentPress(amount, method, shownOutstanding)}`),
      ...(tender?.slip ? { slip: tender.slip } : {}),
    });
    settled('payment', outcome, 'Payment not recorded', PARTY_PAYMENT_NOT_CONFIRMED);
    // SCRUM-1002 — the paid-off bill's receipt: what its printing noted, or why none was issued.
    if (outcome.ok && outcome.answer.receiptNotes?.length) {
      toast({ title: 'Additional bill receipt', description: outcome.answer.receiptNotes.join(' ') });
    }
    return partyPaymentConfirmationOf(outcome, amount);
  };

  /**
   * SCRUM-1100 (H1, D32 A) — "Deposit received": the amount, the tender, its
   * reference and the deposit the page showed, as the modal froze them. The same
   * press again (nothing answered) is the same request under the same ids, so a
   * deposit is never taken twice; a definite no goes back to the form.
   */
  const handleTakeDeposit = async (
    amount: number,
    method: PartyPaymentMethod,
    shownDeposit: number,
    reference: string,
    slip?: PartySlip,
    // SCRUM-1200 — a QR the gateway confirmed: read back under the ids it was opened with.
    qrIds?: PartyWriteIds,
  ): Promise<PartyDepositConfirmation> => {
    const blocked = blockerOf(true);
    if (!operator || blocked || !station) {
      if (blocked) toast(blocked);
      return { recorded: false, retry: true };
    }
    const outcome = await takePartyDepositOnPlatform({
      party,
      amount,
      method,
      shownDeposit,
      ...(reference ? { reference } : {}),
      ...(slip ? { slip } : {}),
      stationId: station.stationId,
      ids: qrIds ?? idsFor('deposit', partyDepositPress(amount, method, shownDeposit, reference, slip)),
    });
    if (!settled('deposit', outcome, 'Deposit not taken', PARTY_DEPOSIT_NOT_CONFIRMED) || !outcome.ok) {
      return { recorded: false, retry: !outcome.ok && outcome.retryable };
    }
    const sync = outcome.answer.edit;
    if (sync && sync.syncState !== 'synced') {
      toast({
        title: 'Deposit taken — the BEO has not confirmed it yet',
        description: 'The deposit is counted here. It is written to the BEO again from Failures.',
      });
    }
    const taken = outcome.answer.deposit?.amountSatang;
    // SCRUM-1200 — why no deposit slip came out, when none did (a till with no receipt printer).
    const slipNote = outcome.answer.receiptNotes?.[0];
    return { recorded: true, amount: taken === undefined ? amount : taken / 100, ...(slipNote ? { slipNote } : {}) };
  };

  /**
   * SCRUM-1200 — "Print again" on a deposit's line: a copy of its slip on this
   * till's receipt printer. A press nothing answered keeps its id, so pressing
   * again is the same request and prints one copy.
   */
  const slipPress = useRef<{ depositId: string; actionId: string } | null>(null);
  const [slipBusy, setSlipBusy] = useState<string | null>(null);
  const handlePrintDepositSlip = async (depositId: string) => {
    const blocked = blockerOf(true);
    if (blocked || !station) {
      if (blocked) toast(blocked);
      return;
    }
    const held = slipPress.current?.depositId === depositId ? slipPress.current : null;
    const press = held ?? { depositId, actionId: newId() };
    slipPress.current = press;
    setSlipBusy(depositId);
    try {
      const outcome = await printPartyDepositSlipAgain({ party, depositId, stationId: station.stationId, actionId: press.actionId });
      if (outcome.ok || !outcome.retryable) slipPress.current = null;
      if (!outcome.ok) {
        toast({ title: 'Deposit slip not printed', description: outcome.message, variant: 'destructive' });
        return;
      }
      toast(
        outcome.printed
          ? { title: 'Deposit slip', description: 'Printing a copy on this till.' }
          : { title: 'Deposit slip not printed', description: outcome.note ?? 'This till has no receipt printer.', variant: 'destructive' },
      );
    } finally {
      setSlipBusy(null);
    }
  };

  /**
   * "Charge ฿… to party": the order as the modal sent it. A charge nothing
   * answered is held by its modal exactly as it was sent, and its only press
   * sends that order again — the same press, so the same ids and the same
   * request — until the platform says yes or no.
   */
  const handleChargeExtra =
    (kind: 'fnb' | 'ticket') =>
    async (items: PartyChargeLine[], chargeTotal: number): Promise<PartyChargeConfirmation> => {
      const press = partyChargePress(party.id, kind, items, chargeTotal);
      const blocked = blockerOf();
      if (!operator || blocked) {
        if (blocked) toast(blocked);
        // Nothing was sent: an order held for its answer stays held, an open one stays open.
        return { charged: false, held: ids.current[kind]?.press === press };
      }
      const outcome = await chargePartyOnPlatform({
        party,
        kind,
        items,
        total: chargeTotal,
        stationId: station?.stationId,
        ids: idsFor(kind, press),
      });
      settled(kind, outcome, 'Not charged to the party', PARTY_CHARGE_NOT_CONFIRMED);
      return partyChargeConfirmationOf(outcome);
    };

  // SCRUM-907 — a manager or an admin changes the kitchen plan on the Edit form, written to the BEO.
  // Asked only while the form is open: the page itself shows the plan to everyone.
  const mayEditKitchen = editing && can('pos:party:kitchen_update');
  // SCRUM-1100 (H2, D34 A) — the base price, the deposit and its date: a manager's or an admin's.
  const mayEditMoney = editing && can(PARTY_DEPOSIT_EDIT_PERMISSION);
  const [kitchenChoices, setKitchenChoices] = useState<PartyKitchenChoicesAnswer | null>(null);
  useEffect(() => {
    if (!editing || !mayEditKitchen) return;
    let live = true;
    setKitchenChoices(null);
    void readPartyKitchenChoicesOnPlatform(party).then((answer) => {
      if (live) setKitchenChoices(answer);
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- asked once each time the form opens
  }, [editing]);

  /**
   * The plan read the Edit form may not open on again: the one it was open on when the BEO changed
   * under it (a kitchen write landed, or the OTO App answered "read the party again"). The plan is
   * read again, and Edit opens once a newer read has answered.
   */
  const stalePlan = useRef<{ read: typeof planRead } | null>(null);
  const markPlanStale = () => {
    if (!stalePlan.current) stalePlan.current = { read: planRead };
    setPlanBehind(stalePlan.current);
  };

  /**
   * The Edit form opened or closed. It never opens on a plan the BEO has moved past: while that
   * read is on its way, it is asked again and the form stays shut. (Edit party still goes through
   * `openUnlessBlocked` first, as every write of the party does.)
   */
  const setEditing = (open: boolean) => {
    if (open && stalePlan.current && stalePlan.current.read === planRead) {
      setPlanNonce((n) => n + 1);
      toast({ title: 'Reading the party again', description: 'The kitchen plan is being read from the BEO. Press Edit party again in a moment.' });
      return;
    }
    if (open) stalePlan.current = null;
    setEditingNow(open);
  };

  /** The form closed after the BEO changed: the party page reads the plan again, so it shows what the BEO now holds. */
  const closeEdit = () => {
    markPlanStale();
    ids.current.kitchen = undefined;
    setEditing(false);
    setPlanNonce((n) => n + 1);
  };

  /** Cancel: after the BEO changed under the form, the plan is read again as it closes. */
  const cancelEdit = () => {
    if (stalePlan.current) closeEdit();
    else setEditing(false);
  };


  const saving = useRef(false);
  const handleSaveEdit = async (patch: PartyEditPatch, kitchenChanges: PartyKitchenChange[] = []) => {
    if (!operator || saving.current) return;
    // Only what changed is sent, and only what the OTO App holds; the rest of
    // the form is the OTO App's to change, and the till says so.
    const { fields, keptInOtoApp } = partyEditOf(party, patch);
    const kept = keptInOtoApp.length > 0
      ? `${listOf(keptInOtoApp)} ${keptInOtoApp.length === 1 ? 'is' : 'are'} kept in the OTO App — change ${keptInOtoApp.length === 1 ? 'it' : 'them'} there.`
      : null;
    const keptSentence = kept ? kept.charAt(0).toUpperCase() + kept.slice(1) : null;
    if (Object.keys(fields).length === 0 && kitchenChanges.length === 0) {
      if (kept) toast({ title: 'Not saved here', description: kept });
      else setEditing(false);
      return;
    }
    const blocked = blockerOf();
    if (blocked) {
      toast(blocked);
      return;
    }
    saving.current = true;
    try {
      // SCRUM-907 — the kitchen plan first, written to the BEO: a refusal keeps the form open
      // with nothing else sent. Its ids are kept until the whole Save is done, so pressing Save
      // again after the party's own fields failed is the same kitchen edit, written once.
      if (kitchenChanges.length > 0) {
        const press = JSON.stringify(kitchenChanges);
        const kitchen = await editPartyKitchenOnPlatform({
          party,
          changes: kitchenChanges,
          stationId: station?.stationId,
          ids: idsFor('kitchen', press),
        });
        if (!kitchen.ok) {
          if (!kitchen.retryable) ids.current.kitchen = undefined;
          if (kitchen.readAgain) {
            // The BEO moved since the form opened: read the party and its plan again now. The open
            // form keeps the plan it opened on; Cancel closes it, and Edit opens on the new read.
            markPlanStale();
            setPlanNonce((n) => n + 1);
            onChanged();
          }
          toast({
            title: kitchen.retryable ? 'Kitchen plan not confirmed' : 'Kitchen plan not saved',
            // SCRUM-967 — the dish by its name, never the BEO's line id, and one thing to do.
            description: kitchen.readAgain
              ? kitchenReadAgainSaid({ message: kitchen.message, ...(kitchen.code ? { code: kitchen.code } : {}) }, kitchenPlan)
              : kitchen.message,
            variant: 'destructive',
          });
          return;
        }
        const kept = kitchen.answer.kitchenEdit.paidLinesKept ?? [];
        if (kept.length) toast({ title: 'Paid items kept on the BEO', description: kept.map(line => `${line.itemName} (${line.paidQuantity} paid)`).join(', ') });
        if (kitchen.answer.kitchenEdit.billingPending) toast({ title: "Plan saved; additional bill needs resolution", description: "The new item is pending billing in the BEO. Open the BEO and save again to retry the same source line without a duplicate charge.", variant: "destructive" });
        setFresh(kitchen.party);
        onChanged();
        // The BEO now holds the change, so the form's plan is behind it: closed by Save or by Cancel
        // (the party's own fields failed), the page reads the plan again before Edit opens on it.
        markPlanStale();
        if (Object.keys(fields).length === 0) {
          ids.current.kitchen = undefined;
          closeEdit();
          if (!kept.length) toast({ title: kitchen.answer?.kitchenEdit.billingPending ? 'Kitchen plan saved; additional billing needs resolution' : 'Kitchen plan saved', description: `The BEO in the OTO App now has the change.${keptSentence ? ` ${keptSentence}` : ''}` });
          return;
        }
      }
      const outcome = await updatePartyOnPlatform({ party, fields, stationId: station?.stationId, ids: idsFor('edit') });
      if (!settled('edit', outcome, 'Party not saved') || !outcome.ok) return;
      ids.current.kitchen = undefined;
      if (kitchenChanges.length > 0) closeEdit();
      else setEditing(false);
      const sync = outcome.answer.edit;
      if (sync?.syncState === 'failed') {
        toast({
          title: 'Saved here — the OTO App refused it',
          description: sync.syncError ?? 'Fix the cause, then retry it from Failures.',
          variant: 'destructive',
        });
      } else if (sync?.syncState === 'pending') {
        toast({
          title: 'Saved — not in the OTO App yet',
          description: `The OTO App has not confirmed this edit; it is retried from Failures.${keptSentence ? ` ${keptSentence}` : ''}`,
        });
      } else if (kept) {
        toast({ title: 'Saved', description: kept });
      }
    } finally {
      saving.current = false;
    }
  };

  /**
   * SCRUM-876 — CANCEL SETTLEMENT. A settlement left at its balance step is an
   * open sale with only the party's deposit on it. Cancelling voids that sale
   * on the platform (the void an unpaid sale gets, under the till's void
   * permission): nothing is refunded, the deposit stays exactly as it was —
   * paid, the party's, used again by the next settlement — and the page reads
   * the party back to offer Settle party once more.
   */
  const mayCancelSettlement = settlement?.state === 'open' && can('pos:sale:void');
  // SCRUM-1100 (H1) — a deposit is taken before the party is settled, never for a cancelled one.
  // As Take balance, the platform checks the party payment permission and says so.
  const mayTakeDeposit = party.status !== 'cancelled' && settlement?.state !== 'open' && settlement?.state !== 'settled';
  // SCRUM-1200 — a cancelled party offers neither Take balance nor Settle party; its deposits stay listed as paid.
  const partyCancelled = party.status === 'cancelled';
  // SCRUM-1200 — what a deposit may be: the party's whole bill as it stands (the package's balance and
  // the guests' orders on its tab), as the platform caps it. What is above the package's balance is
  // carried onto the tab as a payment when the party is settled; the window says so.
  const depositRoom = bill.outstanding;
  const depositTabOwed =
    planned && !(planned.walkUps > 0) ? Math.max(0, Math.round((bill.outstanding - bill.settlementOwed) * 100) / 100) : 0;
  const depositOff = unpriced !== null || requoting || depositRoom <= 0;
  // SCRUM-1200 — a Custom Party's plan: no kids included and a ฿0 package (CUSTOM_PARTY_CONTRACT §5.4);
  // the window confirms it with the api. Its lines change until the settlement is live.
  const customParty =
    !!plan && plan.package.kidsIncluded === 0 && plan.package.priceWeekdaySatang === 0 && plan.package.priceWeekendSatang === 0;
  const mayChangeCustomLines =
    customParty && party.status !== 'cancelled' && settlement?.state !== 'open' && settlement?.state !== 'settled' && can('pos:party:book');
  // SCRUM-1139 — Take a deposit, off for a party with no price, says why (the platform refuses it
  // with nothing owed on the tab, and takes no more than the tab owes when it has charges).
  const depositNeedsPrice = mayTakeDeposit && depositOff && noQuote !== null;
  // SCRUM-1139 — Take balance with nothing it may take, on a party with no price.
  const cannotSettle = noQuote !== null && (unpriced !== null || bill.outstanding <= 0);
  // SCRUM-1200 — a booking's "Take deposit now": the deposit window opens once the price is read.
  useEffect(() => {
    if (!startWithDeposit || !mayTakeDeposit || depositOff) return;
    onDepositStarted?.();
    openUnlessBlocked(() => setShowDeposit(true), true);
    // Once per hand-off: the host clears `startWithDeposit` through onDepositStarted.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startWithDeposit, mayTakeDeposit, depositOff]);
  /**
   * SCRUM-1200 — CANCEL BOOKING: a party not settled, not under way and with no
   * guest wristband (the platform checks the bands and says so). With a deposit
   * taken at the till a manager decides what happens to it; a party the OTO App
   * cancelled itself keeps its deposit until a manager decides from here.
   */
  const tillDepositSatang = (party.partyDeposits ?? []).reduce((sum, d) => sum + Math.round(d.amount * 100), 0);
  const mayCancelBooking =
    !party.partyCancellation &&
    settlement?.state !== 'open' &&
    settlement?.state !== 'settled' &&
    party.status !== 'completed' &&
    party.status !== 'in_progress' &&
    (party.status !== 'cancelled' || tillDepositSatang > 0) &&
    can('pos:party:book');
  const pressKeyOf = (press: PartyCancelPress) => JSON.stringify([press.reason, press.handBack ?? null, press.shownDeposit]);
  const askManagerToCancel = (press: PartyCancelPress) => {
    // Approved already for exactly this (an answer lost after the approval): cancel with it, never ask twice.
    if (cancelApproved && cancelApproved.press === pressKeyOf(press)) void confirmCancelBooking(press, cancelApproved.id);
    else setCancelAsk(press);
  };
  const confirmCancelBooking = async (press: PartyCancelPress, approvalRequestId?: string) => {
    if (!cancelBooking || cancelBooking.busy || !station?.stationId) return;
    setCancelBooking({ busy: true, error: null });
    const outcome = await cancelPartyOnPlatform({
      party,
      reason: press.reason,
      ...(press.handBack === undefined ? {} : { handBack: press.handBack }),
      shownDeposit: press.shownDeposit,
      stationId: station.stationId,
      ids: idsFor('cancel', JSON.stringify([pressKeyOf(press), approvalRequestId ?? null])),
      ...(approvalRequestId ? { approvalRequestId } : {}),
    });
    if (!outcome.ok) {
      if (!outcome.retryable) ids.current.cancel = undefined;
      setCancelBooking({
        busy: false,
        error: outcome.retryable
          ? `${outcome.message} The booking may already be cancelled: press again, it is never done twice.`
          : outcome.message,
      });
      return;
    }
    ids.current.cancel = undefined;
    setCancelBooking(null);
    setCancelApproved(null);
    setFresh(outcome.party);
    onChanged();
    const c = outcome.cancellation;
    toast({
      title: 'Booking cancelled',
      description:
        c.depositSatang > 0
          ? `฿${satangText(c.handedBackSatang)} handed back, ฿${satangText(c.keptSatang)} kept by the park.${outcome.notes.length ? ` ${outcome.notes.join(' ')}` : ''}`
          : 'No deposit was taken at the till.',
    });
  };
  const confirmCancelSettlement = async () => {
    if (!cancelling || cancelling.busy || !settlement || settlement.state !== 'open') return;
    const reason = cancelling.reason.trim();
    if (!reason) return;
    setCancelling({ reason, busy: true });
    const outcome = await cancelSettlementOnPlatform({ party, saleId: settlement.saleId, reason });
    if (!outcome.ok) {
      setCancelling({ reason, busy: false });
      toast({ title: 'Settlement not cancelled', description: outcome.message, variant: 'destructive' });
      return;
    }
    setCancelling(null);
    if (outcome.party) setFresh(outcome.party);
    setPlanNonce((n) => n + 1);
    onChanged();
    toast({
      title: 'Settlement cancelled',
      description: `Nothing was refunded. The deposit of ฿${satangText(settlement.depositSatang)} stays with the party — settle it again when ready.`,
    });
  };

  const cake = party.kitchen.cake;
  const cakeLabel =
    cake.type === 'none'
      ? 'No cake'
      : cake.type === 'own'
        ? 'Customer brings their own'
        : `Our cake${cake.qty ? ` ×${cake.qty}` : ''}`;

  const billSection = (
    <SectionCard icon={ReceiptText} title="Party bill">
      <div className="text-sm">
        {settlementLine ? (
          <InfoRow icon={CheckCircle2} label={settlementLine.label} value={settlementLine.value} />
        ) : (
          <>
            {/* SCRUM-1139 — a refunded settlement, named above the package the party owes again. */}
            {refundedLine && <InfoRow icon={ReceiptText} label={refundedLine.label} value={refundedLine.value} />}
            <InfoRow
              label={plan?.package.name ?? party.packageName ?? 'Base package'}
              value={readingBill ? '…' : dashed ? '—' : planned ? `฿${satangText(planned.packageSatang)}` : `฿${bahtText(party.basePrice)}`}
            />
            {/* SCRUM-936 — what Settle party adds to the package as planned. */}
            {planned && planned.totalSatang > planned.packageSatang && (
              <InfoRow label="Add-ons and extras" value={`฿${satangText(planned.totalSatang - planned.packageSatang)}`} />
            )}
          </>
        )}
        {party.additionalBills?.map((additional, index) => <div key={additional.id} className="my-3 rounded border p-3 text-sm" data-testid={`party-additional-bill-${index}`}>
          <p className="font-medium">Additional bill {index + 1} - {additional.state}</p>
          <p>Total THB {satangText(additional.totalSatang)} - Paid THB {satangText(additional.paidSatang)} - Outstanding THB {satangText(additional.outstandingSatang)}</p>
          {additional.receipt && <p data-testid={`party-additional-bill-${index}-receipt`}>Receipt {additional.receipt.receiptNumber ?? '—'}</p>}
          <p className="text-xs text-muted-foreground">Linked to this party. Original receipt unchanged. Reference {additional.id}</p>
        </div>)}
        {party.lineItems.map((li) => (
          <InfoRow
            key={li.id}
            label={`${li.name}${li.qty ? ` ×${li.qty}` : ''}`}
            value={`฿${bahtText(li.qty * li.price)}`}
          />
        ))}
        {party.lineItems.length > 0 && (
          <div className="flex items-center justify-between py-1.5 text-muted-foreground border-t mt-1 pt-2">
            <span>Add-ons subtotal</span>
            <span className="tabular-nums">฿{bahtText(lineItemsTotal)}</span>
          </div>
        )}
        {party.partyExtraCharges.length > 0 && (
          <InfoRow icon={ReceiptText} label="Extra charges" value={`+฿${bahtText(extras)}`} />
        )}
        <div className="flex items-center justify-between py-1.5 font-semibold border-t mt-1 pt-2">
          <span>Total</span>
          <span className="tabular-nums">
            {noQuote ? PARTY_NO_PRICE_YET : readingBill ? '…' : unpriced ? '—' : `฿${bahtText(settledBill?.total ?? bill.total)}`}
          </span>
        </div>
        {party.depositReviewRequired && <p role="alert" className="text-sm text-amber-500">This party has an unresolved deposit refund. Review its payment records before settling it.</p>}
        <InfoRow label="Deposit paid" value={`−฿${bahtText(settledBill?.deposit ?? bill.deposit)}`} />
        {/* SCRUM-1139 — a settled party: each tender of its sale, then the tab's own payments. */}
        {settledBill
          ? settledBill.payments.map((p, i) => <InfoRow key={`${p.label}-${i}`} label={p.label} value={`−฿${bahtText(p.amount)}`} />)
          : bill.paid > 0 && <InfoRow label="Payments taken" value={`−฿${bahtText(bill.paid)}`} />}
        <div className="flex items-center justify-between mt-2 pt-3 border-t">
          <span className="font-bold">Outstanding</span>
          {/* SCRUM-1200 — a cancelled party has nothing to collect; its deposits stay listed as paid above. */}
          {partyCancelled ? (
            <span className="text-lg font-bold text-muted-foreground" data-testid="party-outstanding-cancelled">
              Party cancelled
            </span>
          ) : (
          <span
            className={`text-[22px] font-extrabold tabular-nums ${
              dashed ? 'text-muted-foreground' : bill.outstanding > 0 ? 'text-amber-400' : 'text-emerald-400'
            }`}
          >
            {readingBill ? '…' : dashed ? '—' : `฿${bahtText(bill.outstanding)}`}
          </span>
          )}
        </div>
        {/* SCRUM-1200 — the tab's own charges are owed beside the settlement: said, so they are never missed. */}
        {!dashed && !partyCancelled && takesSettlement && bill.outstanding > bill.settlementOwed && (
          <p className="text-xs text-amber-400 mt-2" data-testid="party-bill-tab-owed">
            {`Of this, ฿${bahtText(bill.settlementOwed)} is the party's settlement and ฿${bahtText(
              Math.round((bill.outstanding - bill.settlementOwed) * 100) / 100,
            )} is on the party's tab. Take the tab with Take balance once the settlement is paid.`}
          </p>
        )}
        {readingBill && !partyCancelled && (
          <p className="text-xs text-muted-foreground mt-2 flex items-center gap-1.5" data-testid="party-bill-reading">
            <Loader2 className="w-3 h-3 animate-spin" />
            {READING_BILL}
          </p>
        )}
        {noQuote ? (
          <p className="text-xs text-muted-foreground mt-2">{noQuote.reason}</p>
        ) : (
          unpriced?.note && <p className="text-xs text-muted-foreground mt-2">{unpriced.note}</p>
        )}
        {depositNeedsPrice && <p className="text-xs text-muted-foreground mt-1">{PARTY_DEPOSIT_NEEDS_PRICE}</p>}
        {refundNotes.length > 0 && <p className="text-xs text-muted-foreground mt-2">{refundNotes.join(' ')}</p>}
      </div>
    </SectionCard>
  );

  const eventSection = (
    <SectionCard icon={Sparkles} title="Event info">
      <div className="text-sm">
        <InfoRow icon={CalendarDays} label="Date" value={fmtDate(party.date)} />
        <InfoRow icon={Clock} label="Time" value={`${party.startTime} – ${party.endTime}`} />
        <InfoRow icon={MapPin} label="Room" value={party.location} />
        <InfoRow
          icon={Users}
          label="Headcount"
          value={`${party.expectedKids} kids · ${party.expectedAdults} adults`}
        />
        {party.decoration && <InfoRow label="Decoration" value={party.decoration} />}
        {party.activities && <InfoRow label="Activities" value={party.activities} />}
        {programme.length > 0 && (
          <div className="border-t mt-2 pt-2" data-testid="party-programme">
            <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground pb-1">Programme</div>
            {programme.map((line) => (
              <InfoRow key={line.key} icon={Clock} label={line.time} value={partyProgrammeWords(line)} />
            ))}
          </div>
        )}
        {(party.partyHost || party.entertainmentHost) && (
          <div className="border-t mt-2 pt-2">
            {party.partyHost && <InfoRow icon={Mic2} label="Party host" value={party.partyHost} />}
            {party.entertainmentHost && (
              <InfoRow icon={Mic2} label="Entertainment" value={party.entertainmentHost} />
            )}
          </div>
        )}
      </div>
    </SectionCard>
  );

  const contactSection = (
    <SectionCard icon={Phone} title="Parent contact">
      <div className="text-sm">
        <InfoRow label="Parent" value={party.parentName} />
        {party.whatsapp && <InfoRow icon={Phone} label="WhatsApp" value={party.whatsapp} />}
        {party.rsvp && (
          <div className="border-t mt-2 pt-2">
            <InfoRow
              icon={ListChecks}
              label="RSVP"
              value={`${party.rsvp.attending} attending · ${party.rsvp.maybe} maybe · ${party.rsvp.declined} declined`}
            />
            <InfoRow
              label="RSVP headcount"
              value={`${party.rsvp.totalKids} kids · ${party.rsvp.totalAdults} adults`}
            />
          </div>
        )}
        {party.posNotes && (
          <div className="mt-3 rounded-lg bg-muted p-3 text-muted-foreground">{party.posNotes}</div>
        )}
        {party.finalMessage && (
          <div className="mt-2 rounded-lg bg-amber-500/10 text-amber-300 p-3 text-xs">
            <span className="font-semibold">Staff note: </span>
            {party.finalMessage}
          </div>
        )}
      </div>
    </SectionCard>
  );

  // SCRUM-906 — the cake as the BEO's cake choice says it; nothing when it says no cake.
  const planCake = kitchenPlan?.cake ? partyCakeOf(kitchenPlan) : null;
  // SCRUM-1097 (D6) — the adults' food when the BEO says none, or has not chosen it yet.
  const adultsFood = kitchenPlan ? partyAdultsFoodOf(kitchenPlan) : null;
  const planSection = kitchenPlan && (
    <SectionCard icon={UtensilsCrossed} title="Kitchen plan">
      <div className="text-sm space-y-1">
        {plan && <InfoRow icon={Cake} label="Package" value={plan.package.name} />}
        {/* SCRUM-1200 — a Custom Party's lines, Total and the food credit not applied yet (CUSTOM_PARTY_CONTRACT §4.2). */}
        {customParty && <CustomPartyLinesSummary eventId={party.id} branchId={apiBranchIdForSlug(party.branchId)} nonce={planNonce} />}
        {kitchenPlan.kitchen?.kidsFoodTime && <InfoRow icon={Clock} label="Kids' food" value={kitchenPlan.kitchen.kidsFoodTime} />}
        {!adultsFood && kitchenPlan.kitchen?.adultsFoodTime && <InfoRow icon={Clock} label="Adults' food" value={kitchenPlan.kitchen.adultsFoodTime} />}
        {adultsFood && !adultsFood.warn && <InfoRow label="Adults' food" value={adultsFood.words} />}
        {adultsFood?.warn && (
          <div data-testid="party-adults-food-not-chosen" className="rounded-lg border border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300 p-3 text-xs">
            {adultsFood.words}
          </div>
        )}
        {kitchenPlan.kitchen?.readyOffsetMinutes != null && (
          <InfoRow label="Ready" value={`${kitchenPlan.kitchen.readyOffsetMinutes} min before`} />
        )}
        {kitchenPlan.kitchen?.slipsTime && <InfoRow label="Slips print" value={kitchenPlan.kitchen.slipsTime} />}
        {/* SCRUM-1236 — the plan's dishes two to a row, as the design page lists them. */}
        {kitchenPlan.setMenu.length > 0 && (
          <div className="border-t mt-2 pt-1.5 grid grid-cols-1 sm:grid-cols-2 gap-x-4">
            {kitchenPlan.setMenu.map((m, i) => (
              <InfoRow
                key={`${m.lineId ?? m.productCode ?? m.name}-${i}`}
                // SCRUM-829 / SCRUM-906: the marks the slip prints — the kids' only, the adults' own or
                // their note, and a line no live till product carries ("not on the till menu").
                label={partyMenuLineLabel(m)}
                value={m.qty === null ? '' : `×${m.qty}`}
              />
            ))}
          </div>
        )}
        {planCake && (
          <div className="mt-3 rounded-lg bg-primary/10 p-3 flex items-start gap-2">
            <Cake className="w-5 h-5 text-primary shrink-0 mt-0.5" />
            <div className="min-w-0">
              <div className="font-semibold">
                {partyCakeLabel(planCake)}
                {planCake.time ? ` · ${planCake.time}` : ''}
              </div>
              {planCake.note && <div className="text-xs text-muted-foreground">{planCake.note}</div>}
            </div>
          </div>
        )}
        {plan && plan.package.includedLines.length > 0 && (
          <div className="mt-3 rounded-lg bg-primary/10 p-3 text-xs text-muted-foreground">
            <span className="font-semibold text-foreground">Included: </span>
            {plan.package.includedLines.map((l) => l.label).join(' · ')}
          </div>
        )}
      </div>
    </SectionCard>
  );

  const kitchenSection = planSection || (
    <SectionCard icon={UtensilsCrossed} title="Kitchen plan">
      {party.kitchen.needed ? (
        <div className="text-sm space-y-1">
          {party.kitchen.serviceTime && (
            <InfoRow icon={Clock} label="Food service" value={party.kitchen.serviceTime} />
          )}
          {party.kitchen.setMenu != null && (
            <InfoRow label="Menu type" value={party.kitchen.setMenu ? 'Set menu' : 'À la carte'} />
          )}
          {party.kitchen.kidsMenu.length > 0 && (
            <InfoRow label="Kids menu" value={party.kitchen.kidsMenu.join(', ')} />
          )}
          {party.kitchen.adultsMenu.length > 0 && (
            <InfoRow label="Adults menu" value={party.kitchen.adultsMenu.join(', ')} />
          )}
          {party.kitchen.foodItems.length > 0 && (
            <div className="border-t mt-2 pt-2 space-y-1">
              {party.kitchen.foodItems.map((f) => (
                <InfoRow key={f.id} label={f.name} value={`×${f.qty}`} />
              ))}
            </div>
          )}
          <div className="mt-3 rounded-lg bg-primary/10 p-3 flex items-start gap-2">
            <Cake className="w-5 h-5 text-primary shrink-0 mt-0.5" />
            <div className="min-w-0">
              <div className="font-semibold">
                {cakeLabel}
                {cake.time ? ` · ${cake.time}` : ''}
              </div>
              {cake.note && <div className="text-xs text-muted-foreground">{cake.note}</div>}
            </div>
          </div>
        </div>
      ) : planRead === undefined ? null : (
        // SCRUM-953 — not said while the plan is still being read: it may bring one.
        <p className="text-sm text-muted-foreground">No kitchen service for this party.</p>
      )}
    </SectionCard>
  );

  const barSection = kitchenPlan && kitchenPlan.barItems.length > 0 ? (
    <SectionCard icon={GlassWater} title="Bar plan">
      <div className="text-sm">
        {kitchenPlan.kitchen?.barServiceTime && (
          <InfoRow icon={Clock} label="Bar service" value={kitchenPlan.kitchen.barServiceTime} />
        )}
        {kitchenPlan.barItems.map((b, i) => (
          <InfoRow key={`${b.lineId ?? b.productCode ?? b.name}-${i}`} label={partyBarLineLabel(b)} value={`×${b.qty}`} />
        ))}
      </div>
    </SectionCard>
  ) : party.bar && (
    <SectionCard icon={GlassWater} title="Bar plan">
      <div className="text-sm">
        {party.bar.serviceTime && (
          <InfoRow icon={Clock} label="Bar service" value={party.bar.serviceTime} />
        )}
        {party.bar.items?.map((b) => <InfoRow key={b.id} label={b.name} value={`×${b.qty}`} />)}
      </div>
    </SectionCard>
  );

  const timelineSection = (
    <SectionCard icon={Clock} title="Run of show">
      <div className="space-y-2">
        {party.timeline.map((t, i) => {
          const highlight = /food|cake/i.test(t.label);
          return (
            <div
              key={i}
              className={`flex items-center gap-3 rounded-lg px-3 py-2 ${
                highlight ? 'bg-primary/10' : 'bg-muted/40'
              }`}
            >
              <span className="font-mono font-bold tabular-nums w-14 shrink-0">{t.time}</span>
              <span className={`flex-1 ${highlight ? 'font-semibold' : ''}`}>{t.label}</span>
              {highlight && <Cake className="w-4 h-4 text-primary shrink-0" />}
            </div>
          );
        })}
      </div>
    </SectionCard>
  );

  const partyDeposits = party.partyDeposits ?? [];
  const activitySection = (party.partyExtraCharges.length > 0 || party.partyPayments.length > 0 || partyDeposits.length > 0) && (
    <SectionCard icon={ReceiptText} title="POS activity">
      <div className="space-y-2 text-sm">
        {party.partyExtraCharges.map((c) => (
          <div key={c.id} className="rounded-[10px] bg-background px-2.5 py-2">
            <div className="flex items-center justify-between font-semibold">
              <span className="flex items-center gap-2">
                {c.kind === 'ticket' ? (
                  <Ticket className="w-4 h-4 text-primary" />
                ) : (
                  <GlassWater className="w-4 h-4 text-primary" />
                )}
                {c.kind === 'ticket' ? 'Extra tickets' : 'Extra F&B'}
              </span>
              <span className="tabular-nums">+฿{bahtText(c.total)}</span>
            </div>
            <div className="text-xs text-muted-foreground mt-1">
              {c.items.map((it) => `${it.qty}× ${it.name}`).join(', ')}
            </div>
            <div className="text-xs text-muted-foreground mt-0.5">
              {c.chargedBy} · {fmtTimestamp(c.chargedAt)}
            </div>
          </div>
        ))}
        {party.partyPayments.map((p) => {
          const Icon = paymentMethodIcon(paymentMethodKind(p.method));
          return (
            <div key={p.id} className="rounded-[10px] bg-background px-2.5 py-2">
              <div className="flex items-center justify-between font-semibold">
                <span className="flex items-center gap-2">
                  <Icon className="w-4 h-4 text-emerald-400" />
                  {/* SCRUM-1200 — the deposit beyond the package, carried onto the tab at the settlement. */}
                  {p.method === PARTY_DEPOSIT_CARRY.code ? PARTY_DEPOSIT_CARRY.label : `Payment · ${paymentMethodLabel(p.method)}`}
                </span>
                <span className="tabular-nums text-emerald-400">−฿{bahtText(p.amount)}</span>
              </div>
              <div className="text-xs text-muted-foreground mt-1">
                {p.takenBy} · {fmtTimestamp(p.takenAt)}
              </div>
            </div>
          );
        })}
        {/* SCRUM-1100 (H1) — deposits taken here: inside "Deposit paid", never a payment on the tab. */}
        {partyDeposits.map((p) => {
          const Icon = paymentMethodIcon(paymentMethodKind(p.method));
          return (
            <div key={p.id} className="rounded-[10px] bg-background px-2.5 py-2">
              <div className="flex items-center justify-between font-semibold">
                <span className="flex items-center gap-2">
                  <Icon className="w-4 h-4 text-emerald-400" />
                  Deposit · {paymentMethodLabel(p.method)}
                </span>
                <span className="tabular-nums text-emerald-400">−฿{bahtText(p.amount)}</span>
              </div>
              <div className="flex items-center justify-between gap-2 mt-1">
                <span className="text-xs text-muted-foreground">
                  {p.takenBy} · {fmtTimestamp(p.takenAt)}
                </span>
                {/* SCRUM-1200 — the deposit's slip again, on this till's receipt printer. */}
                <Button
                  variant="outline"
                  size="sm"
                  className="gap-1.5 h-8 shrink-0"
                  data-testid="party-deposit-print-again"
                  disabled={slipBusy === p.id}
                  onClick={() => void handlePrintDepositSlip(p.id)}
                >
                  <Printer className="w-3.5 h-3.5" />
                  Print again
                </Button>
              </div>
            </div>
          );
        })}
      </div>
    </SectionCard>
  );

  // SCRUM-805 — the party's kitchen and bar slips, beside its bar plan.
  // SCRUM-1200 — the slips come with the page's own read of the party (also while it is on its way); a read
  // that failed, or a platform before it, leaves the block to read them itself.
  const slipsSection = (
    <PartySlipsCard
      party={party}
      cancelled={party.status === 'cancelled'}
      fromPageRead={planRead === undefined || (planRead !== null && planRead.slips !== undefined)}
      pageSlips={planRead?.slips ?? null}
      stationId={station?.stationId ?? null}
    />
  );

  // SCRUM-1236 — the guests' bands lead the first column, as the design page draws them (none on the F&B surface).
  const arrivalsSection = (
    <PartyArrivals paidLateGuests={planned?.paidTabGuests?.count} party={party} surface={surface} mayDiscardBands={can('pos:band:discard')} mayReprint={can('pos:print:reprint')} onBillMoved={onChanged} />
  );
  // F&B surface leads with kitchen/bar/timeline; reception leads with bill/contact.
  const leftColumn =
    surface === 'fnb'
      ? [kitchenSection, barSection, slipsSection, timelineSection]
      : [arrivalsSection, billSection, eventSection, contactSection];
  const rightColumn =
    surface === 'fnb'
      ? [eventSection, billSection, contactSection, activitySection]
      : [kitchenSection, timelineSection, barSection, slipsSection, activitySection];
  rightColumn.push(<PartyGuestOrders party={party} />);
  // SCRUM-1200 — a booking cancelled at the till leads the page's first column: what went back, what was kept.
  if (party.partyCancellation) {
    leftColumn.unshift(<PartyCancellationCard cancellation={party.partyCancellation} when={fmtTimestamp} />);
  }

  if (editing) {
    return (
      <PartyEditForm
        party={party}
        onSave={handleSaveEdit}
        onCancel={cancelEdit}
        kitchenPlan={kitchenPlan}
        mayEditKitchen={mayEditKitchen}
        kitchenChoices={kitchenChoices}
        mayEditMoney={mayEditMoney}
        customParty={customParty}
        planPackageName={plan?.package.name || null}
      />
    );
  }

  return (
    <div className="h-full flex flex-col min-h-0 gap-2.5">
      {/* Header — SCRUM-1236: back link, title and its labels, one line of facts; the confirmation at the right. */}
      <div className="shrink-0 flex items-start justify-between gap-3 flex-wrap">
        <div className="min-w-[min(100%,26rem)] basis-0 grow flex flex-col gap-1">
          <button
            type="button"
            onClick={onBack}
            className="flex items-center gap-1.5 self-start min-h-6 text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors"
          >
            <ArrowLeft className="w-[18px] h-[18px]" />
            All parties
          </button>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h2 className="text-[22px] font-extrabold leading-tight">{party.title}</h2>
            <span
              className={`h-[22px] inline-flex items-center text-[11px] font-bold uppercase rounded-full px-[9px] ${STATUS_STYLE[party.status]}`}
            >
              {PARTY_STATUS_LABELS[party.status]}
            </span>
            {party.bookingLabel && (
              <span
                className={`h-[22px] inline-flex items-center text-[11px] font-bold uppercase rounded-full px-[9px] ${BOOKING_LABEL_STYLE[party.bookingLabel]}`}
                data-testid="party-booking-label"
              >
                {PARTY_BOOKING_LABEL_WORDS[party.bookingLabel]}
              </span>
            )}
            {party.bookingNumber && (
              <span className="text-[13px] text-muted-foreground tabular-nums" data-testid="party-booking-number">
                Booking {party.bookingNumber}
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[13px] text-muted-foreground">
            <span>
              {party.childName}
              {party.kidAge ? ` · turning ${party.kidAge}` : ''} · {party.startTime}–{party.endTime} ·{' '}
              {party.location}
            </span>
            {party.guestOrdersPaidBy && (
              <span className="inline-flex flex-wrap items-center gap-1.5" data-testid="party-deposit-rule">
                <span>· {PARTY_DEPOSIT_RULE_QUESTION}</span>
                <span className="font-semibold text-foreground">{PARTY_DEPOSIT_RULE_WORDS[party.guestOrdersPaidBy]}</span>
              </span>
            )}
            {((party.lastEditedBy && party.lastEditedAt) || party.editSync) && (
              <span className="inline-flex items-center gap-1.5">
                {party.lastEditedBy && party.lastEditedAt && (
                  <>
                    <Pencil className="w-3 h-3" />
                    Last edited by {party.lastEditedBy} · {fmtTimestamp(party.lastEditedAt)}
                  </>
                )}
                {/* S2-20 E4 — a till's edit the OTO App has not taken: Pending
                    waits on an answer (shown meanwhile); Refused is the app
                    saying no (not shown), retried from Failures once fixed. */}
                {party.editSync && (
                  <span
                    className={`text-[10px] font-bold uppercase tracking-wide rounded-full px-2 py-0.5 ${
                      party.editSync.state === 'failed' ? 'bg-red-500/15 text-red-400' : 'bg-amber-500/15 text-amber-400'
                    }`}
                    title={
                      party.editSync.state === 'failed'
                        ? `The OTO App refused the last edit${party.editSync.error ? ` — ${party.editSync.error}` : ''}. Fix the cause, then retry from Failures`
                        : 'The last edit is not yet confirmed by the OTO App — retried from Failures'
                    }
                  >
                    {party.editSync.state === 'failed' ? 'Refused' : 'Pending'}
                  </span>
                )}
              </span>
            )}
          </div>
        </div>
        {/* SCRUM-1200 — a cancelled party is never sent its booking confirmation. */}
        {party.bookingLabel && party.status !== 'cancelled' && (
          <div className="shrink-0 [&>[data-testid=booking-confirmation]]:mt-0">
            <BookingConfirmationCard eventId={party.id} branchId={apiBranchIdForSlug(party.branchId)} />
          </div>
        )}
      </div>
          {/* SCRUM-953 — the row wraps inside its column (six buttons with a settlement open overflowed it). */}
          <div className={PARTY_ACTIONS_ROW} data-testid="party-actions">
            {/* SCRUM-1200 — a cancelled party is not edited and its parent is not messaged from here;
                the page already says it is cancelled. */}
            {!partyCancelled && (
              <>
                <Button
                  variant="outline"
                  className={PARTY_ACTION}
                  onClick={() => setShowMessage(true)}
                >
                  <MessageCircle className="w-4 h-4" />
                  Message parent
                </Button>
                <Button
                  variant="outline"
                  className={PARTY_ACTION}
                  onClick={() => openUnlessBlocked(() => setEditing(true))}
                >
                  <Pencil className="w-4 h-4" />
                  Edit party
                </Button>
              </>
            )}
            {/* SCRUM-1200 — a cancelled party is never settled: no Settle party (a settled one keeps its receipt). */}
            {plan && partyCancelled && settlement?.state !== 'settled' ? null : plan ? (
              <Button
                variant="outline"
                className={PARTY_ACTION}
                disabled={settlement?.state === 'settled'}
                onClick={() => openUnlessBlocked(() => setShowSettle(true), true)}
              >
                <Sparkles className="w-4 h-4" />
                {settlement?.state === 'settled'
                  ? `Settled, receipt ${settlement.receiptNumber ?? '—'}`
                  : settlement?.state === 'open'
                    ? `Resume settlement ฿${satangText(settlement.outstandingSatang)}`
                    : 'Settle party'}
              </Button>
            ) : (
              <Button
                variant="outline"
                className={PARTY_ACTION}
                onClick={() => openUnlessBlocked(() => setShowTickets(true))}
              >
                <Ticket className="w-4 h-4" />
                Add tickets
              </Button>
            )}
            {settlement?.state === 'open' && (
              <Button
                variant="outline"
                className={PARTY_ACTION}
                disabled={!mayCancelSettlement}
                title={!mayCancelSettlement ? 'Cancelling a settlement needs the till’s void permission.' : undefined}
                onClick={() => openUnlessBlocked(() => setCancelling({ reason: '', busy: false }))}
              >
                <Ban className="w-4 h-4" />
                Cancel settlement
              </Button>
            )}
            {/* SCRUM-1200 — cancel the booking; a manager decides on a deposit taken at the till. */}
            {mayCancelBooking && (
              <Button
                variant="outline"
                className={PARTY_ACTION}
                data-testid="party-cancel-booking-open"
                onClick={() => openUnlessBlocked(() => setCancelBooking({ busy: false, error: null }), true)}
              >
                <Ban className="w-4 h-4" />
                {partyCancelled ? 'Decide on the deposit' : 'Cancel booking'}
              </Button>
            )}
            {mayChangeCustomLines && (
              <Button
                variant="outline"
                className={PARTY_ACTION}
                onClick={() => openUnlessBlocked(() => setShowCustomLines(true))}
                data-testid="party-change-lines"
              >
                <ListPlus className="w-4 h-4" />
                Change lines
              </Button>
            )}
            {/* SCRUM-1200 — nothing is added to a cancelled party's tab. */}
            <Button
              variant="outline"
              className={PARTY_ACTION}
              disabled={partyCancelled}
              title={partyCancelled ? PARTY_CANCELLED_NOTE : undefined}
              onClick={() => openUnlessBlocked(() => setShowFnb(true))}
              data-testid="party-add-fnb"
            >
              <GlassWater className="w-4 h-4" />
              Add F&amp;B<span className="sr-only"> to party</span>
            </Button>
            {/* SCRUM-1100 (H1, D32 A) — a deposit in cash or by bank transfer, taken
                here before the party is settled; after that, money is taken on its bill. */}
            {mayTakeDeposit && (
              <Button
                variant="outline"
                className={PARTY_ACTION}
                disabled={depositOff}
                title={depositNeedsPrice ? PARTY_DEPOSIT_NEEDS_PRICE : readingBill ? READING_BILL : undefined}
                onClick={() => openUnlessBlocked(() => setShowDeposit(true), true)}
              >
                <PiggyBank className="w-4 h-4" />
                Take a deposit
              </Button>
            )}
            {/* SCRUM-916 — an open settlement's balance is taken on its own
                payment screen (the settlement resumed), the tab's on the
                balance screen once the settlement is paid. */}
            {/* SCRUM-1200 — a cancelled party takes no balance: the button says so, and the line under it why. */}
            {partyCancelled ? (
              <>
                <Button className={PARTY_MAIN_ACTION} disabled data-testid="party-cancelled-no-balance">
                  <Wallet className="w-4 h-4" />
                  Party cancelled
                </Button>
                <p className="basis-full text-right text-xs text-muted-foreground">{PARTY_CANCELLED_NOTE}</p>
              </>
            ) : (
            <Button
              className={PARTY_MAIN_ACTION}
              disabled={unpriced !== null || requoting || bill.outstanding <= 0 || (takesSettlement && !plan)}
              title={cannotSettle ? noQuote?.reason : undefined}
              onClick={() =>
                takesSettlement
                  ? openUnlessBlocked(() => setShowSettle(true), true)
                  : openUnlessBlocked(() => setShowBalance(true), true)
              }
            >
              <Wallet className="w-4 h-4" />
              {cannotSettle
                ? PARTY_CANNOT_SETTLE_YET
                : readingBill
                  ? READING_BILL
                  : unpriced || requoting
                  ? 'Take balance —'
                  : bill.outstanding > 0
                    ? `Take balance ฿${bahtText(takesSettlement ? bill.settlementOwed : outstanding)}`
                    : 'Fully paid'}
            </Button>
            )}
            {/* SCRUM-1139 — why it cannot be settled yet, under the buttons. */}
            {cannotSettle && !partyCancelled && <p className="basis-full text-right text-xs text-muted-foreground">{noQuote?.reason}</p>}
          </div>

      {/* Body — SCRUM-1236: one scroll for both columns of cards, 10px apart. */}
      <ScrollArea className="flex-1 min-h-0 -mx-1 px-1">
        {/* SCRUM-1200 — a refunded settlement that left guests on the tab: their retained payments and outstanding charges. */}
        <PartyTabAfterRefund
          paidTabGuests={planned?.paidTabGuests}
          settlement={settlement}
          mayRead={can('pos:refund:create')}
          mayDiscard={can('pos:band:discard')}
          onChanged={onChanged}
        />
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5 pb-2">
          <div className="space-y-2.5">
            {leftColumn.map((node, i) => (
              <Fragment key={i}>{node}</Fragment>
            ))}
          </div>
          <div className="space-y-2.5">
            {rightColumn.map((node, i) => (
              <Fragment key={i}>{node}</Fragment>
            ))}
          </div>
        </div>
      </ScrollArea>

      <PartyBalanceModal
        displayHandoff={linkedDisplay.handover}
        open={showBalance}
        onOpenChange={setShowBalance}
        party={party}
        operatorName={operator?.name ?? ''}
        onConfirm={handleTakePayment}
        stationId={station?.stationId ?? null}
        paused={operatorLocked}
        onBillMoved={onChanged}
      />
      <PartyDepositModal
        open={showDeposit}
        onOpenChange={setShowDeposit}
        party={party}
        operatorName={operator?.name ?? ''}
        deposit={party.deposit}
        stillToPay={depositRoom}
        tabOwed={depositTabOwed}
        onConfirm={handleTakeDeposit}
        stationId={station?.stationId ?? null}
        paused={operatorLocked}
        displayHandoff={linkedDisplay.handover}
      />
      {mayChangeCustomLines && (
        <CustomPartyLinesWindow
          open={showCustomLines}
          onOpenChange={setShowCustomLines}
          eventId={party.id}
          branchId={apiBranchIdForSlug(party.branchId)}
          date={party.date}
          onChanged={() => setPlanNonce((n) => n + 1)}
        />
      )}
      <PartyFnbModal
        open={showFnb}
        onOpenChange={setShowFnb}
        party={party}
        operatorName={operator?.name ?? ''}
        onCharge={handleChargeExtra('fnb')}
      />
      {plan && (
        <PartySettleModal
          open={showSettle}
          onOpenChange={setShowSettle}
          party={party}
          plan={plan}
          stationId={station?.stationId ?? null}
          resumeSaleId={settlement?.state === 'open' ? settlement.saleId : null}
          displayHandoff={linkedDisplay.handover}
          onSettled={() => {
            setPlanNonce((n) => n + 1);
            onChanged();
          }}
        />
      )}
      <PartyCancelBookingDialog
        open={cancelBooking !== null}
        party={party}
        mayDecide={can('pos:refund:approve')}
        blocker={station?.stationId ? null : 'This device is not set up as a till on the platform, so it cannot cancel a booking.'}
        busy={cancelBooking?.busy ?? false}
        error={cancelBooking?.error ?? null}
        onConfirm={(press) => void confirmCancelBooking(press)}
        onAskManager={askManagerToCancel}
        onClose={() => setCancelBooking(null)}
      />
      {cancelAsk && apiBranchIdForSlug(party.branchId) && (
        <ApprovalRequestDialog
          open
          branchId={apiBranchIdForSlug(party.branchId)!}
          requestType="party_cancel_deposit"
          subject={{ type: 'party', id: party.id, label: partyCancelApprovalLabel(party, cancelAsk) }}
          payload={{
            eventId: party.id,
            handBackSatang: Math.round((cancelAsk.handBack ?? 0) * 100),
            depositSatang: Math.round(cancelAsk.shownDeposit * 100),
          }}
          explanation="This party has a deposit, so a manager decides what happens to it. The booking is cancelled exactly as proposed once a manager approves; nothing is cancelled before."
          initialReason={cancelAsk.reason}
          onApproved={(requestId) => {
            const press = cancelAsk;
            setCancelAsk(null);
            setCancelApproved({ press: pressKeyOf(press), id: requestId });
            void confirmCancelBooking(press, requestId);
          }}
          onRefused={(note) => {
            setCancelAsk(null);
            setCancelBooking({
              busy: false,
              error: `A manager refused the cancellation${note ? `: ${note}` : ''}. Nothing was cancelled.`,
            });
          }}
          onClose={() => setCancelAsk(null)}
        />
      )}
      <Dialog
        open={cancelling !== null}
        onOpenChange={(next) => {
          if (!next && !cancelling?.busy) setCancelling(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Cancel this settlement</DialogTitle>
            <DialogDescription>
              {`${party.title}: the settlement sale is closed as void and nothing was issued for it. Nothing is refunded — the deposit of ฿${satangText(settlement?.depositSatang ?? 0)} stays with the party and is used again when it is settled.`}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="cancel-settlement-reason">Reason</Label>
            <Input
              id="cancel-settlement-reason"
              value={cancelling?.reason ?? ''}
              maxLength={120}
              disabled={cancelling?.busy}
              onChange={(event) => setCancelling((c) => (c ? { ...c, reason: event.target.value } : c))}
              autoFocus
            />
            {(cancelling?.reason.trim() ?? '') === '' && (
              <p className="text-xs text-muted-foreground">A reason is required.</p>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" disabled={cancelling?.busy} onClick={() => setCancelling(null)}>
              Back
            </Button>
            <Button
              variant="destructive"
              disabled={!cancelling || cancelling.busy || cancelling.reason.trim() === ''}
              onClick={() => void confirmCancelSettlement()}
            >
              {cancelling?.busy ? 'Cancelling…' : 'Cancel settlement'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <PartyTicketModal
        open={showTickets}
        onOpenChange={setShowTickets}
        party={party}
        operatorName={operator?.name ?? ''}
        onCharge={handleChargeExtra('ticket')}
      />
      <MessagingPanel
        open={showMessage}
        onOpenChange={setShowMessage}
        context={messageCtx}
      />
    </div>
  );
}

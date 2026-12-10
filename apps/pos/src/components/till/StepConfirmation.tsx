import { useEffect, useState, type ReactNode } from 'react';
import { Sale, CreditGrant } from '@/types';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { CheckCircle2, Baby, User, Printer, UtensilsCrossed, ShoppingBag } from 'lucide-react';
import { ScrollArea } from '@/components/ui/scroll-area';
import { cn } from '@/lib/utils';
import { getPrintTemplate } from '@/mockApi';
import { paymentMethodLabel } from '@/lib/payments';
import {
  bandsByCartLine,
  getSale,
  type ApiIssuedVoucher,
  type ApiSaleBand,
  type ApiSaleLine,
  type ApiSalePrintJob,
} from '@/api/history';
import { SoldVoucherCodes } from './SoldVoucherCodes';
import type { BoxSaleIssue } from '@/api/boxSales';
import { reportsCreditVoucher } from '@/lib/salePrinting';
import { grantsOf, walletQrFor, type ApiWalletGrant } from '@/api/wallet';
import { withPlatformCredit } from '@/lib/saleCredit';
import { platformId, taxRowsOf, ticketTotals } from '@/lib/cartWire';
import { QrCode } from './QrCode';
import { bahtText } from '@/lib/bahtText';
import { SalePrintStatus } from '@/components/printing/SalePrintStatus';
import type { CashChange } from '@/lib/changeToGive';
import { ChangeToGiveNotice } from './ChangeToGiveNotice';

/**
 * WHAT THIS SALE IS CALLED — SCRUM-203.
 *
 * The screen before this one promises a receipt number, and the number is the
 * platform's: allocated when the tender closed the sale, printed on the paper
 * in the visitor's hand, and the only handle either side of the counter can say
 * out loud. This screen used to show `sale.id` instead — a UUID nobody can read
 * back over a queue — so a visitor returning with a query and a member of staff
 * searching for their sale had no word in common.
 *
 * A sale the platform holds but has not numbered is a real state, not an error:
 * the row exists, in `tendering`, and the tender has not closed it. It says so
 * rather than reaching for an identifier.
 */
export type SaleNumber =
  /** Finalised: the platform allocated this number, e.g. "T2-000002". */
  | { kind: 'receipt'; number: string }
  /** The platform holds the sale and has not numbered it. */
  | { kind: 'recorded' }
  /** This screen has no answer about a number, and says nothing rather than guess. */
  | { kind: 'unknown' };

/** The platform's own sale ids are UUIDs; a till-local record carries something else. */
const PLATFORM_SALE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * What the platform issued for this sale: its number and — S2-11 (SCRUM-208) —
 * the bands it minted, by short code, with the lines that place each band on
 * its bracelet row.
 *
 * The number comes from the caller where the caller knows it and from the
 * platform where it does not. The ask is one GET on a screen where nothing is
 * waiting on it — the receipt and the bands have already been queued — and it
 * is skipped entirely for a sale that was never offered to the platform. A
 * refusal or a dead connection leaves the screen without a number and without
 * codes rather than with wrong ones.
 */
export interface SaleIssue {
  number: SaleNumber;
  /** Null until the platform has answered, or when it answered with no bands field at all. */
  bands: ApiSaleBand[] | null;
  lines: Pick<ApiSaleLine, 'id' | 'cartLineId'>[];
  /**
   * SCRUM-208 — the sale's print jobs, so the credit column (`CREDIT_HEADING`) is
   * shown only when the platform reported a credit-voucher printout. Null until
   * the read lands (or when it carries none).
   */
  printJobs: ApiSalePrintJob[] | null;
  /**
   * S2-14a — the wallets the platform granted for this sale, each with the ONE
   * QR its voucher printed. The credit rows draw that QR rather than one
   * seeded from the till's grant id. Null until the read lands.
   */
  grants: ApiWalletGrant[] | null;
  /**
   * SCRUM-798 — the gift vouchers the platform minted when this sale closed (a
   * Golden Ticket per unit), each with its whole code. Null until the read lands.
   */
  issuedVouchers: ApiIssuedVoucher[] | null;
}

const NOT_ASKED: SaleIssue = { number: { kind: 'unknown' }, bands: null, lines: [], printJobs: null, grants: null, issuedVouchers: null };

export function useSaleIssue(saleId: string, given?: SaleNumber, box?: BoxSaleIssue | null): SaleIssue {
  // SCRUM-883 — the answer is kept with the sale it answers, so a caller whose
  // sale changes under the same hook (the till's next sale) never reads the
  // last sale's grants for the render before the new read starts.
  const [answered, setAnswered] = useState<{ saleId: string; issue: SaleIssue }>({ saleId: '', issue: NOT_ASKED });
  const asked = answered.saleId === saleId ? answered.issue : NOT_ASKED;

  useEffect(() => {
    // The box lane already answered with its bands (offline finding 3): the
    // platform's read is unreachable, so nothing is asked and the codes come
    // from the finalise answer instead, drawn by the same rows below.
    if (box || !PLATFORM_SALE_ID.test(saleId)) return;
    let live = true;
    setAnswered({ saleId, issue: NOT_ASKED });
    void getSale(saleId)
      .then((detail) => {
        if (!live) return;
        setAnswered({ saleId, issue: {
          number: detail.sale.receiptNumber
            ? { kind: 'receipt', number: detail.sale.receiptNumber }
            : { kind: 'recorded' },
          bands: detail.bands ?? null,
          lines: detail.lines ?? [],
          printJobs: detail.printJobs ?? null,
          grants: grantsOf(detail),
          issuedVouchers: detail.issuedVouchers ?? null,
        } });
      })
      .catch(() => {
        // Nothing to say about the number or the codes, which is what `unknown` means.
      });
    return () => {
      live = false;
    };
  }, [saleId, box]);

  if (box) {
    const fromBox: SaleIssue = {
      number: box.receiptNumber ? { kind: 'receipt', number: box.receiptNumber } : { kind: 'recorded' },
      bands: box.bands,
      lines: box.lines,
      // The platform's print-job read is what shows the credit-voucher block;
      // the box lane does not carry it, so nothing pretends it did.
      printJobs: null,
      grants: null,
      // A box's offline sale mints its vouchers when it lands; History shows them then.
      issuedVouchers: null,
    };
    return given ? { ...fromBox, number: given } : fromBox;
  }

  return given ? { ...asked, number: given } : asked;
}

/** How the sale is named on screen, or null when this screen cannot name it. */
export function saleNumberLabel(number: SaleNumber): string | null {
  if (number.kind === 'receipt') return `Receipt ${number.number}`;
  if (number.kind === 'recorded') return 'Recorded — no receipt number yet';
  return null;
}

/**
 * The line under "Payment Successful": the sale's name, its total and how it
 * was paid ("Receipt T1-000123 • ฿1444.50 • Cash"). SCRUM-953 — the door
 * check-in choice after a drop-off sale (`DoorCheckInChoiceModal`) opens over
 * it, so the dialog carries the same line.
 */
export function paidLineOf(sale: Pick<Sale, 'total' | 'paymentMethod'>, number: SaleNumber): string {
  return [saleNumberLabel(number), `฿${bahtText(sale.total)}`, paymentMethodLabel(sale.paymentMethod ?? '')]
    .filter(Boolean)
    .join(' • ');
}

interface StepConfirmationProps {
  sale: Sale;
  onNewSale: () => void;
  /**
   * The sale's number where the caller already holds the platform's answer.
   * Left out, this screen asks the platform for it once.
   */
  saleNumber?: SaleNumber;
  /**
   * S2-10b — one line under the amount, for what the payment also did: the
   * Lucky Wheel voucher it used up (`components/till/RedeemVoucher`).
   */
  note?: ReactNode;
  /**
   * The bands a sale closed on the box lane minted (offline finding 3). When
   * present, the screen reads its codes from here rather than the platform's
   * sale read, which is unreachable offline.
   */
  boxIssue?: BoxSaleIssue | null;
  /**
   * SCRUM-883 — the platform's answer for this sale where the caller already
   * reads it (the till, whose customer half shows the same grants). Left out,
   * this screen asks the platform for it once.
   */
  issue?: SaleIssue;
  /**
   * SCRUM-1059 — the bands "Check in now" issued on this screen, each named for
   * the stay it was issued to (`checkinId`, the drop-off line's own). The
   * sale's read was taken before the check-in, so without these a drop-off
   * child's card went on reading "Prints at check-in" after the band printed.
   */
  checkedIn?: readonly CheckedInBand[];
  /**
   * SCRUM-1208 — this till's station and whether its account may reprint: the
   * screen then shows what each kind of paper is doing ("Sent, not confirmed")
   * with "Bands did not come out? Print again". Left out, nothing is shown.
   */
  printing?: { stationId: string | null; mayReprint: boolean };
  /**
   * SCRUM-1232 — the change still to hand back from the cash taken
   * (`changeToGive`), shown large under the paid line. Null or left out: nothing.
   */
  change?: CashChange | null;
}

/** One band "Check in now" issued: the stay, its code and the child it names. */
export interface CheckedInBand {
  id: string;
  checkinId: string;
  childName: string;
  shortCode?: string | null;
}

/**
 * SCRUM-1059 — the bands a bracelet row shows: those the sale's read placed on
 * it, then those "Check in now" issued to its drop-off child, once each. A
 * drop-off child's row says "Prints at check-in" until its bands are all here.
 */
export function rowBands(
  onRow: readonly ShownBand[],
  checkinId: string | null,
  checkedIn: readonly CheckedInBand[],
): ShownBand[] {
  const shown = new Set(onRow.map((band) => band.id));
  const issuedHere = checkinId ? checkedIn.filter((band) => band.checkinId === checkinId && !shown.has(band.id)) : [];
  return [...onRow, ...issuedHere];
}

/** What a band's line shows: its code and the child it was issued to. */
type ShownBand = Pick<ApiSaleBand, 'id' | 'childName'> & { shortCode?: string | null };

/**
 * SCRUM-484 — WHY THE ROWS FIT THEIR COLUMN. Radix draws a scroll area's
 * content in a `display: table` box, and a table is as wide as its content's
 * narrowest possible layout — which, for a row with a one-line `truncate`
 * caption, is the WHOLE caption. With the Credit Grants column beside it the
 * bracelets column is half the width, so every row was laid out wider than
 * the card and the card cut off its right end: "ALL DAY + MEAL" read "ALL",
 * a "1 Hour" badge vanished, and the credit rows lost their label's end and
 * their number. As a block the content is the column's width, the captions
 * truncate as they were meant to, and the badge keeps its place (the same
 * override the F&B and shop carts use).
 */
const ROWS_SCROLL = 'flex-1 -mx-2 px-2 [&_[data-radix-scroll-area-viewport]>div]:!block';

/**
 * The bracelet row's text and duration badge share what the icon leaves. The
 * text column starts from nothing (`flex-1`, basis 0) and takes whatever the
 * badge leaves, down to a floor of 88px, room for its longest word
 * ("bracelets"). The badge keeps its one-line width until the text is down to
 * that floor, and only then wraps. So on a narrow column the text gives way
 * first: with the Credit Grants column showing, "2× Child bracelets" goes onto
 * two lines and the caption is cut ("All Day + M…", in full on hover only), and
 * the badge wraps after it: "ALL DAY + MEAL" on two lines at 1600px, a word a
 * line at 1366 and 1280. The badge may wrap at all so that it stays inside the
 * card instead of being cut to "ALL" at its edge. Giving the badge way first
 * would not bring the ticket name back: the caption is longer than the text
 * and the badge together at those widths.
 */
const ROW_TEXT = 'min-w-[5.5rem] flex-1';

/**
 * SCRUM-931 — WHAT THE CREDIT COLUMN IS CALLED.
 *
 * The prototype's heading was "Credit Grants to Print", because it printed a
 * credit voucher per wallet as a slip of its own (`printRouting.tsx:86-119`).
 * Since SCRUM-687 a sale's F&B credit prints ON its one receipt, a CREDIT
 * VOUCHER section per wallet, and no credit-voucher job is queued — so "to
 * print" sent people looking for a slip that never comes. The column lists
 * what the sale issued, in the prototype's own words for it ("Credit grants
 * issued", its History panel and the receipt template's field): the credit
 * is on the receipt, items to collect on the receipt or their own slip.
 */
export const CREDIT_HEADING = 'Credit Grants Issued';

/**
 * SCRUM-959 — THE TWO COLUMNS IN THE SPLIT VIEW. Each column's card is a
 * query container (`@container/col`). In the split view a column's content
 * is 273px wide at 1440 and 333px at 1680, under 24rem; a desk at full width
 * gives it 425px or more (a window of 1024), so nothing below applies there.
 * Under 24rem the bracelet row's caption wraps between its words instead of
 * being cut ("1 Hour • 1 H…", staging's 03d), and the heading keeps 12px from
 * its count, which stays on one line ("Credit Grants Issued" ran into
 * "1 TOTAL" at 1680, 06d).
 */
const COLUMN_CARD = '@container/col p-6 flex flex-col bg-card/50 overflow-hidden';
const COLUMN_HEAD = 'flex items-center justify-between mb-4 border-b pb-4 md:@max-sm/col:gap-3';
const COLUMN_COUNT =
  'text-sm font-bold uppercase tracking-wide text-muted-foreground md:@max-sm/col:shrink-0 md:@max-sm/col:whitespace-nowrap';
const ROW_CAPTION = 'text-sm text-muted-foreground truncate md:@max-sm/col:whitespace-normal';
const DURATION_BADGE = 'px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wide text-center';

/**
 * SCRUM-1208 — ON AN iPad mini HELD SIDEWAYS. The counter's tills are iPad
 * minis in landscape: the desk layout at 1133 or 1024 wide, but under the
 * till's chrome and Safari's bars only some 400 to 500 pixels tall. Stacked,
 * the heading and Start New Sale left the bracelets card no room, and the
 * Printing rows (each kind's state and "Print again") never showed. Under
 * 1280 wide and wider than tall, the screen stands in two columns: the
 * heading over Start New Sale on the left, the cards on the right in a column
 * of their own that scrolls, one under the other. Under 1280 the Printing rows
 * come first in the bracelets card, above the bracelet rows, so they show
 * without scrolling. At 1280 and wider nothing here applies.
 */
const SCREEN_SIDEWAYS =
  'max-xl:landscape:grid max-xl:landscape:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] max-xl:landscape:grid-rows-[minmax(0,1fr)_auto] max-xl:landscape:gap-x-6';
const HEAD_SIDEWAYS =
  'max-xl:landscape:col-start-1 max-xl:landscape:row-start-1 max-xl:landscape:mb-0 max-xl:landscape:min-h-0 max-xl:landscape:justify-start max-xl:landscape:overflow-y-auto';
const CARDS_SIDEWAYS =
  'max-xl:landscape:col-start-2 max-xl:landscape:row-start-1 max-xl:landscape:row-span-2 max-xl:landscape:min-h-0 max-xl:landscape:grid-cols-1 max-xl:landscape:auto-rows-max max-xl:landscape:content-start max-xl:landscape:gap-4 max-xl:landscape:overflow-y-auto';
const NEW_SALE_SIDEWAYS = 'max-xl:landscape:col-start-1 max-xl:landscape:row-start-2 max-xl:landscape:mt-4';
/** The bracelets card's list: a column under 1280 so the Printing rows can stand first. */
const ROWS_LIST = 'space-y-3 max-xl:flex max-xl:flex-col max-xl:gap-3 max-xl:space-y-0';

/**
 * The short codes the platform printed on these bands (`T1-7KMQ4X`), each with
 * the child it was issued to — what staff read out when a band does not print.
 * Never the signed code: that is the gate credential and no read carries it.
 */
function BandCodes({ bands }: { bands: readonly ShownBand[] }) {
  if (bands.length === 0) return null;
  return (
    <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-sm" data-testid="band-codes">
      {bands.map((band) => (
        <span key={band.id} className="whitespace-nowrap">
          <span className="font-mono font-semibold text-foreground">{band.shortCode ?? 'No code'}</span>
          {band.childName && <span className="text-muted-foreground"> {band.childName}</span>}
        </span>
      ))}
    </div>
  );
}

function CreditGrantRow({ voucher: grant, index, qrCode }: { voucher: CreditGrant; index: number; qrCode?: string | null }) {
  const isCredit = grant.type === 'fnb_credit';
  return (
    <div className="flex items-center gap-4 bg-background border rounded-xl p-3 shrink-0">
      {/* S2-14a — an F&B credit row shows its wallet's ONE QR, the one its voucher printed. */}
      <QrCode seed={qrCode ?? grant.id} className="w-16 h-16" />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 text-muted-foreground text-sm font-medium">
          {/* `shrink-0`: in a row held to its column (ROWS_SCROLL) a long
              label would otherwise squeeze the icon rather than truncate. */}
          {isCredit ? (
            <UtensilsCrossed className="w-4 h-4 shrink-0" />
          ) : (
            <ShoppingBag className="w-4 h-4 shrink-0" />
          )}
          <span className="truncate" title={grant.label}>{grant.label}</span>
        </div>
        {isCredit ? (
          <div className="text-2xl font-bold text-primary leading-tight">
            ฿{grant.valueTHB === undefined ? '' : bahtText(grant.valueTHB)} <span className="text-base font-medium text-muted-foreground">credit</span>
          </div>
        ) : (
          <div className="text-2xl font-bold leading-tight">
            ×{grant.quantity} <span className="text-base font-medium text-muted-foreground">to collect</span>
          </div>
        )}
      </div>
      <div className="text-xs text-muted-foreground font-mono shrink-0">#{index + 1}</div>
    </div>
  );
}

export function StepConfirmation({ sale, onNewSale, saleNumber, note, boxIssue, issue: given, checkedIn = [], printing, change = null }: StepConfirmationProps) {
  const asked = useSaleIssue(given ? '' : sale.id, saleNumber, given ? null : boxIssue);
  const issue = given ? (saleNumber ? { ...given, number: saleNumber } : given) : asked;
  // SCRUM-883 — the credit rows are the platform's grants, never the till's own list.
  const creditGrants = withPlatformCredit(sale, issue.grants, !!boxIssue).creditGrants;
  // S2-11 — the codes the platform minted, on the rows they belong to, so a
  // band that fails to print can be read out and reprinted from History. The
  // platform files a band under the cart line id it was SENT, which is the
  // till's own id translated at the wire (`platformId`, lib/cartWire.ts).
  const issued = issue.bands ? bandsByCartLine(issue.bands, issue.lines) : null;
  const bandsOnRow = (lineId: string, kind: 'child' | 'adult'): ApiSaleBand[] =>
    issued?.byRow.get(`${platformId(lineId)}:${kind === 'child' ? 'kid' : 'adult'}`) ?? [];
  // Drop-off / nanny children's bands are issued through the door check-in choice
  // (now or later at check-in), never the standard sale print. SCRUM-931 — the
  // prototype left their lines out of this panel, so a drop-off sale read
  // "0 total" here while the customer display said "1 Child bracelet". The
  // child does get a bracelet: it prints when the child is checked in, on the
  // drop-off bracelet printer (SCRUM-861). So the row is listed and counted,
  // and says when it prints (`atCheckIn`). Only the child's row: an adult on
  // such a line (a redeemed booking can carry one) prints with the sale, as
  // the till's own print rule holds back the drop-off kids alone (Till.tsx,
  // `nonDropOffKids`).
  const braceletRows = sale.lines.flatMap((line) => {
    const rows: { id: string; lineId: string; kind: 'child' | 'adult'; count: number; duration: string; ticket: string; atCheckIn: boolean; checkinId: string | null }[] = [];
    if (line.kids > 0) {
      rows.push({ id: `${line.id}-c`, lineId: line.id, kind: 'child', count: line.kids, duration: line.ticketType.durationLabel, ticket: line.ticketType.name, atCheckIn: !!line.dropOff, checkinId: line.dropOff?.checkInId ?? null });
    }
    if (line.adults > 0) {
      rows.push({ id: `${line.id}-a`, lineId: line.id, kind: 'adult', count: line.adults, duration: line.ticketType.durationLabel, ticket: line.ticketType.name, atCheckIn: false, checkinId: null });
    }
    return rows;
  });

  const totalBracelets = braceletRows.reduce((sum, row) => sum + row.count, 0);
  /** The bracelets this sale prints as it closes — not those printed at check-in. */
  const printedWithSale = braceletRows.filter((row) => !row.atCheckIn).reduce((sum, row) => sum + row.count, 0);
  // Every issued band shows somewhere: a code no row claims — its line was not
  // one of these rows, or could not be placed — is listed under them.
  const onRows = new Set(braceletRows.flatMap((row) => bandsOnRow(row.lineId, row.kind).map((b) => b.id)));
  const leftover = (issue.bands ?? []).filter((b) => b.status !== 'revoked' && !onRows.has(b.id));
  // The sale's own figures, not a second computation of them (S2-09a): what is
  // read out here is what the platform charged. A sale with no quoted figures —
  // seeded history, a deployment with no ledger — is totalled from its lines by
  // the engine (`ticketTotals`, SCRUM-271), as the prototype's arithmetic did.
  const taxRows =
    sale.quoted?.taxRows ??
    taxRowsOf(ticketTotals(sale.lines, sale.discounts ?? [], sale.manualDiscounts).taxBreakdown);

  // The receipt's CONTENT follows the active receipt template. Routing is
  // unchanged. With no template configured, default to showing the breakdown.
  const receiptTpl = getPrintTemplate('receipt');
  const showTaxBreakdown = receiptTpl ? !!receiptTpl.fields.taxServiceBreakdown : true;
  const showCreditInfo = receiptTpl ? !!receiptTpl.fields.voucherInfo : true;
  /**
   * SCRUM-208 — the credit column (`CREDIT_HEADING`) is shown only once the
   * platform reports a credit printout for this sale: an item voucher, or a
   * receipt for a sale that granted wallets or items to collect, which print
   * on it (socks have no slip of their own — SCRUM-765). Until the read lands
   * it stays hidden, so it never promises paper no printer produced.
   */
  const platformPrintsCredit = reportsCreditVoucher(
    issue.printJobs ?? [],
    issue.grants,
    creditGrants.some((grant) => grant.type === 'item'),
  );
  /** The i-th grant row's place among the F&B-credit rows — the platform's person order. */
  const creditIndexOf = (i: number): number =>
    creditGrants.slice(0, i).filter((g) => g.type === 'fnb_credit').length;
  /**
   * SCRUM-1208 — the sale's paper, honestly: only for a sale the platform
   * holds and has answered for (the box lane's offline sale has no read).
   */
  const liveBands = (issue.bands ?? []).filter((b) => b.status !== 'revoked');
  const printStatus =
    printing && !boxIssue && PLATFORM_SALE_ID.test(sale.id) && issue.printJobs !== null ? (
      <SalePrintStatus
        saleId={sale.id}
        stationId={printing.stationId}
        mayReprint={printing.mayReprint}
        kidBandIds={[...liveBands.filter((b) => b.kind === 'kid').map((b) => b.id), ...checkedIn.map((b) => b.id)]}
        adultBandIds={liveBands.filter((b) => b.kind === 'adult').map((b) => b.id)}
        saleJobs={issue.printJobs}
      />
    ) : null;

  return (
    <div className={cn('flex flex-col h-full animate-in zoom-in-95 duration-500', SCREEN_SIDEWAYS)}>
      <div className={cn('flex flex-col items-center justify-center text-center mb-6', HEAD_SIDEWAYS)}>
        <div className="w-20 h-20 bg-emerald-500/20 rounded-full flex items-center justify-center mb-3 text-emerald-500">
          <CheckCircle2 className="w-11 h-11" />
        </div>
        {receiptTpl?.headerText && (
          <p className="text-muted-foreground/80 text-sm font-semibold tracking-wide mb-1">
            {receiptTpl.headerText}
          </p>
        )}
        <h2 className="text-4xl font-bold tracking-tight">Payment Successful</h2>
        <p className="text-muted-foreground mt-2 text-xl">
          {paidLineOf(sale, issue.number)}
        </p>
        <ChangeToGiveNotice change={change} className="mt-3" />
        {showTaxBreakdown && taxRows.length > 0 && (
          <p className="text-muted-foreground/80 mt-1 text-sm">
            {taxRows.map((r) => `${r.label} ฿${bahtText(r.amount)}`).join(' · ')}
          </p>
        )}
        {note && <div className="mt-2">{note}</div>}
        {issue.issuedVouchers && issue.issuedVouchers.length > 0 && (
          <div className="mt-2">
            <SoldVoucherCodes vouchers={issue.issuedVouchers} />
          </div>
        )}
        {receiptTpl?.footerText && (
          <p className="text-muted-foreground/70 mt-1 text-xs italic">
            {receiptTpl.footerText}
          </p>
        )}
      </div>

      <div className={cn('flex-1 grid gap-6 overflow-hidden', platformPrintsCredit ? 'grid-cols-2' : 'grid-cols-1', CARDS_SIDEWAYS)}>
        <Card className={COLUMN_CARD}>
          <div className={COLUMN_HEAD}>
            <div className="flex items-center gap-3">
              <Printer className="w-6 h-6 text-primary" />
              <h3 className="text-2xl font-bold">Bracelets to Print</h3>
            </div>
            <span className={COLUMN_COUNT}>
              {totalBracelets} total
            </span>
          </div>
          <ScrollArea className={ROWS_SCROLL}>
            <div className={ROWS_LIST}>
              {braceletRows.map((row) => {
                const bands = rowBands(bandsOnRow(row.lineId, row.kind), row.checkinId, checkedIn);
                return (
                <div
                  key={row.id}
                  className="flex items-center gap-4 bg-background border rounded-xl p-4 shrink-0"
                >
                  <div
                    className={cn(
                      'w-12 h-12 rounded-full flex items-center justify-center shrink-0',
                      row.kind === 'child' ? 'bg-primary/15 text-primary' : 'bg-sky-500/15 text-sky-400'
                    )}
                  >
                    {row.kind === 'child' ? <Baby className="w-6 h-6" /> : <User className="w-6 h-6" />}
                  </div>
                  <div className={ROW_TEXT}>
                    <div className="text-lg font-bold">
                      {row.count}× {row.kind === 'child' ? 'Child' : 'Adult'} bracelet{row.count > 1 ? 's' : ''}
                    </div>
                    <div className={ROW_CAPTION} title={`${row.duration} • ${row.ticket}`}>
                      {row.duration} • {row.ticket}
                    </div>
                    {row.atCheckIn && bands.length < row.count && <div className="text-sm text-muted-foreground">Prints at check-in</div>}
                    <BandCodes bands={bands} />
                  </div>
                  <div
                    className={cn(
                      DURATION_BADGE,
                      row.kind === 'child' ? 'bg-primary/15 text-primary' : 'bg-sky-500/15 text-sky-400'
                    )}
                  >
                    {row.duration}
                  </div>
                </div>
                );
              })}
              {leftover.length > 0 && (
                <div className="bg-background border rounded-xl p-4 shrink-0">
                  <div className="text-sm font-semibold text-muted-foreground">Band codes</div>
                  <BandCodes bands={leftover} />
                </div>
              )}
              {issue.bands !== null && issue.bands.length === 0 && printedWithSale > 0 && (
                <p className="text-sm text-muted-foreground px-1">
                  No issued bands are listed for this sale. Check the sale in History before handing over a band.
                </p>
              )}
              {printStatus && <div className="max-xl:order-first">{printStatus}</div>}
            </div>
          </ScrollArea>
        </Card>

        {platformPrintsCredit && (
          <Card className={COLUMN_CARD}>
            <div className={COLUMN_HEAD}>
              <div className="flex items-center gap-3">
                <UtensilsCrossed className="w-6 h-6 text-primary" />
                {/* SCRUM-931 — `CREDIT_HEADING`: issued, not "to print". */}
                <h3 className="text-2xl font-bold">{CREDIT_HEADING}</h3>
              </div>
              <span className={COLUMN_COUNT}>
                {creditGrants.length} total
              </span>
            </div>
            {!showCreditInfo ? (
              <div className="flex-1 flex items-center justify-center text-center text-muted-foreground px-4">
                Credit details hidden by the receipt template.
              </div>
            ) : creditGrants.length === 0 ? (
              <div className="flex-1 flex items-center justify-center text-center text-muted-foreground px-4">
                No credit grants for this order.
              </div>
            ) : (
              <ScrollArea className={ROWS_SCROLL}>
                <div className="space-y-3">
                  {creditGrants.map((v, i) => (
                    <CreditGrantRow
                      key={v.id}
                      voucher={v}
                      index={i}
                      qrCode={v.type === 'fnb_credit' ? walletQrFor(issue.grants, creditIndexOf(i)) : null}
                    />
                  ))}
                </div>
              </ScrollArea>
            )}
          </Card>
        )}
      </div>

      <div className={cn('mt-6', NEW_SALE_SIDEWAYS)}>
        <Button size="lg" className="w-full h-20 text-2xl font-bold" onClick={onNewSale}>
          Start New Sale
        </Button>
      </div>
    </div>
  );
}

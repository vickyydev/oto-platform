import { useEffect, useState, type ReactNode } from 'react';
import { Sale, CreditGrant } from '@/types';
import { Button } from '@/components/ui/button';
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

const ROW_CAPTION = 'text-xs text-muted-foreground truncate';
const DURATION_BADGE = 'px-2.5 py-1 rounded-full text-xs font-bold uppercase tracking-wide text-center';

/**
 * SCRUM-1236 — THE PAID SCREEN AS THE OWNER'S DESIGN DRAWS IT. Where the step
 * is 48rem wide and more (an iPad mini held sideways, a desk) it stands in two
 * columns: on the left the green paid banner, the change to give, the paper's
 * state with its Print again, the bracelets one row under another and the
 * credits two to a row, scrolling as one; on the right the receipt — the
 * sale's lines read-only, its tax rows, Paid, and Start New Sale at its foot.
 * Narrower (the split view's half) the receipt stands under the rest.
 *
 * The width is read on a frame round the screen (`FRAME`): a container query
 * styles what is inside the container, never the container itself, so with
 * the two on one element the two columns never came and on a 900x600 window
 * the paper's rows were squeezed to a sliver (the owner's responsive note).
 */
const FRAME = '@container/paid h-full min-h-0';
const SCREEN = 'flex h-full min-h-0 flex-col gap-4 overflow-y-auto @3xl/paid:grid @3xl/paid:grid-cols-[minmax(0,1fr)_320px] @3xl/paid:gap-6 @3xl/paid:overflow-hidden';
const SECTION_HEAD = 'flex items-center justify-between gap-3 pt-0.5';
const SECTION_TITLE = 'text-[13px] font-bold uppercase tracking-[0.5px] text-muted-foreground';
const SECTION_COUNT = 'shrink-0 whitespace-nowrap text-xs text-muted-foreground';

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
    <div className="flex min-w-0 items-center gap-3 rounded-[14px] border bg-card px-3 py-2.5">
      {/* S2-14a — an F&B credit row shows its wallet's ONE QR, the one its voucher printed. */}
      <QrCode seed={qrCode ?? grant.id} className="w-12 h-12 shrink-0" />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5 text-sm font-bold">
          {/* `shrink-0`: in a row held to its column (ROWS_SCROLL) a long
              label would otherwise squeeze the icon rather than truncate. */}
          {isCredit ? (
            <UtensilsCrossed className="w-4 h-4 shrink-0 text-primary" />
          ) : (
            <ShoppingBag className="w-4 h-4 shrink-0 text-primary" />
          )}
          <span className="truncate" title={grant.label}>{grant.label}</span>
        </div>
        <div className="text-xs text-muted-foreground font-mono">#{index + 1}</div>
      </div>
      {isCredit ? (
        <div className="shrink-0 text-base font-extrabold text-primary tabular-nums">
          ฿{grant.valueTHB === undefined ? '' : bahtText(grant.valueTHB)} <span className="text-xs font-medium text-muted-foreground">credit</span>
        </div>
      ) : (
        <div className="shrink-0 text-base font-extrabold tabular-nums">
          ×{grant.quantity} <span className="text-xs font-medium text-muted-foreground">to collect</span>
        </div>
      )}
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

  const receiptNumber = issue.number.kind === 'receipt' ? issue.number.number : null;

  return (
    <div className={FRAME}>
    <div className={cn(SCREEN, 'animate-in zoom-in-95 duration-500')}>
      <div className="flex min-w-0 flex-col gap-3 md:portrait:min-h-0 md:portrait:flex-1 @3xl/paid:min-h-0">
        <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
          <h2 className="text-[22px] font-bold leading-tight">Payment Successful</h2>
          {receiptTpl?.headerText && (
            <p className="ml-1.5 text-sm text-muted-foreground">{receiptTpl.headerText}</p>
          )}
        </div>
        <div className="flex items-center gap-3.5 rounded-2xl border border-emerald-600/25 bg-emerald-500/15 px-[18px] py-3.5">
          <div aria-hidden="true" className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-emerald-700 text-white">
            <CheckCircle2 className="h-7 w-7" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-lg font-extrabold leading-snug text-emerald-800 dark:text-emerald-300">
              {paidLineOf(sale, issue.number)}
            </p>
            {showTaxBreakdown && taxRows.length > 0 && (
              <p className="text-[13px] text-foreground/80">
                {taxRows.map((r) => `${r.label} ฿${bahtText(r.amount)}`).join(' · ')}
              </p>
            )}
          </div>
        </div>
        <ChangeToGiveNotice change={change} />
        {note && <div>{note}</div>}
        {issue.issuedVouchers && issue.issuedVouchers.length > 0 && (
          <div>
            <SoldVoucherCodes vouchers={issue.issuedVouchers} />
          </div>
        )}
        {receiptTpl?.footerText && (
          <p className="text-muted-foreground/70 text-xs italic">
            {receiptTpl.footerText}
          </p>
        )}

        <ScrollArea className={cn(ROWS_SCROLL, 'min-h-0')}>
          <div className="@container/grants flex flex-col gap-3 pb-1">
            {printStatus}
            <div className={SECTION_HEAD}>
              <h3 className={cn(SECTION_TITLE, 'flex items-center gap-2')}>
                <Printer aria-hidden="true" className="h-4 w-4" />
                Bracelets to Print
              </h3>
              <span className={SECTION_COUNT}>{totalBracelets} total</span>
            </div>
            <div className="flex flex-col gap-1.5">
              {braceletRows.map((row) => {
                const bands = rowBands(bandsOnRow(row.lineId, row.kind), row.checkinId, checkedIn);
                return (
                <div
                  key={row.id}
                  className="flex items-center gap-3 rounded-[14px] border bg-card px-3 py-2.5 shrink-0"
                >
                  <div
                    className={cn(
                      'w-10 h-10 rounded-full flex items-center justify-center shrink-0',
                      row.kind === 'child' ? 'bg-primary/15 text-primary' : 'bg-sky-500/15 text-sky-600'
                    )}
                  >
                    {row.kind === 'child' ? <Baby className="w-5 h-5" /> : <User className="w-5 h-5" />}
                  </div>
                  <div className={ROW_TEXT}>
                    <div className="text-sm font-bold">
                      {row.count}× {row.kind === 'child' ? 'Child' : 'Adult'} bracelet{row.count > 1 ? 's' : ''}
                    </div>
                    <div className={ROW_CAPTION} title={`${row.duration} • ${row.ticket}`}>
                      {row.duration} • {row.ticket}
                    </div>
                    {row.atCheckIn && bands.length < row.count && <div className="text-xs text-muted-foreground">Prints at check-in</div>}
                    <BandCodes bands={bands} />
                  </div>
                  <div
                    className={cn(
                      DURATION_BADGE,
                      row.kind === 'child' ? 'bg-primary/15 text-primary' : 'bg-sky-500/15 text-sky-600'
                    )}
                  >
                    {row.duration}
                  </div>
                </div>
                );
              })}
              {leftover.length > 0 && (
                <div className="rounded-[14px] border bg-card px-3 py-2.5 shrink-0">
                  <div className="text-sm font-semibold text-muted-foreground">Band codes</div>
                  <BandCodes bands={leftover} />
                </div>
              )}
              {issue.bands !== null && issue.bands.length === 0 && printedWithSale > 0 && (
                <p className="text-sm text-muted-foreground px-1">
                  No issued bands are listed for this sale. Check the sale in History before handing over a band.
                </p>
              )}
            </div>

            {platformPrintsCredit && (<>
              <div className={SECTION_HEAD}>
                {/* SCRUM-931 — `CREDIT_HEADING`: issued, not "to print". */}
                <h3 className={cn(SECTION_TITLE, 'flex items-center gap-2')}>
                  <UtensilsCrossed aria-hidden="true" className="h-4 w-4" />
                  {CREDIT_HEADING}
                </h3>
                <span className={SECTION_COUNT}>{creditGrants.length} total</span>
              </div>
              {!showCreditInfo ? (
                <p className="rounded-[14px] border bg-card px-4 py-3 text-center text-sm text-muted-foreground">
                  Credit details hidden by the receipt template.
                </p>
              ) : creditGrants.length === 0 ? (
                <p className="rounded-[14px] border bg-card px-4 py-3 text-center text-sm text-muted-foreground">
                  No credit grants for this order.
                </p>
              ) : (
                <div className="grid grid-cols-1 gap-2 @lg/grants:grid-cols-2">
                  {creditGrants.map((v, i) => (
                    <CreditGrantRow
                      key={v.id}
                      voucher={v}
                      index={i}
                      qrCode={v.type === 'fnb_credit' ? walletQrFor(issue.grants, creditIndexOf(i)) : null}
                    />
                  ))}
                </div>
              )}
            </>)}
          </div>
        </ScrollArea>
      </div>

      {/* The receipt: the sale's lines as they were paid, read-only. */}
      <aside aria-label="Receipt" className="flex min-h-0 shrink-0 flex-col gap-2 rounded-2xl border bg-card p-4 @3xl/paid:p-5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xl font-bold">Receipt</h3>
          {receiptNumber && <span className="rounded-lg border px-2.5 py-1 font-mono text-xs font-semibold">{receiptNumber}</span>}
        </div>
        <ul className="flex max-h-40 min-h-0 flex-col gap-2 overflow-y-auto @3xl/paid:max-h-none @3xl/paid:flex-1">
          {sale.lines.map((line) => (
            <li key={line.id} className="list-none rounded-[12px] border bg-background px-3 py-2.5">
              <div className="truncate text-sm font-bold" title={line.ticketType.name}>{line.ticketType.name}</div>
              {line.kids > 0 && <div className="flex justify-between text-[13px]"><span className="font-semibold">Kids</span><span className="font-semibold">× {line.kids}</span></div>}
              {line.adults > 0 && <div className="flex justify-between text-[13px]"><span className="font-semibold">Adults</span><span className="font-semibold">× {line.adults}</span></div>}
            </li>
          ))}
        </ul>
        <div className="flex flex-col border-t pt-1.5">
          {showTaxBreakdown && taxRows.map((r) => (
            <div key={r.label} className="flex items-center justify-between text-xs text-muted-foreground leading-[22px]">
              <span>{r.label}</span><span className="tabular-nums">฿{bahtText(r.amount)}</span>
            </div>
          ))}
          <div className="flex items-center justify-between leading-[38px]">
            <span className="text-xl font-bold">Paid</span>
            <span className="text-2xl font-extrabold text-primary tabular-nums">฿{bahtText(sale.total)}</span>
          </div>
        </div>
        <Button size="lg" className="w-full h-(--btn) rounded-[14px] text-base font-bold" onClick={onNewSale}>
          Start New Sale
        </Button>
      </aside>
    </div>
    </div>
  );
}

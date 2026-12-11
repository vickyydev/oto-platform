import { useEffect, useRef, useState } from 'react';
import type { ApiResponse } from '@oto/api-types';
import { BOX_WALLET_REFUSALS, bandShortCode, isBandCodeShape, normaliseBandCode, parseBandShortCode } from '@oto/shared';
import { Wristband } from '@/types';
import { getWristbandByCode, getMockWristbands } from '@/mockApi';
import { api, ApiError } from '@/api/client';
import { BOX_CREDIT_REFUSAL_CODES, lookupBandFoodOnBox, lookupWalletOnBox, scanBand, walletEntriesOf, walletKeyOf, walletSpendableSatang, wristbandOfBoxScan, wristbandOfBoxWallet } from '@/api/wallet';
import { apiBranchIdForSlug } from '@/api/catalogBridge';
import { getActiveBranch } from '@/store/catalogStore';
import { currentLane, isBoxLaneTrigger, laneStation, noteLaneFailure, useLane } from '@/lib/lane';
import { screenHidden } from '@/lib/scanChannel';
import { SCAN_PACE_GAP_MS, SCAN_PACE_QUIET_MS } from '@/lib/pageScan';
import { useScanField } from '@/lib/useScanField';
import { useDemoControls } from '@/lib/demoControls';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { ScanLine, UserRound, Wallet, AlertCircle, ArrowRight, Gift } from 'lucide-react';
import { bahtText } from '@/lib/bahtText';

/**
 * THE FIELD OPENS THE TAB ITSELF (SCRUM-790).
 *
 * A scanner plugged into the tablet types the code into this field as a
 * keyboard would. The tab used to open only on the Enter the scanner sends
 * after the code, or on a press of Load Tab; a scanner set up without that
 * Enter, and a code pasted in, left the code sitting in the field. The field
 * now tells a scan or a paste from a person typing and loads the tab itself:
 *
 *  - PASTE. Text that lands in one go is a whole code, whatever its length.
 *  - SCAN. At least `SCANNER_BURST_MIN_LENGTH` characters in a row, each within
 *    `FIELD_SCAN_GAP_MS` of the one before. A person does not type a band code
 *    at that pace. The gap is wider than the 50 ms the box's reader uses on
 *    purpose: a tablet's keyboard channel delivers keys less evenly than a
 *    laptop's, and a wrong guess here costs one early lookup, never a
 *    swallowed key.
 *  - QUIET. `FIELD_SCAN_QUIET_MS` with nothing more arriving ends the code. An
 *    Enter inside that time loads the tab at once, as it always did.
 *
 * A person typing by hand is left alone and still presses Enter or Load Tab.
 *
 * SCRUM-766 — the same pace rule now hears the scanner anywhere on the page
 * (`lib/pageScan.ts`), so a band scanned with this box not selected opens the
 * tab too: the page hands the code here through `scanned`, and the box shows
 * it. The field carries `data-reads-scans`, so while it is selected the page
 * leaves its keys to it and a scan is acted on once.
 */
export const FIELD_SCAN_GAP_MS = SCAN_PACE_GAP_MS;
export const FIELD_SCAN_QUIET_MS = SCAN_PACE_QUIET_MS;

interface ScanWristbandProps {
  onLoadTab: (wristband: Wristband) => void;
  /** When provided, shows the "continue as guest" fallback. Omit to hide it. */
  onGuest?: () => void;
  /** Override the default heading/subheading (e.g. for the History lookup). */
  title?: string;
  subtitle?: string;
  /** When set, an unknown code calls back here instead of showing the inline error. */
  onUnknownCode?: (code: string) => void;
  /**
   * SCRUM-1200 — when set (and `onUnknownCode` is not), a code no tab knows is
   * asked here as a party wristband: a band it answers opens as a tab does; no
   * answer shows the inline error as before.
   */
  findPartyBand?: (code: string) => Promise<Wristband | null>;
  /**
   * SCRUM-731 — a key the counter's scanner read (`useCounterTabScan`), looked
   * up exactly as a code typed here and handed back through `onScannedTaken`.
   */
  scanned?: string | null;
  onScannedTaken?: () => void;
}

export function ScanWristband({
  onLoadTab,
  onGuest,
  title = 'Scan Wristband',
  subtitle = "Scan or type a wristband code to load the customer's tab.",
  onUnknownCode,
  findPartyBand,
  scanned,
  onScannedTaken,
}: ScanWristbandProps) {
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [looking, setLooking] = useState(false);
  // S2-14a round 2 — the demo bands carry the allergy and prepaid-item notes
  // the stations still show from this till's own list, but NO credit: the only
  // spendable balance is a platform wallet's, so a demo band reads ฿0 rather
  // than offering money the platform does not hold.
  const presets = getMockWristbands().map(withoutLocalCredit);
  // SCRUM-515 — and only where people play, never on a real park's till.
  const showDemoBands = useDemoControls();

  // The screen this form is on can go while its lookup is out: a guest order
  // started, the station locked. The answer then belongs to nobody.
  const onScreen = useRef(true);
  useEffect(() => {
    onScreen.current = true;
    return () => {
      onScreen.current = false;
    };
  }, []);
  const inFlight = useRef(false);
  const { field, noteChange, stopWaiting, reset, onKeyDown } = useScanField((value) => submit(value));

  const submit = async (value: string, fromScanner = false) => {
    if (inFlight.current) {
      if (fromScanner) setError('Still looking up the last code. Scan again in a moment.');
      return;
    }
    inFlight.current = true;
    setLooking(true);
    // A station that answers an unknown code itself (`onUnknownCode`) asks the
    // party and the band records there; any other asks them here (SCRUM-1226).
    const found = await loadTabOrPartyBand(value, onUnknownCode ? undefined : findPartyBand, !onUnknownCode);
    inFlight.current = false;
    setLooking(false);
    if (!onScreen.current || (fromScanner && screenHidden())) return;
    // A code that opened nothing stays in the field, selected: the next scan
    // or paste replaces it instead of being added to its end.
    const keepForReplacing = () => {
      if (document.activeElement === field.current) field.current?.select();
    };
    if (found.error) {
      setError(found.error);
      keepForReplacing();
      return;
    }
    const wb = found.wristband;
    if (!wb) {
      if (onUnknownCode) {
        setError(null);
        // The station asks on (a party wristband?) and says so itself when nothing answers: the
        // code stays selected meanwhile, so the next scan replaces it here as well.
        keepForReplacing();
        onUnknownCode(value.trim());
        return;
      }
      // SCRUM-1226 — no wristband of this park carries the code: a refusal,
      // never a dead end (the guest button sits under these words).
      setError(`${noTabFoundTitle(value)}. ${NO_TAB_FOUND_HINT}`);
      keepForReplacing();
      return;
    }
    setError(null);
    onLoadTab(wb);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    stopWaiting();
    if (!code.trim()) return;
    void submit(code);
  };

  useEffect(() => {
    if (!scanned) return;
    onScannedTaken?.();
    // SCRUM-766 — the box shows what was scanned, and a code that opens
    // nothing stays in it under the same words as a typed one.
    reset();
    setCode(scanned);
    void submit(scanned, true);
    // Asked once per key: `submit` and the callback are fresh on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scanned]);

  return (
    // Centred by the block's own auto margins rather than `justify-center`: a
    // centred column that is taller than the screen (a tablet held sideways is
    // 820px tall, and ten demo bands plus the guest button are more) overflows
    // at BOTH ends, with the heading under the header and "continue as guest"
    // below the fold and nothing to scroll. Auto margins centre the block when
    // there is room and give way to a scroll when there is not.
    <div className="h-full flex flex-col items-center p-6 overflow-y-auto animate-in fade-in duration-500">
      <div className="w-full max-w-2xl my-auto">
        <div className="flex flex-col items-center text-center mb-8">
          <div className="w-20 h-20 rounded-2xl bg-primary/20 text-primary flex items-center justify-center mb-4">
            <ScanLine className="w-10 h-10" />
          </div>
          <h2 className="text-3xl font-bold tracking-tight">{title}</h2>
          <p className="text-muted-foreground mt-2 text-lg">{subtitle}</p>
        </div>

        <form onSubmit={handleSubmit} className="flex gap-3 mb-3">
          <Input
            ref={field}
            autoFocus
            data-reads-scans=""
            // Band codes carry letters (`T1-7KMQ4X`), so no numbers-first keyboard.
            inputMode="text"
            autoCapitalize="characters"
            autoCorrect="off"
            autoComplete="off"
            spellCheck={false}
            value={code}
            onChange={(e) => {
              const next = e.target.value;
              const native = e.nativeEvent as InputEvent;
              noteChange(next, next.length - code.length, native.timeStamp, native.inputType === 'insertFromPaste');
              setCode(next);
              if (error) setError(null);
            }}
            onKeyDown={onKeyDown}
            placeholder="Wristband code e.g. 1001"
            className="h-16 text-2xl px-5"
          />
          <Button type="submit" size="lg" className="h-16 px-8 text-xl gap-2" disabled={!code.trim() || looking}>
            Load Tab
            <ArrowRight className="w-5 h-5" />
          </Button>
        </form>

        {error && (
          <div className="flex items-center gap-2 text-destructive text-sm mb-4">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
        {/* SCRUM-1226 — a code that opened nothing is never a dead end: the order goes on as a guest's. */}
        {error && !looking && onGuest && (
          <Button type="button" variant="outline" className="mb-4 gap-2" onClick={onGuest} data-testid="unknown-code-guest">
            <UserRound className="w-4 h-4" />
            Continue as guest
          </Button>
        )}

        {showDemoBands && <div className="mt-6">
          <div className="text-xs font-bold uppercase tracking-wide text-muted-foreground mb-3">
            Demo wristbands
          </div>
          <div className="grid grid-cols-2 gap-3">
            {presets.map((wb) => (
              <Card
                key={wb.id}
                role="button"
                tabIndex={0}
                onClick={() => void submit(wb.code)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    void submit(wb.code);
                  }
                }}
                className="p-4 flex items-center gap-3 cursor-pointer select-none hover:border-primary/60 transition-all active:scale-[0.98]"
              >
                <div className="w-11 h-11 rounded-xl bg-muted text-muted-foreground flex items-center justify-center shrink-0">
                  <UserRound className="w-6 h-6" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="font-bold leading-tight truncate">{wb.customerNickname}</div>
                  <div className="text-xs text-muted-foreground font-mono">#{wb.code}</div>
                  {wb.foodProvision?.mode === 'prepaid_items' && (
                    <div className="mt-1 inline-flex items-center gap-1 rounded-md border border-violet-500/40 bg-violet-500/10 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-violet-300">
                      <Gift className="w-3 h-3" />
                      Prepaid food
                    </div>
                  )}
                </div>
                <div className="text-right shrink-0">
                  {wb.foodProvision?.mode === 'prepaid_credit' ? (
                    <>
                      <div className="flex items-center gap-1 text-xs text-violet-300 justify-end">
                        <Gift className="w-3 h-3" />
                        prepaid
                      </div>
                      <div className="font-bold tabular-nums text-violet-300">฿{bahtText(wb.creditBalanceTHB)}</div>
                    </>
                  ) : (
                    <>
                      <div className="flex items-center gap-1 text-xs text-muted-foreground justify-end">
                        <Wallet className="w-3 h-3" />
                        credit
                      </div>
                      <div className="font-bold tabular-nums text-primary">฿{bahtText(wb.creditBalanceTHB)}</div>
                    </>
                  )}
                </div>
              </Card>
            ))}
          </div>
        </div>}

        {onGuest && (
          <>
            <div className="mt-8 flex items-center gap-4">
              <div className="h-px flex-1 bg-border" />
              <span className="text-xs uppercase tracking-wide text-muted-foreground">or</span>
              <div className="h-px flex-1 bg-border" />
            </div>

            <Button
              variant="outline"
              size="lg"
              className="w-full h-16 text-xl gap-3 mt-6"
              onClick={onGuest}
            >
              <UserRound className="w-6 h-6" />
              No wristband — continue as guest
            </Button>
          </>
        )}
      </div>
    </div>
  );
}

/**
 * A band from this till's own demo list, with no spendable credit on it and no
 * prepaid items to serve: the only spendable balance is a platform wallet's,
 * and the only servable entitlements are a platform stay's (SCRUM-494).
 */
function withoutLocalCredit(wb: Wristband): Wristband {
  return {
    ...wb,
    creditBalanceTHB: 0,
    ledger: undefined,
    ...(wb.foodProvision?.items ? { foodProvision: { ...wb.foodProvision, items: [] } } : {}),
  };
}

/**
 * THE PLATFORM FIRST (plan §2.3): a band's code, its short code or a
 * voucher's `QR-…` names a real wallet — balance, ledger, and the key the
 * confirm press spends. A key no wallet carries falls back to this till's
 * demo band list (allergy and food notes only); a key neither knows is the
 * unknown-code path (`wristband: null`, no error).
 *
 * A lookup that could not be made is never read as "no credit": when the
 * platform cannot be reached (round-2 gate, finding 6) the station still
 * loads the band it holds itself — its notes, with ฿0 credit — and only a band
 * it does not hold is refused, in the platform's words when it answered and the
 * connection's when it did not.
 *
 * Staging F3 — A TILL WORKING THROUGH ITS BOX ASKS THE BOX (`wallet.lookup`),
 * which holds the branch's balance snapshot and the day's offline cap: the tab
 * offers the credit the box will really take, and the box's refusals are shown
 * in its words. A till still on the platform lane whose call meets a dropped
 * link moves to its box for this scan, as every other call does.
 */
export async function loadScannedTab(value: string): Promise<{ wristband: Wristband | null; error: string | null }> {
  const local = getWristbandByCode(value);
  const station = laneStation();
  if (station && currentLane() === 'box') return loadFromBox(station, value, local);
  try {
    // SCRUM-494 — the wallet and, beside it, the child's stay at this park:
    // the allergy alert, the food consent and the prepaid items.
    const wb = await scanBand(value, apiBranchIdForSlug(getActiveBranch().id));
    if (wb) return { wristband: wb, error: null };
  } catch (err) {
    if (station && isBoxLaneTrigger(err)) {
      noteLaneFailure(err);
      return loadFromBox(station, value, local);
    }
    if (local) return { wristband: withoutLocalCredit(local), error: null };
    const said = err instanceof ApiError ? err.message : null;
    return { wristband: null, error: said
      ? `The platform could not look this band up: ${said}`
      : 'Could not reach the platform to look this band up — check the connection and scan again.' };
  }
  return { wristband: local ? withoutLocalCredit(local) : null, error: null };
}

/**
 * SCRUM-1200 — the tab a code opens, or, when no tab knows it (no wallet, no
 * stay, no error), the party wristband `findPartyBand` answers for it.
 *
 * SCRUM-1226 — and when no party answers either, the park's own band records:
 * a plain ticket wristband opens its own tab with no credit (`plainBandTab`).
 * `askBandRecords` false: exactly the party step as before (the F&B station
 * asks the records itself, after its own party look-up).
 */
export async function loadTabOrPartyBand(
  value: string,
  findPartyBand?: (code: string) => Promise<Wristband | null>,
  askBandRecords = true,
): Promise<{ wristband: Wristband | null; error: string | null }> {
  const looked = await loadScannedTab(value);
  if (looked.error || looked.wristband) return looked;
  const party = findPartyBand ? await findPartyBand(value.trim()) : null;
  if (party) return { wristband: party, error: null };
  if (!askBandRecords) return looked;
  const plain = await plainBandTab(apiBranchIdForSlug(getActiveBranch().id), value);
  return plain ? { wristband: plain, error: null } : looked;
}

// --- SCRUM-1226: a wristband with no tab still takes an order ---------------------------

/** The refusal's title for a code no wristband of this park carries. */
export const noTabFoundTitle = (code: string) => `No tab found for "${code.trim()}"`;
/** What staff do next: the order is never stuck on an unknown code. */
export const NO_TAB_FOUND_HINT = 'Check the code, or take the order as a guest.';

type BandHolderRead = ApiResponse<'/sales/band-holder', 'get'>;

/**
 * SCRUM-1226 — A PLAIN WRISTBAND OPENS ITS OWN TAB.
 *
 * A ticket wristband carries no wallet and no stay, so the counter scan knew
 * nothing of it and the station said "No tab found": nobody wearing one could
 * order food. The park's band records are asked now — the read the Tickets
 * till's band lookup uses (`GET /sales/band-holder`, `pos:checkin:read`,
 * which every counter role holds) — and a band they name opens its own tab:
 * the holder's name where one is recorded, else the band's kind, with the
 * printed short code (the party band's wording), and ฿0 credit. The order is
 * paid the normal ways; the only credit offered is its member's (below).
 *
 * Null for a code no band of this branch carries, an unclear short code, or a
 * read that could not be made: the station then refuses, with its guest button.
 *
 * Owner's answer of 11 December 2026 — the band's family is then read
 * (`GET /wallets/band-family`) and folded in (`withBandFamily`). A family read
 * that cannot be made leaves the tab exactly as it was.
 */
export async function plainBandTab(branchApiId: string | null, code: string): Promise<Wristband | null> {
  const key = code.trim();
  if (!branchApiId || !key) return null;
  let tab: Wristband;
  try {
    const holder = await api.get<ApiResponse<'/sales/band-holder', 'get'>>(`/sales/band-holder?${new URLSearchParams({ band: key, branchId: branchApiId })}`);
    if (!holder.found) return null;
    tab = plainBandTabOf(holder, key);
  } catch {
    return null;
  }
  try {
    const family = await api.get<ApiResponse<'/wallets/band-family', 'get'>>(`/wallets/band-family?${new URLSearchParams({ key, branchId: branchApiId })}`);
    return withBandFamily(tab, family);
  } catch {
    return tab;
  }
}

type BandFamilyRead = ApiResponse<'/wallets/band-family', 'get'>;

/**
 * SCRUM-1226 — WHAT THE TILL KNOWS OF A PLAIN BAND'S WEARER, on its tab.
 *
 * A kid band issued to a saved child carries that child's allergy / medical
 * line and food restriction, which the order shows in the banner a stay's
 * child shows (`FoodSafetyBanner`); nothing when there are none. The band's
 * member is named on the order as a member's band names it (`memberId`), so
 * the prep ticket carries the member's children's allergy line it already
 * prints for a member's order.
 *
 * And the member's credit: the wallet the platform offers for the member
 * (`credit`) is the tab's credit, its balance and ledger read as a member's
 * own band reads them (`wristbandOfWallet`), preselected on the payment's
 * credit card and spent by that wallet's key (`creditKey`, `walletKeyOf`)
 * through the same wallet tender. A band of no member, or a member with no
 * credit, keeps ฿0.
 */
export function withBandFamily(tab: Wristband, family: BandFamilyRead): Wristband {
  if (!family.found) return tab;
  const kid = family.child;
  const credit = family.credit;
  const spendable = credit ? walletSpendableSatang(credit.wallet) : 0;
  return {
    ...tab,
    ...(family.memberId ? { memberId: family.memberId } : {}),
    ...(kid ? { holderName: kid.name } : {}),
    ...(kid?.allergiesMedical ? { allergiesMedical: kid.allergiesMedical } : {}),
    ...(kid?.foodRestrictions ? { foodRestrictions: kid.foodRestrictions } : {}),
    ...(credit && spendable > 0
      ? { creditBalanceTHB: spendable / 100, ledger: walletEntriesOf(credit.ledger), creditKey: credit.key,
        creditWalletId: credit.wallet.id, shareableCreditSatang: Math.min(spendable, credit.wallet.shareableCreditSatang ?? 0) }
      : {}),
  };
}

/** The tab for a band the park's records name: its own id, the scanned key, no credit. */
export function plainBandTabOf(holder: Extract<BandHolderRead, { found: true }>, key: string): Wristband {
  const wearer = holder.name?.trim() || (holder.kind === 'kid' ? 'Child' : 'Adult');
  return {
    id: holder.bandId,
    code: key.trim(),
    customerNickname: holder.shortCode ? `${wearer} · ${holder.shortCode}` : wearer,
    creditBalanceTHB: 0,
    gateAccess: false,
  };
}

/** The one line a band the box could not check opens with, on the payment's credit card. */
export const BAND_NOT_CHECKED_ON_BOX =
  'This counter’s box could not check this wristband, so it carries no credit here. Take the order in cash or card.';

/** The short code printed under a band, for a key of a band's shape (its QR or its short code). Null otherwise. */
function printedBandCode(key: string): string | null {
  if (isBandCodeShape(key)) return bandShortCode(key) ?? normaliseBandCode(key);
  const short = parseBandShortCode(key);
  return short ? `${short.prefix}-${short.tail}` : null;
}

/**
 * SCRUM-1226 — on the box lane, a key of a wristband's shape that the box
 * cannot name (no stay, no wallet copy, or no answer) still opens: its own
 * tab, ฿0 credit, and `note` saying why on the credit card. Null for a key that
 * is no band's shape, which keeps its refusal.
 */
function uncheckedBandTab(key: string, note: string): Wristband | null {
  const printed = printedBandCode(key);
  if (!printed) return null;
  return { id: key, code: key, customerNickname: `Wristband · ${printed}`, creditBalanceTHB: 0, gateAccess: false, creditNote: note };
}

/**
 * The box lane's half of the scan. The box's refusal of credit (the cap, an
 * expired wallet, a wallet it holds no copy of, a snapshot too old) still
 * opens the station's own band, or the wallet the box named, with no credit and
 * the box's words on it; a key the box knows nothing of and the station does
 * not hold is refused in those same words.
 *
 * SCRUM-498 — the box is asked for the child's stay first (`checkin.band_food`):
 * the allergy alert, the food consent and the prepaid items reach the order as
 * they do online, and a stay the box knows opens the tab whatever it says
 * about credit.
 *
 * SCRUM-1226 — a key of a wristband's shape the box cannot name (no stay, no
 * copy of a wallet, or no answer at all) is never refused: it opens its own
 * tab with ฿0 and one line on the credit card saying it could not be checked.
 * Only a key of no band's shape keeps the refusal.
 */
async function loadFromBox(
  stationId: string,
  value: string,
  local: Wristband | null,
): Promise<{ wristband: Wristband | null; error: string | null }> {
  const key = value.trim();
  if (!key) return { wristband: null, error: null };
  const base = local ? withoutLocalCredit(local) : null;
  // A box that cannot answer the stay still answers the credit; its refusal reaches the till there.
  const food = await lookupBandFoodOnBox(stationId, key).catch(() => null);
  try {
    const read = await lookupWalletOnBox(stationId, key);
    return { wristband: wristbandOfBoxScan(food, read, key, base), error: null };
  } catch (err) {
    const said = err instanceof ApiError ? err.message : null;
    const stayTab = food?.stay ? wristbandOfBoxScan(food, null, key) : null;
    if (err instanceof ApiError && BOX_CREDIT_REFUSAL_CODES.includes(err.code)) {
      if (stayTab) return { wristband: { ...stayTab, creditNote: err.message }, error: null };
      if (base) return { wristband: { ...base, creditNote: err.message }, error: null };
      const walletId = (err.details as { walletId?: unknown } | undefined)?.walletId;
      if (typeof walletId === 'string') {
        // The box knows the wallet (its credit has expired): the tab opens, ฿0.
        return { wristband: { id: walletId, code: key, customerNickname: 'Guest', creditBalanceTHB: 0, gateAccess: false,
          creditNote: err.message }, error: null };
      }
      // SCRUM-1226 — a wristband the box holds no wallet for still takes an order, ฿0.
      const band = uncheckedBandTab(key, err.code === BOX_WALLET_REFUSALS.unknown.code ? BAND_NOT_CHECKED_ON_BOX : err.message);
      if (band) return { wristband: band, error: null };
      return { wristband: null, error: err.message };
    }
    if (stayTab) return { wristband: said ? { ...stayTab, creditNote: said } : stayTab, error: null };
    if (base) return { wristband: base, error: null };
    const band = uncheckedBandTab(key, BAND_NOT_CHECKED_ON_BOX);
    if (band) return { wristband: band, error: null };
    return { wristband: null, error: said
      ? `This counter’s box could not look this band up: ${said}`
      : 'Could not reach this counter’s box to look this band up — check the connection and scan again.' };
  }
}

/**
 * SCRUM-483 — A BAND HELD WHEN THE COUNTER MOVES TO ITS BOX.
 *
 * A band scanned while the counter was online carries the platform's whole
 * balance. When the link drops before payment the counter works through its
 * box, which will take only what its snapshot and the day's offline cap allow
 * — so the guest's screen could say the credit covers an order the box will
 * then only part-pay. The held band is read again on the box (`wallet.lookup`,
 * as a scan on the box lane is) and its credit replaced by what the box will
 * really take, the cap's sentence with it.
 *
 * Only the credit is replaced; the band's stay, notes and prepaid items stay
 * as they were read. Only a band showing credit is asked about, because a band
 * with none has nothing to over-promise. A box that does not answer at all
 * leaves the band as it was: the press then meets the box, as before.
 */
export type HeldBandCredit = { creditBalanceTHB: number; creditNote?: string };

export async function rereadHeldBandOnBox(held: Wristband): Promise<HeldBandCredit | null> {
  const station = laneStation();
  const key = walletKeyOf(held).trim();
  if (!station || currentLane() !== 'box' || !key || held.creditBalanceTHB <= 0) return null;
  try {
    const tab = wristbandOfBoxWallet(await lookupWalletOnBox(station, key), key);
    return { creditBalanceTHB: tab.creditBalanceTHB, ...(tab.creditNote ? { creditNote: tab.creditNote } : {}) };
  } catch (err) {
    if (err instanceof ApiError && BOX_CREDIT_REFUSAL_CODES.includes(err.code)) {
      return { creditBalanceTHB: 0, creditNote: err.message };
    }
    return null;
  }
}

/** The held band with its credit replaced by the box's answer. */
export function withHeldBandCredit(held: Wristband, credit: HeldBandCredit): Wristband {
  const { creditNote: _previous, ...rest } = held;
  return { ...rest, ...credit };
}

/**
 * Re-read the held band on the box the moment the counter moves there.
 * `canReread` is asked when the lane moves and again when the box answers:
 * a station passes false once the payment has taken any money, so a figure
 * already being settled is never changed under it. The answer is applied only
 * while the same band is still held.
 */
export function useHeldBandOnBox(
  held: Wristband | null,
  apply: (next: Wristband) => void,
  canReread: () => boolean,
): void {
  const lane = useLane();
  const previousLane = useRef(lane);
  const latest = useRef({ held, apply, canReread });
  latest.current = { held, apply, canReread };
  useEffect(() => {
    const was = previousLane.current;
    previousLane.current = lane;
    if (was === 'box' || lane !== 'box') return;
    const band = latest.current.held;
    if (!band || !latest.current.canReread()) return;
    let live = true;
    void rereadHeldBandOnBox(band).then((credit) => {
      const now = latest.current.held;
      if (!live || !credit || !now || walletKeyOf(now) !== walletKeyOf(band) || !latest.current.canReread()) return;
      latest.current.apply(withHeldBandCredit(now, credit));
    });
    return () => { live = false; };
  }, [lane]);
}

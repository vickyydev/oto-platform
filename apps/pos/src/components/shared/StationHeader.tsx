import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'wouter';
import { AlertTriangle, ChevronDown, Lock, Maximize, Minimize, Monitor, Settings } from 'lucide-react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { OperatorBadge } from '@/components/auth/OperatorBadge';
import { useOperator } from '@/auth/OperatorContext';
import { useStationLinkReading } from '@/components/shared/StationLinkBanner';
import { usePricingModeAnswer } from '@/components/shared/PricingModeIndicator';
import { SettingsWindow, type CustomerScreenControl, type SettingsSection } from '@/components/shared/SettingsWindow';
import { printerFaults, useStationPrinters } from '@/components/printing/PrinterAlertBanner';
import { PrintingPanel } from '@/components/printing/PrintingPanel';
import { overstayWords, useOverstayCounts } from '@/components/dropoff/OverstayBanner';
import { sellableRestockAlerts, useSellableStockVersion } from '@/api/stock';
import { UnreadBadge } from '@/components/mobile/messaging/UnreadBadge';
import { useInboxAttention } from '@/hooks/useInboxAttention';
import { seesCheckIn } from '@/lib/checkInAccess';
import { isFnbStation } from '@/lib/fnbStation';
import { useStation } from '@/station/StationContext';
import { focusApplies, useFocusMode } from '@/lib/focusMode';
import { attentionCount, linkNeedsAttention, needAttentionWords, settingsButtonName } from '@/lib/tillAttention';
import { pairedDisplayNotice } from '@/lib/customerDisplayPref';
import logoUrl from '@/assets/logo-oto.png';

export type { CustomerScreenControl } from '@/components/shared/SettingsWindow';

type Surface = 'tickets' | 'fnb' | 'merch' | 'parties' | 'dropoff' | 'history' | 'today' | 'messages';

interface StationHeaderProps {
  /** Which staff surface is currently active — highlights its tab. */
  active: Surface;
  /**
   * SCRUM-1213 — the customer screen, on the pages that have the display
   * harness (Tickets, F&B, Shop): the "Customer screen" button at the right of
   * the row and its entry in Settings → Display.
   */
  customerScreen?: CustomerScreenControl & { openWindow?: () => void };
}

/**
 * SCRUM-1213 — THE TILL'S ONE TOP ROW, for an iPad mini.
 *
 * One row, 56px high (`h-14`), on every staff page that draws this header.
 * SCRUM-1236 (the owner's design of 11 December) regrouped it:
 *  - left: the logo and the account chip (the name cut at 150px);
 *  - middle: the tabs in one rounded band, the active one a filled pill, in
 *    their old order and to their old destinations, the Check-in tab for
 *    managers only (`seesCheckIn`) with the amber overdue count, and the
 *    messages tab, which reads "Inbox", with its unread count;
 *  - right, every control together: the Customer screen button on the
 *    selling pages (the monitor icon alone), the Focus button, the Settings
 *    button (with a red count when something needs attention) and Lock.
 *
 * The row never wraps. Its clusters keep their content width except the
 * account chip, which gives way first (its name cuts shorter), so at 1024px a
 * manager's eight tabs sit whole on the row. Below 1024px (an upright tablet,
 * never the iPad mini) the tab band may give way too and scrolls to the active
 * tab (SCRUM-881) rather than wrap or squeeze a label.
 *
 * What the old second row and chips carried is in the Settings window
 * (`SettingsWindow`): the people counter, the branch switcher, the printer
 * light and the Printing button, the cash action, the theme switches and the
 * pricing chip; the station link strip, the printer alert, the low-stock strip
 * and the overdue bar no longer sit under the row. The header still READS all
 * of them (the link, the printers, the stock, the pricing poll that keeps the
 * cart's rate live) so the count is right with the window closed. Messages
 * that appear at the moment of use stay where they are.
 *
 * Measured at nine widths, a manager's and a reception account's, in
 * `test/scrum-505-header-widths.test.ts` and `test/scrum-505-review-sweep.test.ts`.
 */
/**
 * SCRUM-1236 — the tabs sit in one rounded band, the active one a filled pill
 * in the till's own colour (the owner's 11 December design). Each tab keeps
 * the row's 44px press height; the band is 48px inside the 56px row.
 */
const baseBtn =
  'shrink-0 whitespace-nowrap rounded-full px-3 h-(--tab) flex items-center gap-1.5 text-sm font-semibold transition-colors narrow:px-2.5 narrow:text-[13px]';
const activeBtn = `${baseBtn} bg-primary text-primary-foreground shadow-sm`;
const idleBtn = `${baseBtn} text-muted-foreground hover:text-foreground hover:bg-background/70`;
/**
 * A square control on the row: the Settings, Focus and Lock buttons. 44px;
 * under 1000px wide 36px, as the owner's responsive note draws them (`--icon`).
 */
const iconBtn =
  'relative shrink-0 h-(--icon) w-(--icon) rounded-[12px] border bg-card/60 flex items-center justify-center text-foreground hover:bg-muted transition-colors narrow:rounded-[10px]';

/** One tab of the band. */
interface TabSpec {
  key: Surface;
  label: string;
  href: string;
  title?: string | undefined;
  extra?: ReactNode;
}

/** The tab band's own edge: the active tab is shown clear of it. */
const BAND_PAD = 4;
/** Room kept for the "More" tab when some tabs go into it. */
const MORE_WIDTH = 84;

/**
 * SCRUM-881 / SCRUM-1236 — THE BAND SHOWS THE SURFACE THE TILL IS ON, ON ONE ROW.
 *
 * Only below 1024px can the band run out of room (see above). The owner's
 * responsive note: no scrollbar, ever, and never a second row; the last tabs
 * that do not fit go into a "More" menu, the active one always kept on the
 * band. Each tab's width is read while it is drawn and kept, so a tab in the
 * menu is still counted when the window grows again. Read again whenever the
 * band's width or a tab's changes — a count arriving, a window resized, the
 * face loading after the first paint. As before, if the band ever ends
 * part-way through the active tab (the active tab is the band's one plain
 * `span`), it is moved just far enough to show it whole.
 */
function useTabsThatFit(keys: Surface[], active: Surface, focus: boolean) {
  const navRef = useRef<HTMLElement>(null);
  const bandRef = useRef<HTMLDivElement>(null);
  const widths = useRef(new Map<Surface, number>());
  const [moved, setMoved] = useState<Surface[]>([]);
  const order = keys.join(',');
  useLayoutEffect(() => {
    const nav = navRef.current;
    const band = bandRef.current;
    if (!nav || !band) return;
    const fit = () => {
      for (const el of Array.from(nav.querySelectorAll<HTMLElement>(':scope > [data-tab]'))) {
        widths.current.set(el.dataset.tab as Surface, el.getBoundingClientRect().width);
      }
      const style = getComputedStyle(nav);
      const gap = parseFloat(style.columnGap) || 0;
      const pad = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
      const room = band.clientWidth;
      const all = order.split(',') as Surface[];
      const need = (list: Surface[], more: boolean) =>
        list.reduce((sum, key) => sum + (widths.current.get(key) ?? 0), 0) +
        gap * Math.max(0, list.length - 1 + (more ? 1 : 0)) + pad + (more ? MORE_WIDTH : 0);
      const kept = [...all];
      if (need(kept, false) > room + 0.5) {
        while (kept.length > 1 && need(kept, true) > room + 0.5) {
          // The last tab that is not the active one goes first.
          const at = kept.map((k, i) => [k, i] as const).reverse().find(([k]) => k !== active)?.[1];
          if (at === undefined) break;
          kept.splice(at, 1);
        }
      }
      const next = all.filter((k) => !kept.includes(k));
      setMoved((prev) => (prev.join(',') === next.join(',') ? prev : next));
      const tab = nav.querySelector(':scope > span');
      if (!tab) return;
      const bandBox = nav.getBoundingClientRect();
      const box = tab.getBoundingClientRect();
      if (box.left < bandBox.left + BAND_PAD) nav.scrollLeft -= bandBox.left + BAND_PAD - box.left;
      else if (box.right > bandBox.right - BAND_PAD) nav.scrollLeft += box.right - (bandBox.right - BAND_PAD);
    };
    fit();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(fit);
    observer.observe(band);
    observer.observe(nav);
    for (const tab of Array.from(nav.children)) observer.observe(tab);
    return () => observer.disconnect();
    // `focus`: leaving Focus mode draws the band again, and it is measured again.
  }, [order, active, focus, moved]);
  return { navRef, bandRef, moved };
}

/**
 * SCRUM-1236 — "More": the tabs that did not fit on a narrow row, to their
 * own destinations, each with its count.
 */
function MoreTabs({ tabs }: { tabs: TabSpec[] }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" className={idleBtn} data-testid="more-tabs">
          More
          <ChevronDown className="w-4 h-4" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-40">
        {tabs.map((tab) => (
          <DropdownMenuItem key={tab.key} asChild>
            <Link href={tab.href} title={tab.title} className="flex min-h-11 items-center gap-2 font-semibold">
              {tab.label}
              {tab.extra}
            </Link>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The amber count on the Check-in tab: the overdue bar's number, the bar's words in its tooltip. */
function OverdueCount({ overdue, dueSoon }: { overdue: number; dueSoon: number }) {
  const n = overdue + dueSoon;
  if (n <= 0) return null;
  return (
    <span
      aria-hidden="true"
      data-testid="checkin-overdue-count"
      // The overdue bar's own wash and inks (SCRUM-879): readable on both themes.
      className="min-w-[20px] h-5 px-1.5 rounded-full border border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300 text-[11px] font-bold flex items-center justify-center leading-none"
    >
      {n > 99 ? '99+' : n}
    </span>
  );
}

/** How long the paired-display notice stays up by itself. */
const NOTICE_MS = 6000;

/**
 * The Customer screen button: "Show customer display" / "Hide customer display"
 * to a screen reader and a test.
 *
 * SCRUM-1213 — while a paired display carries the customer screen
 * (`control.onDisplay`), the page draws no customer half, so a press never
 * toggles one that would not appear: it opens a small card under the button
 * saying where the screen is. A second press, a press elsewhere or a few
 * seconds close it; the card floats, so the row never moves.
 */
export function CustomerScreenButton({
  control,
  compact,
  iconOnly = false,
}: {
  control: CustomerScreenControl & { openWindow?: () => void };
  compact: boolean;
  /** SCRUM-1236 — the top row draws the monitor icon alone, a square like its neighbours; "Customer screen" is its tooltip. */
  iconOnly?: boolean;
}) {
  const onDisplay = control.onDisplay ?? [];
  const [notice, setNotice] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const showNotice = notice && onDisplay.length > 0;

  useEffect(() => {
    if (!showNotice) return;
    const close = () => setNotice(false);
    const timer = window.setTimeout(close, NOTICE_MS);
    const outside = (event: PointerEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) close();
    };
    document.addEventListener('pointerdown', outside);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('pointerdown', outside);
    };
  }, [showNotice]);

  if (!control.onToggle && !control.openWindow) return null;
  // SCRUM-1236 — on the row, a square like its neighbours (`--icon`: 44px, 36px under 1000px wide).
  const className = `shrink-0 flex items-center gap-2 rounded-[12px] border text-sm font-semibold transition-colors ${
    iconOnly ? 'h-(--icon) w-(--icon) justify-center narrow:rounded-[10px]' : 'h-11 px-3'
  } ${control.shown || showNotice ? 'bg-muted text-foreground' : 'bg-card/60 hover:bg-muted'}`;
  const label = iconOnly ? null : <span className={compact ? undefined : 'hidden min-[1100px]:inline'}>Customer screen</span>;
  const icon = <Monitor className={iconOnly ? 'w-5 h-5 shrink-0' : 'w-4 h-4 shrink-0'} />;

  if (onDisplay.length) {
    return (
      <div ref={wrapRef} className="relative shrink-0">
        <button
          type="button"
          onClick={control.openWindow ?? (() => setNotice((open) => !open))}
          aria-label="Customer screen: on the paired display"
          aria-haspopup={control.openWindow ? "dialog" : undefined}
          aria-expanded={control.openWindow ? undefined : showNotice}
          title="Customer screen"
          className={className}
        >
          {icon}
          {label}
        </button>
        {showNotice && (
          <div
            role="status"
            data-testid="customer-screen-notice"
            className="absolute right-0 top-full z-50 mt-2 w-80 max-w-[calc(100vw-1.5rem)] rounded-xl border border-sky-500/40 bg-card p-3 text-sm leading-snug text-foreground shadow-lg"
          >
            <div className="flex items-start gap-2">
              <Monitor className="mt-0.5 h-4 w-4 shrink-0 text-sky-600 dark:text-sky-300" />
              <p>{pairedDisplayNotice(onDisplay)}</p>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={control.onToggle}
      aria-label={control.shown ? 'Hide customer display' : 'Show customer display'}
      title="Customer screen"
      className={className}
    >
      {icon}
      {label}
    </button>
  );
}

// Shared top bar for every staff-facing surface so the brand logo and the POS
// navigation (menu buttons) are identical on each screen.
export function StationHeader({ active, customerScreen }: StationHeaderProps) {
  const { operator, locked, lockNow } = useOperator();
  const [focus, setFocus] = useFocusMode();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [section, setSection] = useState<SettingsSection>('till');

  // What the Settings window shows, read here so the count is live with it closed.
  const link = useStationLinkReading();
  const printers = useStationPrinters();
  const faults = printerFaults(printers);
  // S2-14b round 2 — the stock reads the platform's counts (`api/stock.ts`),
  // refreshed after every sale the till closes and every stock write.
  useSellableStockVersion();
  const stockAlerts = sellableRestockAlerts();
  const outOfStock = stockAlerts.filter((a) => a.status === 'out').length;
  // SCRUM-229 — the poll that keeps the cart's rate answer live runs on every page.
  const pricing = usePricingModeAnswer();
  const count = attentionCount({
    linkNeedsAttention: linkNeedsAttention(link.state),
    printersNeedingAttention: faults.length,
    outOfStock,
  });

  // SCRUM-1213 — the Check-in tab and its overdue count, for managers only.
  const showCheckIn = seesCheckIn(operator);
  const overstay = useOverstayCounts({ enabled: showCheckIn });
  // SCRUM-1239 — an F&B station has no Tickets tab; every other tab as on a counter till.
  const showTickets = !isFnbStation(useStation().station);

  // From the F&B surface, Parties carries the surface hint so PartyDetail leads
  // with kitchen/bar emphasis. Everywhere else it's the plain reception view.
  const partiesHref = active === 'fnb' ? '/parties?surface=fnb' : '/parties';
  // SCRUM-1087: the Messages badge counts the real Inbox's conversations
  // waiting for this person (every minute while the till is unlocked).
  const unread = useInboxAttention();

  // The tabs in their old order and to their old destinations.
  const tabs: TabSpec[] = [
    ...(showTickets ? [{ key: 'tickets' as const, label: 'Tickets', href: '/' }] : []),
    { key: 'fnb', label: 'F&B', href: '/order-station' },
    { key: 'merch', label: 'Shop', href: '/merch-station' },
    { key: 'parties', label: 'Events', href: partiesHref },
    // SCRUM-1213 — managers only; the overdue bar's number rides on the tab,
    // its words in the tooltip, and the tab keeps its name "Check-in".
    ...(showCheckIn
      ? [{
          key: 'dropoff' as const,
          label: 'Check-in',
          href: '/drop-off',
          title: overstayWords(overstay.overdue, overstay.dueSoon) || undefined,
          extra: <OverdueCount overdue={overstay.overdue} dueSoon={overstay.dueSoon} />,
        }]
      : []),
    { key: 'history', label: 'History', href: '/history' },
    { key: 'today', label: 'Today', href: '/today' },
    // SCRUM-1236 — the tab reads "Inbox" (the owner's design); it still opens
    // the till's messages page (SCRUM-733), the Inbox one press away inside.
    { key: 'messages', label: 'Inbox', href: '/messages', extra: <UnreadBadge count={unread} inline /> },
  ];
  const { navRef, bandRef, moved: movedKeys } = useTabsThatFit(tabs.map((t) => t.key), active, focus);
  const drawn = tabs.filter((t) => !movedKeys.includes(t.key));
  const moved = tabs.filter((t) => movedKeys.includes(t.key));

  // A lock closes the window: the selling pages stay mounted under the lock
  // screen, and a dialog must not be left open over it.
  useEffect(() => {
    if (locked) setSettingsOpen(false);
  }, [locked]);

  const openSettings = (at?: SettingsSection) => {
    setSection(at ?? (count > 0 ? 'attention' : 'till'));
    setSettingsOpen(true);
  };

  const settings = (
    <>
      <PrintingPanel />
      <SettingsWindow
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        section={section}
        onSectionChange={setSection}
        count={count}
        link={link}
        printers={printers}
        stockAlerts={stockAlerts}
        pricing={pricing}
        customerScreen={customerScreen}
      />
    </>
  );

  // Focus mode: a slim strip in place of the row, on Tickets, F&B and Shop. It is
  // 48px, not the plan's 44px, so that each control on it is the 44px a press
  // needs (rule 4) with the strip's edge clear of it.
  if (focusApplies(focus, active)) {
    const switchBtn = (on: boolean) =>
      `shrink-0 whitespace-nowrap rounded-xl px-3 h-11 flex items-center text-sm font-semibold transition-colors ${
        on ? 'bg-background shadow text-foreground' : 'text-muted-foreground hover:text-foreground'
      }`;
    return (
      <>
        <div className="shrink-0 h-12 flex items-center gap-2 px-3 border-b bg-card/30" data-testid="focus-strip">
          <button
            type="button"
            onClick={() => setFocus(false)}
            className="shrink-0 flex items-center gap-2 rounded-xl border bg-card/60 px-3 h-11 text-sm font-semibold hover:bg-muted transition-colors"
          >
            <Minimize className="w-4 h-4" />
            Exit focus
          </button>
          <nav className="flex items-center gap-0.5 rounded-xl bg-muted" aria-label="Selling screens">
            {showTickets && (active === 'tickets' ? (
              <span className={switchBtn(true)}>Tickets</span>
            ) : (
              <Link href="/">
                <button type="button" className={switchBtn(false)}>Tickets</button>
              </Link>
            ))}
            {active === 'fnb' ? (
              <span className={switchBtn(true)}>F&amp;B</span>
            ) : (
              <Link href="/order-station">
                <button type="button" className={switchBtn(false)}>F&amp;B</button>
              </Link>
            )}
            {active === 'merch' ? (
              <span className={switchBtn(true)}>Shop</span>
            ) : (
              <Link href="/merch-station">
                <button type="button" className={switchBtn(false)}>Shop</button>
              </Link>
            )}
          </nav>
          <div className="ml-auto flex items-center gap-2">
            {count > 0 && (
              <button
                type="button"
                onClick={() => openSettings('attention')}
                className="shrink-0 flex items-center gap-2 rounded-xl border border-destructive/40 bg-destructive/10 px-3 h-11 text-sm font-semibold text-destructive dark:text-red-300 hover:bg-destructive/15 transition-colors"
              >
                <AlertTriangle className="w-4 h-4" />
                {needAttentionWords(count)}
              </button>
            )}
            {customerScreen && <CustomerScreenButton control={customerScreen} compact />}
            <button
              type="button"
              onClick={lockNow}
              title="Lock screen"
              aria-label="Lock screen"
              className="shrink-0 h-11 w-11 rounded-xl border bg-card/60 flex items-center justify-center hover:bg-muted transition-colors"
            >
              <Lock className="w-4 h-4" />
            </button>
          </div>
        </div>
        {settings}
      </>
    );
  }

  const sellingSurface = focusApplies(true, active);

  return (
    <>
      <div className="shrink-0 h-14 flex items-center gap-2 px-3 border-b bg-card" data-testid="top-row">
        {/* SCRUM-1236 — left: the logo and the account chip. */}
        <div className="flex min-w-0 items-center gap-2 narrow:shrink-0">
          <Link href="/" aria-label="Oto home" className="shrink-0">
            <img src={logoUrl} alt="Oto" className="h-7 w-auto max-w-none cursor-pointer" />
          </Link>
          <OperatorBadge inRow />
        </div>

        {/* The band takes the row's spare width and centres the tabs in it. From
            lg it never gives way (the account chip does); below lg it may: the
            last tabs that do not fit go into "More", never a scrollbar or a
            second row (the owner's responsive note), the active tab always shown. */}
        <div ref={bandRef} className="flex min-w-0 grow justify-center lg:shrink-0">
          <nav ref={navRef} className="min-w-0 max-w-full overflow-hidden flex items-center gap-0.5 rounded-full bg-muted p-0.5 narrow:gap-0 narrow:p-[3px]">
            {drawn.map((tab) =>
              active === tab.key ? (
                <span key={tab.key} data-tab={tab.key} className={activeBtn} title={tab.title}>
                  {tab.label}
                  {tab.extra}
                </span>
              ) : (
                <Link key={tab.key} href={tab.href} data-tab={tab.key}>
                  <button type="button" className={idleBtn} title={tab.title}>
                    {tab.label}
                    {tab.extra}
                  </button>
                </Link>
              ),
            )}
            {moved.length > 0 && <MoreTabs tabs={moved} />}
          </nav>
        </div>

        {/* SCRUM-1236 — right: every control together, the customer screen,
            Focus (the full-screen icon), Settings with its count, then Lock. */}
        <div className="flex shrink-0 items-center justify-end gap-2">
          {customerScreen && <CustomerScreenButton control={customerScreen} compact={false} iconOnly />}
          {sellingSurface && (
            <button type="button" className={iconBtn} title="Focus" aria-label="Focus" onClick={() => setFocus(true)}>
              <Maximize className="w-5 h-5" />
            </button>
          )}
          <button
            type="button"
            className={iconBtn}
            title="Settings"
            aria-label={settingsButtonName(count)}
            onClick={() => openSettings()}
          >
            <Settings className="w-5 h-5" />
            <UnreadBadge count={count} />
          </button>
          <button type="button" className={iconBtn} onClick={lockNow} title="Lock screen" aria-label="Lock screen">
            <Lock className="w-5 h-5" />
          </button>
        </div>
      </div>
      {settings}
    </>
  );
}

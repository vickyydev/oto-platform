import type { ReactNode } from 'react';
import { Link } from 'wouter';
import {
  AlertTriangle,
  MapPin,
  Monitor,
  PackageX,
  Printer,
  ScanBarcode,
  SunMoon,
  UserRound,
  type LucideIcon,
} from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { OperatorBadge } from '@/components/auth/OperatorBadge';
import { OccupancyChip } from '@/components/shared/OccupancyChip';
import { ThemeMenu } from '@/components/shared/ThemeMenu';
import { BranchSwitcher } from '@/components/shared/BranchSwitcher';
import { PricingModeChip } from '@/components/shared/PricingModeIndicator';
import { CashMovementButton, useMayMoveCash } from '@/components/shared/CashMovementButton';
import { StationLinkBanner, type StationLinkReading } from '@/components/shared/StationLinkBanner';
import { PrinterAlertBanner } from '@/components/printing/PrinterAlertBanner';
import type { ApiStationPrinter } from '@/api/platform';
import type { SellableRestockAlert } from '@/api/stock';
import type { RateModeResult } from '@/lib/pricingMode';
import { printerFaultOf } from '@/lib/printingState';
import { openPrinting } from '@/lib/openPrinting';
import { ScannerPairing } from '@/components/shared/ScannerPairing';
import { linkNeedsAttention } from '@/lib/tillAttention';
import { useStation } from '@/station/StationContext';

/**
 * SCRUM-1213 — THE TILL'S SETTINGS WINDOW.
 *
 * Opened by the Settings button on the till's one top row (and by the
 * attention count in Focus mode). Everything the old header carried that is
 * not a tab lives here, moved and re-used rather than rewritten: the same
 * components, with their data, permissions and actions as they were.
 *
 *  1. Needs attention — the station link card, each printer in a fault with
 *     "Open printing", and out of stock / low stock. The Settings button's red
 *     count is the number of these (`lib/tillAttention.ts`).
 *  2. This till — the branch, the station (and Station setup, which the old
 *     Settings button opened), people in the park, pricing today.
 *  3. Printing and cash drawer — the Printing panel, the printers' states, and
 *     the paid-out / safe drop action.
 *  4. Display — the light and dark switches, and the customer screen on the
 *     pages that have the display harness.
 *  5. Barcode scanner — the set-up barcode that pairs a cordless scanner with
 *     the tablet over Bluetooth, and the steps (`ScannerPairing`).
 *  6. Account — the signed-in name and Lock.
 *
 * The window is the till's own dialog: about 900 x 600 at iPad mini size and
 * never taller than the screen, a list of sections on the left (250px) and one
 * pane on the right that scrolls as a single piece.
 */
export type SettingsSection = 'attention' | 'till' | 'printing' | 'display' | 'scanner' | 'account';

/** The customer screen control a selling page hands its header (Tickets, F&B, Shop). */
export interface CustomerScreenControl {
  /** The customer's half is shown beside the till. */
  shown: boolean;
  /** Turns it on or off. Left out while the page withholds the toggle (the Tickets till's consent mirror). */
  onToggle?: () => void;
  /** What the old test-harness strip said: the display connected, or that the two halves share one sale. */
  status: string;
  /** SCRUM-1041 — the displays paired to this till, each with its own Remove (Tickets only). */
  paired?: { count: number; open: () => void };
  /**
   * SCRUM-1213 — the names of the paired displays carrying the customer screen
   * now (`customerScreenOnDisplay`). While any are listed the page draws no
   * customer half, and the row's button says where the screen is instead.
   */
  onDisplay?: string[];
}

interface SettingsWindowProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  section: SettingsSection;
  onSectionChange: (section: SettingsSection) => void;
  /** The Settings button's red count. */
  count: number;
  link: StationLinkReading;
  printers: ApiStationPrinter[] | null;
  stockAlerts: SellableRestockAlert[];
  pricing: RateModeResult;
  customerScreen?: CustomerScreenControl;
}

const SECTIONS: { id: SettingsSection; label: string; icon: LucideIcon }[] = [
  { id: 'attention', label: 'Needs attention', icon: AlertTriangle },
  { id: 'till', label: 'This till', icon: MapPin },
  { id: 'printing', label: 'Printing and cash drawer', icon: Printer },
  { id: 'display', label: 'Display', icon: SunMoon },
  { id: 'scanner', label: 'Barcode scanner', icon: ScanBarcode },
  { id: 'account', label: 'Account', icon: UserRound },
];

/** A button inside a row: the till's outline button at the 44px a press needs. */
const ACTION =
  'shrink-0 inline-flex items-center justify-center gap-2 rounded-lg border bg-background px-4 h-11 text-sm font-semibold hover:bg-muted transition-colors';

function Row({ title, children, action, testId }: { title: string; children?: ReactNode; action?: ReactNode; testId?: string }) {
  return (
    <div className="flex items-center justify-between gap-4 rounded-xl border bg-muted/30 px-4 py-3" data-testid={testId}>
      <div className="min-w-0">
        <div className="font-semibold">{title}</div>
        {children && <div className="text-sm text-muted-foreground">{children}</div>}
      </div>
      {action && <div className="shrink-0 flex items-center gap-2">{action}</div>}
    </div>
  );
}

function PaneTitle({ children }: { children: ReactNode }) {
  return <h3 className="text-xs font-bold uppercase tracking-wide text-muted-foreground">{children}</h3>;
}

/** Out of stock and low stock, as the strip under the old header said them. */
function StockAttention({ alerts }: { alerts: SellableRestockAlert[] }) {
  const outCount = alerts.filter((a) => a.status === 'out').length;
  const lowCount = alerts.length - outCount;
  return (
    <div
      role="status"
      data-testid="stock-attention"
      className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-sm font-semibold ${
        // SCRUM-997 — on the dark theme the strip's own red (`--destructive`, a deep
        // red) read about 1.7:1 on its wash; its writing is red-300 there (9:1, the
        // names at 80% 6.2:1). The light theme and the shared token are unchanged.
        outCount > 0
          ? 'bg-destructive/15 text-destructive dark:text-red-300 border-destructive/30'
          : 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30'
      }`}
    >
      {outCount > 0 ? <PackageX className="w-4 h-4 shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />}
      <span className="shrink-0">
        {outCount > 0 && `${outCount} out of stock`}
        {outCount > 0 && lowCount > 0 && ' · '}
        {lowCount > 0 && `${lowCount} low`}
      </span>
      <span className="min-w-0 truncate font-normal opacity-80">
        {alerts
          .slice(0, 4)
          .map((a) => (a.sizeLabel ? `${a.name} (${a.sizeLabel})` : a.name))
          .join(', ')}
        {alerts.length > 4 && ` +${alerts.length - 4} more`}
      </span>
    </div>
  );
}

/** Each printer of this station in the Printing panel's words: its fault, or ready. */
function printerStates(printers: ApiStationPrinter[]): string {
  return printers
    .map((p) => {
      const fault = printerFaultOf(p);
      const state = fault ? fault.problem : p.paperStatus === 'low' ? 'Ready — paper low' : 'Ready';
      return `${p.label}: ${state}${p.queued > 0 ? ` · ${p.queued} waiting` : ''}`;
    })
    .join(' · ');
}

export function SettingsWindow({
  open,
  onOpenChange,
  section,
  onSectionChange,
  count,
  link,
  printers,
  stockAlerts,
  pricing,
  customerScreen,
}: SettingsWindowProps) {
  const { station } = useStation();
  const mayCash = useMayMoveCash();
  const close = () => onOpenChange(false);
  // The Printing panel is its own window: this one closes first, so one window is open at a time.
  const openPrintingPanel = () => {
    close();
    openPrinting();
  };
  const nothing =
    !linkNeedsAttention(link.state) &&
    !(printers ?? []).some((p) => printerFaultOf(p) !== null) &&
    stockAlerts.length === 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid="settings-window"
        className="flex flex-col gap-0 p-0 overflow-hidden w-[calc(100vw-2rem)] max-w-[900px] h-[600px] max-h-[calc(100dvh-2rem)] rounded-2xl"
      >
        <DialogHeader className="shrink-0 px-6 h-16 justify-center border-b space-y-0">
          <DialogTitle className="text-xl font-bold">Settings</DialogTitle>
          <DialogDescription className="sr-only">
            What needs attention at this till, the till itself, printing, display and your account.
          </DialogDescription>
        </DialogHeader>

        <Tabs
          value={section}
          onValueChange={(v) => onSectionChange(v as SettingsSection)}
          orientation="vertical"
          className="flex flex-1 min-h-0"
        >
          <TabsList className="w-[250px] shrink-0 h-auto flex flex-col items-stretch justify-start gap-1 rounded-none border-r bg-muted/40 p-3 overflow-y-auto">
            {SECTIONS.map(({ id, label, icon: Icon }) => (
              <TabsTrigger
                key={id}
                value={id}
                className="justify-start gap-3 min-h-11 px-3 text-sm font-semibold text-foreground whitespace-normal text-left data-[state=active]:bg-background data-[state=active]:shadow"
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="flex-1">{label}</span>
                {id === 'attention' && count > 0 && (
                  <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-destructive text-destructive-foreground text-[11px] font-bold flex items-center justify-center">
                    {count}
                  </span>
                )}
              </TabsTrigger>
            ))}
          </TabsList>

          <TabsContent value="attention" className="mt-0 flex-1 min-h-0 overflow-y-auto p-6 space-y-3">
            <PaneTitle>Needs attention</PaneTitle>
            <StationLinkBanner reading={link} />
            <PrinterAlertBanner printers={printers} onOpenPrinting={openPrintingPanel} />
            {stockAlerts.length > 0 && <StockAttention alerts={stockAlerts} />}
            {nothing && <p className="text-sm text-muted-foreground">Nothing needs attention.</p>}
          </TabsContent>

          <TabsContent value="till" className="mt-0 flex-1 min-h-0 overflow-y-auto p-6 space-y-3">
            <PaneTitle>This till</PaneTitle>
            <Row title="Branch" action={<BranchSwitcher menuAlign="end" />} />
            <Row
              title="Station"
              action={
                <Link href="/station-setup" onClick={close}>
                  <button type="button" className={ACTION} title="Station setup">
                    Station setup
                  </button>
                </Link>
              }
            >
              {station?.stationName ?? 'Set up station'}
            </Row>
            <Row title="People in the park" action={<OccupancyChip />} />
            <Row title="Pricing today" action={<PricingModeChip answer={pricing} words="always" />} />
          </TabsContent>

          <TabsContent value="scanner" className="mt-0 flex-1 min-h-0 overflow-y-auto p-6 space-y-3">
            <PaneTitle>Barcode scanner</PaneTitle>
            <ScannerPairing />
          </TabsContent>

          <TabsContent value="printing" className="mt-0 flex-1 min-h-0 overflow-y-auto p-6 space-y-3">
            <PaneTitle>Printing and cash drawer</PaneTitle>
            <Row
              title="Printers"
              testId="settings-printers"
              action={
                station ? (
                  // SCRUM-1208 — the Printing panel: each printer's state and the station's prints of the last hour.
                  <button type="button" className={ACTION} aria-label="Printing" title="Printing" onClick={openPrintingPanel}>
                    <Printer className="w-4 h-4" />
                    Printing
                  </button>
                ) : undefined
              }
            >
              {!station
                ? 'Pick a station first.'
                : printers === null
                  ? 'Reading the printers…'
                  : printers.length === 0
                    ? 'No printers are assigned to this station.'
                    : printerStates(printers)}
            </Row>
            {mayCash && (
              // S2-15a — the Cash action: record a paid-out or a safe drop against the branch's one combined count.
              <Row title="Cash" action={<CashMovementButton className={ACTION} showLabel />}>
                Paid-out or safe drop
              </Row>
            )}
          </TabsContent>

          <TabsContent value="display" className="mt-0 flex-1 min-h-0 overflow-y-auto p-6 space-y-3">
            <PaneTitle>Display</PaneTitle>
            <Row title="Light and dark" action={<ThemeMenu triggerClassName="h-11 w-11" />}>
              Staff follows your account. Display: this till's customer screen, and a paired display keeps it.
            </Row>
            {customerScreen && (
              <Row
                title="Customer screen"
                testId="settings-customer-screen"
                action={
                  <>
                    {!!customerScreen.paired?.count && (
                      <button
                        type="button"
                        className={ACTION}
                        data-testid="paired-displays-open"
                        onClick={() => {
                          close();
                          customerScreen.paired?.open();
                        }}
                      >
                        Displays ({customerScreen.paired.count})
                      </button>
                    )}
                    {customerScreen.onToggle && (
                      <button type="button" className={ACTION} onClick={customerScreen.onToggle}>
                        <Monitor className="w-4 h-4" />
                        {customerScreen.shown ? 'Hide' : 'Show'} customer display
                      </button>
                    )}
                  </>
                }
              >
                {customerScreen.status}
              </Row>
            )}
          </TabsContent>

          <TabsContent value="account" className="mt-0 flex-1 min-h-0 overflow-y-auto p-6 space-y-3">
            <PaneTitle>Account</PaneTitle>
            <Row title="Signed in" action={<OperatorBadge />} />
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
